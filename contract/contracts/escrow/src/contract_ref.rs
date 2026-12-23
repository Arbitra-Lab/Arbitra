//! Cross-contract referencing with version compatibility checks (Issue #598).
//!
//! # Design
//!
//! Any contract in the Arbitra protocol may need to hold a stable reference to
//! another deployed contract — for example, an `arbitra_agreement` escrow that
//! points at the `escrow` contract it was created from, or a `dispute_resolution`
//! instance that references its case registry.
//!
//! A naive `Address` reference gives no safety guarantee: the target contract
//! could be upgraded to an incompatible interface.  This module adds a thin
//! compatibility layer:
//!
//! ## ContractRef — the reference record
//!
//! ```text
//! ContractRef {
//!     contract_id : Address      // the target contract address
//!     min_version : u32          // minimum acceptable semantic version
//!     max_version : u32          // maximum acceptable semantic version (0 = unbounded)
//!     label       : String       // human-readable name ("escrow", "dispute_resolution", …)
//! }
//! ```
//!
//! Storing this in persistent storage (keyed by `ContractRefKey::Ref(label)`)
//! lets any module look up a reference by name and validate it before making a
//! cross-contract call.
//!
//! ## Version handshake
//!
//! Before making a cross-contract call the caller invokes
//! `ContractRegistry::validate_ref`, which:
//!
//! 1. Loads the stored `ContractRef`.
//! 2. Calls `contract_version()` on the target contract via
//!    `env.invoke_contract`.
//! 3. Checks `min_version <= reported_version` and, if `max_version > 0`,
//!    `reported_version <= max_version`.
//! 4. Returns `Err(ContractRefError::VersionMismatch)` if the check fails,
//!    so the caller can abort before any state mutation.
//!
//! ## Error propagation
//!
//! All cross-contract call helpers return `Result<T, ContractRefError>`.
//! `ContractRefError` maps directly to `EscrowError::ContractRefError` (a new
//! variant) so errors propagate all the way back to the outer transaction
//! without leaving partial state: the caller must check the result before
//! performing any escrow mutations.
//!
//! ## Storage layout
//!
//! | Key                          | Type          | Storage   |
//! |------------------------------|---------------|-----------|
//! | `ContractRefKey::Ref(label)` | `ContractRef` | persistent|
//! | `ContractRefKey::All`        | `Vec<String>` | persistent|
//!
//! `ContractRefKey::All` keeps an ordered list of registered labels so callers
//! can enumerate all stored references without knowing labels in advance.

use soroban_sdk::{contracttype, Address, Env, String, Vec};

// ─── Error type ───────────────────────────────────────────────────────────────

/// Errors specific to cross-contract reference operations.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum ContractRefError {
    /// No reference stored under the requested label.
    RefNotFound = 1,
    /// The target contract reported a version outside the allowed range.
    VersionMismatch = 2,
    /// The cross-contract call to retrieve the target version failed.
    VersionCallFailed = 3,
    /// A reference with this label already exists; use `update_ref`.
    RefAlreadyExists = 4,
    /// The min_version / max_version range is invalid (min > max when max ≠ 0).
    InvalidVersionRange = 5,
    /// Label string is empty.
    EmptyLabel = 6,
}

// ─── Public types ─────────────────────────────────────────────────────────────

/// A versioned reference to another deployed contract.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct ContractRef {
    /// The target contract's deployment address.
    pub contract_id: Address,
    /// Minimum acceptable version (inclusive).  Must be > 0.
    pub min_version: u32,
    /// Maximum acceptable version (inclusive).  Set to 0 for "no upper bound".
    pub max_version: u32,
    /// Human-readable name used as the lookup key.
    pub label: String,
}

/// Storage keys for the contract reference registry.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum ContractRefKey {
    /// A single named reference.
    Ref(String),
    /// Ordered list of all registered labels (for enumeration).
    All,
}

// ─── Version interface ────────────────────────────────────────────────────────

/// Symbol used to call `contract_version()` on the target contract.
/// Every Arbitra contract is expected to expose this no-arg view function.
const VERSION_FN: &str = "contract_version";

// ─── Registry implementation ──────────────────────────────────────────────────

/// Cross-contract reference registry.
pub struct ContractRegistry;

impl ContractRegistry {
    // ── Storage helpers ───────────────────────────────────────────────────────

    fn load_ref(env: &Env, label: &String) -> Option<ContractRef> {
        env.storage()
            .persistent()
            .get::<_, ContractRef>(&ContractRefKey::Ref(label.clone()))
    }

    fn set_ref(env: &Env, cr: &ContractRef) {
        env.storage()
            .persistent()
            .set(&ContractRefKey::Ref(cr.label.clone()), cr);
    }

    fn delete_ref(env: &Env, label: &String) {
        env.storage()
            .persistent()
            .remove(&ContractRefKey::Ref(label.clone()));
    }

    fn get_all_labels(env: &Env) -> Vec<String> {
        env.storage()
            .persistent()
            .get::<_, Vec<String>>(&ContractRefKey::All)
            .unwrap_or_else(|| Vec::new(env))
    }

    fn add_label(env: &Env, label: &String) {
        let mut labels = Self::get_all_labels(env);
        // Only append if not already present.
        for i in 0..labels.len() {
            if labels.get(i).unwrap() == *label {
                return;
            }
        }
        labels.push_back(label.clone());
        env.storage()
            .persistent()
            .set(&ContractRefKey::All, &labels);
    }

    fn remove_label(env: &Env, label: &String) {
        let labels = Self::get_all_labels(env);
        let mut updated = Vec::new(env);
        for i in 0..labels.len() {
            let l = labels.get(i).unwrap();
            if l != *label {
                updated.push_back(l);
            }
        }
        env.storage()
            .persistent()
            .set(&ContractRefKey::All, &updated);
    }

    // ── Public API ────────────────────────────────────────────────────────────

    /// Register a new contract reference.
    ///
    /// # Errors
    /// - `EmptyLabel` — label is an empty string.
    /// - `InvalidVersionRange` — `min_version == 0` or (`max_version > 0` and
    ///   `min_version > max_version`).
    /// - `RefAlreadyExists` — a reference with this label is already stored.
    pub fn register_ref(
        env: &Env,
        contract_id: Address,
        label: String,
        min_version: u32,
        max_version: u32,
    ) -> Result<(), ContractRefError> {
        if label.is_empty() {
            return Err(ContractRefError::EmptyLabel);
        }
        if min_version == 0 || (max_version > 0 && min_version > max_version) {
            return Err(ContractRefError::InvalidVersionRange);
        }
        if Self::load_ref(env, &label).is_some() {
            return Err(ContractRefError::RefAlreadyExists);
        }

        let cr = ContractRef {
            contract_id,
            min_version,
            max_version,
            label: label.clone(),
        };
        Self::set_ref(env, &cr);
        Self::add_label(env, &label);
        Ok(())
    }

    /// Update an existing contract reference (e.g. after the target is upgraded).
    ///
    /// # Errors
    /// - `RefNotFound` — no reference stored under `label`.
    /// - `EmptyLabel`, `InvalidVersionRange` — same as `register_ref`.
    pub fn update_ref(
        env: &Env,
        contract_id: Address,
        label: String,
        min_version: u32,
        max_version: u32,
    ) -> Result<(), ContractRefError> {
        if label.is_empty() {
            return Err(ContractRefError::EmptyLabel);
        }
        if min_version == 0 || (max_version > 0 && min_version > max_version) {
            return Err(ContractRefError::InvalidVersionRange);
        }
        if Self::load_ref(env, &label).is_none() {
            return Err(ContractRefError::RefNotFound);
        }

        let cr = ContractRef {
            contract_id,
            min_version,
            max_version,
            label,
        };
        Self::set_ref(env, &cr);
        Ok(())
    }

    /// Remove a stored reference.
    ///
    /// # Errors
    /// - `RefNotFound` — no reference stored under `label`.
    pub fn remove_ref(env: &Env, label: &String) -> Result<(), ContractRefError> {
        if Self::load_ref(env, label).is_none() {
            return Err(ContractRefError::RefNotFound);
        }
        Self::delete_ref(env, label);
        Self::remove_label(env, label);
        Ok(())
    }

    /// Retrieve a stored reference without validating the target's version.
    ///
    /// # Errors
    /// - `RefNotFound` — no reference stored under `label`.
    pub fn get_ref(env: &Env, label: &String) -> Result<ContractRef, ContractRefError> {
        Self::load_ref(env, label).ok_or(ContractRefError::RefNotFound)
    }

    /// Return all registered labels.
    pub fn list_refs(env: &Env) -> Vec<String> {
        Self::get_all_labels(env)
    }

    /// Validate that the target contract for `label` reports a version within
    /// the stored `[min_version, max_version]` range.
    ///
    /// This performs a live cross-contract call to `contract_version()` on the
    /// target.  Call this before any cross-contract state mutation so that a
    /// version mismatch aborts before partial state is written.
    ///
    /// # Errors
    /// - `RefNotFound` — no reference stored under `label`.
    /// - `VersionCallFailed` — the cross-contract call panicked or the target
    ///   does not expose `contract_version()`.
    /// - `VersionMismatch` — the reported version is outside `[min, max]`.
    pub fn validate_ref(env: &Env, label: &String) -> Result<u32, ContractRefError> {
        let cr = Self::load_ref(env, label).ok_or(ContractRefError::RefNotFound)?;

        // Attempt to call `contract_version()` on the target.
        let version: u32 = env
            .try_invoke_contract::<u32, ()>(
                &cr.contract_id,
                &soroban_sdk::Symbol::new(env, VERSION_FN),
                soroban_sdk::Vec::new(env),
            )
            .map_err(|_| ContractRefError::VersionCallFailed)?
            .map_err(|_| ContractRefError::VersionCallFailed)?;

        // Range check.
        if version < cr.min_version {
            return Err(ContractRefError::VersionMismatch);
        }
        if cr.max_version > 0 && version > cr.max_version {
            return Err(ContractRefError::VersionMismatch);
        }

        Ok(version)
    }

    /// Convenience wrapper: validate the reference and, if it passes, return
    /// the target `Address` ready for a cross-contract call.
    ///
    /// Pattern for callers:
    /// ```ignore
    /// let target = ContractRegistry::validated_address(env, &label)?;
    /// let result: MyReturnType = env.invoke_contract(&target, &symbol, args);
    /// ```
    ///
    /// # Errors
    /// Same as `validate_ref`.
    pub fn validated_address(env: &Env, label: &String) -> Result<Address, ContractRefError> {
        Self::validate_ref(env, label)?;
        let cr = Self::load_ref(env, label).ok_or(ContractRefError::RefNotFound)?;
        Ok(cr.contract_id)
    }
}
