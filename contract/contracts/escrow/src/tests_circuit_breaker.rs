//! Tests for the circuit breaker guarding external (token) contract calls.

use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{contract, contractimpl, contracttype, Address, BytesN, Env, MuxedAddress};

use crate::circuit_breaker::CircuitBreaker;
use crate::errors::EscrowError;
use crate::escrow_impl::{EscrowContract, EscrowContractClient};
use crate::types::{CircuitBreakerConfig, CircuitState, EscrowStatus};

// ---------------------------------------------------------------------------
// Test token whose `transfer` can be switched to fail, to simulate an external
// contract that is down. Successful transfers are recorded per recipient.
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone)]
pub enum FlakyTokenKey {
    Failing,
    Delivered(Address),
}

#[contract]
pub struct FlakyToken;

#[contractimpl]
impl FlakyToken {
    pub fn set_failing(env: Env, failing: bool) {
        env.storage()
            .instance()
            .set(&FlakyTokenKey::Failing, &failing);
    }

    pub fn transfer(env: Env, _from: Address, to: MuxedAddress, amount: i128) {
        let failing: bool = env
            .storage()
            .instance()
            .get(&FlakyTokenKey::Failing)
            .unwrap_or(false);
        if failing {
            panic!("token contract unavailable");
        }
        let key = FlakyTokenKey::Delivered(to.address());
        let total: i128 = env.storage().instance().get(&key).unwrap_or(0);
        env.storage().instance().set(&key, &(total + amount));
    }

    pub fn delivered(env: Env, to: Address) -> i128 {
        env.storage()
            .instance()
            .get(&FlakyTokenKey::Delivered(to))
            .unwrap_or(0)
    }
}

struct Setup<'a> {
    client: EscrowContractClient<'a>,
    token: FlakyTokenClient<'a>,
    depositor: Address,
    arbiter: Address,
}

fn setup(env: &Env) -> Setup<'_> {
    env.mock_all_auths();
    let contract_id = env.register(EscrowContract, ());
    let client = EscrowContractClient::new(env, &contract_id);
    let token_id = env.register(FlakyToken, ());
    let token = FlakyTokenClient::new(env, &token_id);

    Setup {
        client,
        token,
        depositor: Address::generate(env),
        arbiter: Address::generate(env),
    }
}

/// Create and fund an escrow paying `beneficiary`, then advance the ledger
/// sequence so per-block rate limits never interfere between escrows.
fn funded_escrow(env: &Env, s: &Setup, beneficiary: &Address, amount: i128) -> BytesN<32> {
    let escrow_id = s.client.create(
        &s.depositor,
        beneficiary,
        &s.arbiter,
        &None,
        &None,
        &amount,
        &s.token.address,
        &None,
    );
    s.client.fund_escrow(&escrow_id, &s.depositor);
    env.ledger().with_mut(|l| l.sequence_number += 1);
    escrow_id
}

/// Release an escrow to its beneficiary through the 2-of-3 approval path.
fn release(s: &Setup, escrow_id: &BytesN<32>, beneficiary: &Address) {
    s.client.approve_release(escrow_id, &s.depositor, beneficiary);
    s.client.approve_release(escrow_id, &s.arbiter, beneficiary);
}

fn set_time(env: &Env, timestamp: u64) {
    env.ledger().with_mut(|l| l.timestamp = timestamp);
}

// ---------------------------------------------------------------------------
// State transitions
// ---------------------------------------------------------------------------

#[test]
fn test_breaker_starts_closed() {
    let env = Env::default();
    let s = setup(&env);

    let breaker = s.client.get_circuit_breaker(&s.token.address);
    assert_eq!(breaker.state, CircuitState::Closed);
    assert_eq!(breaker.failure_count, 0);

    let config = s.client.get_circuit_breaker_config();
    assert_eq!(
        config.failure_threshold,
        CircuitBreaker::DEFAULT_FAILURE_THRESHOLD
    );
    assert_eq!(
        config.recovery_timeout_secs,
        CircuitBreaker::DEFAULT_RECOVERY_TIMEOUT_SECS
    );
}

#[test]
fn test_breaker_opens_after_failure_threshold() {
    let env = Env::default();
    let s = setup(&env);
    let target = Address::generate(&env);
    set_time(&env, 1_000);

    env.as_contract(&s.client.address, || {
        assert!(!CircuitBreaker::call(&env, &target, || false));
        assert!(!CircuitBreaker::call(&env, &target, || false));
        let breaker = CircuitBreaker::get_state(&env, &target);
        assert_eq!(breaker.state, CircuitState::Closed);
        assert_eq!(breaker.failure_count, 2);

        assert!(!CircuitBreaker::call(&env, &target, || false));
        let breaker = CircuitBreaker::get_state(&env, &target);
        assert_eq!(breaker.state, CircuitState::Open);
        assert_eq!(breaker.failure_count, 3);
        assert_eq!(breaker.opened_at, 1_000);
        assert_eq!(breaker.last_failure_at, 1_000);
    });
}

#[test]
fn test_open_breaker_short_circuits_calls() {
    let env = Env::default();
    let s = setup(&env);
    let target = Address::generate(&env);

    env.as_contract(&s.client.address, || {
        for _ in 0..3 {
            CircuitBreaker::call(&env, &target, || false);
        }

        let mut ran = false;
        let ok = CircuitBreaker::call(&env, &target, || {
            ran = true;
            true
        });
        assert!(!ok);
        assert!(!ran, "open circuit must skip the call");
        assert!(!CircuitBreaker::allow_call(&env, &target));
    });
}

#[test]
fn test_success_resets_failure_count_while_closed() {
    let env = Env::default();
    let s = setup(&env);
    let target = Address::generate(&env);

    env.as_contract(&s.client.address, || {
        CircuitBreaker::call(&env, &target, || false);
        CircuitBreaker::call(&env, &target, || false);
        assert!(CircuitBreaker::call(&env, &target, || true));

        let breaker = CircuitBreaker::get_state(&env, &target);
        assert_eq!(breaker.state, CircuitState::Closed);
        assert_eq!(breaker.failure_count, 0);

        // Failures are consecutive: two more do not reach the threshold.
        CircuitBreaker::call(&env, &target, || false);
        CircuitBreaker::call(&env, &target, || false);
        assert_eq!(
            CircuitBreaker::get_state(&env, &target).state,
            CircuitState::Closed
        );
    });
}

#[test]
fn test_half_open_probe_success_closes_circuit() {
    let env = Env::default();
    let s = setup(&env);
    let target = Address::generate(&env);
    set_time(&env, 1_000);

    env.as_contract(&s.client.address, || {
        for _ in 0..3 {
            CircuitBreaker::call(&env, &target, || false);
        }
    });

    // Just before the recovery timeout the circuit is still open.
    let recover_at = 1_000 + CircuitBreaker::DEFAULT_RECOVERY_TIMEOUT_SECS;
    set_time(&env, recover_at - 1);
    env.as_contract(&s.client.address, || {
        assert!(!CircuitBreaker::allow_call(&env, &target));
        assert_eq!(
            CircuitBreaker::get_state(&env, &target).state,
            CircuitState::Open
        );
    });

    // Once it elapses, a single probe is allowed through (half-open).
    set_time(&env, recover_at);
    env.as_contract(&s.client.address, || {
        assert!(CircuitBreaker::allow_call(&env, &target));
        assert_eq!(
            CircuitBreaker::get_state(&env, &target).state,
            CircuitState::HalfOpen
        );

        CircuitBreaker::record_success(&env, &target);
        let breaker = CircuitBreaker::get_state(&env, &target);
        assert_eq!(breaker.state, CircuitState::Closed);
        assert_eq!(breaker.failure_count, 0);
    });
}

#[test]
fn test_half_open_probe_failure_reopens_circuit() {
    let env = Env::default();
    let s = setup(&env);
    let target = Address::generate(&env);
    set_time(&env, 1_000);

    env.as_contract(&s.client.address, || {
        for _ in 0..3 {
            CircuitBreaker::call(&env, &target, || false);
        }
    });

    let probe_at = 1_000 + CircuitBreaker::DEFAULT_RECOVERY_TIMEOUT_SECS;
    set_time(&env, probe_at);
    env.as_contract(&s.client.address, || {
        // The single half-open probe fails: the circuit re-opens immediately
        // and the recovery timeout restarts from now.
        assert!(!CircuitBreaker::call(&env, &target, || false));
        let breaker = CircuitBreaker::get_state(&env, &target);
        assert_eq!(breaker.state, CircuitState::Open);
        assert_eq!(breaker.opened_at, probe_at);
        assert!(!CircuitBreaker::allow_call(&env, &target));
    });

    let next_probe_at = probe_at + CircuitBreaker::DEFAULT_RECOVERY_TIMEOUT_SECS;
    set_time(&env, next_probe_at);
    env.as_contract(&s.client.address, || {
        assert!(CircuitBreaker::call(&env, &target, || true));
        assert_eq!(
            CircuitBreaker::get_state(&env, &target).state,
            CircuitState::Closed
        );
    });
}

// ---------------------------------------------------------------------------
// Configuration and admin recovery
// ---------------------------------------------------------------------------

#[test]
fn test_custom_config_threshold_is_respected() {
    let env = Env::default();
    let s = setup(&env);
    let admin = Address::generate(&env);
    s.client.initialize_admin(&admin);
    s.client.set_circuit_breaker_config(
        &admin,
        &CircuitBreakerConfig {
            failure_threshold: 1,
            recovery_timeout_secs: 60,
        },
    );

    let target = Address::generate(&env);
    env.as_contract(&s.client.address, || {
        CircuitBreaker::call(&env, &target, || false);
        assert_eq!(
            CircuitBreaker::get_state(&env, &target).state,
            CircuitState::Open
        );
    });
}

#[test]
fn test_set_config_rejects_invalid_values_and_non_admin() {
    let env = Env::default();
    let s = setup(&env);
    let admin = Address::generate(&env);
    let outsider = Address::generate(&env);
    s.client.initialize_admin(&admin);

    let zero_threshold = CircuitBreakerConfig {
        failure_threshold: 0,
        recovery_timeout_secs: 60,
    };
    assert_eq!(
        s.client
            .try_set_circuit_breaker_config(&admin, &zero_threshold),
        Err(Ok(EscrowError::InvalidCircuitBreakerConfig))
    );

    let zero_timeout = CircuitBreakerConfig {
        failure_threshold: 3,
        recovery_timeout_secs: 0,
    };
    assert_eq!(
        s.client
            .try_set_circuit_breaker_config(&admin, &zero_timeout),
        Err(Ok(EscrowError::InvalidCircuitBreakerConfig))
    );

    let valid = CircuitBreakerConfig {
        failure_threshold: 5,
        recovery_timeout_secs: 60,
    };
    assert_eq!(
        s.client.try_set_circuit_breaker_config(&outsider, &valid),
        Err(Ok(EscrowError::NotAuthorized))
    );
}

#[test]
fn test_admin_can_reset_open_circuit() {
    let env = Env::default();
    let s = setup(&env);
    let admin = Address::generate(&env);
    s.client.initialize_admin(&admin);
    let target = Address::generate(&env);

    env.as_contract(&s.client.address, || {
        for _ in 0..3 {
            CircuitBreaker::call(&env, &target, || false);
        }
    });
    assert_eq!(
        s.client.get_circuit_breaker(&target).state,
        CircuitState::Open
    );

    let outsider = Address::generate(&env);
    assert_eq!(
        s.client.try_reset_circuit_breaker(&outsider, &target),
        Err(Ok(EscrowError::NotAuthorized))
    );

    s.client.reset_circuit_breaker(&admin, &target);
    let breaker = s.client.get_circuit_breaker(&target);
    assert_eq!(breaker.state, CircuitState::Closed);
    assert_eq!(breaker.failure_count, 0);
}

// ---------------------------------------------------------------------------
// Fallback behaviour on real escrow payouts
// ---------------------------------------------------------------------------

#[test]
fn test_failed_payout_is_deferred_instead_of_reverting() {
    let env = Env::default();
    let s = setup(&env);
    let beneficiary = Address::generate(&env);
    let escrow_id = funded_escrow(&env, &s, &beneficiary, 1_000);

    s.token.set_failing(&true);
    release(&s, &escrow_id, &beneficiary);

    // The release itself succeeded: state is consistent and not reverted.
    let escrow = s.client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // The payout was recorded for later instead of trapping.
    let pending = s.client.get_pending_payouts(&escrow_id);
    assert_eq!(pending.len(), 1);
    let payout = pending.get(0).unwrap();
    assert_eq!(payout.recipient, beneficiary);
    assert_eq!(payout.amount, 1_000);
    assert_eq!(payout.token, s.token.address);
    assert_eq!(s.token.delivered(&beneficiary), 0);

    let breaker = s.client.get_circuit_breaker(&s.token.address);
    assert_eq!(breaker.state, CircuitState::Closed);
    assert_eq!(breaker.failure_count, 1);
}

#[test]
fn test_deferred_payout_is_delivered_on_retry() {
    let env = Env::default();
    let s = setup(&env);
    let beneficiary = Address::generate(&env);
    let escrow_id = funded_escrow(&env, &s, &beneficiary, 1_000);

    s.token.set_failing(&true);
    release(&s, &escrow_id, &beneficiary);

    // Still failing: the payout stays pending.
    assert_eq!(s.client.retry_pending_payouts(&escrow_id), 1);
    assert_eq!(s.token.delivered(&beneficiary), 0);

    // Token recovers: retry delivers exactly once and clears the queue.
    s.token.set_failing(&false);
    assert_eq!(s.client.retry_pending_payouts(&escrow_id), 0);
    assert_eq!(s.token.delivered(&beneficiary), 1_000);
    assert!(s.client.get_pending_payouts(&escrow_id).is_empty());
    assert_eq!(
        s.client.try_retry_pending_payouts(&escrow_id),
        Err(Ok(EscrowError::NoPendingPayouts))
    );

    let breaker = s.client.get_circuit_breaker(&s.token.address);
    assert_eq!(breaker.state, CircuitState::Closed);
    assert_eq!(breaker.failure_count, 0);
}

#[test]
fn test_repeated_payout_failures_open_circuit_and_recover() {
    let env = Env::default();
    let s = setup(&env);
    set_time(&env, 10_000);

    let mut escrows = soroban_sdk::Vec::new(&env);
    let mut beneficiaries = soroban_sdk::Vec::new(&env);
    for i in 0..4 {
        let beneficiary = Address::generate(&env);
        let id = funded_escrow(&env, &s, &beneficiary, 1_000 + i);
        escrows.push_back(id);
        beneficiaries.push_back(beneficiary);
    }

    // Three consecutive failing payouts open the circuit for this token.
    s.token.set_failing(&true);
    for i in 0..3 {
        let id = escrows.get(i).unwrap();
        let beneficiary = beneficiaries.get(i).unwrap();
        release(&s, &id, &beneficiary);
        env.ledger().with_mut(|l| l.sequence_number += 1);
    }
    let breaker = s.client.get_circuit_breaker(&s.token.address);
    assert_eq!(breaker.state, CircuitState::Open);
    assert_eq!(breaker.opened_at, 10_000);

    // The token is healthy again, but the open circuit short-circuits the
    // next payout straight to the fallback without calling the token.
    s.token.set_failing(&false);
    let last_id = escrows.get(3).unwrap();
    let last_beneficiary = beneficiaries.get(3).unwrap();
    release(&s, &last_id, &last_beneficiary);
    assert_eq!(s.token.delivered(&last_beneficiary), 0);
    assert_eq!(s.client.get_pending_payouts(&last_id).len(), 1);
    assert_eq!(s.client.retry_pending_payouts(&last_id), 1);

    // After the recovery timeout the half-open probe succeeds and closes it.
    let recover_at = 10_000 + CircuitBreaker::DEFAULT_RECOVERY_TIMEOUT_SECS;
    set_time(&env, recover_at);
    assert_eq!(s.client.retry_pending_payouts(&last_id), 0);
    assert_eq!(s.token.delivered(&last_beneficiary), 1_003);
    let breaker = s.client.get_circuit_breaker(&s.token.address);
    assert_eq!(breaker.state, CircuitState::Closed);
    assert_eq!(breaker.failure_count, 0);

    // The earlier deferred payouts can now be drained as well.
    for i in 0..3 {
        let id = escrows.get(i).unwrap();
        assert_eq!(s.client.retry_pending_payouts(&id), 0);
        assert_eq!(
            s.token.delivered(&beneficiaries.get(i).unwrap()),
            1_000 + i as i128
        );
    }
}
