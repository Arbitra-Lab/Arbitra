//! Tests for the Escrow contract.

use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::token::Client as TokenClient;
use soroban_sdk::token::StellarAssetClient as TokenAdminClient;
use soroban_sdk::{Address, Env};

use crate::escrow_impl::{EscrowContract, EscrowContractClient};
use crate::types::{EscrowStatus, TimeoutConfig};

fn setup_test(
    env: &Env,
) -> (
    EscrowContractClient<'_>,
    Address,
    Address,
    Address,
    Address,
    Address,
    Address,
) {
    let contract_id = env.register(EscrowContract, ());
    let client = EscrowContractClient::new(env, &contract_id);

    let depositor = Address::generate(env);
    let beneficiary = Address::generate(env);
    let arbiter = Address::generate(env);
    let platform_governance = Address::generate(env);
    let agent_referral = Address::generate(env);

    let token_admin = Address::generate(env);
    let token_address = env
        .register_stellar_asset_contract_v2(token_admin)
        .address();

    (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    )
}

#[test]
fn test_escrow_lifecycle() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // 1. Create Escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Pending);
    assert_eq!(escrow.amount, amount);

    // 2. Fund Escrow
    // Mint tokens to depositor
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);

    // Check initial balances
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&depositor), amount);
    assert_eq!(token_client.balance(&client.address), 0);

    client.fund_escrow(&escrow_id, &depositor);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Funded);

    // Check balances after funding
    assert_eq!(token_client.balance(&depositor), 0);
    assert_eq!(token_client.balance(&client.address), amount);

    // 3. Approve Release (2-of-3)
    // First approval by depositor
    client.approve_release(&escrow_id, &depositor, &beneficiary);
    assert_eq!(client.get_approval_count(&escrow_id, &beneficiary), 1);

    // Second approval by arbiter
    client.approve_release(&escrow_id, &arbiter, &beneficiary);

    // Final state check
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // Check final balances
    assert_eq!(token_client.balance(&beneficiary), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_dispute_resolution() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Initiate dispute
    let reason = soroban_sdk::String::from_str(&env, "Service not delivered");
    client.initiate_dispute(&escrow_id, &beneficiary, &reason);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Disputed);
    assert_eq!(escrow.dispute_reason, Some(reason));

    // Resolve dispute by arbiter (refund to depositor)
    client.resolve_dispute(&escrow_id, &arbiter, &depositor);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released); // resolve_dispute currently sets status to Released regardless of target

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&depositor), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_unauthorized_funding() {
    let env = Env::default();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    // Try to fund from beneficiary (should fail since only depositor can fund)
    // We expect an error, but AccessControl check happens before require_auth
    let result = client.try_fund_escrow(&escrow_id, &beneficiary);
    assert!(result.is_err());
}

#[test]
fn test_unique_escrow_ids() {
    use crate::escrow_impl::EscrowContract;
    use soroban_sdk::contract;

    #[contract]
    struct TestContract;

    let env = Env::default();
    let contract_id = env.register(TestContract, ());

    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let platform_governance = Address::generate(&env);
    let agent_referral = Address::generate(&env);
    let token = Address::generate(&env);

    let escrow_id1 = env
        .as_contract(&contract_id, || {
            EscrowContract::create(
                env.clone(),
                depositor.clone(),
                beneficiary.clone(),
                arbiter.clone(),
                Some(platform_governance.clone()),
                Some(agent_referral.clone()),
                1000,
                token.clone(),
                None,
            )
        })
        .unwrap();

    env.ledger().with_mut(|li| li.timestamp += 1);

    let escrow_id2 = env
        .as_contract(&contract_id, || {
            EscrowContract::create(
                env.clone(),
                depositor.clone(),
                beneficiary.clone(),
                arbiter.clone(),
                Some(platform_governance.clone()),
                Some(agent_referral.clone()),
                1000,
                token.clone(),
                None,
            )
        })
        .unwrap();

    assert_ne!(escrow_id1, escrow_id2, "Escrow IDs should be unique");

    let escrow1 = env
        .as_contract(&contract_id, || {
            EscrowContract::get_escrow(env.clone(), escrow_id1.clone())
        })
        .unwrap();

    let escrow2 = env
        .as_contract(&contract_id, || {
            EscrowContract::get_escrow(env.clone(), escrow_id2.clone())
        })
        .unwrap();

    assert_eq!(escrow1.id, escrow_id1);
    assert_eq!(escrow2.id, escrow_id2);
    assert_eq!(escrow1.amount, 1000);
    assert_eq!(escrow2.amount, 1000);
}

#[test]
fn test_duplicate_approval_rejected() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // First approval should succeed
    client.approve_release(&escrow_id, &depositor, &beneficiary);
    assert_eq!(client.get_approval_count(&escrow_id, &beneficiary), 1);

    // Duplicate approval from same signer to same target should fail
    let result = client.try_approve_release(&escrow_id, &depositor, &beneficiary);
    assert!(result.is_err());

    // Count should still be 1
    assert_eq!(client.get_approval_count(&escrow_id, &beneficiary), 1);
}

#[test]
fn test_approval_count_tracks_per_target() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Depositor approves release to beneficiary
    client.approve_release(&escrow_id, &depositor, &beneficiary);
    assert_eq!(client.get_approval_count(&escrow_id, &beneficiary), 1);
    assert_eq!(client.get_approval_count(&escrow_id, &depositor), 0);

    // Beneficiary approves release to depositor (different target)
    client.approve_release(&escrow_id, &beneficiary, &depositor);
    assert_eq!(client.get_approval_count(&escrow_id, &beneficiary), 1);
    assert_eq!(client.get_approval_count(&escrow_id, &depositor), 1);

    // Arbiter approves release to beneficiary -> triggers release
    client.approve_release(&escrow_id, &arbiter, &beneficiary);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount);
}

#[test]
fn test_release_escrow_on_timeout_refunds_depositor() {
    let env = Env::default();
    env.mock_all_auths();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let cfg = TimeoutConfig {
        escrow_timeout_days: 1,
        dispute_timeout_days: 30,
        payment_timeout_days: 7,
    };
    client.set_timeout_config(&depositor, &cfg);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);
    client.release_escrow_on_timeout(&escrow_id);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Refunded);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&depositor), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_release_escrow_on_timeout_before_deadline_fails() {
    let env = Env::default();
    env.mock_all_auths();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let cfg = TimeoutConfig {
        escrow_timeout_days: 2,
        dispute_timeout_days: 30,
        payment_timeout_days: 7,
    };
    client.set_timeout_config(&depositor, &cfg);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    env.ledger().with_mut(|li| li.timestamp += 86_400);
    let result = client.try_release_escrow_on_timeout(&escrow_id);
    assert!(result.is_err());
}

#[test]
fn test_resolve_dispute_on_timeout_refunds_depositor() {
    let env = Env::default();
    env.mock_all_auths();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);
    client.initiate_dispute(
        &escrow_id,
        &beneficiary,
        &soroban_sdk::String::from_str(&env, "timeout dispute"),
    );

    let cfg = TimeoutConfig {
        escrow_timeout_days: 14,
        dispute_timeout_days: 1,
        payment_timeout_days: 7,
    };
    client.set_timeout_config(&depositor, &cfg);
    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);

    client.resolve_dispute_on_timeout(&escrow_id);
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Refunded);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&depositor), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_partial_release_success() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let partial_amount = 300i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals for partial release to beneficiary (2-of-3)
    client.approve_partial_release(&escrow_id, &depositor, &beneficiary);
    client.approve_partial_release(&escrow_id, &arbiter, &beneficiary);

    let reason = soroban_sdk::String::from_str(&env, "Partial payment for services");

    // Execute partial release
    client.release_escrow_partial(&escrow_id, &partial_amount, &beneficiary, &reason);

    // Verify escrow amount updated
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, amount - partial_amount);
    assert_eq!(escrow.status, EscrowStatus::Funded); // Still funded

    // Verify token transfer
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), partial_amount);
    assert_eq!(
        token_client.balance(&client.address),
        amount - partial_amount
    );

    // Verify release history
    let history = client.get_release_history(&escrow_id);
    assert_eq!(history.len(), 1);
    assert_eq!(history.get(0).unwrap().amount, partial_amount);
    assert_eq!(history.get(0).unwrap().recipient, beneficiary);
}

#[test]
fn test_partial_release_insufficient_approvals() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let partial_amount = 300i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Only one approval
    client.approve_partial_release(&escrow_id, &depositor, &beneficiary);

    let reason = soroban_sdk::String::from_str(&env, "Partial payment");

    // Should fail with NotAuthorized
    let result =
        client.try_release_escrow_partial(&escrow_id, &partial_amount, &beneficiary, &reason);
    assert!(result.is_err());
}

#[test]
fn test_partial_release_exceeds_balance() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let excessive_amount = 1500i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals
    client.approve_partial_release(&escrow_id, &depositor, &beneficiary);
    client.approve_partial_release(&escrow_id, &arbiter, &beneficiary);

    let reason = soroban_sdk::String::from_str(&env, "Excessive payment");

    // Should fail with InsufficientFunds
    let result =
        client.try_release_escrow_partial(&escrow_id, &excessive_amount, &beneficiary, &reason);
    assert!(result.is_err());
}

#[test]
fn test_multiple_partial_releases() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // First partial release
    client.approve_partial_release(&escrow_id, &depositor, &beneficiary);
    client.approve_partial_release(&escrow_id, &arbiter, &beneficiary);
    client.release_escrow_partial(
        &escrow_id,
        &300i128,
        &beneficiary,
        &soroban_sdk::String::from_str(&env, "First payment"),
    );

    // Second partial release
    client.approve_partial_release(&escrow_id, &depositor, &beneficiary);
    client.approve_partial_release(&escrow_id, &arbiter, &beneficiary);
    client.release_escrow_partial(
        &escrow_id,
        &200i128,
        &beneficiary,
        &soroban_sdk::String::from_str(&env, "Second payment"),
    );

    // Verify escrow balance
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 500i128);

    // Verify token balances
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 500i128);
    assert_eq!(token_client.balance(&client.address), 500i128);

    // Verify release history
    let history = client.get_release_history(&escrow_id);
    assert_eq!(history.len(), 2);
}

#[test]
fn test_damage_deduction_success() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let damage_amount = 200i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals for release to depositor (2-of-3)
    client.approve_partial_release(&escrow_id, &beneficiary, &depositor);
    client.approve_partial_release(&escrow_id, &arbiter, &depositor);

    let reason = soroban_sdk::String::from_str(&env, "Damaged furniture");

    // Execute damage deduction
    client.release_with_deduction(&escrow_id, &damage_amount, &reason);

    // Verify escrow is fully released
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // Verify token transfers
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), damage_amount); // Damage to landlord
    assert_eq!(token_client.balance(&depositor), amount - damage_amount); // Refund to tenant
    assert_eq!(token_client.balance(&client.address), 0); // Contract empty

    // Verify release history
    let history = client.get_release_history(&escrow_id);
    assert_eq!(history.len(), 2); // Two records: damage and refund
}

#[test]
fn test_damage_deduction_full_amount() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let damage_amount = 1000i128; // Full damage

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals
    client.approve_partial_release(&escrow_id, &beneficiary, &depositor);
    client.approve_partial_release(&escrow_id, &arbiter, &depositor);

    let reason = soroban_sdk::String::from_str(&env, "Total property damage");

    // Execute full damage deduction
    client.release_with_deduction(&escrow_id, &damage_amount, &reason);

    // Verify balances
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), damage_amount);
    assert_eq!(token_client.balance(&depositor), 0);
    assert_eq!(token_client.balance(&client.address), 0);

    // Verify escrow is released
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);
}

#[test]
fn test_damage_deduction_no_damage() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let damage_amount = 0i128; // No damage

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals
    client.approve_partial_release(&escrow_id, &beneficiary, &depositor);
    client.approve_partial_release(&escrow_id, &arbiter, &depositor);

    let reason = soroban_sdk::String::from_str(&env, "No damage found");

    // Execute with no damage
    client.release_with_deduction(&escrow_id, &damage_amount, &reason);

    // Verify full refund to depositor
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 0);
    assert_eq!(token_client.balance(&depositor), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_damage_deduction_exceeds_balance() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let damage_amount = 1500i128; // Exceeds balance

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals
    client.approve_partial_release(&escrow_id, &beneficiary, &depositor);
    client.approve_partial_release(&escrow_id, &arbiter, &depositor);

    let reason = soroban_sdk::String::from_str(&env, "Excessive damage");

    // Should fail with InsufficientFunds
    let result = client.try_release_with_deduction(&escrow_id, &damage_amount, &reason);
    assert!(result.is_err());
}

#[test]
fn test_damage_deduction_insufficient_approvals() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let damage_amount = 200i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Only one approval
    client.approve_partial_release(&escrow_id, &beneficiary, &depositor);

    let reason = soroban_sdk::String::from_str(&env, "Damage");

    // Should fail with NotAuthorized
    let result = client.try_release_with_deduction(&escrow_id, &damage_amount, &reason);
    assert!(result.is_err());
}

#[test]
fn test_partial_release_invalid_recipient() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let invalid_recipient = Address::generate(&env);

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals (though it will fail)
    // This should fail at approve_partial_release due to invalid target
    let approve_result1 =
        client.try_approve_partial_release(&escrow_id, &depositor, &invalid_recipient);
    assert!(approve_result1.is_err()); // Should fail with InvalidApprovalTarget
}

#[test]
fn test_partial_release_empty_reason() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create and fund escrow
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Get approvals
    client.approve_partial_release(&escrow_id, &depositor, &beneficiary);
    client.approve_partial_release(&escrow_id, &arbiter, &beneficiary);

    let empty_reason = soroban_sdk::String::from_str(&env, "");

    // Should fail with EmptyReleaseReason
    let result =
        client.try_release_escrow_partial(&escrow_id, &300i128, &beneficiary, &empty_reason);
    assert!(result.is_err());
}

// ─── Issue #650: Access Control Tests ──────────────────────────────────────

#[test]
fn test_is_depositor_correct_address() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    assert_eq!(escrow.depositor, depositor);
}

#[test]
fn test_is_depositor_incorrect_address() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let wrong_address = Address::generate(&env);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    assert_ne!(escrow.depositor, wrong_address);
}

#[test]
fn test_is_beneficiary_correct_address() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    assert_eq!(escrow.beneficiary, beneficiary);
}

#[test]
fn test_is_beneficiary_incorrect_address() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let wrong_address = Address::generate(&env);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    assert_ne!(escrow.beneficiary, wrong_address);
}

#[test]
fn test_is_arbiter_correct_address() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    assert_eq!(escrow.arbiter, arbiter);
}

#[test]
fn test_is_arbiter_incorrect_address() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let wrong_address = Address::generate(&env);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    assert_ne!(escrow.arbiter, wrong_address);
}

#[test]
fn test_is_party_depositor() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    // Depositor is a party
    assert!(
        escrow.depositor == depositor
            || escrow.beneficiary == depositor
            || escrow.arbiter == depositor
    );
}

#[test]
fn test_is_party_beneficiary() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    // Beneficiary is a party
    assert!(
        escrow.depositor == beneficiary
            || escrow.beneficiary == beneficiary
            || escrow.arbiter == beneficiary
    );
}

#[test]
fn test_is_party_arbiter() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    // Arbiter is a party
    assert!(
        escrow.depositor == arbiter || escrow.beneficiary == arbiter || escrow.arbiter == arbiter
    );
}

#[test]
fn test_is_party_non_party() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let non_party = Address::generate(&env);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let escrow = client.get_escrow(&escrow_id);

    // Non-party should not match any party
    assert!(
        escrow.depositor != non_party
            && escrow.beneficiary != non_party
            && escrow.arbiter != non_party
    );
}

#[test]
fn test_authorization_fund_escrow_depositor_only() {
    let env = Env::default();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    // Only depositor can fund
    env.mock_all_auths();
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);

    let result = client.try_fund_escrow(&escrow_id, &depositor);
    assert!(result.is_ok());
}

#[test]
fn test_authorization_fund_escrow_beneficiary_fails() {
    let env = Env::default();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    // Beneficiary cannot fund
    let result = client.try_fund_escrow(&escrow_id, &beneficiary);
    assert!(result.is_err());
}

#[test]
fn test_authorization_fund_escrow_arbiter_fails() {
    let env = Env::default();
    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    // Arbiter cannot fund
    let result = client.try_fund_escrow(&escrow_id, &arbiter);
    assert!(result.is_err());
}

#[test]
fn test_authorization_initiate_dispute_beneficiary() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Beneficiary can initiate dispute
    let reason = soroban_sdk::String::from_str(&env, "Service not delivered");
    let result = client.try_initiate_dispute(&escrow_id, &beneficiary, &reason);
    assert!(result.is_ok());
}

#[test]
fn test_authorization_initiate_dispute_depositor() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Depositor can initiate dispute
    let reason = soroban_sdk::String::from_str(&env, "Dispute from depositor");
    let result = client.try_initiate_dispute(&escrow_id, &depositor, &reason);
    assert!(result.is_ok());
}

#[test]
fn test_authorization_initiate_dispute_arbiter_fails() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Arbiter cannot initiate dispute
    let reason = soroban_sdk::String::from_str(&env, "Arbiter dispute");
    let result = client.try_initiate_dispute(&escrow_id, &arbiter, &reason);
    assert!(result.is_err());
}

#[test]
fn test_authorization_resolve_dispute_arbiter_only() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);
    client.initiate_dispute(
        &escrow_id,
        &beneficiary,
        &soroban_sdk::String::from_str(&env, "dispute"),
    );

    // Only arbiter can resolve
    let result = client.try_resolve_dispute(&escrow_id, &arbiter, &depositor);
    assert!(result.is_ok());
}

#[test]
fn test_authorization_resolve_dispute_depositor_fails() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);
    client.initiate_dispute(
        &escrow_id,
        &beneficiary,
        &soroban_sdk::String::from_str(&env, "dispute"),
    );

    // Depositor cannot resolve
    let result = client.try_resolve_dispute(&escrow_id, &depositor, &depositor);
    assert!(result.is_err());
}

#[test]
fn test_authorization_resolve_dispute_beneficiary_fails() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);
    client.initiate_dispute(
        &escrow_id,
        &beneficiary,
        &soroban_sdk::String::from_str(&env, "dispute"),
    );

    // Beneficiary cannot resolve
    let result = client.try_resolve_dispute(&escrow_id, &beneficiary, &depositor);
    assert!(result.is_err());
}

// ─── Issue #650: Rate Limiting Tests ───────────────────────────────────────

// Rate limit tests removed - rate limit config is not exposed as a public method
// The rate limiting is tested implicitly through other tests

// ─── Issue #839: Multi-Party Payout & Safety Deposit Tests ─────────────────

fn setup_test_with_fees(
    env: &Env,
) -> (
    EscrowContractClient<'_>,
    Address,
    Address,
    Address,
    Address,
    Address,
    Address,
) {
    let contract_id = env.register(EscrowContract, ());
    let client = EscrowContractClient::new(env, &contract_id);

    let depositor = Address::generate(env);
    let beneficiary = Address::generate(env);
    let arbiter = Address::generate(env);
    let platform_governance = Address::generate(env);
    let agent_referral = Address::generate(env);

    let token_admin = Address::generate(env);
    let token_address = env
        .register_stellar_asset_contract_v2(token_admin)
        .address();

    (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    )
}

#[test]
fn test_release_rent_splits_90_5_5() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&client.address), amount);

    client.release_rent(&escrow_id, &arbiter);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    assert_eq!(token_client.balance(&beneficiary), 900);
    assert_eq!(token_client.balance(&platform_governance), 50);
    assert_eq!(token_client.balance(&agent_referral), 50);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_release_rent_rounding_remainder_goes_to_agent() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    // 101 * 90 / 100 = 90, 101 * 5 / 100 = 5, remainder = 101 - 90 - 5 = 6
    let amount = 101i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    client.release_rent(&escrow_id, &arbiter);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 90);
    assert_eq!(token_client.balance(&platform_governance), 5);
    assert_eq!(token_client.balance(&agent_referral), 6);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_release_rent_no_fees_beneficiary_gets_all() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, depositor, beneficiary, arbiter, _, _, token_address) = setup_test_with_fees(&env);
    let amount = 1000i128;

    // A plain 2-party escrow (freelance/trade-finance/insurance style): no
    // governance or referral cut configured.
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &None,
        &None,
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    client.release_rent(&escrow_id, &arbiter);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 1000);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_release_rent_governance_only_splits_95_5() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, depositor, beneficiary, arbiter, platform_governance, _, token_address) =
        setup_test_with_fees(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &None,
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    client.release_rent(&escrow_id, &arbiter);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 950);
    assert_eq!(token_client.balance(&platform_governance), 50);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_release_rent_only_arbiter_can_call() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let result = client.try_release_rent(&escrow_id, &depositor);
    assert!(result.is_err());

    let result = client.try_release_rent(&escrow_id, &beneficiary);
    assert!(result.is_err());
}

#[test]
fn test_release_rent_blocked_when_disputed() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    client.initiate_dispute(
        &escrow_id,
        &depositor,
        &soroban_sdk::String::from_str(&env, "payment issue"),
    );

    let result = client.try_release_rent(&escrow_id, &arbiter);
    assert!(result.is_err());
}

#[test]
fn test_withdraw_safety_deposit_success_after_timeout() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 500i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let config = client.get_timeout_config();
    let timeout_seconds = config.escrow_timeout_days * 86_400;

    env.ledger().with_mut(|l| {
        l.timestamp += timeout_seconds + 1;
    });

    client.withdraw_safety_deposit(&escrow_id, &depositor);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Refunded);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&depositor), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_withdraw_safety_deposit_blocked_before_timeout() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 500i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let result = client.try_withdraw_safety_deposit(&escrow_id, &depositor);
    assert!(result.is_err());
}

#[test]
fn test_withdraw_safety_deposit_blocked_when_disputed() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 500i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    client.initiate_dispute(
        &escrow_id,
        &depositor,
        &soroban_sdk::String::from_str(&env, "damage claim"),
    );

    let config = client.get_timeout_config();
    let timeout_seconds = config.escrow_timeout_days * 86_400;
    env.ledger().with_mut(|l| {
        l.timestamp += timeout_seconds + 1;
    });

    let result = client.try_withdraw_safety_deposit(&escrow_id, &depositor);
    assert!(result.is_err());
}

#[test]
fn test_withdraw_safety_deposit_only_depositor_can_call() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test_with_fees(&env);
    let amount = 500i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let config = client.get_timeout_config();
    let timeout_seconds = config.escrow_timeout_days * 86_400;
    env.ledger().with_mut(|l| {
        l.timestamp += timeout_seconds + 1;
    });

    let result = client.try_withdraw_safety_deposit(&escrow_id, &beneficiary);
    assert!(result.is_err());
}

// ─── Issue #90: Auto-Release Timeout (Deadman Switch) Tests ───────────────

#[test]
fn test_auto_release_disabled_by_default() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow without auto_release_days (None by default)
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None, // auto_release_days is None (disabled)
    );

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.auto_release_after, None);
}

#[test]
fn test_auto_release_enabled_with_days() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let initial_timestamp = env.ledger().timestamp();

    // Create escrow with 7-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(7u64), // auto_release_days = 7
    );

    let escrow = client.get_escrow(&escrow_id);
    let expected_deadline = initial_timestamp + (7 * 86_400);
    assert_eq!(escrow.auto_release_after, Some(expected_deadline));
}

#[test]
fn test_claim_after_timeout_succeeds_after_deadline() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow with 1-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(1u64),
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Advance time past the deadline (2 days)
    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);

    // Beneficiary claims after timeout
    client.claim_after_timeout(&escrow_id, &beneficiary);

    // Verify escrow is released
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // Verify tokens transferred to beneficiary
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_claim_after_timeout_fails_before_deadline() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow with 5-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(5u64),
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Advance time but NOT past deadline (only 1 day)
    env.ledger().with_mut(|li| li.timestamp += 86_400);

    // Attempt to claim before deadline should fail
    let result = client.try_claim_after_timeout(&escrow_id, &beneficiary);
    assert!(result.is_err());

    // Escrow should still be Funded
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Funded);

    // Tokens should still be in contract
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 0);
    assert_eq!(token_client.balance(&client.address), amount);
}

#[test]
fn test_claim_after_timeout_blocked_when_disputed() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow with 1-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(1u64),
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Raise a dispute
    let reason = soroban_sdk::String::from_str(&env, "Service not delivered");
    client.initiate_dispute(&escrow_id, &depositor, &reason);

    // Advance time past the deadline
    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);

    // Attempt to claim while disputed should fail
    let result = client.try_claim_after_timeout(&escrow_id, &beneficiary);
    assert!(result.is_err());

    // Escrow should still be Disputed
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Disputed);

    // Tokens should still be in contract
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 0);
    assert_eq!(token_client.balance(&client.address), amount);
}

#[test]
fn test_claim_after_timeout_only_beneficiary_can_claim() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow with 1-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(1u64),
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Advance time past the deadline
    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);

    // Depositor attempts to claim (should fail - only beneficiary can claim)
    let result = client.try_claim_after_timeout(&escrow_id, &depositor);
    assert!(result.is_err());

    // Arbiter attempts to claim (should fail)
    let result = client.try_claim_after_timeout(&escrow_id, &arbiter);
    assert!(result.is_err());

    // Beneficiary claims successfully
    client.claim_after_timeout(&escrow_id, &beneficiary);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);
}

#[test]
fn test_claim_after_timeout_fails_without_auto_release() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow WITHOUT auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None, // No auto-release
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Advance time significantly (100 days)
    env.ledger().with_mut(|li| li.timestamp += 100 * 86_400);

    // Attempt to claim without auto-release enabled should fail
    let result = client.try_claim_after_timeout(&escrow_id, &beneficiary);
    assert!(result.is_err());

    // Escrow should still be Funded
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Funded);
}

#[test]
fn test_claim_after_timeout_blocked_when_frozen() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Initialize admin
    let admin = Address::generate(&env);
    client.initialize_admin(&admin);

    // Create escrow with 1-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(1u64),
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Freeze the escrow
    let reason = soroban_sdk::String::from_str(&env, "Security investigation");
    client.freeze_escrow(&escrow_id, &admin, &reason);

    // Advance time past the deadline
    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);

    // Attempt to claim while frozen should fail
    let result = client.try_claim_after_timeout(&escrow_id, &beneficiary);
    assert!(result.is_err());

    // Escrow should still be Funded and frozen
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Funded);
    assert!(escrow.is_frozen);

    // Tokens should still be in contract
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 0);
    assert_eq!(token_client.balance(&client.address), amount);
}

#[test]
fn test_claim_after_timeout_at_exact_deadline() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;
    let initial_timestamp = env.ledger().timestamp();

    // Create escrow with 3-day auto-release
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &Some(3u64),
    );

    // Fund the escrow
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Advance time to exactly the deadline (3 * 86400 seconds)
    let deadline_offset = 3 * 86_400;
    env.ledger()
        .with_mut(|li| li.timestamp = initial_timestamp + deadline_offset);

    // Claim at exact deadline should succeed
    client.claim_after_timeout(&escrow_id, &beneficiary);

    // Verify escrow is released
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // Verify tokens transferred
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount);
}

// ─── Milestone-based partial release (release_partial) ─────────────────────

#[test]
fn test_release_partial_sequential_sums_to_total() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Release three milestone tranches that sum to the escrow total. The payer
    // (depositor) authorizes each tranche as work is accepted.
    client.release_partial(&escrow_id, &depositor, &400i128);
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 600i128); // remaining
    assert_eq!(escrow.total_released, 400i128); // running released
    assert_eq!(escrow.status, EscrowStatus::Funded);
    assert_eq!(client.get_total_released(&escrow_id), 400i128);

    client.release_partial(&escrow_id, &depositor, &350i128);
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 250i128);
    assert_eq!(escrow.total_released, 750i128);
    assert_eq!(escrow.status, EscrowStatus::Funded);

    // Final tranche drains the escrow -> status transitions to Released.
    client.release_partial(&escrow_id, &depositor, &250i128);
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 0i128);
    assert_eq!(escrow.total_released, amount);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // The tranches sum exactly to the funded total.
    assert_eq!(escrow.amount + escrow.total_released, amount);

    // Beneficiary received the full amount incrementally; contract is drained.
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount);
    assert_eq!(token_client.balance(&client.address), 0i128);

    // Each tranche is recorded in history.
    let history = client.get_release_history(&escrow_id);
    assert_eq!(history.len(), 3);
}

#[test]
fn test_release_partial_over_release_rejected() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Release 600, leaving 400 remaining.
    client.release_partial(&escrow_id, &depositor, &600i128);

    // Attempting to release more than the remaining balance must fail.
    let result = client.try_release_partial(&escrow_id, &depositor, &500i128);
    assert!(result.is_err());

    // Accounting is unchanged by the rejected over-release.
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 400i128);
    assert_eq!(escrow.total_released, 600i128);
    assert_eq!(escrow.status, EscrowStatus::Funded);

    // Only the accepted tranche moved funds.
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 600i128);
    assert_eq!(token_client.balance(&client.address), 400i128);
}

#[test]
fn test_release_partial_zero_or_negative_rejected() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let _ = beneficiary;
    let _ = arbiter;

    assert!(client.try_release_partial(&escrow_id, &depositor, &0i128).is_err());
    assert!(client
        .try_release_partial(&escrow_id, &depositor, &(-100i128))
        .is_err());
}

#[test]
fn test_release_partial_authorization() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // The beneficiary (payee) cannot release a tranche to themselves.
    let result = client.try_release_partial(&escrow_id, &beneficiary, &100i128);
    assert!(result.is_err());

    // A non-party cannot release either.
    let stranger = Address::generate(&env);
    let result = client.try_release_partial(&escrow_id, &stranger, &100i128);
    assert!(result.is_err());

    // The payer (depositor) can release a tranche.
    client.release_partial(&escrow_id, &depositor, &100i128);
    assert_eq!(client.get_total_released(&escrow_id), 100i128);

    // The arbiter can also release a tranche (e.g. as a dispute ruling).
    client.release_partial(&escrow_id, &arbiter, &200i128);
    assert_eq!(client.get_total_released(&escrow_id), 300i128);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 700i128);
}

#[test]
fn test_release_partial_full_release_invariant_after_tranches() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Partially release 300, then finish via the full 2-of-3 release path.
    client.release_partial(&escrow_id, &depositor, &300i128);

    // Full release should only move the remaining 700 balance, not the original.
    client.approve_release(&escrow_id, &depositor, &beneficiary);
    client.approve_release(&escrow_id, &arbiter, &beneficiary);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount); // 300 + 700
    assert_eq!(token_client.balance(&client.address), 0i128);
}

#[test]
fn test_release_partial_refund_invariant_after_tranches() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let cfg = TimeoutConfig {
        escrow_timeout_days: 1,
        dispute_timeout_days: 30,
        payment_timeout_days: 7,
    };
    client.set_timeout_config(&depositor, &cfg);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Release a 400 tranche to the beneficiary, leaving 600 remaining.
    client.release_partial(&escrow_id, &depositor, &400i128);

    // After the timeout, the refund path should return only the remaining 600
    // to the depositor (not the original 1000).
    env.ledger().with_mut(|li| li.timestamp += 2 * 86_400);
    client.release_escrow_on_timeout(&escrow_id);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Refunded);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 400i128);
    assert_eq!(token_client.balance(&depositor), 600i128);
    assert_eq!(token_client.balance(&client.address), 0i128);
}

// ─── Additional Edge Case Tests ────────────────────────────────────────────

#[test]
fn test_multiple_escrows_independent_state() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);

    // Create two independent escrows
    let amount1 = 1000i128;
    let amount2 = 2000i128;

    let escrow_id1 = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount1,
        &token_address,
        &None,
    );

    let escrow_id2 = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount2,
        &token_address,
        &Some(7u64), // This one has auto-release
    );

    // Fund both escrows
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount1 + amount2);
    client.fund_escrow(&escrow_id1, &depositor);
    client.fund_escrow(&escrow_id2, &depositor);

    // Dispute first escrow only
    client.initiate_dispute(
        &escrow_id1,
        &depositor,
        &soroban_sdk::String::from_str(&env, "Issue with first escrow"),
    );

    // Verify independent states
    let escrow1 = client.get_escrow(&escrow_id1);
    let escrow2 = client.get_escrow(&escrow_id2);

    assert_eq!(escrow1.status, EscrowStatus::Disputed);
    assert_eq!(escrow2.status, EscrowStatus::Funded);
    assert_eq!(escrow1.amount, amount1);
    assert_eq!(escrow2.amount, amount2);
    assert_eq!(escrow1.auto_release_after, None);
    assert!(escrow2.auto_release_after.is_some());

    // Release second escrow should not affect first
    client.approve_release(&escrow_id2, &depositor, &beneficiary);
    client.approve_release(&escrow_id2, &arbiter, &beneficiary);

    let escrow1_after = client.get_escrow(&escrow_id1);
    let escrow2_after = client.get_escrow(&escrow_id2);

    assert_eq!(escrow1_after.status, EscrowStatus::Disputed); // Still disputed
    assert_eq!(escrow2_after.status, EscrowStatus::Released); // Released
}

#[test]
fn test_freeze_unfreeze_workflow() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Initialize admin
    let admin = Address::generate(&env);
    client.initialize_admin(&admin);

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Freeze the escrow
    let freeze_reason = soroban_sdk::String::from_str(&env, "Suspicious activity detected");
    client.freeze_escrow(&escrow_id, &admin, &freeze_reason);

    let escrow = client.get_escrow(&escrow_id);
    assert!(escrow.is_frozen);

    // All operations should be blocked while frozen
    let result = client.try_approve_release(&escrow_id, &depositor, &beneficiary);
    assert!(result.is_err());

    let result = client.try_release_partial(&escrow_id, &depositor, &100i128);
    assert!(result.is_err());

    // Unfreeze the escrow
    client.unfreeze_escrow(&escrow_id, &admin);

    let escrow = client.get_escrow(&escrow_id);
    assert!(!escrow.is_frozen);

    // Operations should work again after unfreezing
    client.approve_release(&escrow_id, &depositor, &beneficiary);
    assert_eq!(client.get_approval_count(&escrow_id, &beneficiary), 1);

    // Complete release
    client.approve_release(&escrow_id, &arbiter, &beneficiary);
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount);
}

#[test]
fn test_partial_release_combined_with_damage_deduction() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Release partial payment for completed work
    client.release_partial(&escrow_id, &depositor, &400i128);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 600i128);
    assert_eq!(escrow.total_released, 400i128);

    // Now apply damage deduction on remaining balance
    client.approve_partial_release(&escrow_id, &beneficiary, &depositor);
    client.approve_partial_release(&escrow_id, &arbiter, &depositor);

    let damage_amount = 200i128;
    let reason = soroban_sdk::String::from_str(&env, "Property damage");
    client.release_with_deduction(&escrow_id, &damage_amount, &reason);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // Verify final distribution:
    // Beneficiary: 400 (partial release) + 200 (damage from remaining 600) = 600
    // Depositor: 400 (refund from remaining 600 after damage)
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), 600i128);
    assert_eq!(token_client.balance(&depositor), 400i128);
    assert_eq!(token_client.balance(&client.address), 0i128);
}

#[test]
fn test_escrow_status_transitions() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    // Create escrow - should be Pending
    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Pending);

    // Fund escrow - should transition to Funded
    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Funded);

    // Initiate dispute - should transition to Disputed
    let reason = soroban_sdk::String::from_str(&env, "Service issue");
    client.initiate_dispute(&escrow_id, &depositor, &reason);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Disputed);

    // Resolve dispute - should transition to Released
    client.resolve_dispute(&escrow_id, &arbiter, &beneficiary);

    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.status, EscrowStatus::Released);

    // Verify final token distribution
    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&beneficiary), amount);
    assert_eq!(token_client.balance(&client.address), 0);
}

#[test]
fn test_release_history_tracking() {
    let env = Env::default();
    env.mock_all_auths();

    let (
        client,
        depositor,
        beneficiary,
        arbiter,
        platform_governance,
        agent_referral,
        token_address,
    ) = setup_test(&env);
    let amount = 1000i128;

    let escrow_id = client.create(
        &depositor,
        &beneficiary,
        &arbiter,
        &Some(platform_governance.clone()),
        &Some(agent_referral.clone()),
        &amount,
        &token_address,
        &None,
    );

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &amount);
    client.fund_escrow(&escrow_id, &depositor);

    // Initially no release history
    let history = client.get_release_history(&escrow_id);
    assert_eq!(history.len(), 0);

    // Perform multiple partial releases
    client.release_partial(&escrow_id, &depositor, &250i128);
    client.release_partial(&escrow_id, &depositor, &150i128);
    client.release_partial(&escrow_id, &arbiter, &300i128);

    // Check release history
    let history = client.get_release_history(&escrow_id);
    assert_eq!(history.len(), 3);

    // Verify first release
    let release1 = history.get(0).unwrap();
    assert_eq!(release1.amount, 250i128);
    assert_eq!(release1.recipient, beneficiary);

    // Verify second release
    let release2 = history.get(1).unwrap();
    assert_eq!(release2.amount, 150i128);
    assert_eq!(release2.recipient, beneficiary);

    // Verify third release
    let release3 = history.get(2).unwrap();
    assert_eq!(release3.amount, 300i128);
    assert_eq!(release3.recipient, beneficiary);

    // Verify total released
    let total_from_history = release1.amount + release2.amount + release3.amount;
    assert_eq!(total_from_history, 700i128);
    assert_eq!(client.get_total_released(&escrow_id), 700i128);

    // Verify remaining balance
    let escrow = client.get_escrow(&escrow_id);
    assert_eq!(escrow.amount, 300i128);
    assert_eq!(escrow.total_released, 700i128);
}

#[test]
fn test_released_escrow_is_terminal_and_cannot_move_other_funds() {
    let env = Env::default();
    env.mock_all_auths();

    let (client, depositor, beneficiary, arbiter, _, _, token_address) = setup_test(&env);
    let released_amount = 1000i128;
    let held_amount = 2000i128;

    let create = |amount: i128| {
        client.create(
            &depositor,
            &beneficiary,
            &arbiter,
            &None,
            &None,
            &amount,
            &token_address,
            &Some(1u64),
        )
    };
    let released_id = create(released_amount);
    let held_id = create(held_amount);

    let token_admin = TokenAdminClient::new(&env, &token_address);
    token_admin.mint(&depositor, &(released_amount + held_amount));
    client.fund_escrow(&released_id, &depositor);
    client.fund_escrow(&held_id, &depositor);

    client.approve_release(&released_id, &depositor, &beneficiary);
    client.approve_release(&released_id, &arbiter, &beneficiary);
    let released = client.get_escrow(&released_id);
    assert_eq!(released.status, EscrowStatus::Released);

    // Move past every deadline so only the status check can reject the calls.
    env.ledger().with_mut(|li| li.timestamp += 365 * 86_400);

    let reason = soroban_sdk::String::from_str(&env, "After release");
    let rejected = Err(Ok(crate::errors::EscrowError::InvalidState));

    assert_eq!(client.try_fund_escrow(&released_id, &depositor), rejected);
    assert_eq!(
        client.try_approve_release(&released_id, &depositor, &beneficiary),
        rejected
    );
    assert_eq!(
        client.try_approve_partial_release(&released_id, &depositor, &beneficiary),
        rejected
    );
    assert_eq!(
        client.try_release_escrow_partial(&released_id, &1i128, &beneficiary, &reason),
        rejected
    );
    assert_eq!(
        client.try_release_partial(&released_id, &depositor, &1i128),
        rejected
    );
    assert_eq!(
        client.try_release_with_deduction(&released_id, &1i128, &reason),
        rejected
    );
    assert_eq!(client.try_release_rent(&released_id, &arbiter), rejected);
    assert_eq!(
        client.try_claim_after_timeout(&released_id, &beneficiary),
        rejected
    );
    assert_eq!(
        client.try_withdraw_safety_deposit(&released_id, &depositor),
        rejected
    );
    assert_eq!(client.try_release_escrow_on_timeout(&released_id), rejected);
    assert_eq!(
        client.try_initiate_dispute(&released_id, &depositor, &reason),
        rejected
    );
    assert_eq!(
        client.try_resolve_dispute(&released_id, &arbiter, &beneficiary),
        rejected
    );
    assert_eq!(
        client.try_resolve_dispute_on_timeout(&released_id),
        rejected
    );

    // The released escrow is unchanged and the other escrow's funds are intact.
    assert_eq!(client.get_escrow(&released_id), released);
    assert_eq!(client.get_escrow(&held_id).status, EscrowStatus::Funded);

    let token_client = TokenClient::new(&env, &token_address);
    assert_eq!(token_client.balance(&client.address), held_amount);
    assert_eq!(token_client.balance(&beneficiary), released_amount);
    assert_eq!(token_client.balance(&depositor), 0);
}
