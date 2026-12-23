//! Core escrow lifecycle logic: creation, funding, approvals, and release.
//! Implements checks-effects-interactions pattern for reentrancy safety.
use soroban_sdk::{contract, contractimpl, token, xdr::ToXdr, Address, BytesN, Env, String, Vec};

use crate::access::AccessControl;
use crate::auth_matrix;
use crate::contract_ref;
use crate::circuit_breaker::CircuitBreaker;
use crate::dispute::DisputeHandler;
use crate::errors::EscrowError;
use crate::event_index;
use crate::events;
use crate::rate_limit;
use crate::storage::EscrowStorage;
use crate::time_lock;
use crate::types::{CircuitBreakerConfig, CircuitBreakerState, PendingPayout};
use crate::types::{Escrow, EscrowStatus, ReleaseApproval, ReleaseRecord, TimeoutConfig};
use crate::upgrade;

/// Core escrow contract implementation.
#[contract]
pub struct EscrowContract;

#[contractimpl]
impl EscrowContract {
    /// Create a new escrow.
    ///
    /// CHECKS:
    /// - Amount must be positive
    /// - All addresses must be distinct
    ///
    /// EFFECTS:
    /// - Creates new Escrow with Pending status
    /// - Stores escrow in persistent storage
    /// - Increments escrow counter
    ///
    /// INTERACTIONS:
    /// - Token transfer from depositor (not yet implemented in this version)
    ///   would happen after state update
    pub fn create(
        env: Env,
        depositor: Address,
        beneficiary: Address,
        arbiter: Address,
        platform_governance: Option<Address>,
        agent_referral: Option<Address>,
        amount: i128,
        token: Address,
        auto_release_days: Option<u64>,
    ) -> Result<BytesN<32>, EscrowError> {
        // CHECKS: Validate inputs
        if amount <= 0 {
            return Err(EscrowError::InsufficientFunds);
        }

        // Ensure primary parties are distinct
        if depositor == beneficiary || depositor == arbiter || beneficiary == arbiter {
            return Err(EscrowError::InvalidSigner);
        }

        // Generate unique escrow ID from hash of parameters
        let mut data = soroban_sdk::Bytes::new(&env);
        data.append(&depositor.clone().to_xdr(&env));
        data.append(&beneficiary.clone().to_xdr(&env));
        data.append(&arbiter.clone().to_xdr(&env));
        data.append(&amount.to_xdr(&env));
        data.append(&token.clone().to_xdr(&env));
        data.append(&env.ledger().timestamp().to_xdr(&env));

        let escrow_id: BytesN<32> = env.crypto().sha256(&data).into();

        // Calculate auto_release_after timestamp if auto_release_days is provided
        let now = env.ledger().timestamp();
        let auto_release_after = auto_release_days.map(|days| {
            let timeout_seconds = days.saturating_mul(86_400);
            now.saturating_add(timeout_seconds)
        });

        // EFFECTS: Create and save escrow
        let escrow = Escrow {
            id: escrow_id.clone(),
            depositor: depositor.clone(),
            beneficiary: beneficiary.clone(),
            arbiter: arbiter.clone(),
            platform_governance,
            agent_referral,
            amount,
            total_released: 0,
            token,
            status: EscrowStatus::Pending,
            created_at: now,
            timeout_days: EscrowStorage::get_timeout_config(&env).escrow_timeout_days,
            disputed_at: None,
            dispute_reason: None,
            is_frozen: false,
            frozen_at: None,
            freeze_reason: None,
            auto_release_after,
        };

        EscrowStorage::save(&env, &escrow);
        EscrowStorage::increment_count(&env);

        Ok(escrow_id)
    }

    /// Fund an existing escrow by depositing funds.
    /// Transitions status from Pending to Funded.
    ///
    /// CHECKS:
    /// - Escrow must exist
    /// - Escrow must be in Pending state
    /// - Caller must be depositor
    ///
    /// EFFECTS:
    /// - Update escrow status to Funded
    ///
    /// INTERACTIONS:
    /// - Token transfer would happen after state update (not yet in this version)
    pub fn fund_escrow(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Verify caller is depositor
        AccessControl::is_depositor(&escrow, &caller)?;

        // Verify escrow is in Pending state
        if escrow.status != EscrowStatus::Pending {
            return Err(EscrowError::InvalidState);
        }

        // Authorize the deposit
        caller.require_auth();

        // EFFECTS: Update status
        escrow.status = EscrowStatus::Funded;
        EscrowStorage::save(&env, &escrow);

        // INTERACTIONS: Token transfer from depositor to escrow contract
        let token_client = token::Client::new(&env, &escrow.token);
        token_client.transfer(&caller, env.current_contract_address(), &escrow.amount);

        Ok(())
    }

    /// Approve release of funds to a target address.
    /// Implements 2-of-3 multi-sig: executes transfer when ≥2 unique signers approve same target.
    ///
    /// CHECKS:
    /// - Escrow must exist and be Funded (or Disputed if arbiter)
    /// - Escrow must not be frozen
    /// - Caller must be a valid party
    /// - Release target must be beneficiary or depositor
    /// - Caller must not have already approved this same target
    ///
    /// EFFECTS:
    /// - Add approval to storage
    /// - Count approvals; if ≥2 unique parties approve same target, update escrow status
    /// - Clear approvals after execution
    ///
    /// INTERACTIONS:
    /// - Token transfer after all state updates
    pub fn approve_release(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        release_to: Address,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Check if escrow is frozen
        AccessControl::require_not_frozen(&escrow)?;

        // Verify caller is a valid party
        AccessControl::is_party(&escrow, &caller)?;

        // Verify escrow is in Funded state
        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        // Authorize the approval
        caller.require_auth();

        // Rate limiting check
        rate_limit::check_rate_limit(&env, &caller, "approve_release")?;

        // Verify release target is valid (must be beneficiary or depositor)
        if release_to != escrow.beneficiary && release_to != escrow.depositor {
            return Err(EscrowError::InvalidApprovalTarget);
        }

        // Check for duplicate approval using O(1) storage lookup
        if EscrowStorage::has_signer_approved(&env, &escrow_id, &caller, &release_to) {
            return Err(EscrowError::AlreadySigned);
        }

        // EFFECTS: Record the approval flag and increment the counter
        EscrowStorage::set_signer_approved(&env, &escrow_id, &caller, &release_to);
        EscrowStorage::increment_approval_count(&env, &escrow_id, &release_to);

        // Also persist the approval record for audit trail
        let new_approval = ReleaseApproval {
            signer: caller.clone(),
            release_to: release_to.clone(),
            timestamp: env.ledger().timestamp(),
        };
        EscrowStorage::add_approval(&env, &escrow_id, new_approval);

        // Read the updated count via O(1) lookup
        let approval_count =
            EscrowStorage::get_approval_count_for_target(&env, &escrow_id, &release_to);

        // If 2 or more unique signers approve, execute release
        if approval_count >= 2 {
            let mut escrow_to_update =
                EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

            // Determine final status based on release target
            escrow_to_update.status = EscrowStatus::Released;
            EscrowStorage::save(&env, &escrow_to_update);

            // Clear approvals and counters after execution
            EscrowStorage::clear_approvals(&env, &escrow_id);
            let targets = [escrow.beneficiary.clone(), escrow.depositor.clone()];
            let signers = [
                escrow.depositor.clone(),
                escrow.beneficiary.clone(),
                escrow.arbiter.clone(),
            ];
            EscrowStorage::clear_approval_counts(&env, &escrow_id, &targets, &signers);

            // INTERACTIONS: Token transfer from escrow contract to release target,
            // guarded by the circuit breaker (deferred on failure).
            CircuitBreaker::payout_or_defer(
                &env,
                &escrow_id,
                &escrow.token,
                &release_to,
                escrow.amount,
            );
        }

        Ok(())
    }

    /// Set up a dispute on an escrow.
    pub fn initiate_dispute(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        reason: soroban_sdk::String,
    ) -> Result<(), EscrowError> {
        DisputeHandler::initiate_dispute(env, escrow_id, caller, reason)
    }

    /// Resolve a dispute by releasing funds to a target.
    pub fn resolve_dispute(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        release_to: Address,
    ) -> Result<(), EscrowError> {
        DisputeHandler::resolve_dispute(env, escrow_id, caller, release_to)
    }

    /// Refund escrow to depositor if escrow timeout has elapsed.
    /// Intended for stale escrows that are not released yet.
    pub fn release_escrow_on_timeout(env: Env, escrow_id: BytesN<32>) -> Result<(), EscrowError> {
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        if escrow.status != EscrowStatus::Pending && escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        let timeout_seconds = escrow.timeout_days.saturating_mul(86_400);
        let deadline = escrow.created_at.saturating_add(timeout_seconds);
        let now = env.ledger().timestamp();
        if now <= deadline {
            return Err(EscrowError::TimeoutNotReached);
        }

        escrow.status = EscrowStatus::Refunded;
        EscrowStorage::save(&env, &escrow);

        EscrowStorage::clear_approvals(&env, &escrow_id);
        let targets = [escrow.beneficiary.clone(), escrow.depositor.clone()];
        let signers = [
            escrow.depositor.clone(),
            escrow.beneficiary.clone(),
            escrow.arbiter.clone(),
        ];
        EscrowStorage::clear_approval_counts(&env, &escrow_id, &targets, &signers);

        CircuitBreaker::payout_or_defer(
            &env,
            &escrow_id,
            &escrow.token,
            &escrow.depositor,
            escrow.amount,
        );

        events::escrow_timeout(&env, escrow_id);
        Ok(())
    }

    /// Resolve disputed escrow on timeout by auto-refunding the depositor.
    pub fn resolve_dispute_on_timeout(env: Env, escrow_id: BytesN<32>) -> Result<(), EscrowError> {
        DisputeHandler::resolve_dispute_on_timeout(env, escrow_id)
    }

    /// Auto-release funds to beneficiary after the auto-release deadline.
    /// Implements deadman switch: payee can claim funds after deadline if no dispute is active.
    ///
    /// CHECKS:
    /// - Escrow must exist
    /// - Escrow must be in Funded state
    /// - Caller must be the beneficiary (payee)
    /// - Auto-release must be enabled (auto_release_after is Some)
    /// - Current time must be >= auto_release_after deadline
    /// - No active dispute must exist
    /// - Escrow must not be frozen
    ///
    /// EFFECTS:
    /// - Update escrow status to Released
    /// - Clear approvals
    /// - Emit AutoReleased event
    ///
    /// INTERACTIONS:
    /// - Token transfer from escrow to beneficiary
    pub fn claim_after_timeout(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Verify caller is the beneficiary (payee)
        AccessControl::is_beneficiary(&escrow, &caller)?;

        // Verify escrow is in Funded state
        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        // Verify auto-release is enabled
        let auto_release_after = escrow.auto_release_after.ok_or(EscrowError::InvalidState)?;

        // Check if deadline has passed
        let now = env.ledger().timestamp();
        if now < auto_release_after {
            return Err(EscrowError::TimeoutNotReached);
        }

        // Verify no active dispute exists
        if escrow.status == EscrowStatus::Disputed || escrow.disputed_at.is_some() {
            return Err(EscrowError::DisputeActive);
        }

        // Check if escrow is frozen
        AccessControl::require_not_frozen(&escrow)?;

        // Require authorization from beneficiary
        caller.require_auth();

        // EFFECTS: Update escrow status to Released
        escrow.status = EscrowStatus::Released;
        EscrowStorage::save(&env, &escrow);

        // Clear approvals
        EscrowStorage::clear_approvals(&env, &escrow_id);
        let targets = [escrow.beneficiary.clone(), escrow.depositor.clone()];
        let signers = [
            escrow.depositor.clone(),
            escrow.beneficiary.clone(),
            escrow.arbiter.clone(),
        ];
        EscrowStorage::clear_approval_counts(&env, &escrow_id, &targets, &signers);

        // INTERACTIONS: Token transfer from escrow contract to beneficiary
        CircuitBreaker::payout_or_defer(
            &env,
            &escrow_id,
            &escrow.token,
            &escrow.beneficiary,
            escrow.amount,
        );

        // Emit AutoReleased event
        events::auto_released(&env, escrow_id, escrow.beneficiary, escrow.amount);

        Ok(())
    }

    /// Set contract-level timeout config.
    pub fn set_timeout_config(
        env: Env,
        caller: Address,
        config: TimeoutConfig,
    ) -> Result<(), EscrowError> {
        caller.require_auth();

        if config.escrow_timeout_days == 0
            || config.dispute_timeout_days == 0
            || config.payment_timeout_days == 0
        {
            return Err(EscrowError::InvalidTimeoutConfig);
        }

        EscrowStorage::set_timeout_config(&env, &config);
        Ok(())
    }

    /// Get contract-level timeout config.
    pub fn get_timeout_config(env: Env) -> TimeoutConfig {
        EscrowStorage::get_timeout_config(&env)
    }

    /// Get details of an escrow.
    /// Read-only view function.
    pub fn get_escrow(env: Env, escrow_id: BytesN<32>) -> Result<Escrow, EscrowError> {
        EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)
    }

    /// Generic arbitrable-case view of an escrow, for consumption by an external
    /// arbitration engine (e.g. `dispute_resolution::raise_dispute`'s cross-contract
    /// `get_case` lookup). `case_id` is the lowercase-hex encoding of `escrow_id`.
    pub fn get_case(env: Env, case_id: String) -> Option<crate::case::Case> {
        crate::case::get_case(&env, case_id)
    }

    /// Get approval count for a specific release target.
    /// Returns number of unique signers approving release to a specific address.
    /// Uses O(1) dedicated counter storage instead of iterating the approvals list.
    pub fn get_approval_count(
        env: Env,
        escrow_id: BytesN<32>,
        release_to: Address,
    ) -> Result<u32, EscrowError> {
        // Verify escrow exists
        EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        Ok(EscrowStorage::get_approval_count_for_target(
            &env,
            &escrow_id,
            &release_to,
        ))
    }

    /// Approve a partial release without auto-executing.
    /// This is used for partial releases where we don't want automatic full release.
    pub fn approve_partial_release(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        release_to: Address,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Verify caller is a valid party
        AccessControl::is_party(&escrow, &caller)?;

        // Verify escrow is in Funded state
        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        // Authorize the approval
        caller.require_auth();

        // Verify release target is valid (must be beneficiary or depositor)
        if release_to != escrow.beneficiary && release_to != escrow.depositor {
            return Err(EscrowError::InvalidApprovalTarget);
        }

        // Check for duplicate approval using O(1) storage lookup
        if EscrowStorage::has_signer_approved(&env, &escrow_id, &caller, &release_to) {
            return Err(EscrowError::AlreadySigned);
        }

        // EFFECTS: Record the approval flag and increment the counter
        EscrowStorage::set_signer_approved(&env, &escrow_id, &caller, &release_to);
        EscrowStorage::increment_approval_count(&env, &escrow_id, &release_to);

        // Also persist the approval record for audit trail
        let new_approval = ReleaseApproval {
            signer: caller.clone(),
            release_to: release_to.clone(),
            timestamp: env.ledger().timestamp(),
        };
        EscrowStorage::add_approval(&env, &escrow_id, new_approval);

        Ok(())
    }

    /// Release a partial amount from escrow to a recipient.
    /// Requires multi-sig approval (2-of-3) via approve_partial_release.
    ///
    /// CHECKS:
    /// - Escrow must exist and be Funded
    /// - Escrow must not be frozen
    /// - Amount must be positive and not exceed escrow balance
    /// - Recipient must be beneficiary or depositor
    /// - Reason must not be empty
    /// - Must have 2-of-3 approval
    ///
    /// EFFECTS:
    /// - Update escrow amount
    /// - Record release in history
    /// - Clear approvals after execution
    /// - Emit PartialRelease event
    ///
    /// INTERACTIONS:
    /// - Token transfer after all state updates
    pub fn release_escrow_partial(
        env: Env,
        escrow_id: BytesN<32>,
        amount: i128,
        recipient: Address,
        reason: soroban_sdk::String,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Check if escrow is frozen
        AccessControl::require_not_frozen(&escrow)?;

        // Verify escrow is in Funded state
        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        // Validate amount
        if amount <= 0 {
            return Err(EscrowError::InvalidAmount);
        }

        if amount > escrow.amount {
            return Err(EscrowError::InsufficientFunds);
        }

        // Validate recipient
        if recipient != escrow.beneficiary && recipient != escrow.depositor {
            return Err(EscrowError::InvalidRelease);
        }

        // Validate reason
        if reason.is_empty() {
            return Err(EscrowError::EmptyReleaseReason);
        }

        // Check for 2-of-3 approval
        let approval_count =
            EscrowStorage::get_approval_count_for_target(&env, &escrow_id, &recipient);
        if approval_count < 2 {
            return Err(EscrowError::NotAuthorized);
        }

        // EFFECTS: Update running released/remaining accounting
        EscrowStorage::apply_partial_release(&env, &mut escrow, amount);

        // Record release in history
        let release_record = ReleaseRecord {
            escrow_id: escrow_id.clone(),
            amount,
            recipient: recipient.clone(),
            released_at: env.ledger().timestamp(),
            reason: reason.clone(),
        };
        EscrowStorage::add_release_record(&env, &escrow_id, release_record);

        // Clear approvals after execution
        EscrowStorage::clear_approvals(&env, &escrow_id);
        let targets = [escrow.beneficiary.clone(), escrow.depositor.clone()];
        let signers = [
            escrow.depositor.clone(),
            escrow.beneficiary.clone(),
            escrow.arbiter.clone(),
        ];
        EscrowStorage::clear_approval_counts(&env, &escrow_id, &targets, &signers);

        // INTERACTIONS: Token transfer
        CircuitBreaker::payout_or_defer(&env, &escrow_id, &escrow.token, &recipient, amount);

        // Emit event
        events::partial_release(
            &env,
            escrow_id,
            amount,
            recipient,
            escrow.total_released,
            escrow.amount,
        );

        Ok(())
    }

    /// Release a milestone tranche directly to the beneficiary as work is accepted.
    ///
    /// This is the incremental, milestone-based counterpart to the full-release
    /// flow. Unlike `release_escrow_partial` (which gates each tranche behind a
    /// 2-of-3 multi-sig), this is a single-authority release: only the payer
    /// (depositor) or the arbiter (as a dispute ruling) may release a tranche.
    /// Running released/remaining accounting is kept on the escrow so sequential
    /// tranches always sum to the originally funded total, and any attempt to
    /// release more than the remaining balance is rejected.
    ///
    /// CHECKS:
    /// - Escrow must exist and be in Funded state
    /// - Escrow must not be frozen
    /// - Caller must be the depositor (payer) or arbiter
    /// - Amount must be positive and must not exceed the remaining balance
    ///
    /// EFFECTS:
    /// - Decrement the remaining balance and increment the cumulative released total
    /// - When the remaining balance reaches zero, mark the escrow Released
    /// - Record the tranche in release history
    /// - Emit a partial_release event with running accounting
    ///
    /// INTERACTIONS:
    /// - Token transfer of `amount` to the beneficiary after all state updates
    pub fn release_partial(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        amount: i128,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Check if escrow is frozen
        AccessControl::require_not_frozen(&escrow)?;

        // Verify escrow is in Funded state
        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        // Authorization: only the payer (depositor) or the arbiter may release a
        // tranche. This preserves milestone semantics (payer accepts work) while
        // still allowing an arbiter ruling to force incremental release.
        let is_depositor = AccessControl::is_depositor(&escrow, &caller).is_ok();
        let is_arbiter = AccessControl::is_arbiter(&escrow, &caller).is_ok();
        if !is_depositor && !is_arbiter {
            return Err(EscrowError::NotAuthorized);
        }

        // Authorize the release
        caller.require_auth();

        // Validate amount is positive
        if amount <= 0 {
            return Err(EscrowError::InvalidAmount);
        }

        // Reject over-release against the remaining balance
        if amount > escrow.amount {
            return Err(EscrowError::InsufficientFunds);
        }

        let recipient = escrow.beneficiary.clone();

        // EFFECTS: Update running released/remaining accounting
        EscrowStorage::apply_partial_release(&env, &mut escrow, amount);

        // When the escrow is fully drained, transition to Released so full-release
        // and refund paths can no longer act on the (now empty) remaining balance.
        if escrow.amount == 0 {
            escrow.status = EscrowStatus::Released;
            EscrowStorage::save(&env, &escrow);
        }

        // Record release in history
        let release_record = ReleaseRecord {
            escrow_id: escrow_id.clone(),
            amount,
            recipient: recipient.clone(),
            released_at: env.ledger().timestamp(),
            reason: soroban_sdk::String::from_str(&env, "Milestone tranche release"),
        };
        EscrowStorage::add_release_record(&env, &escrow_id, release_record);

        // INTERACTIONS: Token transfer of the tranche to the beneficiary
        CircuitBreaker::payout_or_defer(&env, &escrow_id, &escrow.token, &recipient, amount);

        // Emit event with running accounting
        events::partial_release(
            &env,
            escrow_id,
            amount,
            recipient,
            escrow.total_released,
            escrow.amount,
        );

        Ok(())
    }

    /// Get the cumulative amount released across all tranches for an escrow.
    /// The remaining balance is available via `get_escrow(...).amount`.
    pub fn get_total_released(env: Env, escrow_id: BytesN<32>) -> Result<i128, EscrowError> {
        // Verify escrow exists
        EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        Ok(EscrowStorage::get_total_released(&env, &escrow_id))
    }

    /// Release escrow with damage deduction.
    /// Deducts damage amount and releases the remainder to the depositor (guest).
    /// The damage amount goes to the beneficiary (landlord).
    /// Requires multi-sig approval (2-of-3).
    ///
    /// CHECKS:
    /// - Escrow must exist and be Funded
    /// - Escrow must not be frozen
    /// - Damage amount must be non-negative and not exceed escrow balance
    /// - Reason must not be empty
    /// - Must have 2-of-3 approval for release to depositor
    ///
    /// EFFECTS:
    /// - Update escrow status to Released
    /// - Record both releases in history
    /// - Clear approvals after execution
    /// - Emit DamageDeduction event
    ///
    /// INTERACTIONS:
    /// - Two token transfers after all state updates
    pub fn release_with_deduction(
        env: Env,
        escrow_id: BytesN<32>,
        damage_amount: i128,
        reason: soroban_sdk::String,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Check if escrow is frozen
        AccessControl::require_not_frozen(&escrow)?;

        // Verify escrow is in Funded state
        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        // Validate damage amount
        if damage_amount < 0 {
            return Err(EscrowError::InvalidAmount);
        }

        if damage_amount > escrow.amount {
            return Err(EscrowError::InsufficientFunds);
        }

        // Validate reason
        if reason.is_empty() {
            return Err(EscrowError::EmptyReleaseReason);
        }

        // Check for 2-of-3 approval for release to depositor
        let approval_count =
            EscrowStorage::get_approval_count_for_target(&env, &escrow_id, &escrow.depositor);
        if approval_count < 2 {
            return Err(EscrowError::NotAuthorized);
        }

        // Calculate refund amount
        let refund_amount = escrow.amount - damage_amount;

        // EFFECTS: Update escrow status (all funds will be released)
        escrow.status = EscrowStatus::Released;
        EscrowStorage::save(&env, &escrow);

        // Record damage deduction release in history
        if damage_amount > 0 {
            let damage_record = ReleaseRecord {
                escrow_id: escrow_id.clone(),
                amount: damage_amount,
                recipient: escrow.beneficiary.clone(),
                released_at: env.ledger().timestamp(),
                reason: reason.clone(),
            };
            EscrowStorage::add_release_record(&env, &escrow_id, damage_record);
        }

        // Record refund release in history
        if refund_amount > 0 {
            let refund_record = ReleaseRecord {
                escrow_id: escrow_id.clone(),
                amount: refund_amount,
                recipient: escrow.depositor.clone(),
                released_at: env.ledger().timestamp(),
                reason: soroban_sdk::String::from_str(&env, "Refund after damage deduction"),
            };
            EscrowStorage::add_release_record(&env, &escrow_id, refund_record);
        }

        // Clear approvals after execution
        EscrowStorage::clear_approvals(&env, &escrow_id);
        let targets = [escrow.beneficiary.clone(), escrow.depositor.clone()];
        let signers = [
            escrow.depositor.clone(),
            escrow.beneficiary.clone(),
            escrow.arbiter.clone(),
        ];
        EscrowStorage::clear_approval_counts(&env, &escrow_id, &targets, &signers);

        // INTERACTIONS: Token transfers (circuit-breaker guarded)

        // Transfer damage amount to landlord (beneficiary)
        if damage_amount > 0 {
            CircuitBreaker::payout_or_defer(
                &env,
                &escrow_id,
                &escrow.token,
                &escrow.beneficiary,
                damage_amount,
            );
        }

        // Transfer refund to tenant (depositor)
        if refund_amount > 0 {
            CircuitBreaker::payout_or_defer(
                &env,
                &escrow_id,
                &escrow.token,
                &escrow.depositor,
                refund_amount,
            );
        }

        // Emit event
        events::damage_deduction(&env, escrow_id, damage_amount, refund_amount);

        Ok(())
    }

    /// Get release history for an escrow.
    /// Returns all partial releases that have been made.
    pub fn get_release_history(
        env: Env,
        escrow_id: BytesN<32>,
    ) -> Result<soroban_sdk::Vec<ReleaseRecord>, EscrowError> {
        // Verify escrow exists
        EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        Ok(EscrowStorage::get_release_history(&env, &escrow_id))
    }

    /// Initialize the system admin address.
    /// Should be called once during contract deployment.
    /// Only the initial caller can set the admin.
    ///
    /// CHECKS:
    /// - Admin must not already be set
    ///
    /// EFFECTS:
    /// - Set admin address in storage
    pub fn initialize_admin(env: Env, admin: Address) -> Result<(), EscrowError> {
        // Check if admin is already set
        if EscrowStorage::get_admin(&env).is_some() {
            return Err(EscrowError::NotAuthorized);
        }

        // Require authorization from the admin address
        admin.require_auth();

        // Set the admin
        EscrowStorage::set_admin(&env, &admin);

        Ok(())
    }

    /// Update the system admin address.
    /// Only the current admin can update to a new admin.
    ///
    /// CHECKS:
    /// - Caller must be current admin
    ///
    /// EFFECTS:
    /// - Update admin address in storage
    pub fn update_admin(env: Env, caller: Address, new_admin: Address) -> Result<(), EscrowError> {
        // Verify caller is current admin
        AccessControl::is_system_admin(&env, &caller)?;

        // Require authorization
        caller.require_auth();

        // Update the admin
        EscrowStorage::set_admin(&env, &new_admin);

        Ok(())
    }

    /// Get the current system admin address.
    pub fn get_admin(env: Env) -> Option<Address> {
        EscrowStorage::get_admin(&env)
    }

    /// Freeze an escrow to prevent all fund movements.
    /// Used in case of verified exploit, major dispute, or security incident.
    /// Only the system admin or arbiter can freeze an escrow.
    ///
    /// CHECKS:
    /// - Escrow must exist
    /// - Escrow must not already be frozen
    /// - Caller must be system admin or arbiter
    /// - Reason must not be empty
    ///
    /// EFFECTS:
    /// - Set is_frozen flag to true
    /// - Record freeze timestamp and reason
    /// - Emit EscrowFrozen event
    pub fn freeze_escrow(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        reason: soroban_sdk::String,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Check if already frozen
        if escrow.is_frozen {
            return Err(EscrowError::AlreadyFrozen);
        }

        // Verify reason is not empty
        if reason.is_empty() {
            return Err(EscrowError::EmptyFreezeReason);
        }

        // Verify caller is system admin or arbiter
        let is_admin = AccessControl::is_system_admin(&env, &caller).is_ok();
        let is_arbiter = AccessControl::is_arbiter(&escrow, &caller).is_ok();

        if !is_admin && !is_arbiter {
            return Err(EscrowError::NotAuthorized);
        }

        // Require authorization
        caller.require_auth();

        // EFFECTS: Freeze the escrow
        let timestamp = env.ledger().timestamp();
        escrow.is_frozen = true;
        escrow.frozen_at = Some(timestamp);
        escrow.freeze_reason = Some(reason.clone());

        EscrowStorage::save(&env, &escrow);

        // Emit event
        events::escrow_frozen(&env, escrow_id, caller, reason, timestamp);

        Ok(())
    }

    /// Unfreeze an escrow to allow fund movements again.
    /// Only the system admin can unfreeze an escrow.
    ///
    /// CHECKS:
    /// - Escrow must exist
    /// - Escrow must be frozen
    /// - Caller must be system admin
    ///
    /// EFFECTS:
    /// - Set is_frozen flag to false
    /// - Clear freeze timestamp and reason
    /// - Emit EscrowUnfrozen event
    pub fn unfreeze_escrow(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
    ) -> Result<(), EscrowError> {
        // CHECKS: Get and validate escrow
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        // Check if escrow is frozen
        if !escrow.is_frozen {
            return Err(EscrowError::NotFrozen);
        }

        // Verify caller is system admin
        AccessControl::is_system_admin(&env, &caller)?;

        // Require authorization
        caller.require_auth();

        // EFFECTS: Unfreeze the escrow
        let timestamp = env.ledger().timestamp();
        escrow.is_frozen = false;
        escrow.frozen_at = None;
        escrow.freeze_reason = None;

        EscrowStorage::save(&env, &escrow);

        // Emit event
        events::escrow_unfrozen(&env, escrow_id, caller, timestamp);

        Ok(())
    }

    /// Check if an escrow is frozen.
    /// Read-only view function.
    pub fn is_escrow_frozen(env: Env, escrow_id: BytesN<32>) -> Result<bool, EscrowError> {
        let escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        Ok(escrow.is_frozen)
    }

    /// Release funds with an automatic fee split.
    ///
    /// Distributes the full escrow balance:
    ///   - platform_governance (if set): 5%
    ///   - agent_referral (if set): 5%
    ///   - beneficiary: the remainder
    ///
    /// A plain 2-party escrow (both cuts unset, e.g. freelance/trade-finance/
    /// insurance payouts) sends 100% to the beneficiary. Setting only one cut
    /// takes just that 5%, with the beneficiary absorbing the rest. Setting both
    /// reproduces the original 90/5/5 rent-release split.
    ///
    /// Integer arithmetic using scale multiplication avoids rounding loss: the
    /// remainder is always assigned to the beneficiary so that all shares sum to
    /// `amount`.
    ///
    /// CHECKS:
    /// - Escrow must exist and be in Funded state (not Disputed)
    /// - Caller must be the arbiter
    ///
    /// EFFECTS:
    /// - Escrow status → Released
    ///
    /// INTERACTIONS:
    /// - One token transfer per non-zero share, after all state updates
    pub fn release_rent(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
    ) -> Result<(), EscrowError> {
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        AccessControl::is_arbiter(&escrow, &caller)?;

        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        caller.require_auth();

        // The last active cut (agent_referral, then beneficiary) always absorbs the
        // integer-division rounding remainder, so all shares sum exactly to `total`.
        let total = escrow.amount;
        let has_governance = escrow.platform_governance.is_some();
        let has_agent = escrow.agent_referral.is_some();

        let governance_share = if has_governance { total * 5 / 100 } else { 0 };
        let beneficiary_bps = match (has_governance, has_agent) {
            (true, true) => 90,
            (true, false) => 0, // beneficiary_share computed as remainder below
            (false, true) => 95,
            (false, false) => 0, // beneficiary_share computed as remainder below
        };
        let beneficiary_share = if beneficiary_bps > 0 {
            total * beneficiary_bps / 100
        } else {
            total - governance_share
        };
        let agent_share = if has_agent {
            total - beneficiary_share - governance_share
        } else {
            0
        };

        // EFFECTS: mark as released before any transfers (checks-effects-interactions)
        escrow.status = EscrowStatus::Released;
        EscrowStorage::save(&env, &escrow);

        // INTERACTIONS: distribute funds (circuit-breaker guarded)
        CircuitBreaker::payout_or_defer(
            &env,
            &escrow_id,
            &escrow.token,
            &escrow.beneficiary,
            beneficiary_share,
        );
        if let Some(platform_governance) = &escrow.platform_governance {
            CircuitBreaker::payout_or_defer(
                &env,
                &escrow_id,
                &escrow.token,
                platform_governance,
                governance_share,
            );
        }
        if let Some(agent_referral) = &escrow.agent_referral {
            CircuitBreaker::payout_or_defer(
                &env,
                &escrow_id,
                &escrow.token,
                agent_referral,
                agent_share,
            );
        }

        events::rent_released(
            &env,
            escrow_id,
            beneficiary_share,
            governance_share,
            agent_share,
        );
        Ok(())
    }

    /// Withdraw safety deposit back to the depositor.
    ///
    /// Can only be called when:
    ///   1. The escrow timeout has elapsed (same timestamp logic as release_escrow_on_timeout)
    ///   2. No active dispute is registered (status must NOT be Disputed)
    ///
    /// CHECKS:
    /// - Escrow must exist and be in Funded state
    /// - Caller must be the depositor
    /// - Escrow must not be in Disputed state
    /// - Timeout must have passed (now > created_at + timeout_days * 86400)
    ///
    /// EFFECTS:
    /// - Escrow status → Refunded
    ///
    /// INTERACTIONS:
    /// - Token transfer after state update
    pub fn withdraw_safety_deposit(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
    ) -> Result<(), EscrowError> {
        let mut escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;

        AccessControl::is_depositor(&escrow, &caller)?;

        if escrow.status == EscrowStatus::Disputed {
            return Err(EscrowError::DisputeActive);
        }

        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::InvalidState);
        }

        caller.require_auth();

        let timeout_seconds = escrow.timeout_days.saturating_mul(86_400);
        let deadline = escrow.created_at.saturating_add(timeout_seconds);
        if env.ledger().timestamp() <= deadline {
            return Err(EscrowError::TimeoutNotReached);
        }

        // EFFECTS
        escrow.status = EscrowStatus::Refunded;
        EscrowStorage::save(&env, &escrow);

        // INTERACTIONS
        CircuitBreaker::payout_or_defer(
            &env,
            &escrow_id,
            &escrow.token,
            &escrow.depositor,
            escrow.amount,
        );

        events::safety_deposit_withdrawn(&env, escrow_id, escrow.amount);
        Ok(())
    }

    // --- Circuit Breaker Functions ---

    /// Get the circuit breaker guarding calls to an external contract
    /// (e.g. a token). A contract that was never called reports `Closed`.
    pub fn get_circuit_breaker(env: Env, target: Address) -> CircuitBreakerState {
        CircuitBreaker::get_state(&env, &target)
    }

    /// Get the contract-level circuit breaker configuration.
    pub fn get_circuit_breaker_config(env: Env) -> CircuitBreakerConfig {
        CircuitBreaker::get_config(&env)
    }

    /// Set the circuit breaker configuration (system admin only).
    ///
    /// CHECKS:
    /// - Caller must be system admin
    /// - `failure_threshold` must be at least 1
    /// - `recovery_timeout_secs` must be positive
    pub fn set_circuit_breaker_config(
        env: Env,
        caller: Address,
        config: CircuitBreakerConfig,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();

        if config.failure_threshold == 0 || config.recovery_timeout_secs == 0 {
            return Err(EscrowError::InvalidCircuitBreakerConfig);
        }

        CircuitBreaker::set_config(&env, &config);
        Ok(())
    }

    /// Manually close the circuit for an external contract (system admin only).
    /// Use once the external contract is known to be healthy again.
    pub fn reset_circuit_breaker(
        env: Env,
        caller: Address,
        target: Address,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();

        CircuitBreaker::reset(&env, &target);
        Ok(())
    }

    /// Get payouts of an escrow that were deferred because the token call
    /// failed or its circuit was open.
    pub fn get_pending_payouts(env: Env, escrow_id: BytesN<32>) -> Vec<PendingPayout> {
        CircuitBreaker::get_pending_payouts(&env, &escrow_id)
    }

    /// Retry the deferred payouts of an escrow through the circuit breaker.
    /// Funds only ever go to the recipients recorded when the payout was
    /// deferred, so anyone may trigger the retry.
    ///
    /// Returns the number of payouts still pending after this attempt.
    pub fn retry_pending_payouts(env: Env, escrow_id: BytesN<32>) -> Result<u32, EscrowError> {
        if CircuitBreaker::get_pending_payouts(&env, &escrow_id).is_empty() {
            return Err(EscrowError::NoPendingPayouts);
        }
        Ok(CircuitBreaker::retry_pending_payouts(&env, &escrow_id))
    }

    // --- Upgrade Functions ---

    /// Propose a contract upgrade.
    pub fn propose_upgrade(
        env: Env,
        proposer: Address,
        proposal_id: String,
        wasm_hash: soroban_sdk::Bytes,
        notes: String,
        delay_seconds: u64,
    ) -> Result<(), EscrowError> {
        upgrade::propose_upgrade(&env, proposer, proposal_id, wasm_hash, notes, delay_seconds)
    }

    /// Approve an upgrade proposal.
    pub fn approve_upgrade(
        env: Env,
        approver: Address,
        proposal_id: String,
    ) -> Result<(), EscrowError> {
        upgrade::approve_upgrade(&env, approver, proposal_id)
    }

    /// Execute an approved upgrade.
    pub fn execute_upgrade(
        env: Env,
        executor: Address,
        proposal_id: String,
    ) -> Result<(), EscrowError> {
        upgrade::execute_upgrade(&env, executor, proposal_id)
    }

    /// Get an upgrade proposal.
    pub fn get_upgrade_proposal(
        env: Env,
        proposal_id: String,
    ) -> Result<upgrade::UpgradeProposal, EscrowError> {
        upgrade::get_upgrade_proposal(&env, proposal_id)
    }

    // ── Event Index Query API (PR #595) ────────────────────────────────────────

    /// Return all indexed event records for a given user address.
    ///
    /// Uses the per-user inverted index with a bloom-filter fast-path.
    /// O(1) storage read + O(matches) iterate; returns empty Vec when the
    /// bloom filter reports definite absence.
    pub fn query_events_by_user(
        env: Env,
        user: Address,
    ) -> soroban_sdk::Vec<event_index::EventRecord> {
        event_index::EventIndex::query_by_user(&env, &user)
    }

    /// Return all indexed event records for a given escrow id.
    pub fn query_events_by_escrow(
        env: Env,
        escrow_id: BytesN<32>,
    ) -> soroban_sdk::Vec<event_index::EventRecord> {
        event_index::EventIndex::query_by_escrow(&env, &escrow_id)
    }

    /// Return all indexed event records of a given event type.
    pub fn query_events_by_type(
        env: Env,
        event_type: event_index::EventType,
    ) -> soroban_sdk::Vec<event_index::EventRecord> {
        event_index::EventIndex::query_by_type(&env, &event_type)
    }

    /// Return all indexed event records with timestamps in `[start_ts, end_ts]`.
    ///
    /// Linear scan of the global chronological list; exits early once
    /// `record.timestamp > end_ts`.
    pub fn query_events_by_timestamp(
        env: Env,
        start_ts: u64,
        end_ts: u64,
    ) -> soroban_sdk::Vec<event_index::EventRecord> {
        event_index::EventIndex::query_by_timestamp_range(&env, start_ts, end_ts)
    }

    /// Bloom-filter membership check: has `user` ever appeared in an event?
    ///
    /// Returns `false` if definitely absent, `true` if probably present.
    /// O(1) — single storage read.
    pub fn bloom_has_user(env: Env, user: Address) -> bool {
        event_index::EventIndex::bloom_has_user(&env, &user)
    }

    /// Bloom-filter membership check: has `escrow_id` ever appeared in an event?
    pub fn bloom_has_escrow(env: Env, escrow_id: BytesN<32>) -> bool {
        event_index::EventIndex::bloom_has_escrow(&env, &escrow_id)
    }

    // ── Authorization Matrix API (PR #597) ────────────────────────────────────

    /// Override the quorum rule for an operation (system admin only).
    ///
    /// `required` must be in `[1, eligible.len()]`.
    ///
    /// # Errors
    /// - `NotAuthorized` if `caller` is not the system admin.
    /// - `InvalidState` if the rule is degenerate (`required == 0` or
    ///   `required > eligible.len()`).
    pub fn set_operation_quorum(
        env: Env,
        caller: Address,
        op: auth_matrix::Operation,
        rule: auth_matrix::QuorumRule,
    ) -> Result<(), EscrowError> {
        // Only the system admin may change quorum rules.
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();
        auth_matrix::AuthMatrix::set_quorum(&env, op, rule)
    }

    /// Retrieve the active quorum rule for an operation.
    ///
    /// Returns the admin-set override if one exists, otherwise the built-in
    /// default for that operation.
    pub fn get_operation_quorum(
        env: Env,
        op: auth_matrix::Operation,
    ) -> auth_matrix::QuorumRule {
        auth_matrix::AuthMatrix::get_quorum(&env, &op)
    }

    /// Record a matrix-based signature for an operation on an escrow.
    ///
    /// Validates the caller's role against the active quorum rule, guards
    /// against duplicates, and returns `true` once quorum is reached.
    ///
    /// **Callers must be a party to the specified escrow.**
    ///
    /// # Errors
    /// - `EscrowNotFound` if escrow does not exist.
    /// - `NotAuthorized` if signer is not a party or not eligible for the op.
    /// - `AlreadySigned` if signer has already recorded a signature for this
    ///   (escrow, operation) pair.
    pub fn matrix_sign(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        op: auth_matrix::Operation,
    ) -> Result<bool, EscrowError> {
        let escrow =
            EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        caller.require_auth();
        auth_matrix::AuthMatrix::record_signature(&env, &escrow, op, &caller)
    }

    /// Return the current signature count for `(escrow_id, op)`.
    pub fn matrix_sig_count(
        env: Env,
        escrow_id: BytesN<32>,
        op: auth_matrix::Operation,
    ) -> u32 {
        auth_matrix::AuthMatrix::signature_count(&env, &escrow_id, &op)
    }

    /// Return `true` if `signer` has already recorded a signature for
    /// `(escrow_id, op)`.
    pub fn matrix_has_signed(
        env: Env,
        escrow_id: BytesN<32>,
        op: auth_matrix::Operation,
        signer: Address,
    ) -> bool {
        auth_matrix::AuthMatrix::has_signed(&env, &escrow_id, &op, &signer)
    }

    /// Return `true` if `signer` is eligible to sign `op` for `escrow_id`.
    pub fn matrix_is_eligible(
        env: Env,
        escrow_id: BytesN<32>,
        op: auth_matrix::Operation,
        signer: Address,
    ) -> Result<bool, EscrowError> {
        let escrow =
            EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        Ok(auth_matrix::AuthMatrix::is_eligible(&env, &escrow, &op, &signer))
    }

    // ── Cross-Contract Reference API (Issue #598) ──────────────────────────────

    /// Register a versioned reference to another contract (system admin only).
    pub fn register_contract_ref(
        env: Env,
        caller: Address,
        contract_id: Address,
        label: soroban_sdk::String,
        min_version: u32,
        max_version: u32,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();
        contract_ref::ContractRegistry::register_ref(&env, contract_id, label, min_version, max_version)
            .map_err(|_| EscrowError::NotAuthorized)
    }

    /// Update an existing contract reference (system admin only).
    pub fn update_contract_ref(
        env: Env,
        caller: Address,
        contract_id: Address,
        label: soroban_sdk::String,
        min_version: u32,
        max_version: u32,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();
        contract_ref::ContractRegistry::update_ref(&env, contract_id, label, min_version, max_version)
            .map_err(|_| EscrowError::NotAuthorized)
    }

    /// Remove a contract reference (system admin only).
    pub fn remove_contract_ref(
        env: Env,
        caller: Address,
        label: soroban_sdk::String,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();
        contract_ref::ContractRegistry::remove_ref(&env, &label)
            .map_err(|_| EscrowError::NotAuthorized)
    }

    /// Retrieve a stored contract reference.
    pub fn get_contract_ref(
        env: Env,
        label: soroban_sdk::String,
    ) -> Result<contract_ref::ContractRef, EscrowError> {
        contract_ref::ContractRegistry::get_ref(&env, &label)
            .map_err(|_| EscrowError::EscrowNotFound)
    }

    /// List all registered contract reference labels.
    pub fn list_contract_refs(env: Env) -> soroban_sdk::Vec<soroban_sdk::String> {
        contract_ref::ContractRegistry::list_refs(&env)
    }

    /// Validate a contract reference: call `contract_version()` on the target
    /// and confirm the reported version is within the stored range.
    pub fn validate_contract_ref(
        env: Env,
        label: soroban_sdk::String,
    ) -> Result<u32, EscrowError> {
        contract_ref::ContractRegistry::validate_ref(&env, &label)
            .map_err(|_| EscrowError::NotAuthorized)
    }

    // ── Time-Lock API (Issue #596) ─────────────────────────────────────────────

    /// Attach a time lock to an escrow (system admin or arbiter only).
    ///
    /// All state-changing operations on this escrow will fail once
    /// `ledger.timestamp() >= deadline`.
    pub fn set_time_lock(
        env: Env,
        caller: Address,
        escrow_id: BytesN<32>,
        deadline: u64,
    ) -> Result<(), EscrowError> {
        let escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        let is_admin = AccessControl::is_system_admin(&env, &caller).is_ok();
        let is_arbiter = AccessControl::is_arbiter(&escrow, &caller).is_ok();
        if !is_admin && !is_arbiter {
            return Err(EscrowError::NotAuthorized);
        }
        caller.require_auth();
        time_lock::TimeLockManager::set_lock(&env, escrow_id, deadline)
            .map_err(|_| EscrowError::InvalidState)
    }

    /// Replace the deadline of an existing time lock (system admin only).
    pub fn update_time_lock(
        env: Env,
        caller: Address,
        escrow_id: BytesN<32>,
        deadline: u64,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();
        time_lock::TimeLockManager::update_lock(&env, &escrow_id, deadline)
            .map_err(|_| EscrowError::InvalidState)
    }

    /// Remove a time lock (system admin only).
    pub fn remove_time_lock(
        env: Env,
        caller: Address,
        escrow_id: BytesN<32>,
    ) -> Result<(), EscrowError> {
        AccessControl::is_system_admin(&env, &caller)?;
        caller.require_auth();
        time_lock::TimeLockManager::remove_lock(&env, &escrow_id)
            .map_err(|_| EscrowError::InvalidState)
    }

    /// Read the time lock for an escrow.
    pub fn get_time_lock(
        env: Env,
        escrow_id: BytesN<32>,
    ) -> Result<time_lock::TimeLock, EscrowError> {
        time_lock::TimeLockManager::get_lock(&env, &escrow_id)
            .map_err(|_| EscrowError::EscrowNotFound)
    }

    /// Return `true` if the time lock for `escrow_id` has expired.
    pub fn is_time_lock_expired(env: Env, escrow_id: BytesN<32>) -> bool {
        time_lock::TimeLockManager::is_expired(&env, &escrow_id)
    }

    /// Propose a mutual deadline extension.
    ///
    /// Either depositor or beneficiary may propose a new (later) deadline.
    /// The other party must call `confirm_time_lock_extension` to apply it.
    pub fn request_time_lock_extension(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
        new_deadline: u64,
    ) -> Result<(), EscrowError> {
        let escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        caller.require_auth();
        time_lock::TimeLockManager::request_extension(
            &env,
            &escrow_id,
            &caller,
            &escrow.depositor,
            &escrow.beneficiary,
            new_deadline,
        )
        .map_err(|_| EscrowError::InvalidState)
    }

    /// Confirm a pending deadline extension (must be called by the other party).
    ///
    /// Returns the new deadline on success.
    pub fn confirm_time_lock_extension(
        env: Env,
        escrow_id: BytesN<32>,
        caller: Address,
    ) -> Result<u64, EscrowError> {
        let escrow = EscrowStorage::get(&env, &escrow_id).ok_or(EscrowError::EscrowNotFound)?;
        caller.require_auth();
        time_lock::TimeLockManager::confirm_extension(
            &env,
            &escrow_id,
            &caller,
            &escrow.depositor,
            &escrow.beneficiary,
        )
        .map_err(|_| EscrowError::InvalidState)
    }
}
