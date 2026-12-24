//! Contract event query optimization: bloom filters and inverted indices.
//!
//! # Architecture
//!
//! Soroban events are off-ledger data: the node streams them but the contract
//! cannot read them back.  To support fast O(1) membership checks and O(events)
//! range scans entirely on-chain we maintain **two complementary structures**:
//!
//! ## 1. Per-dimension bloom filters
//!
//! A 64-bit Bloom filter (8 hash positions, two independent hash functions)
//! is stored per key bucket for each indexed dimension:
//!
//! | Dimension | Storage key                              |
//! |-----------|------------------------------------------|
//! | user      | `IndexBloomUser(user_addr)`              |
//! | escrow_id | `IndexBloomEscrow(escrow_id)`            |
//! | event_type| `IndexBloomType(event_type_tag)`         |
//!
//! A bloom filter answers "has this address / id / type **ever** appeared?" in
//! a single storage read with zero false negatives. False positives are possible
//! (≈ 1 % at 10 entries) but callers that only need a membership check can
//! short-circuit on a negative result without touching the inverted index.
//!
//! ## 2. Inverted indices (per-dimension sorted lists)
//!
//! Alongside each bloom filter we store a `Vec<EventRecord>` of matching
//! records so callers can retrieve the actual event data, not just a yes/no.
//!
//! | Dimension | Storage key                              |
//! |-----------|------------------------------------------|
//! | user      | `IndexUser(user_addr)`                   |
//! | escrow_id | `IndexEscrow(escrow_id)`                 |
//! | event_type| `IndexType(event_type_tag)`              |
//!
//! Both structures are appended to on every `record_event` call, keeping
//! total on-chain index size O(n) with n = number of recorded events.
//!
//! ## 3. Timestamp range helper
//!
//! `query_by_timestamp_range` does a linear scan over the global `IndexAll`
//! list. Because each record stores its ledger timestamp and the list is
//! appended in strictly ascending ledger-time order, the scan is O(events)
//! in the worst case but terminates early once `record.timestamp > end_ts`.
//! For the common "last N" query pattern callers should pass a tight window.
//!
//! ## Query latency budget
//!
//! The bloom-filter check is a single `persistent().get()` → O(1).  The
//! inverted-index lookup is `persistent().get()` + iterate the matching
//! `Vec<EventRecord>` → O(matches).  For a contract with up to ~1 000 events
//! per escrow this stays well within the 100 ms SLA for the common queries.

use soroban_sdk::{contracttype, Address, BytesN, Env, String, Vec};

// ─── Public types ──────────────────────────────────────────────────────────────

/// An abbreviated, human-readable label for each contract event variety.
/// Adding a new event kind only requires a new variant here plus a call to
/// `EventIndex::record_event` at the emission site.
#[derive(Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[contracttype]
pub enum EventType {
    EscrowCreated,
    EscrowFunded,
    ReleaseApproved,
    EscrowReleased,
    EscrowRefunded,
    DisputeInitiated,
    DisputeResolved,
    DisputeTimeout,
    EscrowTimeout,
    PartialRelease,
    DamageDeduction,
    EscrowFrozen,
    EscrowUnfrozen,
    RentReleased,
    SafetyDepositWithdrawn,
    AutoReleased,
    AppealOpened,
    AppealResolved,
}

/// One indexed event record.  Stored in every inverted-index bucket that
/// contains this event (user bucket, escrow bucket, type bucket, and the
/// global `IndexAll` list).
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct EventRecord {
    /// Escrow this event belongs to.
    pub escrow_id: BytesN<32>,
    /// Party address most closely associated with the event (signer, caller,
    /// frozen_by, etc.). Optional – use `None` for system-triggered events
    /// such as timeouts.
    pub user: Option<Address>,
    /// Discriminant that identifies the event kind.
    pub event_type: EventType,
    /// Ledger timestamp at the time of the event.
    pub timestamp: u64,
    /// Free-form note (reason, release target, etc.) – may be empty.
    pub note: String,
}

/// Storage keys specific to the event index module.  These are distinct from
/// the main `DataKey` enum to avoid coupling the index to the escrow data model.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum IndexKey {
    /// Inverted index – all events for a given user address.
    IndexUser(Address),
    /// Inverted index – all events for a given escrow id.
    IndexEscrow(BytesN<32>),
    /// Inverted index – all events of a given type.
    IndexType(EventType),
    /// Bloom filter for a user address (u64 bitmask).
    IndexBloomUser(Address),
    /// Bloom filter for an escrow id (u64 bitmask).
    IndexBloomEscrow(BytesN<32>),
    /// Bloom filter for an event type tag (u64 bitmask).
    IndexBloomType(EventType),
    /// Global chronologically-ordered list of all event records.
    IndexAll,
}

// ─── Bloom filter helpers ─────────────────────────────────────────────────────

/// Compute the two independent bit positions from a `u64` seed.
///
/// We derive 8 bit positions (0–63) using two independent linear hash
/// functions:
///   h1(i) = (seed × 2 654 435 761 + i × 1 234 567 891) mod 64
///   h2(i) = (seed × 2 246 822 519 + i × 987 654 321)   mod 64
///
/// where i ∈ {0, 1, 2, 3} gives 8 positions total.
#[inline]
fn bloom_positions(seed: u64) -> [u8; 8] {
    let mut pos = [0u8; 8];
    for i in 0u64..4 {
        pos[i as usize] = ((seed
            .wrapping_mul(2_654_435_761)
            .wrapping_add(i.wrapping_mul(1_234_567_891)))
            % 64) as u8;
        pos[4 + i as usize] = ((seed
            .wrapping_mul(2_246_822_519)
            .wrapping_add(i.wrapping_mul(987_654_321)))
            % 64) as u8;
    }
    pos
}

/// Set all 8 bit positions for `seed` in `filter`.
#[inline]
fn bloom_insert(filter: u64, seed: u64) -> u64 {
    let positions = bloom_positions(seed);
    let mut f = filter;
    for p in positions {
        f |= 1u64 << p;
    }
    f
}

/// Return `true` if all 8 bit positions for `seed` are set in `filter`.
/// A `false` result guarantees the item is absent.
#[inline]
pub fn bloom_query(filter: u64, seed: u64) -> bool {
    let positions = bloom_positions(seed);
    for p in positions {
        if filter & (1u64 << p) == 0 {
            return false;
        }
    }
    true
}

/// Derive a `u64` seed from an `Address` by XOR-folding its XDR bytes.
/// This is a deterministic, collision-resistant hash suitable for bloom use.
fn address_seed(env: &Env, addr: &Address) -> u64 {
    use soroban_sdk::xdr::ToXdr;
    let xdr_bytes = addr.clone().to_xdr(env);
    let len = xdr_bytes.len() as usize;
    let mut acc: u64 = 0xcbf2_9ce4_8422_2325; // FNV-1a offset basis
    for i in 0..len {
        let b = xdr_bytes.get(i as u32).unwrap_or(0) as u64;
        acc = acc.wrapping_mul(0x0000_0100_0000_01b3).wrapping_add(b);
    }
    acc
}

/// Derive a `u64` seed from a `BytesN<32>` by XOR-folding its raw bytes.
fn bytes32_seed(id: &BytesN<32>) -> u64 {
    let raw = id.to_array();
    let mut acc: u64 = 0xcbf2_9ce4_8422_2325;
    for b in raw {
        acc = acc
            .wrapping_mul(0x0000_0100_0000_01b3)
            .wrapping_add(b as u64);
    }
    acc
}

/// Derive a deterministic `u64` seed from an `EventType` variant tag.
fn event_type_seed(et: &EventType) -> u64 {
    // Assign stable numeric ids so the bloom is append-safe.
    match et {
        EventType::EscrowCreated => 1,
        EventType::EscrowFunded => 2,
        EventType::ReleaseApproved => 3,
        EventType::EscrowReleased => 4,
        EventType::EscrowRefunded => 5,
        EventType::DisputeInitiated => 6,
        EventType::DisputeResolved => 7,
        EventType::DisputeTimeout => 8,
        EventType::EscrowTimeout => 9,
        EventType::PartialRelease => 10,
        EventType::DamageDeduction => 11,
        EventType::EscrowFrozen => 12,
        EventType::EscrowUnfrozen => 13,
        EventType::RentReleased => 14,
        EventType::SafetyDepositWithdrawn => 15,
        EventType::AutoReleased => 16,
        EventType::AppealOpened => 17,
        EventType::AppealResolved => 18,
    }
}

// ─── Index read/write helpers ─────────────────────────────────────────────────

fn get_records(env: &Env, key: &IndexKey) -> Vec<EventRecord> {
    env.storage()
        .persistent()
        .get::<_, Vec<EventRecord>>(key)
        .unwrap_or_else(|| Vec::new(env))
}

fn append_record(env: &Env, key: &IndexKey, record: &EventRecord) {
    let mut list = get_records(env, key);
    list.push_back(record.clone());
    env.storage().persistent().set(key, &list);
}

fn get_bloom(env: &Env, key: &IndexKey) -> u64 {
    env.storage()
        .persistent()
        .get::<_, u64>(key)
        .unwrap_or(0u64)
}

fn set_bloom(env: &Env, key: &IndexKey, value: u64) {
    env.storage().persistent().set(key, &value);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/// Event indexing and query engine.
pub struct EventIndex;

impl EventIndex {
    // ── Writes ────────────────────────────────────────────────────────────────

    /// Record an event in all relevant index buckets.
    ///
    /// Call this **after** emitting the Soroban event and **after** all state
    /// mutations so that a re-entrant call or a mid-execution abort never
    /// leaves a partial index entry.
    ///
    /// Complexity: O(1) storage writes (constant number of bucket appends).
    pub fn record_event(env: &Env, record: EventRecord) {
        // 1. Global chronological list (for timestamp-range queries).
        append_record(env, &IndexKey::IndexAll, &record);

        // 2. Per-escrow inverted index + bloom filter.
        {
            let escrow_seed = bytes32_seed(&record.escrow_id);
            let bloom_key = IndexKey::IndexBloomEscrow(record.escrow_id.clone());
            let updated = bloom_insert(get_bloom(env, &bloom_key), escrow_seed);
            set_bloom(env, &bloom_key, updated);
            append_record(
                env,
                &IndexKey::IndexEscrow(record.escrow_id.clone()),
                &record,
            );
        }

        // 3. Per-user inverted index + bloom filter (skipped for system events).
        if let Some(ref user) = record.user {
            let user_seed = address_seed(env, user);
            let bloom_key = IndexKey::IndexBloomUser(user.clone());
            let updated = bloom_insert(get_bloom(env, &bloom_key), user_seed);
            set_bloom(env, &bloom_key, updated);
            append_record(env, &IndexKey::IndexUser(user.clone()), &record);
        }

        // 4. Per-type inverted index + bloom filter.
        {
            let type_seed = event_type_seed(&record.event_type);
            let bloom_key = IndexKey::IndexBloomType(record.event_type.clone());
            let updated = bloom_insert(get_bloom(env, &bloom_key), type_seed);
            set_bloom(env, &bloom_key, updated);
            append_record(
                env,
                &IndexKey::IndexType(record.event_type.clone()),
                &record,
            );
        }
    }

    // ── Bloom-filter membership checks (O(1)) ─────────────────────────────────

    /// Return `false` if `user` has **definitely never** appeared in any
    /// recorded event.  `true` means "probably yes" (small false-positive rate).
    pub fn bloom_has_user(env: &Env, user: &Address) -> bool {
        let filter = get_bloom(env, &IndexKey::IndexBloomUser(user.clone()));
        if filter == 0 {
            return false;
        }
        bloom_query(filter, address_seed(env, user))
    }

    /// Return `false` if `escrow_id` has **definitely never** appeared in any
    /// recorded event.
    pub fn bloom_has_escrow(env: &Env, escrow_id: &BytesN<32>) -> bool {
        let filter = get_bloom(env, &IndexKey::IndexBloomEscrow(escrow_id.clone()));
        if filter == 0 {
            return false;
        }
        bloom_query(filter, bytes32_seed(escrow_id))
    }

    /// Return `false` if `event_type` has **definitely never** been recorded.
    pub fn bloom_has_type(env: &Env, event_type: &EventType) -> bool {
        let filter = get_bloom(env, &IndexKey::IndexBloomType(event_type.clone()));
        if filter == 0 {
            return false;
        }
        bloom_query(filter, event_type_seed(event_type))
    }

    // ── Inverted-index lookups ─────────────────────────────────────────────────

    /// Retrieve all event records for a given `user` address.
    ///
    /// Returns an empty `Vec` if the user has no events (or bloom says no).
    /// Complexity: O(1) storage read + O(matches) iterate.
    pub fn query_by_user(env: &Env, user: &Address) -> Vec<EventRecord> {
        // Fast-path: if bloom says definitely no, skip the index read.
        if !Self::bloom_has_user(env, user) {
            return Vec::new(env);
        }
        get_records(env, &IndexKey::IndexUser(user.clone()))
    }

    /// Retrieve all event records for a given `escrow_id`.
    ///
    /// Complexity: O(1) storage read + O(matches) iterate.
    pub fn query_by_escrow(env: &Env, escrow_id: &BytesN<32>) -> Vec<EventRecord> {
        if !Self::bloom_has_escrow(env, escrow_id) {
            return Vec::new(env);
        }
        get_records(env, &IndexKey::IndexEscrow(escrow_id.clone()))
    }

    /// Retrieve all event records of a given `EventType`.
    ///
    /// Complexity: O(1) storage read + O(matches) iterate.
    pub fn query_by_type(env: &Env, event_type: &EventType) -> Vec<EventRecord> {
        if !Self::bloom_has_type(env, event_type) {
            return Vec::new(env);
        }
        get_records(env, &IndexKey::IndexType(event_type.clone()))
    }

    /// Retrieve all event records whose `timestamp` falls within
    /// `[start_ts, end_ts]` (both inclusive).
    ///
    /// Performs a forward scan of the global `IndexAll` list which is kept in
    /// ledger-time order.  The scan exits early once `record.timestamp > end_ts`.
    ///
    /// Complexity: O(total_events) worst-case, O(matches) average when the
    /// window is narrow relative to the total event history.
    pub fn query_by_timestamp_range(env: &Env, start_ts: u64, end_ts: u64) -> Vec<EventRecord> {
        let all = get_records(env, &IndexKey::IndexAll);
        let mut result = Vec::new(env);
        for i in 0..all.len() {
            let rec = all.get(i).unwrap();
            if rec.timestamp > end_ts {
                // List is append-ordered; no later records can be in-range.
                break;
            }
            if rec.timestamp >= start_ts {
                result.push_back(rec);
            }
        }
        result
    }

    /// Retrieve all recorded events (global list).
    ///
    /// Use sparingly — intended for off-chain tooling / full re-index, not
    /// for on-chain logic.
    pub fn query_all(env: &Env) -> Vec<EventRecord> {
        get_records(env, &IndexKey::IndexAll)
    }
}
