# Database Slow / Performance Degradation Runbook

**Project:** Arbitra Platform
**Version:** 1.0
**Last Updated:** December 2026
**Owner:** Database Administrator / On-Call Engineer
**Classification:** Internal — Confidential

---

## Purpose

Procedures for `SlowDatabaseQueries`, `DatabaseQueryTimeout`, `DatabaseConnectionPoolExhausted`, and `HighDatabaseConnections` alerts (see [ALERTING_RULES.md](../../ALERTING_RULES.md)) — the database is reachable but degraded, as opposed to [SERVICE_DOWN_RUNBOOK.md](./SERVICE_DOWN_RUNBOOK.md)'s `DatabaseUnreachable`.

---

## Symptoms

- Elevated p95/p99 API latency with `health_check_status` still `1` (database indicator healthy, just slow)
- `DatabaseConnectionPoolExhausted` or `HighDatabaseConnections` firing
- `SlowDatabaseQueries` / `DatabaseQueryTimeout` firing
- Queue backlog growing because workers are stalled on database calls (see [QUEUE_BACKLOG_RUNBOOK.md](./QUEUE_BACKLOG_RUNBOOK.md) if this is the dominant symptom)

**Severity:** 🟡 Warning by default; escalate to 🔴 Critical if latency is causing user-visible timeouts or the connection pool is fully exhausted (which degrades into `DatabaseUnreachable`).

---

## Diagnosis

### 1. Confirm it's performance, not availability

```bash
curl -i http://localhost:3000/health/detailed
```

If the `database` indicator is still passing, this is a performance issue, not an outage — don't jump to [SERVICE_DOWN_RUNBOOK.md](./SERVICE_DOWN_RUNBOOK.md).

### 2. Identify slow queries

```sql
-- Currently running queries over 5 seconds
SELECT pid, now() - query_start AS duration, state, query
FROM pg_stat_activity
WHERE state != 'idle' AND now() - query_start > interval '5 seconds'
ORDER BY duration DESC;
```

```bash
# Connection pool pressure (app-side)
curl http://prometheus:9090/api/v1/query?query='db_connection_pool_active_connections'
curl http://prometheus:9090/api/v1/query?query='db_connection_pool_waiting_requests'
```

### 3. Check for the usual causes

- A migration or backfill running concurrently (check [DATABASE_MIGRATION_RUNBOOK.md](./DATABASE_MIGRATION_RUNBOOK.md) for anything in progress)
- A missing index on a new/changed query path
- Lock contention: `SELECT * FROM pg_locks WHERE NOT granted;`
- Connection pool size too small for current traffic, or a leak (connections never released)
- Autovacuum falling behind on a high-write table

---

## Resolution

1. **Lock contention** — identify the blocking query (`pg_blocking_pids(pid)`), decide whether to wait it out or terminate it (`pg_terminate_backend`); terminating a write mid-transaction can roll back real work, so prefer waiting unless it's clearly stuck.
2. **Missing index** — add it in a migration (see [DATABASE_MIGRATION_RUNBOOK.md](./DATABASE_MIGRATION_RUNBOOK.md) for the safe-migration procedure); don't add indexes ad hoc on production outside a reviewed migration.
3. **Pool exhausted / leaking** — check the app code for a path that acquires a connection/transaction and doesn't release it on an error branch; as a stopgap, a rolling restart clears leaked connections while the leak is fixed.
4. **Autovacuum behind** — `VACUUM ANALYZE` the affected table during a low-traffic window; investigate why autovacuum isn't keeping up (too-aggressive write rate vs. autovacuum settings).
5. **Genuine capacity issue** (traffic growth, not a bug) — scale the database vertically or add read replicas; this is a capacity-planning decision, not a same-day fix — mitigate with query optimization/caching in the meantime.
6. Confirm recovery: p95/p99 latency back to baseline and the Prometheus alert resolves.

---

## Escalation

Follows the standard policy in [`error-escalation.service.ts`](../../../src/modules/monitoring/error-escalation.service.ts) — on-call → team (default 15 min) → management (default 30 min) for actionable-severity alerts. If the pool is fully exhausted and new requests are failing (not just slow), treat it as Critical and escalate immediately rather than waiting for the automatic tiers.

---

## Review

Review quarterly alongside the rest of this directory — see [README.md](./README.md) — and whenever connection pool sizing, index strategy, or the alert thresholds in [ALERTING_RULES.md](../../ALERTING_RULES.md) change.
