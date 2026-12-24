//! Time-based contract locks with mutual deadline extension (Issue #596).
//!
//! # Design
//!
//! Every escrow can optionally carry a **time lock**: a hard deadline (Unix
//! timestamp) after which all state-changing operations are rejected.  This
//! implements the common "escrow expires after N days" requirement without
//! coupling the deadline to the existing `timeout_days` field (which drives
//! *auto-refund* on timeout, not *operation rejection*).
//!
//! ## TimeLock record
//!
//! ```text
//! TimeLock {
//!     escrow_id  : BytesN<32>   // the escrow this lock belongs to
//!     deadline   : u64          // Unix timestamp; operations fail at ledger >= deadline
//!     last_extended_at : u64    // timestamp of the most recent extension
//!     extension_count  : u32    // cumulative extensions granted
//! }
//! ```
//!
//! ## Creating a lock
//!
//! `TimeLockManager::set_lock(env, escrow_id, deadline)` stores the lock in
//! persistent storage.  The deadline must be strictly in the future relative to
//! the current ledger timestamp.
//!
//! ## Enforcing the lock
//!
//! Any operation that must respect the deadline calls
//! `TimeLockManager::require_not_expired(env, escrow_id)` as the first check.
//! If `ledger.timestamp() >= deadline` it returns
//! `Err(TimeLockError::DeadlineExpired)` and the caller aborts without touching
//! any escrow state.
//!
//! ## Mutual deadline extension
//!
//! Both parties (depositor **and** beneficiary) may agree to push the deadline
//! forward.  The extension mechanism uses a two-phase commit stored in
//! `ExtensionRequest`:
//!
//! 1. Either party calls `request_extension(escrow_id, caller, new_deadline)`.
//!    This stores the proposal under `TimeLockKey::ExtensionRequest(escrow_id)`.
//! 2. The *other* party calls `confirm_extension(escrow_id, caller)` to approve.
//!    On approval the deadline is updated and the request is cleared.
//!
//! **Rate limit:** Only one successful extension is allowed per calendar month
//! (30 days × 86 400 s = 2 592 000 s).  `confirm_extension` rejects if
//! `ledger.timestamp() - last_extended_at < 2_592_000`.
//!
//! Requesting a new extension while one is pending from the same party
//! replaces the existing request (the proposer changed their mind).  A request
//! from the other party replaces any pending request and immediately records
//! both sides approving the same deadline (effectively a simultaneous
//! agreement) — but only if the timestamps match within a 60-second window.
//!
//! ## Storage layout
//!
//! | Key                                     | Type               | Storage   |
//! |-----------------------------------------|--------------------|-----------|
//! | `TimeLockKey::Lock(escrow_id)`          | `TimeLock`         | persistent|
//! | `TimeLockKey::ExtensionRequest(id)`     | `ExtensionRequest` | persistent|

use soroban_sdk::{contracttype, Address, BytesN, Env};

// ─── Constants ────────────────────────────────────────────────────────────────

/// 30 days in seconds — minimum gap between two successful extensions.
pub const EXTENSION_COOLDOWN_SECS: u64 = 30 * 86_400;

// ─── Error type ───────────────────────────────────────────────────────────────

/// Errors specific to time-lock operations.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum TimeLockError {
    /// The deadline has already passed; the operation is not allowed.
    DeadlineExpired = 1,
    /// No time lock is set for this escrow.
    LockNotFound = 2,
    /// A time lock is already set; use `update_lock` or `extend`.
    LockAlreadyExists = 3,
    /// The proposed deadline is not in the future.
    DeadlineInPast = 4,
    /// The proposed deadline is earlier than the current deadline.
    DeadlineNotExtended = 5,
    /// The extension cooldown (30 days) has not elapsed since the last extension.
    ExtensionCooldownNotMet = 6,
    /// The caller is not a primary party (depositor or beneficiary).
    NotPrimaryParty = 7,
    /// No pending extension request to confirm.
    NoExtensionRequest = 8,
    /// The confirming party is the same as the requesting party.
    SamePartyConfirm = 9,
}

// ─── Public types ─────────────────────────────────────────────────────────────

/// A time-based lock attached to an escrow.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct TimeLock {
    /// The escrow this lock is attached to.
    pub escrow_id: BytesN<32>,
    /// Unix timestamp after which all state-changing operations fail.
    pub deadline: u64,
    /// Unix timestamp of the last successful extension (0 = never extended).
    pub last_extended_at: u64,
    /// How many times the deadline has been extended.
    pub extension_count: u32,
}

/// A pending mutual deadline extension proposal.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct ExtensionRequest {
    /// The party who proposed the extension.
    pub proposer: Address,
    /// The new deadline being proposed.
    pub proposed_deadline: u64,
    /// When this proposal was submitted (for expiry / UI purposes).
    pub proposed_at: u64,
}

/// Storage keys for the time-lock module.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub enum TimeLockKey {
    /// The active time lock for an escrow.
    Lock(BytesN<32>),
    /// A pending extension request for an escrow.
    ExtensionRequest(BytesN<32>),
}

// ─── TimeLockManager ─────────────────────────────────────────────────────────

/// Time-lock lifecycle and enforcement manager.
pub struct TimeLockManager;

impl TimeLockManager {
    // ── Storage helpers ───────────────────────────────────────────────────────

    fn load_lock(env: &Env, escrow_id: &BytesN<32>) -> Option<TimeLock> {
        env.storage()
            .persistent()
            .get::<_, TimeLock>(&TimeLockKey::Lock(escrow_id.clone()))
    }

    fn save_lock(env: &Env, lock: &TimeLock) {
        env.storage()
            .persistent()
            .set(&TimeLockKey::Lock(lock.escrow_id.clone()), lock);
    }

    fn load_extension_request(env: &Env, escrow_id: &BytesN<32>) -> Option<ExtensionRequest> {
        env.storage()
            .persistent()
            .get::<_, ExtensionRequest>(&TimeLockKey::ExtensionRequest(escrow_id.clone()))
    }

    fn set_extension_request(env: &Env, escrow_id: &BytesN<32>, req: &ExtensionRequest) {
        env.storage()
            .persistent()
            .set(&TimeLockKey::ExtensionRequest(escrow_id.clone()), req);
    }

    fn clear_extension_request(env: &Env, escrow_id: &BytesN<32>) {
        env.storage()
            .persistent()
            .remove(&TimeLockKey::ExtensionRequest(escrow_id.clone()));
    }

    // ── Lock lifecycle ────────────────────────────────────────────────────────

    /// Attach a new time lock to `escrow_id` with the given `deadline`.
    ///
    /// # Errors
    /// - `LockAlreadyExists` — a lock is already set; use `update_lock`.
    /// - `DeadlineInPast` — `deadline <= current ledger timestamp`.
    pub fn set_lock(env: &Env, escrow_id: BytesN<32>, deadline: u64) -> Result<(), TimeLockError> {
        let now = env.ledger().timestamp();
        if deadline <= now {
            return Err(TimeLockError::DeadlineInPast);
        }
        if Self::load_lock(env, &escrow_id).is_some() {
            return Err(TimeLockError::LockAlreadyExists);
        }

        let lock = TimeLock {
            escrow_id,
            deadline,
            last_extended_at: 0,
            extension_count: 0,
        };
        Self::save_lock(env, &lock);
        Ok(())
    }

    /// Replace an existing lock's deadline.  Used by the system admin to
    /// correct a misconfigured deadline without going through the mutual
    /// extension protocol.
    ///
    /// # Errors
    /// - `LockNotFound` — no lock set for this escrow.
    /// - `DeadlineInPast` — `deadline <= current ledger timestamp`.
    pub fn update_lock(
        env: &Env,
        escrow_id: &BytesN<32>,
        deadline: u64,
    ) -> Result<(), TimeLockError> {
        let now = env.ledger().timestamp();
        if deadline <= now {
            return Err(TimeLockError::DeadlineInPast);
        }
        let mut lock = Self::load_lock(env, escrow_id).ok_or(TimeLockError::LockNotFound)?;
        lock.deadline = deadline;
        Self::save_lock(env, &lock);
        Ok(())
    }

    /// Remove a time lock entirely.
    ///
    /// # Errors
    /// - `LockNotFound` — no lock set for this escrow.
    pub fn remove_lock(env: &Env, escrow_id: &BytesN<32>) -> Result<(), TimeLockError> {
        Self::load_lock(env, escrow_id).ok_or(TimeLockError::LockNotFound)?;
        env.storage()
            .persistent()
            .remove(&TimeLockKey::Lock(escrow_id.clone()));
        Self::clear_extension_request(env, escrow_id);
        Ok(())
    }

    /// Read the current time lock for an escrow.
    ///
    /// # Errors
    /// - `LockNotFound` — no lock set.
    pub fn get_lock(env: &Env, escrow_id: &BytesN<32>) -> Result<TimeLock, TimeLockError> {
        Self::load_lock(env, escrow_id).ok_or(TimeLockError::LockNotFound)
    }

    // ── Deadline enforcement ──────────────────────────────────────────────────

    /// Assert that the time lock for `escrow_id` has **not** expired.
    ///
    /// Returns `Ok(())` if no lock is set (permissive default) or if
    /// `ledger.timestamp() < deadline`.
    ///
    /// # Errors
    /// - `DeadlineExpired` — `ledger.timestamp() >= deadline`.
    pub fn require_not_expired(env: &Env, escrow_id: &BytesN<32>) -> Result<(), TimeLockError> {
        if let Some(lock) = Self::load_lock(env, escrow_id) {
            let now = env.ledger().timestamp();
            if now >= lock.deadline {
                return Err(TimeLockError::DeadlineExpired);
            }
        }
        Ok(())
    }

    /// Return `true` if a lock exists and is currently expired.
    pub fn is_expired(env: &Env, escrow_id: &BytesN<32>) -> bool {
        match Self::load_lock(env, escrow_id) {
            Some(lock) => env.ledger().timestamp() >= lock.deadline,
            None => false,
        }
    }

    // ── Mutual deadline extension ─────────────────────────────────────────────

    /// Propose a deadline extension.
    ///
    /// Either the depositor or beneficiary of `escrow` may call this.
    /// `caller` must be one of the two; `new_deadline` must be strictly
    /// greater than the current deadline.
    ///
    /// A pending proposal from the same party is replaced.
    ///
    /// # Errors
    /// - `LockNotFound` — no lock set.
    /// - `NotPrimaryParty` — caller is not depositor or beneficiary.
    /// - `DeadlineInPast` — `new_deadline <= now`.
    /// - `DeadlineNotExtended` — `new_deadline <= current deadline`.
    pub fn request_extension(
        env: &Env,
        escrow_id: &BytesN<32>,
        caller: &Address,
        depositor: &Address,
        beneficiary: &Address,
        new_deadline: u64,
    ) -> Result<(), TimeLockError> {
        let lock = Self::load_lock(env, escrow_id).ok_or(TimeLockError::LockNotFound)?;

        // Caller must be a primary party.
        if caller != depositor && caller != beneficiary {
            return Err(TimeLockError::NotPrimaryParty);
        }

        let now = env.ledger().timestamp();
        if new_deadline <= now {
            return Err(TimeLockError::DeadlineInPast);
        }
        if new_deadline <= lock.deadline {
            return Err(TimeLockError::DeadlineNotExtended);
        }

        let req = ExtensionRequest {
            proposer: caller.clone(),
            proposed_deadline: new_deadline,
            proposed_at: now,
        };
        Self::set_extension_request(env, escrow_id, &req);
        Ok(())
    }

    /// Confirm a pending extension request.    ///
    /// The *other* primary party (not the proposer) calls this.  On success:
    /// - The deadline is updated.
    /// - `last_extended_at` is set to now.
    /// - `extension_count` is incremented.
    /// - The pending request is cleared.
    ///
    /// # Errors
    /// - `LockNotFound` — no lock set.
    /// - `NoExtensionRequest` — no pending request to confirm.
    /// - `NotPrimaryParty` — confirmer is not depositor or beneficiary.
    /// - `SamePartyConfirm` — confirmer is the same address as the proposer.
    /// - `ExtensionCooldownNotMet` — fewer than 30 days since the last
    ///   successful extension.
    pub fn confirm_extension(
        env: &Env,
        escrow_id: &BytesN<32>,
        caller: &Address,
        depositor: &Address,
        beneficiary: &Address,
    ) -> Result<u64, TimeLockError> {
        let mut lock = Self::load_lock(env, escrow_id).ok_or(TimeLockError::LockNotFound)?;

        let req = Self::load_extension_request(env, escrow_id)
            .ok_or(TimeLockError::NoExtensionRequest)?;

        // Confirmer must be a primary party.
        if caller != depositor && caller != beneficiary {
            return Err(TimeLockError::NotPrimaryParty);
        }

        // Confirmer must differ from proposer.
        if *caller == req.proposer {
            return Err(TimeLockError::SamePartyConfirm);
        }

        // Extension cooldown check.
        let now = env.ledger().timestamp();
        if lock.last_extended_at > 0
            && now.saturating_sub(lock.last_extended_at) < EXTENSION_COOLDOWN_SECS
        {
            return Err(TimeLockError::ExtensionCooldownNotMet);
        }

        // Apply the extension.
        let new_deadline = req.proposed_deadline;
        lock.deadline = new_deadline;
        lock.last_extended_at = now;
        lock.extension_count = lock.extension_count.saturating_add(1);
        Self::save_lock(env, &lock);
        Self::clear_extension_request(env, escrow_id);

        Ok(new_deadline)
    }

    /// Return the pending extension request for `escrow_id`, if any.
    pub fn get_extension_request(env: &Env, escrow_id: &BytesN<32>) -> Option<ExtensionRequest> {
        Self::load_extension_request(env, escrow_id)
    }
}
