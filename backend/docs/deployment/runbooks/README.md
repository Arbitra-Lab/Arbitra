# Runbooks Index

**Project:** Arbitra Platform
**Last Updated:** December 2026
**Review cadence:** Quarterly, and whenever the alert thresholds in [ALERTING_RULES.md](../../ALERTING_RULES.md) or the escalation policy change — see [`error-escalation.service.ts`](../../../src/modules/monitoring/error-escalation.service.ts).

Each runbook below covers: symptoms, diagnosis steps, resolution, and escalation. Follow the matching named alert from [ALERTING_RULES.md](../../ALERTING_RULES.md) to its runbook; each alert's section there also links back here.

| Runbook | Covers |
| --- | --- |
| [SERVICE_DOWN_RUNBOOK.md](./SERVICE_DOWN_RUNBOOK.md) | `ServiceDown`, `HealthCheckFailing`, `DatabaseUnreachable` |
| [DATABASE_SLOW_PERFORMANCE_RUNBOOK.md](./DATABASE_SLOW_PERFORMANCE_RUNBOOK.md) | `SlowDatabaseQueries`, `DatabaseQueryTimeout`, `DatabaseConnectionPoolExhausted`, `HighDatabaseConnections` |
| [PAYMENT_STUCK_RUNBOOK.md](./PAYMENT_STUCK_RUNBOOK.md) | `PaymentProcessingFailure`, `StellarBlockchainUnavailable`, `EscrowTransactionFailure` |
| [QUEUE_BACKLOG_RUNBOOK.md](./QUEUE_BACKLOG_RUNBOOK.md) | Worker queue backlog/dead-letter growth, `DisputeResolutionDelayed`, `KYCVerificationBacklog` |
| [HIGH_ERROR_RATE_RUNBOOK.md](./HIGH_ERROR_RATE_RUNBOOK.md) | `HighErrorRate`, `CriticalExceptionRate`, `WebhookDeliveryFailure` |
| [RECOVERY_RUNBOOK.md](./RECOVERY_RUNBOOK.md) | Database recovery scenarios (table deletion, corruption, disaster recovery) |
| [DATABASE_MIGRATION_RUNBOOK.md](./DATABASE_MIGRATION_RUNBOOK.md) | Safe migration procedures and rollback |
| [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md) | Deployment and rollback procedures |
| [DISASTER_RECOVERY_PROCEDURES.md](./DISASTER_RECOVERY_PROCEDURES.md) | Full-scale disaster recovery |
| [INCIDENT_RESPONSE_RUNBOOK.md](./INCIDENT_RESPONSE_RUNBOOK.md) | Security/operational incident classification and response |

## Also linked from

- **Alerts** — [ALERTING_RULES.md](../../ALERTING_RULES.md) links each named alert to the runbook that covers it.
- **Dashboards** — the correlated observability dashboard (`backend/monitoring/grafana/provisioning/dashboards/json/arbitra-overview.json`) links back to this index from its top text panel.
