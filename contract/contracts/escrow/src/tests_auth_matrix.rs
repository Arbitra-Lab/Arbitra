//! Tests for the authorization matrix module (#597).
//!
//! Covers:
//! - `get_quorum` returns default rules per operation.
//! - `set_quorum` / override stored and retrieved correctly.
//! - `set_quorum` rejects rules where `required == 0` or `required > eligible.len()`.
//! - `record_signature` rejects non-party callers (NotAuthorized).
//! - `record_signature` rejects callers whose role is not in the eligible set.
//! - `record_signature` rejects duplicate signatures (AlreadySigned).
//! - `record_signature` returns Ok(false) until quorum, then Ok(true).
//! - `clear_signatures` resets counter and flags.
//! - `has_signed` reflects recorded signatures correctly.
//! - `is_eligible` matches the active quorum rule.
//! - Quorum rule: 1-of-2 (Dispute) — arbiter cannot sign.
//! - Quorum rule: 2-of-3 (Release) — requires 2 distinct parties.
//! - Quorum rule: unanimous 3-of-3 (Cancel) — all three must sign.

use soroban_sdk::{testutils::Address as _, Address, BytesN, Env, Vec};

use crate::auth_matrix::{AuthMatrix, Operation, QuorumRule, Role};
use crate::errors::EscrowError;
use crate::types::{Escrow, EscrowStatus};

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn make_escrow(env: &Env, depositor: Address, beneficiary: Address, arbiter: Address) -> Escrow {
    let token = Address::generate(env);
    Escrow {
        id: BytesN::from_array(env, &[1u8; 32]),
        depositor,
        beneficiary,
        arbiter,
        platform_governance: None,
        agent_referral: None,
        amount: 1000,
        total_released: 0,
        token,
        status: EscrowStatus::Funded,
        created_at: 0,
        timeout_days: 14,
        disputed_at: None,
        dispute_reason: None,
        is_frozen: false,
        frozen_at: None,
        freeze_reason: None,
        auto_release_after: None,
    }
}

fn three_party_escrow(env: &Env) -> (Escrow, Address, Address, Address) {
    let depositor = Address::generate(env);
    let beneficiary = Address::generate(env);
    let arbiter = Address::generate(env);
    let escrow = make_escrow(env, depositor.clone(), beneficiary.clone(), arbiter.clone());
    (escrow, depositor, beneficiary, arbiter)
}

fn roles_vec(env: &Env, roles: &[Role]) -> Vec<Role> {
    let mut v = Vec::new(env);
    for r in roles {
        v.push_back(r.clone());
    }
    v
}

// ─── Default quorums ──────────────────────────────────────────────────────────

#[test]
fn test_default_approve_quorum_is_1_of_3() {
    let env = Env::default();
    let rule = AuthMatrix::get_quorum(&env, &Operation::Approve);
    assert_eq!(rule.required, 1);
    assert_eq!(rule.eligible.len(), 3);
}

#[test]
fn test_default_release_quorum_is_2_of_3() {
    let env = Env::default();
    let rule = AuthMatrix::get_quorum(&env, &Operation::Release);
    assert_eq!(rule.required, 2);
    assert_eq!(rule.eligible.len(), 3);
}

#[test]
fn test_default_dispute_quorum_is_1_of_2_primary_only() {
    let env = Env::default();
    let rule = AuthMatrix::get_quorum(&env, &Operation::Dispute);
    assert_eq!(rule.required, 1);
    assert_eq!(rule.eligible.len(), 2);
    // Arbiter must NOT be in the default eligible set for disputes.
    let mut arbiter_eligible = false;
    for i in 0..rule.eligible.len() {
        if rule.eligible.get(i).unwrap() == Role::Arbiter {
            arbiter_eligible = true;
            break;
        }
    }
    assert!(
        !arbiter_eligible,
        "arbiter should not be eligible for Dispute by default"
    );
}

#[test]
fn test_default_cancel_quorum_is_unanimous_3_of_3() {
    let env = Env::default();
    let rule = AuthMatrix::get_quorum(&env, &Operation::Cancel);
    assert_eq!(rule.required, 3);
    assert_eq!(rule.eligible.len(), 3);
}

#[test]
fn test_default_appeal_quorum_is_1_of_3() {
    let env = Env::default();
    let rule = AuthMatrix::get_quorum(&env, &Operation::Appeal);
    assert_eq!(rule.required, 1);
    assert_eq!(rule.eligible.len(), 3);
}

// ─── set_quorum / override ────────────────────────────────────────────────────

#[test]
fn test_set_quorum_overrides_default() {
    let env = Env::default();
    // Override Release to require only 1 signature.
    let custom = QuorumRule {
        required: 1,
        eligible: roles_vec(&env, &[Role::Depositor, Role::Beneficiary]),
    };
    AuthMatrix::set_quorum(&env, Operation::Release, custom.clone()).unwrap();

    let loaded = AuthMatrix::get_quorum(&env, &Operation::Release);
    assert_eq!(loaded.required, 1);
    assert_eq!(loaded.eligible.len(), 2);
}

#[test]
fn test_set_quorum_rejects_required_zero() {
    let env = Env::default();
    let bad = QuorumRule {
        required: 0,
        eligible: roles_vec(&env, &[Role::Depositor]),
    };
    let result = AuthMatrix::set_quorum(&env, Operation::Approve, bad);
    assert_eq!(result, Err(EscrowError::InvalidState));
}

#[test]
fn test_set_quorum_rejects_required_greater_than_eligible() {
    let env = Env::default();
    let bad = QuorumRule {
        required: 5,
        eligible: roles_vec(&env, &[Role::Depositor, Role::Beneficiary]),
    };
    let result = AuthMatrix::set_quorum(&env, Operation::Cancel, bad);
    assert_eq!(result, Err(EscrowError::InvalidState));
}

// ─── record_signature: basic mechanics ───────────────────────────────────────

#[test]
fn test_record_signature_non_party_rejected() {
    let env = Env::default();
    let (escrow, ..) = three_party_escrow(&env);
    let outsider = Address::generate(&env);

    let result = AuthMatrix::record_signature(&env, &escrow, Operation::Approve, &outsider);
    assert_eq!(result, Err(EscrowError::NotAuthorized));
}

#[test]
fn test_record_signature_ineligible_role_rejected() {
    let env = Env::default();
    // Restrict Approve to only Depositor and Beneficiary.
    let (escrow, depositor, beneficiary, arbiter) = three_party_escrow(&env);
    AuthMatrix::set_quorum(
        &env,
        Operation::Approve,
        QuorumRule {
            required: 1,
            eligible: roles_vec(&env, &[Role::Depositor, Role::Beneficiary]),
        },
    )
    .unwrap();
    // Arbiter is a party but not eligible for this custom quorum.
    let result = AuthMatrix::record_signature(&env, &escrow, Operation::Approve, &arbiter);
    assert_eq!(result, Err(EscrowError::NotAuthorized));
    // Depositor should still be eligible.
    assert!(AuthMatrix::record_signature(&env, &escrow, Operation::Approve, &depositor).is_ok());
}

#[test]
fn test_record_signature_duplicate_rejected() {
    let env = Env::default();
    let (escrow, depositor, ..) = three_party_escrow(&env);

    AuthMatrix::record_signature(&env, &escrow, Operation::Approve, &depositor).unwrap();
    let result = AuthMatrix::record_signature(&env, &escrow, Operation::Approve, &depositor);
    assert_eq!(result, Err(EscrowError::AlreadySigned));
}

#[test]
fn test_record_signature_returns_false_before_quorum() {
    let env = Env::default();
    let (escrow, depositor, beneficiary, ..) = three_party_escrow(&env);
    // Release needs 2-of-3.
    let first =
        AuthMatrix::record_signature(&env, &escrow, Operation::Release, &depositor).unwrap();
    assert!(!first, "first signature should not reach quorum");
    // Second signature hits quorum.
    let second =
        AuthMatrix::record_signature(&env, &escrow, Operation::Release, &beneficiary).unwrap();
    assert!(second, "second signature should reach 2-of-3 quorum");
}

#[test]
fn test_signature_count_reflects_recorded_sigs() {
    let env = Env::default();
    let (escrow, depositor, beneficiary, arbiter) = three_party_escrow(&env);

    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow.id, &Operation::Cancel),
        0
    );
    AuthMatrix::record_signature(&env, &escrow, Operation::Cancel, &depositor).unwrap();
    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow.id, &Operation::Cancel),
        1
    );
    AuthMatrix::record_signature(&env, &escrow, Operation::Cancel, &beneficiary).unwrap();
    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow.id, &Operation::Cancel),
        2
    );
}

#[test]
fn test_has_signed_reflects_signatures() {
    let env = Env::default();
    let (escrow, depositor, beneficiary, ..) = three_party_escrow(&env);

    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Appeal,
        &depositor
    ));
    AuthMatrix::record_signature(&env, &escrow, Operation::Appeal, &depositor).unwrap();
    assert!(AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Appeal,
        &depositor
    ));
    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Appeal,
        &beneficiary
    ));
}

// ─── clear_signatures ────────────────────────────────────────────────────────

#[test]
fn test_clear_signatures_resets_state() {
    let env = Env::default();
    let (escrow, depositor, beneficiary, arbiter) = three_party_escrow(&env);

    AuthMatrix::record_signature(&env, &escrow, Operation::Release, &depositor).unwrap();
    AuthMatrix::record_signature(&env, &escrow, Operation::Release, &beneficiary).unwrap();

    // Count should be 2 before clear.
    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow.id, &Operation::Release),
        2
    );
    assert!(AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Release,
        &depositor
    ));

    AuthMatrix::clear_signatures(&env, &escrow, &Operation::Release);

    // After clear, count = 0 and all signer flags are removed.
    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow.id, &Operation::Release),
        0
    );
    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Release,
        &depositor
    ));
    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Release,
        &beneficiary
    ));
    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Release,
        &arbiter
    ));
}

// ─── is_eligible ─────────────────────────────────────────────────────────────

#[test]
fn test_is_eligible_matches_quorum() {
    let env = Env::default();
    let (escrow, depositor, beneficiary, arbiter) = three_party_escrow(&env);

    // Default Dispute: only depositor and beneficiary.
    assert!(AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Dispute,
        &depositor
    ));
    assert!(AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Dispute,
        &beneficiary
    ));
    assert!(!AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Dispute,
        &arbiter
    ));

    // Default Release: all three eligible.
    assert!(AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Release,
        &depositor
    ));
    assert!(AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Release,
        &beneficiary
    ));
    assert!(AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Release,
        &arbiter
    ));

    // Outsider is never eligible.
    let outsider = Address::generate(&env);
    assert!(!AuthMatrix::is_eligible(
        &env,
        &escrow,
        &Operation::Release,
        &outsider
    ));
}

// ─── Quorum rule scenarios ────────────────────────────────────────────────────

#[test]
fn test_dispute_arbiter_cannot_sign_by_default() {
    let env = Env::default();
    let (escrow, _depositor, _beneficiary, arbiter) = three_party_escrow(&env);

    let result = AuthMatrix::record_signature(&env, &escrow, Operation::Dispute, &arbiter);
    assert_eq!(result, Err(EscrowError::NotAuthorized));
}

#[test]
fn test_cancel_unanimous_requires_all_three() {
    let env = Env::default();
    let (escrow, depositor, beneficiary, arbiter) = three_party_escrow(&env);

    let r1 = AuthMatrix::record_signature(&env, &escrow, Operation::Cancel, &depositor).unwrap();
    assert!(!r1, "1-of-3 not yet unanimous");
    let r2 = AuthMatrix::record_signature(&env, &escrow, Operation::Cancel, &beneficiary).unwrap();
    assert!(!r2, "2-of-3 not yet unanimous");
    let r3 = AuthMatrix::record_signature(&env, &escrow, Operation::Cancel, &arbiter).unwrap();
    assert!(r3, "3-of-3 should be unanimous");
}

#[test]
fn test_release_2_of_3_exact_boundary() {
    let env = Env::default();
    let (escrow, depositor, _beneficiary, arbiter) = three_party_escrow(&env);

    // Depositor + Arbiter = 2 of 3 → quorum.
    let r1 = AuthMatrix::record_signature(&env, &escrow, Operation::Release, &depositor).unwrap();
    assert!(!r1);
    let r2 = AuthMatrix::record_signature(&env, &escrow, Operation::Release, &arbiter).unwrap();
    assert!(r2);
}

#[test]
fn test_independent_operations_do_not_share_state() {
    let env = Env::default();
    let (escrow, depositor, ..) = three_party_escrow(&env);

    // Signing for Approve should not affect Release count.
    AuthMatrix::record_signature(&env, &escrow, Operation::Approve, &depositor).unwrap();

    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow.id, &Operation::Release),
        0
    );
    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow.id,
        &Operation::Release,
        &depositor
    ));
}

#[test]
fn test_operations_across_different_escrows_are_independent() {
    let env = Env::default();
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let arbiter = Address::generate(&env);

    // Two escrows — same parties, different ids.
    let mut escrow_a = make_escrow(
        &env,
        depositor.clone(),
        beneficiary.clone(),
        arbiter.clone(),
    );
    escrow_a.id = BytesN::from_array(&env, &[0xAA; 32]);
    let mut escrow_b = make_escrow(
        &env,
        depositor.clone(),
        beneficiary.clone(),
        arbiter.clone(),
    );
    escrow_b.id = BytesN::from_array(&env, &[0xBB; 32]);

    AuthMatrix::record_signature(&env, &escrow_a, Operation::Release, &depositor).unwrap();

    // Escrow B should have zero count even though depositor signed for A.
    assert_eq!(
        AuthMatrix::signature_count(&env, &escrow_b.id, &Operation::Release),
        0
    );
    assert!(!AuthMatrix::has_signed(
        &env,
        &escrow_b.id,
        &Operation::Release,
        &depositor
    ));
}
