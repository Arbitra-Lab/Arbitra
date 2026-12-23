//! Contract authorization matrix with per-operation quorum enforcement.
//!
//! # Design
//!
//! The existing escrow model uses a binary 2-of-3 multi-sig for release
//! approvals.  This module generalises that into a **per-operation quorum
//! matrix** so each operation can require a different signature set:
//!
//! | Operation  | Default quorum  | Signers                              |
//! |------------|-----------------|--------------------------------------|
//! | Approve    | 1-of-3          | depositor, beneficiary, or arbiter   |
//! | Release    | 2-of-3          | any two of the three parties         |
//! | Dispute    | 1-of-2          | depositor or beneficiary only        |
//! | Appeal     | 1-of-3          | any party                            |
//! | Cancel     | unanimous (3-of-3) | all three parties must agree      |
//!
//! Quorums are expressed as `QuorumRule { required: u32, eligible: Vec<Role> }`.
//!
//! ## Storage
//!
//! An operator (system admin) can override the default quorum for any
//! operation by calling `AuthMatrix::set_quorum`.  The override is stored
//! per-contract (not per-escrow) under `AuthMatrixKey::Quorum(operation)`.
//! When no override exists the defaults from the table above apply.
//!
//! ## Signing mechanics
//!
//! Each `AuthMatrix::record_signature` call:
//!   1. Validates the signer is in the eligible set for the operation.
//!   2. Guards against duplicate signatures.
//!   3. Increments the per-(escrow, operation) signature counter.
//!   4. Returns `Ok(true)` once `counter >= required`, indicating quorum.
//!
//! The caller is responsible for `signer.require_auth()` **before** calling
//! `record_signature` — following the same checks-effects-interactions pattern
//! used elsewhere in this contract.

use soroban_sdk::{contracttype, Address, BytesN, Env, Vec};

use crate::errors::EscrowError;
use crate::types::Escrow;

// ─── Public types ──────────────────────────────────────────────────────────────

/// The five escrow operations that require quorum-based authorization.
#[derive(Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[contracttype]
pub enum Operation {
    /// Any party may signal readiness to proceed (e.g. pre-approval signal).
    Approve,
    /// Release funds to beneficiary or refund to depositor.
    Release,
    /// Raise a formal dispute, freezing fund movement.
    Dispute,
    /// Appeal a resolved dispute.
    Appeal,
    /// Cancel the escrow entirely and refund the depositor.
    Cancel,
}

/// Role in the escrow 3-party structure.
#[derive(Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[contracttype]
pub enum Role {
    Depositor,
    Beneficiary,
    Arbiter,
}

/// A quorum rule: how many signatures are required, and from which roles.
///
/// `required` must be ≤ `eligible.len()`.  Setting `required == eligible.len()`
/// produces a unanimous quorum.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct QuorumRule {
    /// Minimum number of distinct eligible signers required.
    pub required: u32,
    /// Set of roles whose signatures count towards this operation.
    pub eligible: Vec<Role>,
}

/// Storage keys for the authorization matrix.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum AuthMatrixKey {
    /// Per-operation quorum override (instance storage).
    Quorum(Operation),
    /// Per-(escrow, operation) signature counter (persistent storage).
    SigCount(BytesN<32>, Operation),
    /// Per-(escrow, operation, signer-address) duplicate-prevention flag
    /// (persistent storage).
    SigFlag(BytesN<32>, Operation, Address),
}

// ─── Default quorum rules ─────────────────────────────────────────────────────

fn all_roles(env: &Env) -> Vec<Role> {
    let mut v = Vec::new(env);
    v.push_back(Role::Depositor);
    v.push_back(Role::Beneficiary);
    v.push_back(Role::Arbiter);
    v
}

fn primary_roles(env: &Env) -> Vec<Role> {
    let mut v = Vec::new(env);
    v.push_back(Role::Depositor);
    v.push_back(Role::Beneficiary);
    v
}

/// Return the built-in default quorum for `op`.
pub fn default_quorum(env: &Env, op: &Operation) -> QuorumRule {
    match op {
        Operation::Approve => QuorumRule {
            required: 1,
            eligible: all_roles(env),
        },
        Operation::Release => QuorumRule {
            required: 2,
            eligible: all_roles(env),
        },
        Operation::Dispute => QuorumRule {
            required: 1,
            eligible: primary_roles(env),
        },
        Operation::Appeal => QuorumRule {
            required: 1,
            eligible: all_roles(env),
        },
        Operation::Cancel => QuorumRule {
            required: 3,
            eligible: all_roles(env),
        },
    }
}

// ─── Role resolution ──────────────────────────────────────────────────────────

/// Resolve the `Role` of `caller` within `escrow`, or return `None` if the
/// caller is not a party.
pub fn caller_role(escrow: &Escrow, caller: &Address) -> Option<Role> {
    if *caller == escrow.depositor {
        Some(Role::Depositor)
    } else if *caller == escrow.beneficiary {
        Some(Role::Beneficiary)
    } else if *caller == escrow.arbiter {
        Some(Role::Arbiter)
    } else {
        None
    }
}

// ─── AuthMatrix API ───────────────────────────────────────────────────────────

/// Authorization matrix engine.
pub struct AuthMatrix;

impl AuthMatrix {
    // ── Admin: quorum configuration ───────────────────────────────────────────

    /// Override the quorum rule for `op`.
    ///
    /// Only the system admin should call this (caller must enforce that before
    /// calling here).  Stored in **instance** storage so it applies globally.
    ///
    /// # Errors
    /// - `InvalidState` if `rule.required == 0`.
    /// - `InvalidState` if `rule.required > rule.eligible.len()`.
    pub fn set_quorum(env: &Env, op: Operation, rule: QuorumRule) -> Result<(), EscrowError> {
        if rule.required == 0 || rule.required > rule.eligible.len() {
            return Err(EscrowError::InvalidState);
        }
        env.storage()
            .instance()
            .set(&AuthMatrixKey::Quorum(op), &rule);
        Ok(())
    }

    /// Retrieve the active quorum rule for `op` (override or default).
    pub fn get_quorum(env: &Env, op: &Operation) -> QuorumRule {
        env.storage()
            .instance()
            .get::<_, QuorumRule>(&AuthMatrixKey::Quorum(op.clone()))
            .unwrap_or_else(|| default_quorum(env, op))
    }

    // ── Per-escrow signature tracking ─────────────────────────────────────────

    /// Record a signature from `signer` for `op` on `escrow_id`.
    ///
    /// # Steps
    /// 1. Load the active quorum rule.
    /// 2. Confirm `signer` has an eligible role.
    /// 3. Reject duplicate signatures.
    /// 4. Increment counter.
    /// 5. Return `Ok(true)` when quorum is reached, `Ok(false)` otherwise.
    ///
    /// **Callers must call `signer.require_auth()` before this function.**
    ///
    /// # Errors
    /// - `NotAuthorized` if the signer's role is not eligible for the operation.
    /// - `AlreadySigned` if this signer has already recorded a signature for
    ///   this (escrow, operation) pair.
    pub fn record_signature(
        env: &Env,
        escrow: &Escrow,
        op: Operation,
        signer: &Address,
    ) -> Result<bool, EscrowError> {
        // 1. Active quorum rule.
        let rule = Self::get_quorum(env, &op);

        // 2. Role check.
        let role = caller_role(escrow, signer).ok_or(EscrowError::NotAuthorized)?;
        let mut role_eligible = false;
        for i in 0..rule.eligible.len() {
            if rule.eligible.get(i).unwrap() == role {
                role_eligible = true;
                break;
            }
        }
        if !role_eligible {
            return Err(EscrowError::NotAuthorized);
        }

        // 3. Duplicate guard.
        let flag_key = AuthMatrixKey::SigFlag(escrow.id.clone(), op.clone(), signer.clone());
        let already: bool = env
            .storage()
            .persistent()
            .get::<_, bool>(&flag_key)
            .unwrap_or(false);
        if already {
            return Err(EscrowError::AlreadySigned);
        }

        // 4. Mark signer and increment counter.
        env.storage().persistent().set(&flag_key, &true);
        let count_key = AuthMatrixKey::SigCount(escrow.id.clone(), op.clone());
        let count: u32 = env
            .storage()
            .persistent()
            .get::<_, u32>(&count_key)
            .unwrap_or(0);
        let new_count = count + 1;
        env.storage().persistent().set(&count_key, &new_count);

        // 5. Quorum reached?
        Ok(new_count >= rule.required)
    }

    /// Return the current signature count for `(escrow_id, op)`.
    pub fn signature_count(env: &Env, escrow_id: &BytesN<32>, op: &Operation) -> u32 {
        let key = AuthMatrixKey::SigCount(escrow_id.clone(), op.clone());
        env.storage().persistent().get::<_, u32>(&key).unwrap_or(0)
    }

    /// Return `true` if `signer` has already recorded a signature for
    /// `(escrow_id, op)`.
    pub fn has_signed(env: &Env, escrow_id: &BytesN<32>, op: &Operation, signer: &Address) -> bool {
        let key = AuthMatrixKey::SigFlag(escrow_id.clone(), op.clone(), signer.clone());
        env.storage()
            .persistent()
            .get::<_, bool>(&key)
            .unwrap_or(false)
    }

    /// Clear all signature state for `(escrow_id, op)` across all three
    /// potential signers (depositor, beneficiary, arbiter).
    ///
    /// Call this after an operation reaches quorum and executes so the slot
    /// is clean for a potential retry cycle (e.g. a re-funded escrow).
    pub fn clear_signatures(env: &Env, escrow: &Escrow, op: &Operation) {
        let count_key = AuthMatrixKey::SigCount(escrow.id.clone(), op.clone());
        env.storage().persistent().remove(&count_key);

        for signer in &[&escrow.depositor, &escrow.beneficiary, &escrow.arbiter] {
            let flag_key = AuthMatrixKey::SigFlag(escrow.id.clone(), op.clone(), (*signer).clone());
            env.storage().persistent().remove(&flag_key);
        }
    }

    // ── Convenience: enforce quorum without storing signatures ────────────────

    /// Stateless check: is `signer` eligible to participate in `op`?
    ///
    /// Does **not** record a signature or modify any state.  Useful for
    /// read-only validation and UI helpers.
    pub fn is_eligible(env: &Env, escrow: &Escrow, op: &Operation, signer: &Address) -> bool {
        let rule = Self::get_quorum(env, op);
        match caller_role(escrow, signer) {
            None => false,
            Some(role) => {
                for i in 0..rule.eligible.len() {
                    if rule.eligible.get(i).unwrap() == role {
                        return true;
                    }
                }
                false
            }
        }
    }
}
