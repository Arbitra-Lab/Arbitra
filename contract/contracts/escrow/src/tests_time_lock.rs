//! Tests for time-based contract locks (Issue #596).
//!
//! Covers:
//! - `set_lock` stores a deadline; `get_lock` retrieves it.
//! - `set_lock` rejects a deadline in the past (DeadlineInPast).
//! - `set_lock` rejects a duplicate lock (LockAlreadyExists).
//! - `update_lock` replaces the deadline.
//! - `update_lock` rejects an unknown escrow (LockNotFound).
//! - `update_lock` rejects a past deadline.
//! - `remove_lock` deletes the lock and pending extension.
//! - `require_not_expired` returns Ok before deadline.
//! - `require_not_expired` returns DeadlineExpired at/after deadline.
//! - `require_not_expired` returns Ok when no lock is set (permissive).
//! - `is_expired` mirrors require_not_expired logic.
//! - `request_extension` rejects non-party callers (NotPrimaryParty).
//! - `request_extension` rejects new_deadline <= now (DeadlineInPast).
//! - `request_extension` rejects new_deadline <= current deadline (DeadlineNotExtended).
//! - `confirm_extension` rejects same party as proposer (SamePartyConfirm).
//! - `confirm_extension` rejects when no request is pending (NoExtensionRequest).
//! - `confirm_extension` rejects non-party confirmers (NotPrimaryParty).
//! - Full extension flow: propose → confirm → deadline updated.
//! - Extension cooldown: second extension within 30 days rejected.
//! - Extension cooldown: second extension after 30 days accepted.
//! - `extension_count` increments on each successful extension.

use soroban_sdk::{testutils::Address as _, testutils::Ledger, Address, BytesN, Env};

use crate::time_lock::{TimeLockError, TimeLockManager, EXTENSION_COOLDOWN_SECS};

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn make_id(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn set_time(env: &Env, ts: u64) {
    env.ledger().with_mut(|li| li.timestamp = ts);
}

// ─── set_lock ────────────────────────────────────────────────────────────────

#[test]
fn test_set_lock_stores_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 1);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();

    let lock = TimeLockManager::get_lock(&env, &id).unwrap();
    assert_eq!(lock.deadline, 2000);
    assert_eq!(lock.last_extended_at, 0);
    assert_eq!(lock.extension_count, 0);
    assert_eq!(lock.escrow_id, id);
}

#[test]
fn test_set_lock_rejects_past_deadline() {
    let env = Env::default();
    set_time(&env, 5000);
    let id = make_id(&env, 2);

    let result = TimeLockManager::set_lock(&env, id, 4999);
    assert_eq!(result, Err(TimeLockError::DeadlineInPast));
}

#[test]
fn test_set_lock_rejects_deadline_equal_to_now() {
    let env = Env::default();
    set_time(&env, 5000);
    let id = make_id(&env, 3);

    let result = TimeLockManager::set_lock(&env, id, 5000);
    assert_eq!(result, Err(TimeLockError::DeadlineInPast));
}

#[test]
fn test_set_lock_rejects_duplicate() {
    let env = Env::default();
    set_time(&env, 100);
    let id = make_id(&env, 4);

    TimeLockManager::set_lock(&env, id.clone(), 200).unwrap();
    let result = TimeLockManager::set_lock(&env, id, 300);
    assert_eq!(result, Err(TimeLockError::LockAlreadyExists));
}

// ─── update_lock ─────────────────────────────────────────────────────────────

#[test]
fn test_update_lock_replaces_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 5);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    TimeLockManager::update_lock(&env, &id, 3000).unwrap();

    let lock = TimeLockManager::get_lock(&env, &id).unwrap();
    assert_eq!(lock.deadline, 3000);
}

#[test]
fn test_update_lock_rejects_unknown_escrow() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 6);

    let result = TimeLockManager::update_lock(&env, &id, 2000);
    assert_eq!(result, Err(TimeLockError::LockNotFound));
}

#[test]
fn test_update_lock_rejects_past_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 7);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    let result = TimeLockManager::update_lock(&env, &id, 500);
    assert_eq!(result, Err(TimeLockError::DeadlineInPast));
}

// ─── remove_lock ─────────────────────────────────────────────────────────────

#[test]
fn test_remove_lock_deletes_entry() {
    let env = Env::default();
    set_time(&env, 100);
    let id = make_id(&env, 8);

    TimeLockManager::set_lock(&env, id.clone(), 200).unwrap();
    TimeLockManager::remove_lock(&env, &id).unwrap();

    let result = TimeLockManager::get_lock(&env, &id);
    assert_eq!(result, Err(TimeLockError::LockNotFound));
}

#[test]
fn test_remove_lock_rejects_unknown() {
    let env = Env::default();
    let id = make_id(&env, 9);
    let result = TimeLockManager::remove_lock(&env, &id);
    assert_eq!(result, Err(TimeLockError::LockNotFound));
}

// ─── require_not_expired ─────────────────────────────────────────────────────

#[test]
fn test_require_not_expired_ok_before_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 10);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    set_time(&env, 1999);

    assert!(TimeLockManager::require_not_expired(&env, &id).is_ok());
}

#[test]
fn test_require_not_expired_fails_at_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 11);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    set_time(&env, 2000); // exactly at deadline → expired

    let result = TimeLockManager::require_not_expired(&env, &id);
    assert_eq!(result, Err(TimeLockError::DeadlineExpired));
}

#[test]
fn test_require_not_expired_fails_after_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 12);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    set_time(&env, 9999);

    let result = TimeLockManager::require_not_expired(&env, &id);
    assert_eq!(result, Err(TimeLockError::DeadlineExpired));
}

#[test]
fn test_require_not_expired_ok_when_no_lock_set() {
    let env = Env::default();
    set_time(&env, 999_999);
    let id = make_id(&env, 13);
    // No lock set — should be permissive.
    assert!(TimeLockManager::require_not_expired(&env, &id).is_ok());
}

// ─── is_expired ──────────────────────────────────────────────────────────────

#[test]
fn test_is_expired_false_before_deadline() {
    let env = Env::default();
    set_time(&env, 100);
    let id = make_id(&env, 14);
    TimeLockManager::set_lock(&env, id.clone(), 200).unwrap();
    set_time(&env, 199);
    assert!(!TimeLockManager::is_expired(&env, &id));
}

#[test]
fn test_is_expired_true_at_deadline() {
    let env = Env::default();
    set_time(&env, 100);
    let id = make_id(&env, 15);
    TimeLockManager::set_lock(&env, id.clone(), 200).unwrap();
    set_time(&env, 200);
    assert!(TimeLockManager::is_expired(&env, &id));
}

#[test]
fn test_is_expired_false_when_no_lock() {
    let env = Env::default();
    let id = make_id(&env, 16);
    assert!(!TimeLockManager::is_expired(&env, &id));
}

// ─── request_extension ───────────────────────────────────────────────────────

#[test]
fn test_request_extension_non_party_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 17);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let outsider = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    let result =
        TimeLockManager::request_extension(&env, &id, &outsider, &depositor, &beneficiary, 3000);
    assert_eq!(result, Err(TimeLockError::NotPrimaryParty));
}

#[test]
fn test_request_extension_past_deadline_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 18);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    let result = TimeLockManager::request_extension(
        &env,
        &id,
        &depositor,
        &depositor,
        &beneficiary,
        500, // in the past
    );
    assert_eq!(result, Err(TimeLockError::DeadlineInPast));
}

#[test]
fn test_request_extension_not_greater_than_current_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 19);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    // new_deadline == current deadline — not an extension
    let result =
        TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 2000);
    assert_eq!(result, Err(TimeLockError::DeadlineNotExtended));
}

#[test]
fn test_request_extension_stores_proposal() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 20);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 3000)
        .unwrap();

    let req = TimeLockManager::get_extension_request(&env, &id).unwrap();
    assert_eq!(req.proposer, depositor);
    assert_eq!(req.proposed_deadline, 3000);
}

// ─── confirm_extension ───────────────────────────────────────────────────────

#[test]
fn test_confirm_extension_same_party_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 21);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 3000)
        .unwrap();

    // Same party tries to confirm their own proposal.
    let result =
        TimeLockManager::confirm_extension(&env, &id, &depositor, &depositor, &beneficiary);
    assert_eq!(result, Err(TimeLockError::SamePartyConfirm));
}

#[test]
fn test_confirm_extension_no_request_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 22);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    // No request pending.
    let result =
        TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary);
    assert_eq!(result, Err(TimeLockError::NoExtensionRequest));
}

#[test]
fn test_confirm_extension_non_party_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 23);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let outsider = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 3000)
        .unwrap();

    let result = TimeLockManager::confirm_extension(&env, &id, &outsider, &depositor, &beneficiary);
    assert_eq!(result, Err(TimeLockError::NotPrimaryParty));
}

#[test]
fn test_full_extension_flow_updates_deadline() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 24);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2000).unwrap();
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 5000)
        .unwrap();

    let new_dl =
        TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary)
            .unwrap();
    assert_eq!(new_dl, 5000);

    let lock = TimeLockManager::get_lock(&env, &id).unwrap();
    assert_eq!(lock.deadline, 5000);
    assert_eq!(lock.last_extended_at, 1000); // set to 'now' at confirm time
    assert_eq!(lock.extension_count, 1);

    // Pending request should be cleared.
    assert!(TimeLockManager::get_extension_request(&env, &id).is_none());
}

// ─── Cooldown ────────────────────────────────────────────────────────────────

#[test]
fn test_extension_cooldown_within_30_days_rejected() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 25);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2_000_000).unwrap();

    // First extension succeeds.
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 3_000_000)
        .unwrap();
    TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary).unwrap();

    // Advance time but stay within the 30-day cooldown.
    let within_cooldown = 1000 + EXTENSION_COOLDOWN_SECS - 1;
    set_time(&env, within_cooldown);

    // Second extension request.
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 4_000_000)
        .unwrap();
    let result =
        TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary);
    assert_eq!(result, Err(TimeLockError::ExtensionCooldownNotMet));
}

#[test]
fn test_extension_cooldown_after_30_days_accepted() {
    let env = Env::default();
    set_time(&env, 1000);
    let id = make_id(&env, 26);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    TimeLockManager::set_lock(&env, id.clone(), 2_000_000).unwrap();

    // First extension.
    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 3_000_000)
        .unwrap();
    TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary).unwrap();

    // Advance past the 30-day cooldown.
    let after_cooldown = 1000 + EXTENSION_COOLDOWN_SECS + 1;
    set_time(&env, after_cooldown);

    TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, 4_000_000)
        .unwrap();
    let result =
        TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary);
    assert!(
        result.is_ok(),
        "second extension after cooldown should succeed"
    );

    let lock = TimeLockManager::get_lock(&env, &id).unwrap();
    assert_eq!(lock.extension_count, 2);
    assert_eq!(lock.deadline, 4_000_000);
}

// ─── extension_count ─────────────────────────────────────────────────────────

#[test]
fn test_extension_count_increments_each_time() {
    let env = Env::default();
    let id = make_id(&env, 27);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    set_time(&env, 1000);
    TimeLockManager::set_lock(&env, id.clone(), 2_000_000).unwrap();

    for round in 0u32..3 {
        // Advance past the cooldown between rounds.
        let now = 1000 + (round as u64 + 1) * (EXTENSION_COOLDOWN_SECS + 1);
        set_time(&env, now);

        let new_dl = 2_000_000 + (round as u64 + 1) * 1_000_000;
        TimeLockManager::request_extension(&env, &id, &depositor, &depositor, &beneficiary, new_dl)
            .unwrap();
        TimeLockManager::confirm_extension(&env, &id, &beneficiary, &depositor, &beneficiary)
            .unwrap();

        let lock = TimeLockManager::get_lock(&env, &id).unwrap();
        assert_eq!(lock.extension_count, round + 1);
    }
}

// ─── get_lock absent ─────────────────────────────────────────────────────────

#[test]
fn test_get_lock_absent_returns_lock_not_found() {
    let env = Env::default();
    let id = make_id(&env, 28);
    let result = TimeLockManager::get_lock(&env, &id);
    assert_eq!(result, Err(TimeLockError::LockNotFound));
}
