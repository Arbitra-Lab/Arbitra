use crate::Config;
use soroban_sdk::{contractevent, Address, Env, String};

/// Event emitted when the contract is initialized
/// Topics: ["initialized", admin: Address]
#[contractevent(topics = ["initialized"])]
pub struct ContractInitialized {
    #[topic]
    pub admin: Address,
    pub fee_bps: u32,
    pub fee_collector: Address,
    pub paused: bool,
}

/// Event emitted when an agreement is created
/// Topics: ["agreement_created", user: Address, admin: Address]
#[contractevent(topics = ["agreement_created"])]
pub struct AgreementCreated {
    #[topic]
    pub user: Address,
    #[topic]
    pub admin: Address,
    pub agreement_id: String,
    pub monthly_rent: i128,
    pub security_deposit: i128,
    pub start_date: u64,
    pub end_date: u64,
    pub agent: Option<Address>,
}

/// Event emitted when an agreement is signed
/// Topics: ["agreement_signed", user: Address, admin: Address]
#[contractevent(topics = ["agreement_signed"])]
pub struct AgreementSigned {
    #[topic]
    pub user: Address,
    #[topic]
    pub admin: Address,
    pub agreement_id: String,
    pub signed_at: u64,
}

/// Event emitted when an agreement is submitted for signing
/// Topics: ["agreement_submitted", admin: Address, user: Address]
#[contractevent(topics = ["agreement_submitted"])]
pub struct AgreementSubmitted {
    #[topic]
    pub admin: Address,
    #[topic]
    pub user: Address,
    pub agreement_id: String,
}

/// Event emitted when an agreement is cancelled
/// Topics: ["agreement_cancelled", admin: Address, user: Address]
#[contractevent(topics = ["agreement_cancelled"])]
pub struct AgreementCancelled {
    #[topic]
    pub admin: Address,
    #[topic]
    pub user: Address,
    pub agreement_id: String,
}

/// Event emitted when an agreement is approved by a witness (PendingApproval → Active)
/// Topics: ["agreement_approved", approver: Address]
#[contractevent(topics = ["agreement_approved"])]
pub struct AgreementApproved {
    #[topic]
    pub approver: Address,
    pub agreement_id: String,
}

/// Event emitted when the contract configuration is updated
/// Topics: ["config_updated", admin: Address]
#[contractevent(topics = ["config_updated"])]
pub struct ConfigUpdated {
    #[topic]
    pub admin: Address,
    pub old_fee_bps: u32,
    pub new_fee_bps: u32,
    pub old_fee_collector: Address,
    pub new_fee_collector: Address,
    pub old_paused: bool,
    pub new_paused: bool,
}

#[contractevent(topics = ["paused"])]
pub struct Paused {
    #[topic]
    pub paused_by: Address,
    pub reason: String,
}

#[contractevent(topics = ["unpaused"])]
pub struct Unpaused {
    #[topic]
    pub unpaused_by: Address,
}

/// Helper function to emit contract initialized event
pub(crate) fn contract_initialized(env: &Env, admin: Address, config: Config) {
    ContractInitialized {
        admin,
        fee_bps: config.fee_bps,
        fee_collector: config.fee_collector,
        paused: config.paused,
    }
    .publish(env);
}

/// Helper function to emit agreement created event
#[allow(clippy::too_many_arguments)]
pub(crate) fn agreement_created(
    env: &Env,
    agreement_id: String,
    user: Address,
    admin: Address,
    monthly_rent: i128,
    security_deposit: i128,
    start_date: u64,
    end_date: u64,
    agent: Option<Address>,
) {
    AgreementCreated {
        user,
        admin,
        agreement_id,
        monthly_rent,
        security_deposit,
        start_date,
        end_date,
        agent,
    }
    .publish(env);
}

/// Helper function to emit agreement signed event
pub(crate) fn agreement_signed(
    env: &Env,
    agreement_id: String,
    user: Address,
    admin: Address,
    signed_at: u64,
) {
    AgreementSigned {
        user,
        admin,
        agreement_id,
        signed_at,
    }
    .publish(env);
}

/// Helper function to emit agreement submitted event
pub(crate) fn agreement_submitted(env: &Env, agreement_id: String, admin: Address, user: Address) {
    AgreementSubmitted {
        admin,
        user,
        agreement_id,
    }
    .publish(env);
}

/// Helper function to emit agreement cancelled event
pub(crate) fn agreement_cancelled(env: &Env, agreement_id: String, admin: Address, user: Address) {
    AgreementCancelled {
        admin,
        user,
        agreement_id,
    }
    .publish(env);
}

/// Helper function to emit agreement approved (witness) event
pub(crate) fn agreement_approved(env: &Env, agreement_id: String, approver: Address) {
    AgreementApproved {
        approver,
        agreement_id,
    }
    .publish(env);
}

/// Helper function to emit config updated event
pub(crate) fn config_updated(env: &Env, admin: Address, old_config: Config, new_config: Config) {
    ConfigUpdated {
        admin,
        old_fee_bps: old_config.fee_bps,
        new_fee_bps: new_config.fee_bps,
        old_fee_collector: old_config.fee_collector,
        new_fee_collector: new_config.fee_collector,
        old_paused: old_config.paused,
        new_paused: new_config.paused,
    }
    .publish(env);
}

pub(crate) fn paused(env: &Env, reason: String, paused_by: Address) {
    Paused { paused_by, reason }.publish(env);
}

pub(crate) fn unpaused(env: &Env, unpaused_by: Address) {
    Unpaused { unpaused_by }.publish(env);
}

/// Events for multi-token support

#[contractevent]
pub struct TokenAdded {
    pub token: Address,
    pub symbol: String,
}

#[contractevent]
pub struct TokenRemoved {
    pub token: Address,
}

#[contractevent]
pub struct ExchangeRateUpdated {
    pub from_token: Address,
    pub to_token: Address,
    pub rate: i128,
}

#[contractevent]
pub struct PaymentMadeWithToken {
    pub agreement_id: String,
    pub token: Address,
    pub amount: i128,
}

#[contractevent]
pub struct EscrowReleasedWithToken {
    pub escrow_id: String,
    pub token: Address,
    pub amount: i128,
}

pub(crate) fn token_added(env: &Env, token: Address, symbol: String) {
    TokenAdded { token, symbol }.publish(env);
}

pub(crate) fn token_removed(env: &Env, token: Address) {
    TokenRemoved { token }.publish(env);
}

pub(crate) fn exchange_rate_updated(env: &Env, from_token: Address, to_token: Address, rate: i128) {
    ExchangeRateUpdated {
        from_token,
        to_token,
        rate,
    }
    .publish(env);
}

pub(crate) fn payment_made_with_token(
    env: &Env,
    agreement_id: String,
    token: Address,
    amount: i128,
) {
    PaymentMadeWithToken {
        agreement_id,
        token,
        amount,
    }
    .publish(env);
}

pub(crate) fn escrow_released_with_token(
    env: &Env,
    escrow_id: String,
    token: Address,
    amount: i128,
) {
    EscrowReleasedWithToken {
        escrow_id,
        token,
        amount,
    }
    .publish(env);
}

#[contractevent]
pub struct ErrorOccurred {
    pub error_code: u32,
    pub operation: String,
    pub timestamp: u64,
}

pub(crate) fn error_occurred(env: &Env, error_code: u32, operation: String, timestamp: u64) {
    ErrorOccurred {
        error_code,
        operation,
        timestamp,
    }
    .publish(env);
}

// ─── Rate Limiting Events ─────────────────────────────────────────────────────

#[contractevent(topics = ["rate_limit_exceeded"])]
pub struct RateLimitExceeded {
    #[topic]
    pub user: Address,
    pub function_name: String,
    pub reason: crate::types::RateLimitReason,
    pub timestamp: u64,
}

#[contractevent]
pub struct RateLimitConfigUpdated {
    pub max_calls_per_block: u32,
    pub max_calls_per_user_per_day: u32,
    pub cooldown_blocks: u32,
}

pub(crate) fn rate_limit_exceeded(
    env: &Env,
    user: Address,
    function_name: String,
    reason: crate::types::RateLimitReason,
) {
    RateLimitExceeded {
        user,
        function_name,
        reason,
        timestamp: env.ledger().timestamp(),
    }
    .publish(env);
}

pub(crate) fn rate_limit_config_updated(
    env: &Env,
    max_calls_per_block: u32,
    max_calls_per_user_per_day: u32,
    cooldown_blocks: u32,
) {
    RateLimitConfigUpdated {
        max_calls_per_block,
        max_calls_per_user_per_day,
        cooldown_blocks,
    }
    .publish(env);
}

// ─── Multi-Sig Events ─────────────────────────────────────────────────────────

#[contractevent(topics = ["multisig_initialized"])]
pub struct MultiSigInitialized {
    pub admins: u32,
    pub required_signatures: u32,
}

#[contractevent(topics = ["action_proposed"])]
pub struct ActionProposed {
    #[topic]
    pub proposal_id: String,
    #[topic]
    pub proposer: Address,
    pub action_type: crate::types::ActionType,
}

#[contractevent(topics = ["action_approved"])]
pub struct ActionApproved {
    #[topic]
    pub proposal_id: String,
    #[topic]
    pub approver: Address,
    pub approval_count: u32,
}

#[contractevent(topics = ["action_executed"])]
pub struct ActionExecuted {
    #[topic]
    pub proposal_id: String,
    pub action_type: crate::types::ActionType,
}

#[contractevent(topics = ["action_rejected"])]
pub struct ActionRejected {
    #[topic]
    pub proposal_id: String,
}

#[contractevent(topics = ["admin_added"])]
pub struct AdminAdded {
    #[topic]
    pub admin: Address,
    pub total_admins: u32,
}

#[contractevent(topics = ["admin_removed"])]
pub struct AdminRemoved {
    #[topic]
    pub admin: Address,
    pub total_admins: u32,
}

#[contractevent(topics = ["signatures_updated"])]
pub struct RequiredSignaturesUpdated {
    pub old_required: u32,
    pub new_required: u32,
}

pub(crate) fn multisig_initialized(env: &Env, admins: u32, required_signatures: u32) {
    MultiSigInitialized {
        admins,
        required_signatures,
    }
    .publish(env);
}

pub(crate) fn action_proposed(
    env: &Env,
    proposal_id: String,
    proposer: Address,
    action_type: crate::types::ActionType,
) {
    ActionProposed {
        proposal_id,
        proposer,
        action_type,
    }
    .publish(env);
}

pub(crate) fn action_approved(
    env: &Env,
    proposal_id: String,
    approver: Address,
    approval_count: u32,
) {
    ActionApproved {
        proposal_id,
        approver,
        approval_count,
    }
    .publish(env);
}

pub(crate) fn action_executed(
    env: &Env,
    proposal_id: String,
    action_type: crate::types::ActionType,
) {
    ActionExecuted {
        proposal_id,
        action_type,
    }
    .publish(env);
}

pub(crate) fn action_rejected(env: &Env, proposal_id: String) {
    ActionRejected { proposal_id }.publish(env);
}

pub(crate) fn admin_added(env: &Env, admin: Address, total_admins: u32) {
    AdminAdded {
        admin,
        total_admins,
    }
    .publish(env);
}

pub(crate) fn admin_removed(env: &Env, admin: Address, total_admins: u32) {
    AdminRemoved {
        admin,
        total_admins,
    }
    .publish(env);
}

pub(crate) fn required_signatures_updated(env: &Env, old_required: u32, new_required: u32) {
    RequiredSignaturesUpdated {
        old_required,
        new_required,
    }
    .publish(env);
}

// ─── Timelock Events ──────────────────────────────────────────────────────────

#[contractevent(topics = ["timelock_queued"])]
pub struct TimelockActionQueued {
    #[topic]
    pub action_id: String,
    pub eta: u64,
}

#[contractevent(topics = ["timelock_executed"])]
pub struct TimelockActionExecuted {
    #[topic]
    pub action_id: String,
}

#[contractevent(topics = ["timelock_cancelled"])]
pub struct TimelockActionCancelled {
    #[topic]
    pub action_id: String,
}

pub(crate) fn timelock_action_queued(env: &Env, action_id: String, eta: u64) {
    TimelockActionQueued { action_id, eta }.publish(env);
}

pub(crate) fn timelock_action_executed(env: &Env, action_id: String) {
    TimelockActionExecuted { action_id }.publish(env);
}

pub(crate) fn timelock_action_cancelled(env: &Env, action_id: String) {
    TimelockActionCancelled { action_id }.publish(env);
}

// ─── Versioning Events ────────────────────────────────────────────────────────

#[contractevent(topics = ["version_updated"])]
pub struct VersionUpdated {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
}

pub(crate) fn version_updated(env: &Env, major: u32, minor: u32, patch: u32) {
    VersionUpdated {
        major,
        minor,
        patch,
    }
    .publish(env);
}

// ─── Agreement Extension Events ─────────────────────────────────────────────

#[contractevent(topics = ["extension_proposed"])]
pub struct ExtensionProposed {
    #[topic]
    pub extension_id: String,
    pub agreement_id: String,
    pub new_end_date: u64,
}

#[contractevent(topics = ["extension_accepted"])]
pub struct ExtensionAccepted {
    #[topic]
    pub extension_id: String,
}

#[contractevent(topics = ["extension_rejected"])]
pub struct ExtensionRejected {
    #[topic]
    pub extension_id: String,
}

#[contractevent(topics = ["extension_activated"])]
pub struct ExtensionActivated {
    #[topic]
    pub extension_id: String,
}

#[contractevent(topics = ["extension_cancelled"])]
pub struct ExtensionCancelled {
    #[topic]
    pub extension_id: String,
}

pub(crate) fn extension_proposed(
    env: &Env,
    extension_id: String,
    agreement_id: String,
    new_end_date: u64,
) {
    ExtensionProposed {
        extension_id,
        agreement_id,
        new_end_date,
    }
    .publish(env);
}

pub(crate) fn extension_accepted(env: &Env, extension_id: String) {
    ExtensionAccepted { extension_id }.publish(env);
}

pub(crate) fn extension_rejected(env: &Env, extension_id: String) {
    ExtensionRejected { extension_id }.publish(env);
}

pub(crate) fn extension_activated(env: &Env, extension_id: String) {
    ExtensionActivated { extension_id }.publish(env);
}

pub(crate) fn extension_cancelled(env: &Env, extension_id: String) {
    ExtensionCancelled { extension_id }.publish(env);
}

// ─── Agreement Renewal Events ────────────────────────────────────────────────

#[contractevent(topics = ["renewal_proposed"])]
pub struct RenewalProposed {
    #[topic]
    pub renewal_id: String,
    pub agreement_id: String,
    pub new_end_date: u64,
    pub old_term_hash: String,
    pub new_term_hash: String,
}

#[contractevent(topics = ["renewal_accepted"])]
pub struct RenewalAccepted {
    #[topic]
    pub renewal_id: String,
    #[topic]
    pub accepted_by: Address,
}

#[contractevent(topics = ["renewal_activated"])]
pub struct RenewalActivated {
    #[topic]
    pub renewal_id: String,
    pub agreement_id: String,
    pub new_end_date: u64,
    pub new_monthly_rent: i128,
}

#[contractevent(topics = ["renewal_rejected"])]
pub struct RenewalRejected {
    #[topic]
    pub renewal_id: String,
    #[topic]
    pub rejected_by: Address,
}

#[contractevent(topics = ["renewal_cancelled"])]
pub struct RenewalCancelled {
    #[topic]
    pub renewal_id: String,
}

pub(crate) fn renewal_proposed(
    env: &Env,
    renewal_id: String,
    agreement_id: String,
    new_end_date: u64,
    old_term_hash: String,
    new_term_hash: String,
) {
    RenewalProposed {
        renewal_id,
        agreement_id,
        new_end_date,
        old_term_hash,
        new_term_hash,
    }
    .publish(env);
}

pub(crate) fn renewal_accepted(env: &Env, renewal_id: String, accepted_by: Address) {
    RenewalAccepted {
        renewal_id,
        accepted_by,
    }
    .publish(env);
}

pub(crate) fn renewal_activated(
    env: &Env,
    renewal_id: String,
    agreement_id: String,
    new_end_date: u64,
    new_monthly_rent: i128,
) {
    RenewalActivated {
        renewal_id,
        agreement_id,
        new_end_date,
        new_monthly_rent,
    }
    .publish(env);
}

pub(crate) fn renewal_rejected(env: &Env, renewal_id: String, rejected_by: Address) {
    RenewalRejected {
        renewal_id,
        rejected_by,
    }
    .publish(env);
}

pub(crate) fn renewal_cancelled(env: &Env, renewal_id: String) {
    RenewalCancelled { renewal_id }.publish(env);
}

// ─── Contract Upgrade Events ────────────────────────────────────────────────

#[contractevent(topics = ["upgrade_proposed"])]
pub struct UpgradeProposed {
    #[topic]
    pub proposal_id: String,
    pub eta: u64,
}

#[contractevent(topics = ["upgrade_approved"])]
pub struct UpgradeApproved {
    #[topic]
    pub proposal_id: String,
    pub approvals: u32,
}

#[contractevent(topics = ["upgrade_executed"])]
pub struct UpgradeExecuted {
    #[topic]
    pub proposal_id: String,
}

pub(crate) fn upgrade_proposed(env: &Env, proposal_id: String, eta: u64) {
    UpgradeProposed { proposal_id, eta }.publish(env);
}

pub(crate) fn upgrade_approved(env: &Env, proposal_id: String, approvals: u32) {
    UpgradeApproved {
        proposal_id,
        approvals,
    }
    .publish(env);
}

pub(crate) fn upgrade_executed(env: &Env, proposal_id: String) {
    UpgradeExecuted { proposal_id }.publish(env);
}

// ─── State Migration Events ──────────────────────────────────────────────────

#[contractevent(topics = ["migration_planned"])]
pub struct MigrationPlanned {
    #[topic]
    pub migration_id: u64,
    pub from_version: u32,
    pub to_version: u32,
    pub auto_rollback: bool,
}

#[contractevent(topics = ["migration_snapshot"])]
pub struct MigrationSnapshotCreated {
    #[topic]
    pub migration_id: u64,
    pub entry_count: u32,
    pub schema_version: u32,
}

#[contractevent(topics = ["migration_batch"])]
pub struct MigrationBatchProcessed {
    #[topic]
    pub migration_id: u64,
    pub processed: u32,
    pub skipped: u32,
    pub offset: u32,
}

#[contractevent(topics = ["migration_validated"])]
pub struct MigrationValidated {
    #[topic]
    pub migration_id: u64,
    pub passed: bool,
    pub total_checks: u32,
    pub failed_checks: u32,
}

#[contractevent(topics = ["migration_completed"])]
pub struct MigrationCompleted {
    #[topic]
    pub migration_id: u64,
    pub from_version: u32,
    pub to_version: u32,
    pub records_migrated: u32,
}

#[contractevent(topics = ["migration_failed"])]
pub struct MigrationFailed {
    #[topic]
    pub migration_id: u64,
    pub reason: String,
}

#[contractevent(topics = ["migration_rollback"])]
pub struct MigrationRolledBack {
    #[topic]
    pub migration_id: u64,
    pub restored_version: u32,
    pub entries_restored: u32,
    pub reason: String,
}

#[contractevent(topics = ["schema_version"])]
pub struct SchemaVersionUpdated {
    pub old_version: u32,
    pub new_version: u32,
}

pub(crate) fn migration_planned(
    env: &Env,
    migration_id: u64,
    from_version: u32,
    to_version: u32,
    auto_rollback: bool,
) {
    MigrationPlanned {
        migration_id,
        from_version,
        to_version,
        auto_rollback,
    }
    .publish(env);
}

pub(crate) fn migration_snapshot_created(
    env: &Env,
    migration_id: u64,
    entry_count: u32,
    schema_version: u32,
) {
    MigrationSnapshotCreated {
        migration_id,
        entry_count,
        schema_version,
    }
    .publish(env);
}

pub(crate) fn migration_batch_processed(
    env: &Env,
    migration_id: u64,
    processed: u32,
    skipped: u32,
    offset: u32,
) {
    MigrationBatchProcessed {
        migration_id,
        processed,
        skipped,
        offset,
    }
    .publish(env);
}

pub(crate) fn migration_validated(
    env: &Env,
    migration_id: u64,
    passed: bool,
    total_checks: u32,
    failed_checks: u32,
) {
    MigrationValidated {
        migration_id,
        passed,
        total_checks,
        failed_checks,
    }
    .publish(env);
}

pub(crate) fn migration_completed(
    env: &Env,
    migration_id: u64,
    from_version: u32,
    to_version: u32,
    records_migrated: u32,
) {
    MigrationCompleted {
        migration_id,
        from_version,
        to_version,
        records_migrated,
    }
    .publish(env);
}

pub(crate) fn migration_failed(env: &Env, migration_id: u64, reason: String) {
    MigrationFailed {
        migration_id,
        reason,
    }
    .publish(env);
}

pub(crate) fn migration_rolled_back(
    env: &Env,
    migration_id: u64,
    restored_version: u32,
    entries_restored: u32,
    reason: String,
) {
    MigrationRolledBack {
        migration_id,
        restored_version,
        entries_restored,
        reason,
    }
    .publish(env);
}

pub(crate) fn schema_version_updated(env: &Env, old_version: u32, new_version: u32) {
    SchemaVersionUpdated {
        old_version,
        new_version,
    }
    .publish(env);
}
