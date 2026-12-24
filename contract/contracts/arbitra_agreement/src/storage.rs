use soroban_sdk::{contracttype, String};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Agreement(String),
    AgreementCount,
    State,
    PauseState,
    Initialized,
    SupportedToken(soroban_sdk::Address),
    SupportedTokens,
    ExchangeRate(soroban_sdk::Address, soroban_sdk::Address),
    AgreementToken(String),
    ErrorLog(u32),
    ErrorLogCount,
    RateLimitConfig,
    UserCallCount(soroban_sdk::Address, String), // (user, function_name)
    BlockCallCount(u64, String),                 // (block_number, function_name)
    PaymentRecord(String, u32),
    // Multi-sig keys
    MultiSigConfig,
    AdminProposal(String),
    ProposalCount,
    ActiveProposals,
    // Timelock keys
    TimelockAction(String),
    TimelockActionCount,
    ActiveTimelockActions,
    // Versioning keys
    CurrentVersion,
    VersionHistory,
    AgreementExtension(String),
    ExtensionHistory(String),
    EscrowFrozen(String),
    UpgradeProposal(String),
    UpgradeProposalCount,
    ActiveUpgradeProposals,
    // Renewal keys
    RenewalProposal(String),
    RenewalHistory(String),
    RenewalCount,
    ActiveRenewals,
    // Gas optimisation metrics (keyed by operation name string)
    GasMetrics(String),
    // State migration framework keys
    SchemaVersion,
    MigrationPlan(u64),
    MigrationRecord(u64),
    MigrationCount,
    MigrationHistory,
    ActiveMigration,
    MigrationSnapshot(u64, u32),
    MigrationSnapshotMeta(u64),
    MigrationValidationResult(u64),
    MigrationCheckpoint(u64),
    MigratedEntry(u64, String),
    LegacyAgreementV1(String),
    LegacyAgreementBackup(u64, String),
    AgreementBackup(u64, String),
    ContractStateBackup(u64),
    SchemaRecordStore(String),
    SchemaRecordBackup(u64, String),
}
