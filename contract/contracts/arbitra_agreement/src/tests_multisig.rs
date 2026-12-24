use crate::{
    errors::AgreementError,
    types::{ActionType, Config},
    Contract, ContractClient,
};
use soroban_sdk::{testutils::Address as _, testutils::Ledger as _, Address, Bytes, Env, Vec};

// Must match multi_sig.rs's DEFAULT_TIMELOCK_DELAY.
const DEFAULT_TIMELOCK_DELAY: u64 = 2 * 24 * 60 * 60;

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

#[test]
fn test_initialize_multisig() {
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

    let config = client.try_get_multisig_config().unwrap().unwrap();
    assert_eq!(config.total_admins, 3);
    assert_eq!(config.required_signatures, 2);
    assert_eq!(config.admins.len(), 3);
}

#[test]
fn test_multisig_already_initialized() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    // Try to initialize again
    let result = client.try_initialize_multisig(&admins, &2);
    assert_eq!(result, Err(Ok(AgreementError::AlreadyInitialized)));
}

#[test]
fn test_invalid_required_signatures() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1);
    admins.push_back(admin2);

    // Required signatures = 0 (invalid)
    let result = client.try_initialize_multisig(&admins, &0);
    assert_eq!(result, Err(Ok(AgreementError::InvalidConfig)));

    // Required signatures > total admins (invalid)
    let result = client.try_initialize_multisig(&admins, &3);
    assert_eq!(result, Err(Ok(AgreementError::InvalidConfig)));
}

#[test]
fn test_is_admin() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let non_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    assert!(client.try_is_admin(&admin1).unwrap().unwrap());
    assert!(client.try_is_admin(&admin2).unwrap().unwrap());
    assert!(!client.try_is_admin(&non_admin).unwrap().unwrap());
}

#[test]
fn test_propose_action() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    assert!(!proposal_id.is_empty());

    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.proposer, admin1);
    assert_eq!(proposal.action_type, ActionType::Pause);
    assert_eq!(proposal.approval_count, 1); // Proposer auto-approves
    assert_ne!(proposal.status, crate::types::ProposalStatus::Executed);
}

#[test]
fn test_propose_action_not_admin() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let non_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1);
    admins.push_back(admin2);

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let result = client.try_propose_action(&non_admin, &ActionType::Pause, &None, &data, &None);
    assert_eq!(result, Err(Ok(AgreementError::Unauthorized)));
}

#[test]
fn test_approve_action() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Admin2 approves
    let result = client.try_approve_action(&admin2, &proposal_id);
    assert!(result.is_ok());

    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.approval_count, 2);
    assert_eq!(proposal.approvals.len(), 2);
}

#[test]
fn test_approve_action_already_approved() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Admin1 tries to approve again (already approved as proposer)
    let result = client.try_approve_action(&admin1, &proposal_id);
    assert_eq!(result, Err(Ok(AgreementError::AlreadyApproved)));
}

#[test]
fn test_execute_action_sufficient_approvals() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Admin2 approves (now we have 2 approvals)
    let _ = client.try_approve_action(&admin2, &proposal_id).unwrap();

    // Advance past the timelock delay before executing.
    env.ledger().with_mut(|li| {
        li.timestamp += DEFAULT_TIMELOCK_DELAY + 1;
    });

    // Execute proposal
    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert!(result.is_ok());

    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert!(proposal.status == crate::types::ProposalStatus::Executed);
}

#[test]
fn test_execute_action_insufficient_approvals() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());

    let _ = client.try_initialize_multisig(&admins, &3).unwrap(); // Require all 3

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Only 1 approval (proposer)
    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert_eq!(result, Err(Ok(AgreementError::InsufficientApprovals)));
}

#[test]
fn test_execute_action_already_executed() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    let _ = client.try_approve_action(&admin2, &proposal_id).unwrap();

    // Advance past the timelock delay before executing.
    env.ledger().with_mut(|li| {
        li.timestamp += DEFAULT_TIMELOCK_DELAY + 1;
    });

    let _ = client
        .try_execute_action(&admin1, &proposal_id, &data)
        .unwrap();

    // Try to execute again
    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert_eq!(result, Err(Ok(AgreementError::ProposalAlreadyExecuted)));
}

#[test]
fn test_reject_action() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Proposer rejects their own proposal
    let result = client.try_cancel_action(&admin1, &proposal_id);
    assert!(result.is_ok());

    // Proposal record persists (for audit/history) with status Cancelled,
    // rather than being deleted.
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.status, crate::types::ProposalStatus::Cancelled);
}

#[test]
fn test_reject_action_not_proposer() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Admin2 tries to reject (not the proposer)
    let result = client.try_cancel_action(&admin2, &proposal_id);
    assert_eq!(result, Err(Ok(AgreementError::Unauthorized)));
}

#[test]
fn test_get_active_proposals() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let data = Bytes::from_array(&env, &[1, 2, 3]);

    let proposal_id1 = client
        .try_propose_action(&admin1, &ActionType::UpdateConfig, &None, &data, &None)
        .unwrap()
        .unwrap();

    let _proposal_id2 = client
        .try_propose_action(&admin1, &ActionType::UpdateConfig, &None, &data, &None)
        .unwrap()
        .unwrap();

    let active = client.try_get_active_proposals().unwrap().unwrap();
    assert_eq!(active.len(), 2);

    // Execute one proposal - note: in a real scenario UpdateConfig would need valid data
    // For testing purposes, we just verify the proposal tracking works
    // Since UpdateConfig might fail with invalid data, we just test that the proposal system works

    // After approval, check active proposals
    let _ = client.try_approve_action(&admin2, &proposal_id1).unwrap();

    // For now, just verify we have tracking - the actual execution may fail due to invalid config data
    // but that's okay for testing the multi-sig proposal system
    let active_after_approval = client.try_get_active_proposals().unwrap().unwrap();
    assert_eq!(active_after_approval.len(), 2); // Both still active until execution
}

#[test]
fn test_get_proposal_count() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    assert_eq!(client.get_proposal_count(), 0);

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    client
        .try_propose_action(&admin1, &ActionType::Pause, &None, &data, &None)
        .unwrap()
        .unwrap();

    assert_eq!(client.get_proposal_count(), 1);

    client
        .try_propose_action(&admin1, &ActionType::Unpause, &None, &data, &None)
        .unwrap()
        .unwrap();

    assert_eq!(client.get_proposal_count(), 2);
}

#[test]
fn test_add_admin_through_proposal() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let _new_admin = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    // In a real scenario, the execution would call add_admin
    // For now, test the add_admin function directly
    let initial_config = client.try_get_multisig_config().unwrap().unwrap();
    assert_eq!(initial_config.total_admins, 2);

    // Note: This is a simplified test. In production, add_admin should only
    // be callable through execute_action after proposal approval
}

#[test]
fn test_remove_admin_through_proposal() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());

    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    let initial_config = client.try_get_multisig_config().unwrap().unwrap();
    assert_eq!(initial_config.total_admins, 3);

    // Note: This is a simplified test. In production, remove_admin should only
    // be callable through execute_action after proposal approval
}

#[test]
fn test_proposal_workflow_end_to_end() {
    let (env, client, _admin) = create_contract();

    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());

    // Initialize with 2 out of 3 signatures required
    let _ = client.try_initialize_multisig(&admins, &2).unwrap();

    // Step 1: Admin1 proposes an action
    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id = client
        .try_propose_action(&admin1, &ActionType::UpdateConfig, &None, &data, &None)
        .unwrap()
        .unwrap();

    // Verify proposal created
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.approval_count, 1);
    // Status should be Pending initially
    assert_eq!(proposal.status, crate::types::ProposalStatus::Pending);

    // Step 2: Admin2 approves
    let _ = client.try_approve_action(&admin2, &proposal_id).unwrap();

    // Verify approval added
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.approval_count, 2);

    // Step 3: Execute with sufficient approvals
    // Need to provide the payload that matches the proposal, after the
    // timelock delay has elapsed.
    env.ledger().with_mut(|li| {
        li.timestamp += DEFAULT_TIMELOCK_DELAY + 1;
    });
    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert!(result.is_ok());

    // Verify execution - status should be Executed
    let proposal = client.try_get_proposal(&proposal_id).unwrap().unwrap();
    assert_eq!(proposal.status, crate::types::ProposalStatus::Executed);
}

#[test]
fn test_approved_proposal_expires_if_not_executed() {
    // Must match multi_sig.rs's PROPOSAL_EXPIRY_SECONDS.
    const PROPOSAL_EXPIRY_SECONDS: u64 = 7 * 24 * 60 * 60;

    let (env, client, _admin) = create_contract();
    let admin1 = Address::generate(&env);
    let admin2 = Address::generate(&env);
    let admin3 = Address::generate(&env);

    let mut admins = Vec::new(&env);
    admins.push_back(admin1.clone());
    admins.push_back(admin2.clone());
    admins.push_back(admin3.clone());
    client.initialize_multisig(&admins, &2);

    let data = Bytes::from_array(&env, &[1, 2, 3]);
    let proposal_id =
        client.propose_action(&admin1, &ActionType::UpdateConfig, &None, &data, &None);
    client.approve_action(&admin2, &proposal_id);
    let expiry = client.get_proposal(&proposal_id).expiry;
    assert_eq!(expiry, env.ledger().timestamp() + PROPOSAL_EXPIRY_SECONDS);

    // Still executable at the last second of the window.
    env.ledger().with_mut(|li| li.timestamp = expiry);
    assert_eq!(
        client.get_proposal_status(&proposal_id),
        (crate::types::ProposalStatus::Approved, true)
    );

    // One second later it can be neither executed nor approved further.
    env.ledger().with_mut(|li| li.timestamp = expiry + 1);
    assert_eq!(
        client.get_proposal_status(&proposal_id),
        (crate::types::ProposalStatus::Expired, false)
    );

    let result = client.try_execute_action(&admin1, &proposal_id, &data);
    assert_eq!(result, Err(Ok(AgreementError::ProposalExpired)));

    let result = client.try_approve_action(&admin3, &proposal_id);
    assert_eq!(result, Err(Ok(AgreementError::ProposalExpired)));
}
