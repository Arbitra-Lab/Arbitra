#![no_std]
#![allow(clippy::too_many_arguments)]

//! Escrow Contract
//!
//! Manages security deposit escrows with 2-of-3 multi-sig release mechanism.
//! Supports dispute resolution with arbiter involvement.

pub mod access;
pub mod auth_matrix;
pub mod case;
pub mod contract_ref;
pub mod circuit_breaker;
pub mod dispute;
pub mod errors;
pub mod escrow_impl;
pub mod event_index;
pub mod events;
pub mod rate_limit;
pub mod storage;
pub mod time_lock;
pub mod types;
pub mod upgrade;

#[cfg(test)]
mod tests;

#[cfg(test)]
mod tests_auth_matrix;

#[cfg(test)]
mod tests_contract_ref;

#[cfg(test)]
mod tests_event_index;

#[cfg(test)]
mod tests_rate_limit;

#[cfg(test)]
mod tests_rbac;

#[cfg(test)]
mod tests_time_lock;
mod tests_circuit_breaker;

// Re-export public APIs
pub use access::AccessControl;
pub use auth_matrix::{AuthMatrix, Operation, QuorumRule, Role};
pub use case::{Case, CaseStatus};
pub use contract_ref::{ContractRefError, ContractRegistry, ContractRef};
pub use circuit_breaker::CircuitBreaker;
pub use dispute::DisputeHandler;
pub use errors::EscrowError;
pub use escrow_impl::EscrowContract;
pub use event_index::{EventIndex, EventRecord, EventType, IndexKey};
pub use storage::EscrowStorage;
pub use time_lock::{TimeLock, TimeLockError, TimeLockManager};
pub use types::{DataKey, Escrow, EscrowStatus, ReleaseApproval, TimeoutConfig};
pub use types::{
    CircuitBreakerConfig, CircuitBreakerState, CircuitState, DataKey, Escrow, EscrowStatus,
    PendingPayout, ReleaseApproval, TimeoutConfig,
};
