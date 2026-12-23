#![no_std]
#![allow(clippy::too_many_arguments)]

//! Escrow Contract
//!
//! Manages security deposit escrows with 2-of-3 multi-sig release mechanism.
//! Supports dispute resolution with arbiter involvement.

pub mod access;
pub mod case;
pub mod circuit_breaker;
pub mod dispute;
pub mod errors;
pub mod escrow_impl;
pub mod events;
pub mod rate_limit;
pub mod storage;
pub mod types;
pub mod upgrade;

#[cfg(test)]
mod tests;

#[cfg(test)]
mod tests_rate_limit;

#[cfg(test)]
mod tests_rbac;

#[cfg(test)]
mod tests_circuit_breaker;

// Re-export public APIs
pub use access::AccessControl;
pub use case::{Case, CaseStatus};
pub use circuit_breaker::CircuitBreaker;
pub use dispute::DisputeHandler;
pub use errors::EscrowError;
pub use escrow_impl::EscrowContract;
pub use storage::EscrowStorage;
pub use types::{
    CircuitBreakerConfig, CircuitBreakerState, CircuitState, DataKey, Escrow, EscrowStatus,
    PendingPayout, ReleaseApproval, TimeoutConfig,
};
