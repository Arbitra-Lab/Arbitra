# Configuration Parameters

This reference lists the fees, timeouts and limits used by the Arbitra contracts, which of them can be changed after deployment, and when a change takes effect.

There is no shared configuration contract. Each contract stores its own settings, so a value used by two contracts must be updated in both.

## Configurable Settings

| Contract | Setting | Default | Setter | Event |
| --- | --- | --- | --- | --- |
| `arbitra_agreement` | `fee_bps`, `fee_collector`, `paused` | Set by `initialize` | `update_config` | `config_updated` |
| `arbitra_agreement` | `max_calls_per_block`, `max_calls_per_user_per_day`, `cooldown_blocks` | 10, 100, 0 | `set_rate_limit_config` | `rate_limit_config_updated` |
| `arbitra_agreement` | Exchange rate, per token pair | None | `set_exchange_rate` | `exchange_rate_updated` |
| `escrow` | `escrow_timeout_days`, `dispute_timeout_days`, `payment_timeout_days` | 14, 30, 7 | `set_timeout_config` | None |
| `dispute_resolution` | `escrow_timeout_days`, `dispute_timeout_days`, `payment_timeout_days` | 14, 30, 7 | `set_timeout_config` | None |
| `dispute_resolution` | `quorum_bps`, `slash_bps`, `min_voters` | 6000, 2000, 1 | `set_quorum_config` | None |
| `dispute_resolution` | Stake profile, per arbiter | Zero stake, multiplier 100 | `set_arbiter_stake` | None |
| `payment` | Platform fee collector | None | `set_platform_fee_collector` | None |
| `payment` | Platform fee schedule | None | `set_fee_schedule` | None |
| `payment` | Payer discount | 0 | `set_payer_discount` | None |
| `payment` | Late fee, per agreement | None | `set_late_fee_config` | `late_fee_config_set` |
| `payment` | Rent escalation, per agreement | No escalation | `set_rent_escalation_config` | `rent_escalation_config_set` |
| `payment` | Fee split, per agreement | None | `set_fee_split_config` | `fee_split_config_set` |
| `agent_registry` | Stake token and `unbonding_period` | None | `set_stake_config` | `stake_config_set` |
| `agent_registry` | Settlement reward and dispute penalties | None | `set_outcome_policy` | `outcome_policy_set` |

Values ending in `_bps` are basis points: 10,000 is 100%. Timeouts ending in `_days` must be greater than zero.

## When a Change Takes Effect

Some settings are copied when a record is created. Others are read each time they are needed.

| Setting | Effect on existing records |
| --- | --- |
| `escrow`: `escrow_timeout_days` | None. The value is copied into `Escrow.timeout_days` by `create`. |
| `escrow`: `dispute_timeout_days` | Immediate, including for disputes that are already open. |
| `dispute_resolution`: `dispute_timeout_days` | Immediate, including for disputes that are already open. |
| `dispute_resolution`: quorum settings and arbiter stake | None once arbiters are assigned. The values are copied by `assign_dispute_arbiters`. |
| `agent_registry`: `unbonding_period` | None for pending unbonds. Their release time is already fixed. |
| `arbitra_agreement`: rate limits | Immediate. |

## Stored but Not Used

These values can be set, but no contract logic currently depends on them:

- `payment_timeout_days` in `escrow` and `dispute_resolution`
- `escrow_timeout_days` in `dispute_resolution`
- `fee_bps` in `arbitra_agreement`, which is validated and included in events but not applied to payments

## Fixed Values

Changing these requires a new contract version:

| Contract | Constant | Value |
| --- | --- | --- |
| `dispute_resolution` | `APPEAL_WINDOW_SECONDS` | 7 days |
| `dispute_resolution` | `APPEAL_MIN_ARBITERS` | 5 |
| `dispute_resolution` | `MIN_APPEAL_BOND` | 500 token base units |
| `dispute_resolution` | `DEFAULT_VOTING_WINDOW_SECONDS` | 3 days, used when no window is given |
| `arbitra_agreement` | `PROPOSAL_EXPIRY_SECONDS` | 7 days |
| `arbitra_agreement` | `DEFAULT_TIMELOCK_DELAY` | 2 days, used when no delay is given |
| `arbitra_agreement` | Minimum timelock delays for `queue_action` | Admin update 7 days, config 3 days, rates 2 days, pause 1 day, unpause 1 hour |

The following have no setter after deployment:

- `min_votes_required` and `case_registry` in `dispute_resolution`, which are set by `initialize`
- Rate limits in `escrow`, `payment` and `dispute_resolution`, which always use the defaults of 10, 100 and 0

## Changing a Setting

1. Read and record the current value. Use the matching getter, such as `get_timeout_config`.
2. Check the tables above to see whether existing records will be affected.
3. Submit the change, then read the value again to confirm it.
4. Record the old value, new value, reason and transaction hash. Several setters emit no event, so this may be the only easily searchable record.

## Related Documentation

- [Escrow Contract](../contracts/ESCROW.md)
- [Dispute Resolution Contract](../contracts/DISPUTE-RESOLUTION.md)
- [Event Reference](./EVENT-REFERENCE.md)
