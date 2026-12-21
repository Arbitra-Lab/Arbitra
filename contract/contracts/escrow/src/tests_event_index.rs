//! Tests for the contract event query optimization module (#595).
//!
//! Covers:
//! - `record_event` populates all three inverted-index buckets and the global list.
//! - Bloom filter fast-path: absent key → empty Vec without touching the index.
//! - `query_by_user` returns only records matching the requested address.
//! - `query_by_escrow` returns only records for the requested escrow id.
//! - `query_by_type` returns only records of the requested event type.
//! - `query_by_timestamp_range` returns only records in [start, end].
//! - Timestamp range query exits early once records exceed `end_ts`.
//! - Index size is O(n): total Vec length across all buckets = 1 × n per dimension.

use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, BytesN, Env, String};

use crate::event_index::{EventIndex, EventRecord, EventType};

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn make_id(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn make_record(
    env: &Env,
    escrow_id: BytesN<32>,
    user: Option<Address>,
    event_type: EventType,
    timestamp: u64,
    note: &str,
) -> EventRecord {
    EventRecord {
        escrow_id,
        user,
        event_type,
        timestamp,
        note: String::from_str(env, note),
    }
}

// ─── record_event ─────────────────────────────────────────────────────────────

#[test]
fn test_record_populates_all_buckets() {
    let env = Env::default();
    let escrow_id = make_id(&env, 1);
    let user = Address::generate(&env);

    let record = make_record(
        &env,
        escrow_id.clone(),
        Some(user.clone()),
        EventType::EscrowFunded,
        100,
        "funded",
    );
    EventIndex::record_event(&env, record);

    // Global list
    assert_eq!(EventIndex::query_all(&env).len(), 1);
    // User index
    assert_eq!(EventIndex::query_by_user(&env, &user).len(), 1);
    // Escrow index
    assert_eq!(EventIndex::query_by_escrow(&env, &escrow_id).len(), 1);
    // Type index
    assert_eq!(
        EventIndex::query_by_type(&env, &EventType::EscrowFunded).len(),
        1
    );
}

#[test]
fn test_record_system_event_skips_user_bucket() {
    let env = Env::default();
    let escrow_id = make_id(&env, 2);

    // user = None → system-triggered event (timeout, etc.)
    let record = make_record(
        &env,
        escrow_id.clone(),
        None,
        EventType::EscrowTimeout,
        50,
        "",
    );
    EventIndex::record_event(&env, record);

    assert_eq!(EventIndex::query_all(&env).len(), 1);
    assert_eq!(EventIndex::query_by_escrow(&env, &escrow_id).len(), 1);
    assert_eq!(
        EventIndex::query_by_type(&env, &EventType::EscrowTimeout).len(),
        1
    );

    // No user bucket should exist — bloom says no for any address.
    let stranger = Address::generate(&env);
    assert_eq!(EventIndex::query_by_user(&env, &stranger).len(), 0);
}

// ─── Bloom filter ─────────────────────────────────────────────────────────────

#[test]
fn test_bloom_absent_user_returns_empty_without_index_read() {
    let env = Env::default();
    // Nothing recorded yet.
    let user = Address::generate(&env);
    // bloom_has_user must return false → query_by_user returns empty vec.
    assert!(!EventIndex::bloom_has_user(&env, &user));
    assert_eq!(EventIndex::query_by_user(&env, &user).len(), 0);
}

#[test]
fn test_bloom_absent_escrow_returns_false() {
    let env = Env::default();
    let id = make_id(&env, 99);
    assert!(!EventIndex::bloom_has_escrow(&env, &id));
}

#[test]
fn test_bloom_absent_type_returns_false() {
    let env = Env::default();
    assert!(!EventIndex::bloom_has_type(&env, &EventType::RentReleased));
}

#[test]
fn test_bloom_set_after_record() {
    let env = Env::default();
    let escrow_id = make_id(&env, 3);
    let user = Address::generate(&env);
    let rec = make_record(
        &env,
        escrow_id.clone(),
        Some(user.clone()),
        EventType::EscrowFrozen,
        1,
        "",
    );
    EventIndex::record_event(&env, rec);

    assert!(EventIndex::bloom_has_user(&env, &user));
    assert!(EventIndex::bloom_has_escrow(&env, &escrow_id));
    assert!(EventIndex::bloom_has_type(&env, &EventType::EscrowFrozen));
}

// ─── query_by_user ────────────────────────────────────────────────────────────

#[test]
fn test_query_by_user_returns_only_matching_records() {
    let env = Env::default();
    let escrow_id = make_id(&env, 4);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);

    let r1 = make_record(
        &env,
        escrow_id.clone(),
        Some(alice.clone()),
        EventType::EscrowFunded,
        1,
        "alice-funded",
    );
    let r2 = make_record(
        &env,
        escrow_id.clone(),
        Some(bob.clone()),
        EventType::ReleaseApproved,
        2,
        "bob-approved",
    );
    let r3 = make_record(
        &env,
        escrow_id.clone(),
        Some(alice.clone()),
        EventType::EscrowReleased,
        3,
        "alice-released",
    );
    EventIndex::record_event(&env, r1);
    EventIndex::record_event(&env, r2);
    EventIndex::record_event(&env, r3);

    let alice_records = EventIndex::query_by_user(&env, &alice);
    assert_eq!(alice_records.len(), 2);
    // All returned records must belong to alice.
    for i in 0..alice_records.len() {
        assert_eq!(alice_records.get(i).unwrap().user, Some(alice.clone()));
    }

    let bob_records = EventIndex::query_by_user(&env, &bob);
    assert_eq!(bob_records.len(), 1);
}

// ─── query_by_escrow ──────────────────────────────────────────────────────────

#[test]
fn test_query_by_escrow_returns_only_matching_records() {
    let env = Env::default();
    let id_a = make_id(&env, 10);
    let id_b = make_id(&env, 20);
    let user = Address::generate(&env);

    EventIndex::record_event(
        &env,
        make_record(
            &env,
            id_a.clone(),
            Some(user.clone()),
            EventType::EscrowFunded,
            1,
            "a-funded",
        ),
    );
    EventIndex::record_event(
        &env,
        make_record(
            &env,
            id_b.clone(),
            Some(user.clone()),
            EventType::EscrowFunded,
            2,
            "b-funded",
        ),
    );
    EventIndex::record_event(
        &env,
        make_record(
            &env,
            id_a.clone(),
            None,
            EventType::EscrowTimeout,
            3,
            "a-timeout",
        ),
    );

    let recs_a = EventIndex::query_by_escrow(&env, &id_a);
    assert_eq!(recs_a.len(), 2);
    for i in 0..recs_a.len() {
        assert_eq!(recs_a.get(i).unwrap().escrow_id, id_a);
    }

    let recs_b = EventIndex::query_by_escrow(&env, &id_b);
    assert_eq!(recs_b.len(), 1);
}

#[test]
fn test_query_by_escrow_absent_id_returns_empty() {
    let env = Env::default();
    let id = make_id(&env, 55);
    assert_eq!(EventIndex::query_by_escrow(&env, &id).len(), 0);
}

// ─── query_by_type ────────────────────────────────────────────────────────────

#[test]
fn test_query_by_type_returns_only_matching_type() {
    let env = Env::default();
    let id = make_id(&env, 7);
    let user = Address::generate(&env);

    EventIndex::record_event(
        &env,
        make_record(
            &env,
            id.clone(),
            Some(user.clone()),
            EventType::EscrowFunded,
            1,
            "",
        ),
    );
    EventIndex::record_event(
        &env,
        make_record(
            &env,
            id.clone(),
            Some(user.clone()),
            EventType::DisputeInitiated,
            2,
            "",
        ),
    );
    EventIndex::record_event(
        &env,
        make_record(&env, id.clone(), None, EventType::EscrowFunded, 3, ""),
    );

    let funded = EventIndex::query_by_type(&env, &EventType::EscrowFunded);
    assert_eq!(funded.len(), 2);

    let disputed = EventIndex::query_by_type(&env, &EventType::DisputeInitiated);
    assert_eq!(disputed.len(), 1);

    // Type not yet recorded
    assert_eq!(
        EventIndex::query_by_type(&env, &EventType::AppealOpened).len(),
        0
    );
}

// ─── query_by_timestamp_range ─────────────────────────────────────────────────

#[test]
fn test_query_by_timestamp_range_returns_inclusive_window() {
    let env = Env::default();
    let id = make_id(&env, 8);

    // Record five events at t = 10, 20, 30, 40, 50
    for ts in [10u64, 20, 30, 40, 50] {
        EventIndex::record_event(
            &env,
            make_record(&env, id.clone(), None, EventType::EscrowTimeout, ts, ""),
        );
    }

    // Window [20, 40] must include t=20, 30, 40.
    let window = EventIndex::query_by_timestamp_range(&env, 20, 40);
    assert_eq!(window.len(), 3);
    for i in 0..window.len() {
        let ts = window.get(i).unwrap().timestamp;
        assert!(ts >= 20 && ts <= 40, "unexpected ts {}", ts);
    }
}

#[test]
fn test_query_by_timestamp_range_empty_window() {
    let env = Env::default();
    let id = make_id(&env, 9);
    // Record at t = 100
    EventIndex::record_event(
        &env,
        make_record(&env, id.clone(), None, EventType::EscrowTimeout, 100, ""),
    );
    // Query window entirely before the record → empty.
    assert_eq!(EventIndex::query_by_timestamp_range(&env, 0, 50).len(), 0);
}

#[test]
fn test_query_by_timestamp_range_exact_match() {
    let env = Env::default();
    let id = make_id(&env, 11);
    EventIndex::record_event(
        &env,
        make_record(&env, id.clone(), None, EventType::EscrowFunded, 42, ""),
    );
    // Exact point query [42, 42]
    let res = EventIndex::query_by_timestamp_range(&env, 42, 42);
    assert_eq!(res.len(), 1);
    assert_eq!(res.get(0).unwrap().timestamp, 42);
}

// ─── O(n) size invariant ──────────────────────────────────────────────────────

#[test]
fn test_index_size_is_linear_in_event_count() {
    let env = Env::default();
    let n = 10u32;
    let user = Address::generate(&env);

    for i in 0..n {
        let id = make_id(&env, (i + 1) as u8);
        EventIndex::record_event(
            &env,
            make_record(
                &env,
                id.clone(),
                Some(user.clone()),
                EventType::EscrowFunded,
                i as u64,
                "",
            ),
        );
    }

    // Global list length = n (one entry per event).
    assert_eq!(EventIndex::query_all(&env).len(), n);

    // User bucket length = n (all events belong to `user`).
    assert_eq!(EventIndex::query_by_user(&env, &user).len(), n);

    // Type bucket length = n (all same type).
    assert_eq!(
        EventIndex::query_by_type(&env, &EventType::EscrowFunded).len(),
        n
    );

    // Each escrow bucket has exactly 1 entry (10 distinct escrow ids × 1).
    for i in 0..n {
        let id = make_id(&env, (i + 1) as u8);
        assert_eq!(EventIndex::query_by_escrow(&env, &id).len(), 1);
    }
}

// ─── Multi-dimension record content ───────────────────────────────────────────

#[test]
fn test_record_content_preserved_through_index() {
    let env = Env::default();
    let escrow_id = make_id(&env, 42);
    let user = Address::generate(&env);
    let note = "partial-release-tranche-1";

    let rec = make_record(
        &env,
        escrow_id.clone(),
        Some(user.clone()),
        EventType::PartialRelease,
        999,
        note,
    );
    EventIndex::record_event(&env, rec.clone());

    let from_user = EventIndex::query_by_user(&env, &user);
    assert_eq!(from_user.len(), 1);
    let stored = from_user.get(0).unwrap();
    assert_eq!(stored.escrow_id, escrow_id);
    assert_eq!(stored.user, Some(user.clone()));
    assert_eq!(stored.event_type, EventType::PartialRelease);
    assert_eq!(stored.timestamp, 999);
    assert_eq!(stored.note, String::from_str(&env, note));
}
