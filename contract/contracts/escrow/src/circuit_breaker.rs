//! Circuit breaker for external contract calls.
//!
//! Every token payout made by the escrow contract is a cross-contract call. If a
//! token contract starts failing (paused asset, deauthorized balance, broken
//! upgrade, ...) a plain `transfer` traps and reverts the whole release, and
//! repeated retries keep hammering the failing contract.
//!
//! The breaker is tracked per external contract address and moves through three
//! states:
//!
//! - `Closed`: calls flow normally. Consecutive failures are counted and the
//!   breaker opens once `failure_threshold` is reached.
//! - `Open`: calls are short-circuited straight to the fallback without touching
//!   the external contract, until `recovery_timeout_secs` has elapsed.
//! - `HalfOpen`: after the recovery timeout a single probe call is let through.
//!   Success closes the circuit; failure re-opens it immediately.
//!
//! Fallback: a payout that fails (or is short-circuited) is recorded as a
//! `PendingPayout` for the escrow instead of trapping. The escrow's own state
//! transition is kept, the funds stay in the contract and the exact amount owed
//! is tracked, so nothing is lost or double-counted. Anyone can later call
//! `retry_pending_payouts`, which goes through the breaker again.
use soroban_sdk::{token, Address, BytesN, Env, Vec};

use crate::events;
use crate::types::{CircuitBreakerConfig, CircuitBreakerState, CircuitState};
use crate::types::{DataKey, PendingPayout};

/// Circuit breaker operations.
pub struct CircuitBreaker;

impl CircuitBreaker {
    /// Consecutive failures before the circuit opens.
    pub const DEFAULT_FAILURE_THRESHOLD: u32 = 3;
    /// Seconds an open circuit waits before allowing a half-open probe.
    pub const DEFAULT_RECOVERY_TIMEOUT_SECS: u64 = 3_600;

    /// Fetch the breaker configuration or return defaults.
    pub fn get_config(env: &Env) -> CircuitBreakerConfig {
        env.storage()
            .instance()
            .get(&DataKey::CircuitBreakerConfig)
            .unwrap_or(CircuitBreakerConfig {
                failure_threshold: Self::DEFAULT_FAILURE_THRESHOLD,
                recovery_timeout_secs: Self::DEFAULT_RECOVERY_TIMEOUT_SECS,
            })
    }

    /// Persist the breaker configuration. Callers validate the values.
    pub fn set_config(env: &Env, config: &CircuitBreakerConfig) {
        env.storage()
            .instance()
            .set(&DataKey::CircuitBreakerConfig, config);
    }

    /// Current breaker for `target`; a never-used target is `Closed`.
    pub fn get_state(env: &Env, target: &Address) -> CircuitBreakerState {
        env.storage()
            .persistent()
            .get(&DataKey::CircuitBreaker(target.clone()))
            .unwrap_or(CircuitBreakerState {
                state: CircuitState::Closed,
                failure_count: 0,
                opened_at: 0,
                last_failure_at: 0,
            })
    }

    fn save_state(env: &Env, target: &Address, breaker: &CircuitBreakerState) {
        env.storage()
            .persistent()
            .set(&DataKey::CircuitBreaker(target.clone()), breaker);
    }

    fn transition(
        env: &Env,
        target: &Address,
        breaker: &mut CircuitBreakerState,
        to: CircuitState,
    ) {
        let from = breaker.state;
        if from == to {
            return;
        }
        breaker.state = to;
        events::circuit_state_changed(env, target.clone(), from, to, breaker.failure_count);
    }

    /// Whether a call to `target` may proceed right now.
    ///
    /// An `Open` breaker whose recovery timeout has elapsed moves to `HalfOpen`
    /// and lets this single call through as the recovery probe.
    pub fn allow_call(env: &Env, target: &Address) -> bool {
        let mut breaker = Self::get_state(env, target);
        match breaker.state {
            CircuitState::Closed | CircuitState::HalfOpen => true,
            CircuitState::Open => {
                let config = Self::get_config(env);
                let retry_at = breaker
                    .opened_at
                    .saturating_add(config.recovery_timeout_secs);
                if env.ledger().timestamp() >= retry_at {
                    Self::transition(env, target, &mut breaker, CircuitState::HalfOpen);
                    Self::save_state(env, target, &breaker);
                    true
                } else {
                    false
                }
            }
        }
    }

    /// Record a successful call: closes the circuit and clears the failure count.
    pub fn record_success(env: &Env, target: &Address) {
        let mut breaker = Self::get_state(env, target);
        if breaker.state == CircuitState::Closed && breaker.failure_count == 0 {
            // Nothing to change: skip the storage write on the happy path.
            return;
        }
        breaker.failure_count = 0;
        Self::transition(env, target, &mut breaker, CircuitState::Closed);
        Self::save_state(env, target, &breaker);
    }

    /// Record a failed call. Opens the circuit once the threshold is reached,
    /// or immediately if the failing call was the half-open probe.
    pub fn record_failure(env: &Env, target: &Address) {
        let config = Self::get_config(env);
        let now = env.ledger().timestamp();
        let mut breaker = Self::get_state(env, target);

        breaker.failure_count = breaker.failure_count.saturating_add(1);
        breaker.last_failure_at = now;

        let should_open = match breaker.state {
            CircuitState::HalfOpen => true,
            CircuitState::Closed => breaker.failure_count >= config.failure_threshold,
            CircuitState::Open => false,
        };
        if should_open {
            breaker.opened_at = now;
            Self::transition(env, target, &mut breaker, CircuitState::Open);
        }
        Self::save_state(env, target, &breaker);
    }

    /// Manually close the circuit for `target` (admin recovery).
    pub fn reset(env: &Env, target: &Address) {
        let mut breaker = Self::get_state(env, target);
        breaker.failure_count = 0;
        breaker.opened_at = 0;
        Self::transition(env, target, &mut breaker, CircuitState::Closed);
        Self::save_state(env, target, &breaker);
    }

    /// Run `call` against `target` through the breaker.
    ///
    /// Returns `true` only if the call was allowed and reported success. An open
    /// circuit returns `false` without running `call`.
    pub fn call<F: FnOnce() -> bool>(env: &Env, target: &Address, call: F) -> bool {
        if !Self::allow_call(env, target) {
            return false;
        }
        if call() {
            Self::record_success(env, target);
            true
        } else {
            Self::record_failure(env, target);
            false
        }
    }

    /// Transfer `amount` of `token` from this contract to `recipient` through
    /// the breaker guarding `token`. Never traps on a failing token contract.
    pub fn try_payout(env: &Env, token: &Address, recipient: &Address, amount: i128) -> bool {
        Self::call(env, token, || {
            let client = token::Client::new(env, token);
            matches!(
                client.try_transfer(&env.current_contract_address(), recipient, &amount),
                Ok(Ok(()))
            )
        })
    }

    /// Pay out from the escrow, falling back to a deferred payout if the token
    /// call fails or its circuit is open. Returns `true` if paid immediately.
    pub fn payout_or_defer(
        env: &Env,
        escrow_id: &BytesN<32>,
        token: &Address,
        recipient: &Address,
        amount: i128,
    ) -> bool {
        if Self::try_payout(env, token, recipient, amount) {
            return true;
        }
        Self::defer_payout(env, escrow_id, token, recipient, amount);
        false
    }

    /// Deferred payouts for an escrow (empty if none).
    pub fn get_pending_payouts(env: &Env, escrow_id: &BytesN<32>) -> Vec<PendingPayout> {
        env.storage()
            .persistent()
            .get(&DataKey::PendingPayouts(escrow_id.clone()))
            .unwrap_or(Vec::new(env))
    }

    fn defer_payout(
        env: &Env,
        escrow_id: &BytesN<32>,
        token: &Address,
        recipient: &Address,
        amount: i128,
    ) {
        let mut pending = Self::get_pending_payouts(env, escrow_id);
        pending.push_back(PendingPayout {
            token: token.clone(),
            recipient: recipient.clone(),
            amount,
            deferred_at: env.ledger().timestamp(),
        });
        env.storage()
            .persistent()
            .set(&DataKey::PendingPayouts(escrow_id.clone()), &pending);
        events::payout_deferred(env, escrow_id.clone(), recipient.clone(), amount);
    }

    /// Retry every deferred payout of an escrow through the breaker.
    /// Returns the number of payouts still pending afterwards.
    pub fn retry_pending_payouts(env: &Env, escrow_id: &BytesN<32>) -> u32 {
        let pending = Self::get_pending_payouts(env, escrow_id);
        let mut remaining: Vec<PendingPayout> = Vec::new(env);

        for payout in pending.iter() {
            if Self::try_payout(env, &payout.token, &payout.recipient, payout.amount) {
                events::payout_retried(
                    env,
                    escrow_id.clone(),
                    payout.recipient.clone(),
                    payout.amount,
                );
            } else {
                remaining.push_back(payout);
            }
        }

        let key = DataKey::PendingPayouts(escrow_id.clone());
        if remaining.is_empty() {
            env.storage().persistent().remove(&key);
        } else {
            env.storage().persistent().set(&key, &remaining);
        }
        remaining.len()
    }
}
