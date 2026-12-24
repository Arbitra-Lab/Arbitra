//! Tests for cross-contract referencing (Issue #598).
//!
//! Covers:
//! - `register_ref` stores a reference and `get_ref` retrieves it.
//! - `register_ref` rejects duplicate labels (RefAlreadyExists).
//! - `register_ref` rejects empty labels (EmptyLabel).
//! - `register_ref` rejects invalid version ranges (InvalidVersionRange).
//! - `update_ref` replaces an existing reference correctly.
//! - `update_ref` rejects an unknown label (RefNotFound).
//! - `remove_ref` deletes a reference and clears it from the label list.
//! - `remove_ref` rejects an unknown label (RefNotFound).
//! - `list_refs` returns all registered labels in insertion order.
//! - `validate_ref` returns VersionCallFailed when the target has no
//!   `contract_version` function (mock contract without that fn).
//! - Version range check: min_version > 0 required.
//! - Version range check: max_version == 0 means unbounded.
//! - `validated_address` propagates errors from `validate_ref`.

use soroban_sdk::{testutils::Address as _, Address, Env, String};

use crate::contract_ref::{ContractRefError, ContractRegistry};

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn label(env: &Env, s: &str) -> String {
    String::from_str(env, s)
}

// ─── register_ref ─────────────────────────────────────────────────────────────

#[test]
fn test_register_ref_stores_and_retrieves() {
    let env = Env::default();
    let target = Address::generate(&env);
    let lbl = label(&env, "escrow");

    ContractRegistry::register_ref(&env, target.clone(), lbl.clone(), 1, 0).unwrap();

    let cr = ContractRegistry::get_ref(&env, &lbl).unwrap();
    assert_eq!(cr.contract_id, target);
    assert_eq!(cr.min_version, 1);
    assert_eq!(cr.max_version, 0);
    assert_eq!(cr.label, lbl);
}

#[test]
fn test_register_ref_duplicate_label_rejected() {
    let env = Env::default();
    let lbl = label(&env, "escrow");
    ContractRegistry::register_ref(&env, Address::generate(&env), lbl.clone(), 1, 0).unwrap();
    let result = ContractRegistry::register_ref(&env, Address::generate(&env), lbl, 1, 0);
    assert_eq!(result, Err(ContractRefError::RefAlreadyExists));
}

#[test]
fn test_register_ref_empty_label_rejected() {
    let env = Env::default();
    let result =
        ContractRegistry::register_ref(&env, Address::generate(&env), label(&env, ""), 1, 0);
    assert_eq!(result, Err(ContractRefError::EmptyLabel));
}

#[test]
fn test_register_ref_zero_min_version_rejected() {
    let env = Env::default();
    let result = ContractRegistry::register_ref(
        &env,
        Address::generate(&env),
        label(&env, "x"),
        0, // min_version == 0 is invalid
        0,
    );
    assert_eq!(result, Err(ContractRefError::InvalidVersionRange));
}

#[test]
fn test_register_ref_min_greater_than_max_rejected() {
    let env = Env::default();
    let result = ContractRegistry::register_ref(
        &env,
        Address::generate(&env),
        label(&env, "x"),
        5, // min > max
        3,
    );
    assert_eq!(result, Err(ContractRefError::InvalidVersionRange));
}

#[test]
fn test_register_ref_min_equals_max_accepted() {
    let env = Env::default();
    // min == max is a pinned version; should be valid.
    let result =
        ContractRegistry::register_ref(&env, Address::generate(&env), label(&env, "pinned"), 2, 2);
    assert!(result.is_ok());
}

// ─── update_ref ───────────────────────────────────────────────────────────────

#[test]
fn test_update_ref_replaces_contract_id_and_version() {
    let env = Env::default();
    let lbl = label(&env, "dispute");
    let old_addr = Address::generate(&env);
    let new_addr = Address::generate(&env);

    ContractRegistry::register_ref(&env, old_addr, lbl.clone(), 1, 5).unwrap();
    ContractRegistry::update_ref(&env, new_addr.clone(), lbl.clone(), 2, 10).unwrap();

    let cr = ContractRegistry::get_ref(&env, &lbl).unwrap();
    assert_eq!(cr.contract_id, new_addr);
    assert_eq!(cr.min_version, 2);
    assert_eq!(cr.max_version, 10);
}

#[test]
fn test_update_ref_unknown_label_rejected() {
    let env = Env::default();
    let result = ContractRegistry::update_ref(
        &env,
        Address::generate(&env),
        label(&env, "nonexistent"),
        1,
        0,
    );
    assert_eq!(result, Err(ContractRefError::RefNotFound));
}

#[test]
fn test_update_ref_invalid_range_rejected() {
    let env = Env::default();
    let lbl = label(&env, "y");
    ContractRegistry::register_ref(&env, Address::generate(&env), lbl.clone(), 1, 0).unwrap();
    let result = ContractRegistry::update_ref(
        &env,
        Address::generate(&env),
        lbl,
        0, // zero min
        0,
    );
    assert_eq!(result, Err(ContractRefError::InvalidVersionRange));
}

// ─── remove_ref ───────────────────────────────────────────────────────────────

#[test]
fn test_remove_ref_deletes_entry() {
    let env = Env::default();
    let lbl = label(&env, "registry");
    ContractRegistry::register_ref(&env, Address::generate(&env), lbl.clone(), 1, 0).unwrap();
    ContractRegistry::remove_ref(&env, &lbl).unwrap();

    let result = ContractRegistry::get_ref(&env, &lbl);
    assert_eq!(result, Err(ContractRefError::RefNotFound));
}

#[test]
fn test_remove_ref_unknown_label_rejected() {
    let env = Env::default();
    let result = ContractRegistry::remove_ref(&env, &label(&env, "ghost"));
    assert_eq!(result, Err(ContractRefError::RefNotFound));
}

// ─── list_refs ────────────────────────────────────────────────────────────────

#[test]
fn test_list_refs_returns_all_labels_in_order() {
    let env = Env::default();
    let labels = ["alpha", "beta", "gamma"];
    for l in labels {
        ContractRegistry::register_ref(&env, Address::generate(&env), label(&env, l), 1, 0)
            .unwrap();
    }

    let listed = ContractRegistry::list_refs(&env);
    assert_eq!(listed.len(), 3);
    for (i, expected) in labels.iter().enumerate() {
        assert_eq!(listed.get(i as u32).unwrap(), label(&env, expected));
    }
}

#[test]
fn test_list_refs_removes_deleted_labels() {
    let env = Env::default();
    let lbl_a = label(&env, "a");
    let lbl_b = label(&env, "b");

    ContractRegistry::register_ref(&env, Address::generate(&env), lbl_a.clone(), 1, 0).unwrap();
    ContractRegistry::register_ref(&env, Address::generate(&env), lbl_b.clone(), 1, 0).unwrap();
    ContractRegistry::remove_ref(&env, &lbl_a).unwrap();

    let listed = ContractRegistry::list_refs(&env);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed.get(0).unwrap(), lbl_b);
}

#[test]
fn test_list_refs_empty_when_no_refs_registered() {
    let env = Env::default();
    assert_eq!(ContractRegistry::list_refs(&env).len(), 0);
}

// ─── validate_ref / version call ──────────────────────────────────────────────

#[test]
fn test_validate_ref_fails_when_target_has_no_version_fn() {
    let env = Env::default();
    // Register a random address that is not a deployed Arbitra contract.
    // Calling contract_version() on it will fail → VersionCallFailed.
    let lbl = label(&env, "mock");
    let fake_contract = Address::generate(&env);
    ContractRegistry::register_ref(&env, fake_contract, lbl.clone(), 1, 0).unwrap();

    let result = ContractRegistry::validate_ref(&env, &lbl);
    assert_eq!(result, Err(ContractRefError::VersionCallFailed));
}

#[test]
fn test_validate_ref_ref_not_found_error() {
    let env = Env::default();
    let result = ContractRegistry::validate_ref(&env, &label(&env, "nothing"));
    assert_eq!(result, Err(ContractRefError::RefNotFound));
}

#[test]
fn test_validated_address_propagates_version_call_failed() {
    let env = Env::default();
    let lbl = label(&env, "addr_test");
    ContractRegistry::register_ref(&env, Address::generate(&env), lbl.clone(), 1, 0).unwrap();
    let result = ContractRegistry::validated_address(&env, &lbl);
    assert_eq!(result, Err(ContractRefError::VersionCallFailed));
}

// ─── get_ref on absent key ────────────────────────────────────────────────────

#[test]
fn test_get_ref_absent_returns_ref_not_found() {
    let env = Env::default();
    let result = ContractRegistry::get_ref(&env, &label(&env, "absent"));
    assert_eq!(result, Err(ContractRefError::RefNotFound));
}

// ─── add_label idempotence ────────────────────────────────────────────────────

#[test]
fn test_duplicate_register_does_not_duplicate_label_in_list() {
    let env = Env::default();
    let lbl = label(&env, "once");
    ContractRegistry::register_ref(&env, Address::generate(&env), lbl.clone(), 1, 0).unwrap();
    // Second register is rejected, so list should still have length 1.
    let _ = ContractRegistry::register_ref(&env, Address::generate(&env), lbl, 1, 0);
    assert_eq!(ContractRegistry::list_refs(&env).len(), 1);
}
