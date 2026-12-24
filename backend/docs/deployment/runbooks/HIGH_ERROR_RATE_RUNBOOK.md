# High Error Rate / Webhook Delivery Failure Runbook

**Project:** Arbitra Platform
**Version:** 1.0
**Last Updated:** December 2026
**Owner:** On-Call Engineer
**Classification:** Internal — Confidential

---

## Purpose

Procedures for `HighErrorRate`, `CriticalExceptionRate`, and `WebhookDeliveryFailure` alerts (see [ALERTING_RULES.md](../../ALERTING_RULES.md)) — the service is up and answering, but an abnormal share of requests (or outbound webhook deliveries) are failing. This is distinct from [SERVICE_DOWN_RUNBOOK.md](./SERVICE_DOWN_RUNBOOK.md) (nothing answers at all).

---

## Symptoms

- `HighErrorRate`: 5xx rate over 5% of total requests for 2 minutes
- `CriticalExceptionRate`: an elevated rate of unhandled exceptions
- `WebhookDeliveryFailure`: outbound webhook delivery failures over 0.1/s for 5 minutes

---

## Diagnosis

### 1. Scope the error rate

```bash
curl "http://prometheus:9090/api/v1/query?query=rate(http_requests_total\{status=~\"5..\"\}[5m])%20by%20(path)"
curl "http://prometheus:9090/api/v1/query?query=rate(http_requests_total\{status=~\"5..\"\}[5m])%20by%20(status)"
kubectl logs -n production -l app=arbitra-backend | grep ERROR
```

Is it one endpoint/path (a localized bug or a specific dependency) or broad across the API (points at a shared dependency — database, Stellar, config)?

### 2. Correlate against recent changes

```bash
kubectl rollout history deployment/arbitra-backend -n production
```

A spike that started right after a deploy is almost always that deploy — see [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md) for the rollback procedure before spending time root-causing further.

### 3. Trace a failing request end-to-end

With distributed tracing exported to Jaeger (see `backend/src/common/tracing/tracing.ts` and the observability stack in `docker-compose.monitoring.yml`), pull a sample of failing trace IDs from the error logs and inspect them in Jaeger (`http://localhost:16686`) to see which span actually failed, rather than guessing from the HTTP-level error alone.

### 4. If it's `WebhookDeliveryFailure` specifically

```bash
kubectl logs -n production -l app=arbitra-backend | grep -i webhook
curl "http://prometheus:9090/api/v1/query?query=rate(webhook_delivery_failures_total[5m])%20by%20(endpoint)"
```

Check whether the failures cluster on one destination endpoint (that receiver is down or rejecting the payload) or are spread across all webhook destinations (points at something on this side — signing, serialization, network egress).

---

## Resolution

1. **Caused by a recent deploy** — roll back per [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md); don't try to hot-fix forward under alert pressure.
2. **Shared dependency failing** (database, Stellar, Redis) — follow the matching runbook: [DATABASE_SLOW_PERFORMANCE_RUNBOOK.md](./DATABASE_SLOW_PERFORMANCE_RUNBOOK.md) or [SERVICE_DOWN_RUNBOOK.md](./SERVICE_DOWN_RUNBOOK.md), or the Stellar section of [PAYMENT_STUCK_RUNBOOK.md](./PAYMENT_STUCK_RUNBOOK.md) if it's Stellar-specific.
3. **Resource exhaustion** — scale up; confirm via memory/CPU metrics before assuming this is the cause rather than treating it as the default answer.
4. **Webhook receiver down** — this is the destination's outage, not this service's; the retry logic should recover automatically once they're back — confirm retry/backoff is actually configured for that queue (see [QUEUE_BACKLOG_RUNBOOK.md](./QUEUE_BACKLOG_RUNBOOK.md) if webhook delivery runs through a worker queue) rather than silently dropping failed deliveries.
5. **Webhook signing/serialization bug on this side** — this is a code fix, not an operational one; disable sending to the affected destinations if they're being spammed with guaranteed-to-fail requests while the fix ships.
6. Confirm recovery: error rate back under 5%, webhook failure rate back under threshold, alerts resolved.

---

## Escalation

Standard policy in [`error-escalation.service.ts`](../../../src/modules/monitoring/error-escalation.service.ts) — on-call → team (15 min) → management (30 min). `CriticalExceptionRate` should page immediately rather than waiting for the first escalation tier; `WebhookDeliveryFailure` alone (without a correlated `HighErrorRate`) can usually wait for the standard tiers since it's often a counterparty-side issue, not an outage on this service.

---

## Review

Review quarterly alongside the rest of this directory — see [README.md](./README.md) — and after any incident where the actual root cause took longer than expected to trace, to fold that lesson back into this diagnosis checklist.
