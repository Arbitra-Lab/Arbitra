# Service Down Runbook

**Project:** Arbitra Platform
**Version:** 1.0
**Last Updated:** December 2026
**Owner:** On-Call Engineer
**Classification:** Internal — Confidential

---

## Purpose

Procedures for responding to `ServiceDown`, `HealthCheckFailing`, and `DatabaseUnreachable` alerts (see [ALERTING_RULES.md](../../ALERTING_RULES.md)) — the backend is unreachable or its health check is failing.

---

## Symptoms

- `up{job="arbitra-backend"} == 0` fired (`ServiceDown`), or `health_check_status != 1` fired (`HealthCheckFailing`)
- `GET /health` returns `503` or times out
- Load balancer / Kubernetes marks all pods unready
- User reports of the API or app being unreachable

**Severity:** 🔴 Critical — matches the P1 bar in [INCIDENT_RESPONSE_RUNBOOK.md](./INCIDENT_RESPONSE_RUNBOOK.md) ("Production API unavailable")

---

## Diagnosis

### 1. Confirm scope

```bash
# Is it one pod or all of them?
kubectl get pods -n production -l app=arbitra-backend

# Basic and detailed health (database, stellar, memory indicators)
curl -i http://localhost:3000/health
curl -i http://localhost:3000/health/detailed
```

`health.controller.ts` reports per-indicator status (`database`, `stellar`, `memory`) via `@nestjs/terminus`. A `503` with one indicator failing points at that dependency, not the process itself — see `DatabaseUnreachable` below, or the Stellar/memory equivalents.

### 2. Check why the process isn't answering

```bash
kubectl describe pod <pod-name> -n production   # OOMKilled? CrashLoopBackOff? liveness probe failing?
kubectl logs <pod-name> -n production --previous # last logs before the restart, if it has restarted
kubectl get nodes                                 # node-level resource pressure
```

### 3. If `health_check_status` fails but the process is up

Check `ShutdownState` — the controller returns `503` immediately if `healthService.isShuttingDown()` is true (graceful shutdown in progress, e.g. during a rolling deploy). If a deploy isn't running, this indicates the shutdown flag is stuck; see `health-automation.service.ts` / `health-recovery.service.ts` under `backend/src/health` and `backend/src/modules/maintenance`.

### 4. If `DatabaseUnreachable` (> 5 connection errors in 2 minutes)

```bash
kubectl logs -n production -l app=arbitra-backend | grep -i "db_connection_errors\|ECONNREFUSED\|ETIMEDOUT"
```

Check the database's own availability and connection count separately — a saturated pool looks like "unreachable" from the app's side. See [DATABASE_SLOW_PERFORMANCE_RUNBOOK.md](./DATABASE_SLOW_PERFORMANCE_RUNBOOK.md) if the database itself is up but overloaded.

---

## Resolution

1. **Process crashed / OOMKilled** — restart the pod; check recent deploys for a memory regression before assuming it's transient.
2. **CrashLoopBackOff on startup** — check the startup logs for a config/migration failure; do not force-restart repeatedly without reading the crash reason first (it won't self-heal from the same bad config).
3. **Database dependency down** — the app itself is fine; fix the database (see [RECOVERY_RUNBOOK.md](./RECOVERY_RUNBOOK.md)) and the health check recovers on its own once connectivity returns.
4. **Stuck in shutdown state** outside a deploy window — this is a bug in `ShutdownState`/the SIGTERM handler, not an operational fix; restart the pod to clear it and file a follow-up.
5. **Rolled-back bad deploy** — follow [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md)'s rollback procedure.
6. Confirm recovery: `curl http://localhost:3000/health` returns `200` and the AlertManager `ServiceDown`/`HealthCheckFailing` alerts resolve (`send_resolved: true` fires a resolution webhook — see `alertmanager.yml`).

---

## Escalation

Per the escalation policy in [`error-escalation.service.ts`](../../../src/modules/monitoring/error-escalation.service.ts): unacknowledged alerts of actionable severity escalate from on-call to the team tier after `ALERT_ESCALATION_MINUTES` (default 15 min), and to management after `ALERT_ESCALATION_TIER2_MINUTES` (default 30 min) if management recipients are configured. `ServiceDown` is Critical — page immediately; don't wait for the first escalation tier on a P1.

If the outage is caused by funds-at-risk Stellar unavailability specifically, also follow the `StellarBlockchainUnavailable` section of [ALERTING_RULES.md](../../ALERTING_RULES.md).

---

## Review

This runbook should be reviewed quarterly, alongside the other runbooks in this directory, and whenever the health check indicators or escalation policy change. See [README.md](./README.md) for the full runbook set and review cadence.
