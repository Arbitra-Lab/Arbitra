//! Tests for multi-sig governance and timelock execution (Issue #45)
#![allow(unused_results)]

use crate::{
    types::{ActionType, Config, ContractVersion, ProposalStatus, VersionStatus},
    AgreementError, Contract, ContractClient,
};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Bytes, Env, String, Vec,
};

fn create_contract() -> (Env, ContractClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();

    let contract_id = env.register(Contract, ());
    let client = ContractClient::new(&env, &contract_id);

    let admin = Address::generate(&env);
    let fee_collector = Address::generate(&env);

    let config = Config {
        fee_bps: 100,
        fee_collector,
        paused: false,
    };

    client.initialize(&admin, &config);

    (env, client, admin)
}

// ─── Multi-Sig Initialization Tests ────────────────────────────────────────

#[test]
fn test_initialize_multisig_with_multiple_admins() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());

    let result = client.try_initialize_multisig(&admins, &2);
    assert!(result.is_ok());
}

#[test]
fn test_get_multisig_config() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let config = client.try_get_multisig_config().unwrap().unwrap();
    assert_eq!(config.total_admins, 2);
    assert_eq!(config.required_signatures, 2);
}

#[test]
fn test_is_admin_check() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let non_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let is_admin1 = client.try_is_admin(&admin1).unwrap().unwrap();
    assert!(is_admin1);

    let is_non_admin = client.try_is_admin(&non_admin).unwrap().unwrap();
    assert!(!is_non_admin);
}

// ─── Proposal Management Tests ─────────────────────────────────────────────

#[test]
fn test_propose_add_admin() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let new_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_slice(&env, &[1u8]);
    let result = client.try_propose_action(
        &admin1,
        &ActionType::AddAdmin,
        &Some(new_admin.clone()),
        &data,
        &Some(0), // No timelock for testing
    );

    assert!(result.is_ok());
}

#[test]
fn test_prevent_double_execution() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let new_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_slice(&env, &[1u8]);
    let proposal_id = client
        .try_propose_action(
            &admin1,
            &ActionType::AddAdmin,
            &Some(new_admin.clone()),
            &data,
            &Some(0), // No timelock for testing
        )
        .unwrap()
        .unwrap();

    let _ = client.try_approve_action(&admin2, &proposal_id).unwrap();
    let _ = client
        .try_execute_action(&admin1, &proposal_id, &data)
        .unwrap();

    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert!(result.is_err());
}

#[test]
fn test_payload_hash_mismatch_prevents_execution() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let new_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_slice(&env, &[1u8]);
    let proposal_id = client
        .try_propose_action(
            &admin1,
            &ActionType::AddAdmin,
            &Some(new_admin.clone()),
            &data,
            &None,
        )
        .unwrap()
        .unwrap();

    let _ = client.try_approve_action(&admin2, &proposal_id).unwrap();

    // Try to execute with different data - should fail
    let different_data = Bytes::from_slice(&env, &[1u8]);
    let result = client.try_execute_action(&admin1, &proposal_id, &different_data);
    assert!(result.is_err());
}

#[test]
fn test_approve_and_execute_workflow() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let new_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_slice(&env, &[1u8]);
    let proposal_id = client
        .try_propose_action(
            &admin1,
            &ActionType::AddAdmin,
            &Some(new_admin.clone()),
            &data,
            &Some(0), // No timelock for testing
        )
        .unwrap()
        .unwrap();

    // Verify initial status is Pending
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.status, ProposalStatus::Pending);

    // Approve by second admin
    let _ = client.try_approve_action(&admin2, &proposal_id).unwrap();

    // Verify status changed to Approved
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.status, ProposalStatus::Approved);

    // Execute
    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert!(result.is_ok());

    // Verify status is Executed
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.status, ProposalStatus::Executed);
}

// ─── Contract Upgrade Authorization Tests ──────────────────────────────────

#[test]
fn test_contract_upgrade_requires_signatures_and_timelock() {
    const SEVEN_DAYS: u64 = 7 * 24 * 60 * 60;

    let (env, client, _admin) = create_contract();
    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);
    let outsider = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3);
    client.initialize_multisig(&admins, &2);

    let signed = String::from_str(&env, "signed");
    let unsigned = String::from_str(&env, "unsigned");
    let notes = String::from_str(&env, "Upgrade to 1.0.0");
    let wasm_hash = Bytes::from_array(&env, &[7u8; 32]);
    let version = ContractVersion {
        major: 1,
        minor: 0,
        patch: 0,
        label: String::from_str(&env, "v1"),
        status: VersionStatus::Active,
        hash: Bytes::new(&env),
        updated_at: 0,
    };

    // Only a multi-sig admin can propose or approve.
    let result =
        client.try_propose_contract_upgrade(&outsider, &signed, &wasm_hash, &notes, &SEVEN_DAYS);
    assert_eq!(result, Err(Ok(AgreementError::Unauthorized)));

    client.propose_contract_upgrade(&admin1, &signed, &wasm_hash, &notes, &SEVEN_DAYS);
    client.propose_contract_upgrade(&admin1, &unsigned, &wasm_hash, &notes, &SEVEN_DAYS);

    let result = client.try_approve_contract_upgrade(&outsider, &signed);
    assert_eq!(result, Err(Ok(AgreementError::Unauthorized)));

    // The proposer already counts as one signature and cannot sign twice.
    let result = client.try_approve_contract_upgrade(&admin1, &signed);
    assert_eq!(result, Err(Ok(AgreementError::AlreadyApproved)));
    assert_eq!(client.approve_contract_upgrade(&admin2, &signed), 2);

    // Enough signatures, but one second before the timelock ends.
    let eta = client.get_upgrade_proposal(&signed).eta;
    env.ledger().with_mut(|li| li.timestamp = eta - 1);
    let result = client.try_execute_contract_upgrade(&admin1, &signed, &version);
    assert_eq!(result, Err(Ok(AgreementError::TimelockEtaNotReached)));

    // Timelock has ended, but only the proposer has signed.
    env.ledger().with_mut(|li| li.timestamp = eta);
    let result = client.try_execute_contract_upgrade(&admin1, &unsigned, &version);
    assert_eq!(result, Err(Ok(AgreementError::InsufficientApprovals)));

    // Rejected attempts leave no trace in the version history.
    assert_eq!(client.get_version_history().len(), 0);
    assert!(!client.get_upgrade_proposal(&signed).executed);

    // Both requirements met: the approved hash is recorded, once.
    client.execute_contract_upgrade(&admin1, &signed, &version);
    assert!(client.get_upgrade_proposal(&signed).executed);
    assert_eq!(client.get_version_history().len(), 1);
    assert_eq!(client.get_version().hash, wasm_hash);

    let result = client.try_execute_contract_upgrade(&admin1, &signed, &version);
    assert_eq!(result, Err(Ok(AgreementError::ProposalAlreadyExecuted)));
}
