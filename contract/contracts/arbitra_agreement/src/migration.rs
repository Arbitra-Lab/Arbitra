//! On-chain state migration framework for contract upgrades.
//!
//! Provides schema versioning, pre-migration snapshotting with SHA-256
//! integrity checksums, resumable batch transformations, validation reports,
//! atomic commit gating, and verified rollback.
//!
//! Lifecycle:
//!   `Planned` -> `Snapshotted` -> `InProgress` -> `Validating` -> `Completed`
//!        \            \               \              \
//!         +------------+---------------+--------------+--> `RolledBack`
//!                                      \              \
//!                                       +--------------+--> `Failed`

use crate::errors::AgreementError;
use crate::events;
use crate::storage::DataKey;
use crate::types::{AgreementStatus, ContractState, RentAgreement};
use soroban_sdk::{contracttype, xdr::ToXdr, Address, Bytes, Env, String, Vec};

const TTL_THRESHOLD: u32 = 500_000;
const TTL_BUMP: u32 = 500_000;
const DEFAULT_SCHEMA_VERSION: u32 = 1;
const MAX_COMMISSION_RATE_V2: u32 = 100;

// ─── Migration Types ──────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MigrationStatus {
    Planned,
    Snapshotted,
    InProgress,
    Validating,
    Completed,
    Failed,
    RolledBack,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MigrationStepKind {
    TransformSchema,
    RefactorKey,
    BackfillDefaults,
    NormalizeData,
    CustomTransform,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ValidationCheckKind {
    SchemaVersion,
    RecordCount,
    Checksum,
    FieldIntegrity,
    NonNegativeAmount,
    ValidDateRange,
    CommissionBounds,
    CustomInvariant,
}

/// Versioned envelope used for generic schema transformations and key refactors.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SchemaRecord {
    pub schema_version: u32,
    pub key: String,
    pub payload: Bytes,
    pub checksum: Bytes,
}

/// Metadata describing a planned contract state migration.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MigrationPlan {
    pub id: u64,
    pub name: String,
    pub from_version: u32,
    pub to_version: u32,
    pub step_kind: MigrationStepKind,
    pub description: String,
    pub proposed_by: Address,
    pub created_at: u64,
    pub status: MigrationStatus,
    pub auto_rollback: bool,
    pub total_records: u32,
    pub notes: String,
}

/// Aggregate metadata for a migration's pre-state backup snapshot.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MigrationSnapshotMeta {
    pub migration_id: u64,
    pub schema_version: u32,
    pub entry_count: u32,
    pub state_checksum: Bytes,
    pub has_contract_state: bool,
    pub created_at: u64,
    pub created_ledger: u64,
}

/// Individual record captured inside a pre-migration snapshot.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SnapshotEntry {
    pub index: u32,
    pub key: String,
    pub target_key: Option<String>,
    pub old_schema_version: u32,
    pub payload: Bytes,
    pub checksum: Bytes,
}

/// Result of a single validation rule executed against migrated state.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ValidationCheckResult {
    pub check: ValidationCheckKind,
    pub passed: bool,
    pub expected: String,
    pub actual: String,
    pub message: String,
}

/// Full post-migration validation report required before committing.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ValidationReport {
    pub migration_id: u64,
    pub passed: bool,
    pub total_checks: u32,
    pub failed_checks: u32,
    pub records_checked: u32,
    pub checksum_verified: bool,
    pub checks: Vec<ValidationCheckResult>,
    pub validated_at: u64,
}

/// Progress tracker for resumable, idempotent batch migrations.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MigrationCheckpoint {
    pub migration_id: u64,
    pub offset: u32,
    pub batch_size: u32,
    pub processed_count: u32,
    pub skipped_count: u32,
    pub failed_count: u32,
    pub last_key: Option<String>,
    pub updated_at: u64,
}

/// Immutable audit record for a migration execution.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MigrationRecord {
    pub migration_id: u64,
    pub from_version: u32,
    pub to_version: u32,
    pub status: MigrationStatus,
    pub executed_by: Address,
    pub started_at: u64,
    pub completed_at: Option<u64>,
    pub rolled_back_at: Option<u64>,
    pub records_migrated: u32,
    pub records_failed: u32,
    pub pre_checksum: Bytes,
    pub post_checksum: Bytes,
    pub error_message: Option<String>,
}

/// Compact summary returned by commit and rollback operations.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MigrationSummary {
    pub migration_id: u64,
    pub status: MigrationStatus,
    pub from_version: u32,
    pub to_version: u32,
    pub records_migrated: u32,
    pub validation_passed: bool,
    pub snapshot_entries: u32,
}

/// Legacy V1 agreement schema prior to multi-token, witness, and metadata upgrades.
///
/// Notable schema changes relative to V2 (`RentAgreement`):
/// - `landlord` renamed/refactored to `admin`
/// - `tenant` renamed/refactored to `user`
/// - `commission_bps` (0..=10_000) normalized to `agent_commission_rate` (0..=100)
/// - `payment_token`, `next_payment_due`, `metadata_uri`, `attributes`, `witness_id` added
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LegacyAgreementV1 {
    pub agreement_id: String,
    pub landlord: Address,
    pub tenant: Address,
    pub agent: Option<Address>,
    pub monthly_rent: i128,
    pub security_deposit: i128,
    pub start_date: u64,
    pub end_date: u64,
    pub commission_bps: u32,
    pub status: AgreementStatus,
    pub total_rent_paid: i128,
    pub payment_count: u32,
    pub signed_at: Option<u64>,
}

/// Default values backfilled when transforming legacy V1 agreements to V2.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TransformDefaults {
    pub default_payment_token: Address,
    pub default_metadata_uri: String,
    pub max_commission_rate: u32,
}

// ─── Reusable Migration Trait ─────────────────────────────────────────────────

/// Trait defining a reversible, validated schema transformation step.
#[allow(dead_code)]
pub trait SchemaMigration<Old, New> {
    type Context;

    fn from_version() -> u32;
    fn to_version() -> u32;
    fn transform(env: &Env, old: &Old, ctx: &Self::Context) -> Result<New, AgreementError>;
    fn validate(env: &Env, old: &Old, new: &New) -> Result<(), AgreementError>;
    fn rollback(env: &Env, new: &New) -> Result<Old, AgreementError>;
}

/// Built-in V1 -> V2 rental agreement schema migration.
pub struct AgreementV1ToV2Migration;

impl SchemaMigration<LegacyAgreementV1, RentAgreement> for AgreementV1ToV2Migration {
    type Context = TransformDefaults;

    fn from_version() -> u32 {
        1
    }

    fn to_version() -> u32 {
        2
    }

    fn transform(
        env: &Env,
        old: &LegacyAgreementV1,
        ctx: &TransformDefaults,
    ) -> Result<RentAgreement, AgreementError> {
        let cap = if ctx.max_commission_rate == 0 {
            MAX_COMMISSION_RATE_V2
        } else {
            ctx.max_commission_rate.min(MAX_COMMISSION_RATE_V2)
        };

        // Normalize V1 basis-point commission (0..=10_000) into V2 percentage scale (0..=100).
        let normalized_commission = if old.commission_bps > cap {
            (old.commission_bps / 100).min(cap)
        } else {
            old.commission_bps
        };

        Ok(RentAgreement {
            agreement_id: old.agreement_id.clone(),
            admin: old.landlord.clone(),
            user: old.tenant.clone(),
            agent: old.agent.clone(),
            monthly_rent: old.monthly_rent,
            security_deposit: old.security_deposit,
            start_date: old.start_date,
            end_date: old.end_date,
            agent_commission_rate: normalized_commission,
            status: old.status.clone(),
            total_rent_paid: old.total_rent_paid,
            payment_count: old.payment_count,
            signed_at: old.signed_at,
            witness_id: None,
            payment_token: ctx.default_payment_token.clone(),
            next_payment_due: old.start_date,
            metadata_uri: ctx.default_metadata_uri.clone(),
            attributes: Vec::new(env),
        })
    }

    fn validate(_env: &Env, old: &LegacyAgreementV1, new: &RentAgreement) -> Result<(), AgreementError> {
        if new.agreement_id != old.agreement_id {
            return Err(AgreementError::MigrationValidationFailed);
        }
        if new.admin != old.landlord || new.user != old.tenant {
            return Err(AgreementError::MigrationValidationFailed);
        }
        if new.monthly_rent <= 0 || new.security_deposit < 0 || new.total_rent_paid < 0 {
            return Err(AgreementError::MigrationValidationFailed);
        }
        if new.start_date >= new.end_date {
            return Err(AgreementError::MigrationValidationFailed);
        }
        if new.agent_commission_rate > MAX_COMMISSION_RATE_V2 {
            return Err(AgreementError::MigrationValidationFailed);
        }
        if new.total_rent_paid != old.total_rent_paid || new.payment_count != old.payment_count {
            return Err(AgreementError::MigrationValidationFailed);
        }
        Ok(())
    }

    fn rollback(_env: &Env, new: &RentAgreement) -> Result<LegacyAgreementV1, AgreementError> {
        Ok(LegacyAgreementV1 {
            agreement_id: new.agreement_id.clone(),
            landlord: new.admin.clone(),
            tenant: new.user.clone(),
            agent: new.agent.clone(),
            monthly_rent: new.monthly_rent,
            security_deposit: new.security_deposit,
            start_date: new.start_date,
            end_date: new.end_date,
            commission_bps: new.agent_commission_rate,
            status: new.status.clone(),
            total_rent_paid: new.total_rent_paid,
            payment_count: new.payment_count,
            signed_at: new.signed_at,
        })
    }
}

/// Helper runner executing a typed `SchemaMigration` with transform + validation.
#[allow(dead_code)]
pub fn run_typed_transform<Old, New, M: SchemaMigration<Old, New>>(
    env: &Env,
    old: &Old,
    ctx: &M::Context,
) -> Result<New, AgreementError> {
    let migrated = M::transform(env, old, ctx)?;
    M::validate(env, old, &migrated)?;
    Ok(migrated)
}

// ─── Internal Storage & Crypto Helpers ────────────────────────────────────────

fn require_migration_admin(env: &Env, caller: &Address) -> Result<(), AgreementError> {
    caller.require_auth();

    let state: ContractState = env
        .storage()
        .instance()
        .get(&DataKey::State)
        .ok_or(AgreementError::InvalidState)?;

    if state.admin == *caller {
        return Ok(());
    }

    if crate::multi_sig::is_admin(env, caller).unwrap_or(false) {
        return Ok(());
    }

    Err(AgreementError::Unauthorized)
}

fn sha256_bytes(env: &Env, data: &Bytes) -> Bytes {
    env.crypto().sha256(data).into()
}

fn set_persistent<T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(
    env: &Env,
    key: &DataKey,
    value: &T,
) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_BUMP);
}

fn save_plan(env: &Env, plan: &MigrationPlan) {
    set_persistent(env, &DataKey::MigrationPlan(plan.id), plan);
}

fn save_record(env: &Env, record: &MigrationRecord) {
    set_persistent(env, &DataKey::MigrationRecord(record.migration_id), record);
}

fn save_snapshot_meta(env: &Env, meta: &MigrationSnapshotMeta) {
    set_persistent(env, &DataKey::MigrationSnapshotMeta(meta.migration_id), meta);
}

fn append_snapshot_entry(
    env: &Env,
    meta: &mut MigrationSnapshotMeta,
    key: String,
    target_key: Option<String>,
    old_schema_version: u32,
    payload: Bytes,
    checksum: Bytes,
) {
    let index = meta.entry_count;
    let entry = SnapshotEntry {
        index,
        key: key.clone(),
        target_key,
        old_schema_version,
        payload,
        checksum: checksum.clone(),
    };
    set_persistent(env, &DataKey::MigrationSnapshot(meta.migration_id, index), &entry);

    // Roll the entry digest into the aggregate state checksum.
    let mut rolling = meta.state_checksum.clone();
    rolling.append(&index.to_xdr(env));
    rolling.append(&key.to_xdr(env));
    rolling.append(&old_schema_version.to_xdr(env));
    rolling.append(&checksum);
    meta.state_checksum = sha256_bytes(env, &rolling);
    meta.entry_count = meta.entry_count.saturating_add(1);
    save_snapshot_meta(env, meta);
}

fn resolve_and_verify_checksum(env: &Env, payload: &Bytes, provided: &Bytes) -> Result<Bytes, AgreementError> {
    let computed = sha256_bytes(env, payload);
    if !provided.is_empty() && *provided != computed {
        return Err(AgreementError::MigrationChecksumMismatch);
    }
    Ok(computed)
}

fn push_check(
    checks: &mut Vec<ValidationCheckResult>,
    failed_count: &mut u32,
    check: ValidationCheckKind,
    passed: bool,
    expected: String,
    actual: String,
    message: String,
) {
    if !passed {
        *failed_count = failed_count.saturating_add(1);
    }
    checks.push_back(ValidationCheckResult {
        check,
        passed,
        expected,
        actual,
        message,
    });
}

fn clear_active_lock_if_matches(env: &Env, migration_id: u64) {
    if let Some(active_id) = env
        .storage()
        .instance()
        .get::<DataKey, u64>(&DataKey::ActiveMigration)
    {
        if active_id == migration_id {
            env.storage().instance().remove(&DataKey::ActiveMigration);
        }
    }
}

fn mark_failed(env: &Env, plan: &mut MigrationPlan, record: &mut MigrationRecord, reason: String) {
    plan.status = MigrationStatus::Failed;
    record.status = MigrationStatus::Failed;
    record.error_message = Some(reason.clone());
    save_plan(env, plan);
    save_record(env, record);
    events::migration_failed(env, plan.id, reason);
}

fn handle_step_failure(
    env: &Env,
    plan: &mut MigrationPlan,
    record: &mut MigrationRecord,
    reason: String,
    err: AgreementError,
) -> AgreementError {
    if plan.auto_rollback {
        let _ = rollback_migration_internal(env, plan.id, reason);
    } else {
        mark_failed(env, plan, record, reason);
    }
    err
}

// ─── Public Migration Lifecycle API ───────────────────────────────────────────

/// Return the currently active storage schema version (defaults to `1`).
pub fn get_schema_version(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::SchemaVersion)
        .unwrap_or(DEFAULT_SCHEMA_VERSION)
}

/// Persist a legacy V1 agreement record so it can be migrated to V2.
pub fn store_legacy_agreement(
    env: &Env,
    caller: Address,
    legacy: LegacyAgreementV1,
) -> Result<(), AgreementError> {
    require_migration_admin(env, &caller)?;
    if legacy.monthly_rent <= 0 || legacy.security_deposit < 0 || legacy.start_date >= legacy.end_date
    {
        return Err(AgreementError::InvalidInput);
    }
    let key = DataKey::LegacyAgreementV1(legacy.agreement_id.clone());
    set_persistent(env, &key, &legacy);
    Ok(())
}

/// Fetch a legacy V1 agreement record if still present in storage.
pub fn get_legacy_agreement(env: &Env, agreement_id: String) -> Option<LegacyAgreementV1> {
    env.storage()
        .persistent()
        .get(&DataKey::LegacyAgreementV1(agreement_id))
}

/// Fetch a generic versioned schema record from storage.
pub fn get_schema_record(env: &Env, key: String) -> Option<SchemaRecord> {
    env.storage()
        .persistent()
        .get(&DataKey::SchemaRecordStore(key))
}

/// Plan a new schema migration and acquire the active migration lock.
pub fn plan_migration(
    env: &Env,
    caller: Address,
    name: String,
    from_version: u32,
    to_version: u32,
    step_kind: MigrationStepKind,
    description: String,
    auto_rollback: bool,
    notes: String,
) -> Result<u64, AgreementError> {
    require_migration_admin(env, &caller)?;

    if env.storage().instance().has(&DataKey::ActiveMigration) {
        return Err(AgreementError::MigrationInProgress);
    }

    let current_version = get_schema_version(env);
    if from_version != current_version || to_version <= from_version {
        return Err(AgreementError::MigrationInvalidVersion);
    }

    if name.is_empty() {
        return Err(AgreementError::InvalidInput);
    }

    let count: u64 = env
        .storage()
        .instance()
        .get(&DataKey::MigrationCount)
        .unwrap_or(0);
    let migration_id = count.saturating_add(1);

    if env
        .storage()
        .persistent()
        .has(&DataKey::MigrationPlan(migration_id))
    {
        return Err(AgreementError::MigrationAlreadyExists);
    }

    let now = env.ledger().timestamp();
    let plan = MigrationPlan {
        id: migration_id,
        name,
        from_version,
        to_version,
        step_kind,
        description,
        proposed_by: caller.clone(),
        created_at: now,
        status: MigrationStatus::Planned,
        auto_rollback,
        total_records: 0,
        notes,
    };

    let record = MigrationRecord {
        migration_id,
        from_version,
        to_version,
        status: MigrationStatus::Planned,
        executed_by: caller,
        started_at: now,
        completed_at: None,
        rolled_back_at: None,
        records_migrated: 0,
        records_failed: 0,
        pre_checksum: Bytes::new(env),
        post_checksum: Bytes::new(env),
        error_message: None,
    };

    save_plan(env, &plan);
    save_record(env, &record);

    env.storage()
        .instance()
        .set(&DataKey::MigrationCount, &migration_id);
    env.storage()
        .instance()
        .set(&DataKey::ActiveMigration, &migration_id);

    let mut history: Vec<u64> = env
        .storage()
        .instance()
        .get(&DataKey::MigrationHistory)
        .unwrap_or_else(|| Vec::new(env));
    history.push_back(migration_id);
    env.storage()
        .instance()
        .set(&DataKey::MigrationHistory, &history);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_BUMP);

    events::migration_planned(env, migration_id, from_version, to_version, auto_rollback);
    Ok(migration_id)
}

/// Capture a pre-migration snapshot of contract state and optional generic records.
///
/// Each entry payload is checksummed with SHA-256 and folded into an aggregate
/// state digest verified prior to rollback.
pub fn snapshot_state(
    env: &Env,
    caller: Address,
    migration_id: u64,
    entries: Vec<SchemaRecord>,
) -> Result<MigrationSnapshotMeta, AgreementError> {
    require_migration_admin(env, &caller)?;

    let mut plan = get_migration_plan(env, migration_id)?;
    let mut record = get_migration_record(env, migration_id)?;

    match plan.status {
        MigrationStatus::Planned | MigrationStatus::Snapshotted => {}
        MigrationStatus::Completed => return Err(AgreementError::MigrationAlreadyCompleted),
        MigrationStatus::RolledBack => return Err(AgreementError::MigrationAlreadyRolledBack),
        _ => return Err(AgreementError::MigrationInvalidState),
    }

    let mut seed = Bytes::new(env);
    seed.append(&migration_id.to_xdr(env));
    seed.append(&plan.from_version.to_xdr(env));

    let has_contract_state = if let Some(state) = env
        .storage()
        .instance()
        .get::<DataKey, ContractState>(&DataKey::State)
    {
        set_persistent(env, &DataKey::ContractStateBackup(migration_id), &state);
        seed.append(&state.to_xdr(env));
        true
    } else {
        false
    };

    let mut meta = env
        .storage()
        .persistent()
        .get::<DataKey, MigrationSnapshotMeta>(&DataKey::MigrationSnapshotMeta(migration_id))
        .unwrap_or_else(|| MigrationSnapshotMeta {
            migration_id,
            schema_version: plan.from_version,
            entry_count: 0,
            state_checksum: sha256_bytes(env, &seed),
            has_contract_state,
            created_at: env.ledger().timestamp(),
            created_ledger: env.ledger().sequence() as u64,
        });

    for i in 0..entries.len() {
        let entry = entries.get(i).ok_or(AgreementError::InvalidInput)?;
        let checksum = resolve_and_verify_checksum(env, &entry.payload, &entry.checksum)?;

        let backup_record = SchemaRecord {
            schema_version: entry.schema_version,
            key: entry.key.clone(),
            payload: entry.payload.clone(),
            checksum: checksum.clone(),
        };
        set_persistent(
            env,
            &DataKey::SchemaRecordBackup(migration_id, entry.key.clone()),
            &backup_record,
        );

        append_snapshot_entry(
            env,
            &mut meta,
            entry.key,
            None,
            entry.schema_version,
            entry.payload,
            checksum,
        );
    }

    meta.has_contract_state = meta.has_contract_state || has_contract_state;
    save_snapshot_meta(env, &meta);

    plan.status = MigrationStatus::Snapshotted;
    record.status = MigrationStatus::Snapshotted;
    record.pre_checksum = meta.state_checksum.clone();
    save_plan(env, &plan);
    save_record(env, &record);

    events::migration_snapshot_created(env, migration_id, meta.entry_count, meta.schema_version);
    Ok(meta)
}

/// Migrate a batch of legacy V1 agreements to the V2 `RentAgreement` schema.
///
/// Resumable via `MigrationCheckpoint` and idempotent via `MigratedEntry` markers.
/// Captures a verified rollback snapshot for every record prior to mutation.
pub fn migrate_agreements_batch(
    env: &Env,
    caller: Address,
    migration_id: u64,
    agreement_ids: Vec<String>,
    defaults: TransformDefaults,
    batch_size: u32,
) -> Result<MigrationCheckpoint, AgreementError> {
    require_migration_admin(env, &caller)?;

    if agreement_ids.is_empty() || batch_size == 0 {
        return Err(AgreementError::MigrationBatchEmpty);
    }

    let mut plan = get_migration_plan(env, migration_id)?;
    let mut record = get_migration_record(env, migration_id)?;

    match plan.status {
        MigrationStatus::Snapshotted | MigrationStatus::InProgress => {}
        MigrationStatus::Planned => return Err(AgreementError::MigrationSnapshotMissing),
        MigrationStatus::Completed => return Err(AgreementError::MigrationAlreadyCompleted),
        MigrationStatus::RolledBack => return Err(AgreementError::MigrationAlreadyRolledBack),
        _ => return Err(AgreementError::MigrationInvalidState),
    }

    let mut meta: MigrationSnapshotMeta = env
        .storage()
        .persistent()
        .get(&DataKey::MigrationSnapshotMeta(migration_id))
        .ok_or(AgreementError::MigrationSnapshotMissing)?;

    let now = env.ledger().timestamp();
    let mut checkpoint = env
        .storage()
        .persistent()
        .get::<DataKey, MigrationCheckpoint>(&DataKey::MigrationCheckpoint(migration_id))
        .unwrap_or(MigrationCheckpoint {
            migration_id,
            offset: 0,
            batch_size,
            processed_count: 0,
            skipped_count: 0,
            failed_count: 0,
            last_key: None,
            updated_at: now,
        });

    let start = checkpoint.offset;
    let total = agreement_ids.len();
    let end = start.saturating_add(batch_size).min(total);

    plan.status = MigrationStatus::InProgress;
    plan.total_records = total;
    record.status = MigrationStatus::InProgress;

    let mut batch_processed: u32 = 0;
    let mut batch_skipped: u32 = 0;

    for i in start..end {
        let agreement_id = agreement_ids.get(i).ok_or(AgreementError::InvalidInput)?;
        let marker_key = DataKey::MigratedEntry(migration_id, agreement_id.clone());

        if env.storage().persistent().has(&marker_key) {
            checkpoint.skipped_count = checkpoint.skipped_count.saturating_add(1);
            batch_skipped = batch_skipped.saturating_add(1);
            checkpoint.last_key = Some(agreement_id);
            continue;
        }

        let legacy: LegacyAgreementV1 = match env
            .storage()
            .persistent()
            .get(&DataKey::LegacyAgreementV1(agreement_id.clone()))
        {
            Some(v1) => v1,
            None => {
                checkpoint.failed_count = checkpoint.failed_count.saturating_add(1);
                record.records_failed = record.records_failed.saturating_add(1);
                checkpoint.updated_at = now;
                set_persistent(env, &DataKey::MigrationCheckpoint(migration_id), &checkpoint);
                let err = handle_step_failure(
                    env,
                    &mut plan,
                    &mut record,
                    String::from_str(env, "Legacy V1 agreement record missing"),
                    AgreementError::AgreementNotFound,
                );
                return Err(err);
            }
        };

        // Snapshot legacy record and any pre-existing V2 record before overwriting.
        let payload = legacy.clone().to_xdr(env);
        let checksum = sha256_bytes(env, &payload);
        set_persistent(
            env,
            &DataKey::LegacyAgreementBackup(migration_id, agreement_id.clone()),
            &legacy,
        );
        if let Some(existing_v2) = env
            .storage()
            .persistent()
            .get::<DataKey, RentAgreement>(&DataKey::Agreement(agreement_id.clone()))
        {
            set_persistent(
                env,
                &DataKey::AgreementBackup(migration_id, agreement_id.clone()),
                &existing_v2,
            );
        }
        append_snapshot_entry(
            env,
            &mut meta,
            agreement_id.clone(),
            None,
            plan.from_version,
            payload,
            checksum,
        );

        let migrated = match AgreementV1ToV2Migration::transform(env, &legacy, &defaults)
            .and_then(|v2| {
                AgreementV1ToV2Migration::validate(env, &legacy, &v2)?;
                Ok(v2)
            }) {
            Ok(v2) => v2,
            Err(e) => {
                checkpoint.failed_count = checkpoint.failed_count.saturating_add(1);
                record.records_failed = record.records_failed.saturating_add(1);
                checkpoint.updated_at = now;
                set_persistent(env, &DataKey::MigrationCheckpoint(migration_id), &checkpoint);
                let err = handle_step_failure(
                    env,
                    &mut plan,
                    &mut record,
                    String::from_str(env, "V1 to V2 transform or validation failed"),
                    e,
                );
                return Err(err);
            }
        };

        set_persistent(env, &DataKey::Agreement(agreement_id.clone()), &migrated);
        set_persistent(env, &marker_key, &true);

        checkpoint.processed_count = checkpoint.processed_count.saturating_add(1);
        record.records_migrated = record.records_migrated.saturating_add(1);
        batch_processed = batch_processed.saturating_add(1);
        checkpoint.last_key = Some(agreement_id);
    }

    checkpoint.offset = end;
    checkpoint.batch_size = batch_size;
    checkpoint.updated_at = now;

    record.pre_checksum = meta.state_checksum.clone();
    set_persistent(env, &DataKey::MigrationCheckpoint(migration_id), &checkpoint);
    save_plan(env, &plan);
    save_record(env, &record);

    events::migration_batch_processed(env, migration_id, batch_processed, batch_skipped, end);
    Ok(checkpoint)
}

/// Transform and/or refactor generic versioned schema records.
///
/// Supports renaming storage keys (`old_record.key != new_record.key`), changing
/// payload schemas, checksum verification, idempotency, and rollback snapshotting.
pub fn transform_records_batch(
    env: &Env,
    caller: Address,
    migration_id: u64,
    old_records: Vec<SchemaRecord>,
    new_records: Vec<SchemaRecord>,
) -> Result<MigrationCheckpoint, AgreementError> {
    require_migration_admin(env, &caller)?;

    if old_records.is_empty() {
        return Err(AgreementError::MigrationBatchEmpty);
    }
    if old_records.len() != new_records.len() {
        return Err(AgreementError::MigrationSchemaMismatch);
    }

    let mut plan = get_migration_plan(env, migration_id)?;
    let mut record = get_migration_record(env, migration_id)?;

    match plan.status {
        MigrationStatus::Snapshotted | MigrationStatus::InProgress => {}
        MigrationStatus::Planned => return Err(AgreementError::MigrationSnapshotMissing),
        MigrationStatus::Completed => return Err(AgreementError::MigrationAlreadyCompleted),
        MigrationStatus::RolledBack => return Err(AgreementError::MigrationAlreadyRolledBack),
        _ => return Err(AgreementError::MigrationInvalidState),
    }

    let mut meta: MigrationSnapshotMeta = env
        .storage()
        .persistent()
        .get(&DataKey::MigrationSnapshotMeta(migration_id))
        .ok_or(AgreementError::MigrationSnapshotMissing)?;

    let now = env.ledger().timestamp();
    let mut checkpoint = env
        .storage()
        .persistent()
        .get::<DataKey, MigrationCheckpoint>(&DataKey::MigrationCheckpoint(migration_id))
        .unwrap_or(MigrationCheckpoint {
            migration_id,
            offset: 0,
            batch_size: old_records.len(),
            processed_count: 0,
            skipped_count: 0,
            failed_count: 0,
            last_key: None,
            updated_at: now,
        });

    plan.status = MigrationStatus::InProgress;
    plan.total_records = plan.total_records.saturating_add(old_records.len());
    record.status = MigrationStatus::InProgress;

    let mut batch_processed: u32 = 0;
    let mut batch_skipped: u32 = 0;

    for i in 0..old_records.len() {
        let old_rec = old_records.get(i).ok_or(AgreementError::InvalidInput)?;
        let new_rec = new_records.get(i).ok_or(AgreementError::InvalidInput)?;
        let marker_key = DataKey::MigratedEntry(migration_id, old_rec.key.clone());

        if env.storage().persistent().has(&marker_key) {
            checkpoint.skipped_count = checkpoint.skipped_count.saturating_add(1);
            batch_skipped = batch_skipped.saturating_add(1);
            checkpoint.last_key = Some(new_rec.key);
            continue;
        }

        if old_rec.schema_version != plan.from_version || new_rec.schema_version != plan.to_version
        {
            checkpoint.failed_count = checkpoint.failed_count.saturating_add(1);
            record.records_failed = record.records_failed.saturating_add(1);
            let err = handle_step_failure(
                env,
                &mut plan,
                &mut record,
                String::from_str(env, "Schema version mismatch in record batch"),
                AgreementError::MigrationSchemaMismatch,
            );
            return Err(err);
        }

        let old_checksum = match resolve_and_verify_checksum(env, &old_rec.payload, &old_rec.checksum)
        {
            Ok(c) => c,
            Err(e) => {
                checkpoint.failed_count = checkpoint.failed_count.saturating_add(1);
                record.records_failed = record.records_failed.saturating_add(1);
                let err = handle_step_failure(
                    env,
                    &mut plan,
                    &mut record,
                    String::from_str(env, "Source record checksum mismatch"),
                    e,
                );
                return Err(err);
            }
        };

        let new_checksum = match resolve_and_verify_checksum(env, &new_rec.payload, &new_rec.checksum)
        {
            Ok(c) => c,
            Err(e) => {
                checkpoint.failed_count = checkpoint.failed_count.saturating_add(1);
                record.records_failed = record.records_failed.saturating_add(1);
                let err = handle_step_failure(
                    env,
                    &mut plan,
                    &mut record,
                    String::from_str(env, "Target record checksum mismatch"),
                    e,
                );
                return Err(err);
            }
        };

        let old_backup = SchemaRecord {
            schema_version: old_rec.schema_version,
            key: old_rec.key.clone(),
            payload: old_rec.payload.clone(),
            checksum: old_checksum.clone(),
        };
        set_persistent(
            env,
            &DataKey::SchemaRecordBackup(migration_id, old_rec.key.clone()),
            &old_backup,
        );

        let target_key_opt = if old_rec.key != new_rec.key {
            Some(new_rec.key.clone())
        } else {
            None
        };

        append_snapshot_entry(
            env,
            &mut meta,
            old_rec.key.clone(),
            target_key_opt,
            old_rec.schema_version,
            old_rec.payload,
            old_checksum,
        );

        let stored_new = SchemaRecord {
            schema_version: new_rec.schema_version,
            key: new_rec.key.clone(),
            payload: new_rec.payload,
            checksum: new_checksum,
        };

        // Remove old key when refactored to a new key (backup is safely preserved).
        if old_rec.key != stored_new.key {
            env.storage()
                .persistent()
                .remove(&DataKey::SchemaRecordStore(old_rec.key));
        }

        set_persistent(
            env,
            &DataKey::SchemaRecordStore(stored_new.key.clone()),
            &stored_new,
        );
        set_persistent(env, &marker_key, &true);

        checkpoint.processed_count = checkpoint.processed_count.saturating_add(1);
        record.records_migrated = record.records_migrated.saturating_add(1);
        batch_processed = batch_processed.saturating_add(1);
        checkpoint.last_key = Some(stored_new.key);
    }

    checkpoint.offset = checkpoint.offset.saturating_add(old_records.len());
    checkpoint.updated_at = now;
    record.pre_checksum = meta.state_checksum.clone();

    set_persistent(env, &DataKey::MigrationCheckpoint(migration_id), &checkpoint);
    save_plan(env, &plan);
    save_record(env, &record);

    events::migration_batch_processed(
        env,
        migration_id,
        batch_processed,
        batch_skipped,
        checkpoint.offset,
    );
    Ok(checkpoint)
}

/// Validate migrated records, snapshot checksums, and schema invariants.
///
/// If `plan.auto_rollback` is enabled and any validation check fails, the
/// migration is automatically rolled back to the verified pre-migration snapshot.
pub fn validate_migration(
    env: &Env,
    caller: Address,
    migration_id: u64,
    agreement_ids: Vec<String>,
    expected_count: u32,
    expected_post_checksum: Option<Bytes>,
) -> Result<ValidationReport, AgreementError> {
    require_migration_admin(env, &caller)?;

    let mut plan = get_migration_plan(env, migration_id)?;
    let mut record = get_migration_record(env, migration_id)?;

    match plan.status {
        MigrationStatus::Snapshotted
        | MigrationStatus::InProgress
        | MigrationStatus::Validating => {}
        MigrationStatus::Planned => return Err(AgreementError::MigrationSnapshotMissing),
        MigrationStatus::Completed => return Err(AgreementError::MigrationAlreadyCompleted),
        MigrationStatus::RolledBack => return Err(AgreementError::MigrationAlreadyRolledBack),
        MigrationStatus::Failed => return Err(AgreementError::MigrationInvalidState),
    }

    let meta: MigrationSnapshotMeta = env
        .storage()
        .persistent()
        .get(&DataKey::MigrationSnapshotMeta(migration_id))
        .ok_or(AgreementError::MigrationSnapshotMissing)?;

    let mut checks = Vec::new(env);
    let mut failed_checks: u32 = 0;

    // 1. Schema version transition check
    let current_schema = get_schema_version(env);
    let version_ok = current_schema == plan.from_version && plan.to_version > plan.from_version;
    push_check(
        &mut checks,
        &mut failed_checks,
        ValidationCheckKind::SchemaVersion,
        version_ok,
        String::from_str(env, "to_version > from_version"),
        if version_ok {
            String::from_str(env, "valid")
        } else {
            String::from_str(env, "invalid")
        },
        if version_ok {
            String::from_str(env, "Schema version transition is valid.")
        } else {
            String::from_str(env, "Current schema version does not match migration plan.")
        },
    );

    // 2. Migrated record count check
    let count_ok = record.records_migrated == expected_count;
    push_check(
        &mut checks,
        &mut failed_checks,
        ValidationCheckKind::RecordCount,
        count_ok,
        String::from_str(env, "expected_count"),
        if count_ok {
            String::from_str(env, "matched")
        } else {
            String::from_str(env, "mismatched")
        },
        if count_ok {
            String::from_str(env, "Migrated record count matches expected count.")
        } else {
            String::from_str(env, "Migrated record count does not match expected count.")
        },
    );

    // 3. Snapshot integrity checksum check
    let mut snapshot_ok = true;
    for i in 0..meta.entry_count {
        if let Some(entry) = env
            .storage()
            .persistent()
            .get::<DataKey, SnapshotEntry>(&DataKey::MigrationSnapshot(migration_id, i))
        {
            if sha256_bytes(env, &entry.payload) != entry.checksum {
                snapshot_ok = false;
                break;
            }
        } else {
            snapshot_ok = false;
            break;
        }
    }

    // 4. Per-record domain invariant validation and post-migration checksum
    let mut post_buf = Bytes::new(env);
    post_buf.append(&plan.to_version.to_xdr(env));
    let mut records_checked: u32 = 0;

    for i in 0..agreement_ids.len() {
        let agreement_id = agreement_ids.get(i).ok_or(AgreementError::InvalidInput)?;
        records_checked = records_checked.saturating_add(1);

        let agreement_opt: Option<RentAgreement> = env
            .storage()
            .persistent()
            .get(&DataKey::Agreement(agreement_id));

        let agreement = match agreement_opt {
            Some(a) => a,
            None => {
                push_check(
                    &mut checks,
                    &mut failed_checks,
                    ValidationCheckKind::FieldIntegrity,
                    false,
                    String::from_str(env, "present"),
                    String::from_str(env, "missing"),
                    String::from_str(env, "Migrated agreement record is missing."),
                );
                continue;
            }
        };

        let amounts_ok = agreement.monthly_rent > 0
            && agreement.security_deposit >= 0
            && agreement.total_rent_paid >= 0;
        if !amounts_ok {
            push_check(
                &mut checks,
                &mut failed_checks,
                ValidationCheckKind::NonNegativeAmount,
                false,
                String::from_str(env, "rent>0, deposit>=0, paid>=0"),
                String::from_str(env, "invalid_amount"),
                String::from_str(env, "Migrated agreement contains invalid amounts."),
            );
        }

        let dates_ok = agreement.start_date < agreement.end_date;
        if !dates_ok {
            push_check(
                &mut checks,
                &mut failed_checks,
                ValidationCheckKind::ValidDateRange,
                false,
                String::from_str(env, "start_date < end_date"),
                String::from_str(env, "invalid_dates"),
                String::from_str(env, "Migrated agreement has invalid lease date range."),
            );
        }

        let commission_ok = agreement.agent_commission_rate <= MAX_COMMISSION_RATE_V2;
        if !commission_ok {
            push_check(
                &mut checks,
                &mut failed_checks,
                ValidationCheckKind::CommissionBounds,
                false,
                String::from_str(env, "commission_rate <= 100"),
                String::from_str(env, "out_of_bounds"),
                String::from_str(env, "Migrated agreement commission exceeds V2 bound."),
            );
        }

        post_buf.append(&agreement.to_xdr(env));
    }

    let post_checksum = sha256_bytes(env, &post_buf);
    let post_checksum_ok = match expected_post_checksum {
        Some(expected) => expected == post_checksum,
        None => true,
    };

    let checksum_verified = snapshot_ok && post_checksum_ok;
    push_check(
        &mut checks,
        &mut failed_checks,
        ValidationCheckKind::Checksum,
        checksum_verified,
        String::from_str(env, "valid_sha256"),
        if checksum_verified {
            String::from_str(env, "verified")
        } else {
            String::from_str(env, "mismatch")
        },
        if checksum_verified {
            String::from_str(env, "Snapshot and post-migration checksums verified.")
        } else {
            String::from_str(env, "Checksum verification failed.")
        },
    );

    if records_checked > 0 && failed_checks == 0 {
        push_check(
            &mut checks,
            &mut failed_checks,
            ValidationCheckKind::FieldIntegrity,
            true,
            String::from_str(env, "all_valid"),
            String::from_str(env, "all_valid"),
            String::from_str(env, "All migrated agreement invariants passed."),
        );
    }

    let total_checks = checks.len();
    let passed = failed_checks == 0;

    let report = ValidationReport {
        migration_id,
        passed,
        total_checks,
        failed_checks,
        records_checked,
        checksum_verified,
        checks,
        validated_at: env.ledger().timestamp(),
    };

    set_persistent(
        env,
        &DataKey::MigrationValidationResult(migration_id),
        &report,
    );
    record.post_checksum = post_checksum;

    if passed {
        plan.status = MigrationStatus::Validating;
        record.status = MigrationStatus::Validating;
        save_plan(env, &plan);
        save_record(env, &record);
    } else if plan.auto_rollback {
        let _ = rollback_migration_internal(
            env,
            migration_id,
            String::from_str(env, "Auto-rollback triggered by validation failure"),
        );
    } else {
        mark_failed(
            env,
            &mut plan,
            &mut record,
            String::from_str(env, "Post-migration validation failed"),
        );
    }

    events::migration_validated(env, migration_id, passed, total_checks, failed_checks);
    Ok(report)
}

/// Finalize a validated migration, advancing `SchemaVersion` and removing
/// obsolete legacy V1 records whose migration markers are set.
pub fn commit_migration(
    env: &Env,
    caller: Address,
    migration_id: u64,
    legacy_ids_to_prune: Vec<String>,
) -> Result<MigrationSummary, AgreementError> {
    require_migration_admin(env, &caller)?;

    let mut plan = get_migration_plan(env, migration_id)?;
    let mut record = get_migration_record(env, migration_id)?;

    match plan.status {
        MigrationStatus::Validating => {}
        MigrationStatus::Completed => return Err(AgreementError::MigrationAlreadyCompleted),
        MigrationStatus::RolledBack => return Err(AgreementError::MigrationAlreadyRolledBack),
        _ => return Err(AgreementError::MigrationInvalidState),
    }

    let report = get_validation_report(env, migration_id)?;
    if !report.passed {
        return Err(AgreementError::MigrationValidationFailed);
    }

    let snapshot_entries = env
        .storage()
        .persistent()
        .get::<DataKey, MigrationSnapshotMeta>(&DataKey::MigrationSnapshotMeta(migration_id))
        .map(|m| m.entry_count)
        .unwrap_or(0);

    // Prune legacy V1 records only when verified as migrated (backups remain for rollback).
    for i in 0..legacy_ids_to_prune.len() {
        let id = legacy_ids_to_prune.get(i).ok_or(AgreementError::InvalidInput)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::MigratedEntry(migration_id, id.clone()))
        {
            env.storage()
                .persistent()
                .remove(&DataKey::LegacyAgreementV1(id));
        }
    }

    let old_version = get_schema_version(env);
    env.storage()
        .instance()
        .set(&DataKey::SchemaVersion, &plan.to_version);
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_BUMP);

    plan.status = MigrationStatus::Completed;
    record.status = MigrationStatus::Completed;
    record.completed_at = Some(env.ledger().timestamp());
    save_plan(env, &plan);
    save_record(env, &record);

    clear_active_lock_if_matches(env, migration_id);

    events::schema_version_updated(env, old_version, plan.to_version);
    events::migration_completed(
        env,
        migration_id,
        plan.from_version,
        plan.to_version,
        record.records_migrated,
    );

    Ok(MigrationSummary {
        migration_id,
        status: MigrationStatus::Completed,
        from_version: plan.from_version,
        to_version: plan.to_version,
        records_migrated: record.records_migrated,
        validation_passed: true,
        snapshot_entries,
    })
}

/// Roll back a migration to its verified pre-migration snapshot state.
///
/// Allowed for `Planned`, `Snapshotted`, `InProgress`, `Validating`, `Failed`,
/// and emergency post-commit rollback of `Completed` migrations (as long as the
/// snapshot exists and passes SHA-256 verification).
pub fn rollback_migration(
    env: &Env,
    caller: Address,
    migration_id: u64,
    reason: String,
) -> Result<MigrationSummary, AgreementError> {
    require_migration_admin(env, &caller)?;
    rollback_migration_internal(env, migration_id, reason)
}

fn rollback_migration_internal(
    env: &Env,
    migration_id: u64,
    reason: String,
) -> Result<MigrationSummary, AgreementError> {
    let mut plan = get_migration_plan(env, migration_id)?;
    let mut record = get_migration_record(env, migration_id)?;

    if plan.status == MigrationStatus::RolledBack {
        return Err(AgreementError::MigrationAlreadyRolledBack);
    }

    let old_schema_version = get_schema_version(env);
    let mut entries_restored: u32 = 0;

    if let Some(meta) = env
        .storage()
        .persistent()
        .get::<DataKey, MigrationSnapshotMeta>(&DataKey::MigrationSnapshotMeta(migration_id))
    {
        // Verify and restore every snapshotted entry in reverse order.
        let mut idx = meta.entry_count;
        while idx > 0 {
            idx -= 1;
            let entry: SnapshotEntry = env
                .storage()
                .persistent()
                .get(&DataKey::MigrationSnapshot(migration_id, idx))
                .ok_or(AgreementError::MigrationSnapshotMissing)?;

            if sha256_bytes(env, &entry.payload) != entry.checksum {
                return Err(AgreementError::MigrationChecksumMismatch);
            }

            // Restore legacy V1 agreement and revert V2 agreement slot.
            let legacy_backup_key = DataKey::LegacyAgreementBackup(migration_id, entry.key.clone());
            if let Some(legacy_v1) = env
                .storage()
                .persistent()
                .get::<DataKey, LegacyAgreementV1>(&legacy_backup_key)
            {
                set_persistent(
                    env,
                    &DataKey::LegacyAgreementV1(entry.key.clone()),
                    &legacy_v1,
                );
                let v2_backup_key = DataKey::AgreementBackup(migration_id, entry.key.clone());
                if let Some(prev_v2) = env
                    .storage()
                    .persistent()
                    .get::<DataKey, RentAgreement>(&v2_backup_key)
                {
                    set_persistent(env, &DataKey::Agreement(entry.key.clone()), &prev_v2);
                } else {
                    env.storage()
                        .persistent()
                        .remove(&DataKey::Agreement(entry.key.clone()));
                }
                entries_restored = entries_restored.saturating_add(1);
            } else if let Some(prev_v2) = env
                .storage()
                .persistent()
                .get::<DataKey, RentAgreement>(&DataKey::AgreementBackup(
                    migration_id,
                    entry.key.clone(),
                ))
            {
                set_persistent(env, &DataKey::Agreement(entry.key.clone()), &prev_v2);
                entries_restored = entries_restored.saturating_add(1);
            }

            // Restore generic schema record and undo key refactors.
            let rec_backup_key = DataKey::SchemaRecordBackup(migration_id, entry.key.clone());
            if let Some(prev_record) = env
                .storage()
                .persistent()
                .get::<DataKey, SchemaRecord>(&rec_backup_key)
            {
                if let Some(ref target_key) = entry.target_key {
                    if *target_key != entry.key {
                        env.storage()
                            .persistent()
                            .remove(&DataKey::SchemaRecordStore(target_key.clone()));
                    }
                }
                set_persistent(
                    env,
                    &DataKey::SchemaRecordStore(entry.key.clone()),
                    &prev_record,
                );
                entries_restored = entries_restored.saturating_add(1);
            }

            env.storage()
                .persistent()
                .remove(&DataKey::MigratedEntry(migration_id, entry.key));
        }
    } else if plan.status != MigrationStatus::Planned {
        return Err(AgreementError::MigrationSnapshotMissing);
    }

    // Restore ContractState backup if one was captured.
    if let Some(prev_state) = env
        .storage()
        .persistent()
        .get::<DataKey, ContractState>(&DataKey::ContractStateBackup(migration_id))
    {
        env.storage().instance().set(&DataKey::State, &prev_state);
    }

    env.storage()
        .instance()
        .set(&DataKey::SchemaVersion, &plan.from_version);
    env.storage()
        .persistent()
        .remove(&DataKey::MigrationCheckpoint(migration_id));
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_BUMP);

    plan.status = MigrationStatus::RolledBack;
    record.status = MigrationStatus::RolledBack;
    record.rolled_back_at = Some(env.ledger().timestamp());
    record.error_message = Some(reason.clone());
    save_plan(env, &plan);
    save_record(env, &record);

    clear_active_lock_if_matches(env, migration_id);

    events::schema_version_updated(env, old_schema_version, plan.from_version);
    events::migration_rolled_back(
        env,
        migration_id,
        plan.from_version,
        entries_restored,
        reason,
    );

    Ok(MigrationSummary {
        migration_id,
        status: MigrationStatus::RolledBack,
        from_version: plan.from_version,
        to_version: plan.to_version,
        records_migrated: record.records_migrated,
        validation_passed: false,
        snapshot_entries: entries_restored,
    })
}

// ─── Read / Query Helpers ─────────────────────────────────────────────────────

pub fn get_migration_plan(env: &Env, migration_id: u64) -> Result<MigrationPlan, AgreementError> {
    env.storage()
        .persistent()
        .get(&DataKey::MigrationPlan(migration_id))
        .ok_or(AgreementError::MigrationNotFound)
}

pub fn get_migration_record(
    env: &Env,
    migration_id: u64,
) -> Result<MigrationRecord, AgreementError> {
    env.storage()
        .persistent()
        .get(&DataKey::MigrationRecord(migration_id))
        .ok_or(AgreementError::MigrationNotFound)
}

pub fn get_migration_checkpoint(env: &Env, migration_id: u64) -> Option<MigrationCheckpoint> {
    env.storage()
        .persistent()
        .get(&DataKey::MigrationCheckpoint(migration_id))
}

pub fn get_migration_snapshot_meta(
    env: &Env,
    migration_id: u64,
) -> Result<MigrationSnapshotMeta, AgreementError> {
    env.storage()
        .persistent()
        .get(&DataKey::MigrationSnapshotMeta(migration_id))
        .ok_or(AgreementError::MigrationSnapshotMissing)
}

pub fn get_migration_snapshot_entry(
    env: &Env,
    migration_id: u64,
    index: u32,
) -> Result<SnapshotEntry, AgreementError> {
    env.storage()
        .persistent()
        .get(&DataKey::MigrationSnapshot(migration_id, index))
        .ok_or(AgreementError::MigrationSnapshotMissing)
}

pub fn get_validation_report(
    env: &Env,
    migration_id: u64,
) -> Result<ValidationReport, AgreementError> {
    env.storage()
        .persistent()
        .get(&DataKey::MigrationValidationResult(migration_id))
        .ok_or(AgreementError::MigrationValidationFailed)
}

pub fn get_migration_history(env: &Env) -> Vec<u64> {
    env.storage()
        .instance()
        .get(&DataKey::MigrationHistory)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn get_active_migration(env: &Env) -> Option<u64> {
    env.storage().instance().get(&DataKey::ActiveMigration)
}
