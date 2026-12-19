# Queue Backlog / Dead-Letter Runbook

**Project:** Arbitra Platform
**Version:** 1.0
**Last Updated:** December 2026
**Owner:** On-Call Engineer
**Classification:** Internal — Confidential

---

## Purpose

Procedures for a growing job backlog or a rising dead-letter count on the four worker queues (`email`, `documents`, `blockchain`, `data-sync` — `queues.constants.ts`), surfaced via the queue dashboard endpoints and the corresponding Prometheus alerts in [ALERTING_RULES.md](../../ALERTING_RULES.md).

---

## Symptoms

- `GET /api/v1/queues/dashboard/stats` or `/api/v1/queues/:queueName/stats` shows a growing `waiting`/`delayed` count that isn't draining
- `GET /api/v1/queues/dead-letter/stats` shows a rising count — jobs are failing out of their normal retries and landing in the `dead-letter` queue (`dead-letter-queue.service.ts`)
- Downstream symptom: payments not advancing (see [PAYMENT_STUCK_RUNBOOK.md](./PAYMENT_STUCK_RUNBOOK.md) if the `blockchain` queue is the one backed up), emails not sending, document generation stalled

---

## Diagnosis

### 1. Identify which queue and how bad

```bash
curl http://localhost:3000/api/v1/queues/dashboard/stats
curl http://localhost:3000/api/v1/queues/<queueName>/stats     # waiting/active/completed/failed/delayed
curl http://localhost:3000/api/v1/queues/health                # queue-level health
```

### 2. Check whether jobs are failing or just slow

```bash
curl http://localhost:3000/api/v1/queues/<queueName>/failed     # recent failures for that queue
curl http://localhost:3000/api/v1/queues/dead-letter/jobs       # jobs that exhausted retries
curl http://localhost:3000/api/v1/queues/dead-letter/stats
```

A backlog with low `failed`/dead-letter counts is a throughput problem (not enough workers, or workers stuck on something slow — check [DATABASE_SLOW_PERFORMANCE_RUNBOOK.md](./DATABASE_SLOW_PERFORMANCE_RUNBOOK.md) if jobs call the database). A backlog with a rising dead-letter count is jobs actually failing — read the failure reason on a few dead-lettered jobs before deciding whether to retry or purge them.

### 3. Worker-side check

```bash
kubectl logs -n production -l app=arbitra-worker | tail -200
kubectl get pods -n production -l app=arbitra-worker
```

Confirm worker pods are actually running and not crash-looping; a backlog with zero active jobs and healthy-looking workers usually means the worker process itself has stopped consuming (check for an unhandled exception that killed the consumer loop without restarting it).

---

## Resolution

1. **Throughput problem, workers healthy** — scale worker replicas, or investigate why individual jobs are slow (a dependency like the database or an external API, not the queue itself).
2. **Jobs failing and dead-lettering** — inspect the failure reason per `GET /api/v1/queues/dead-letter/jobs`, fix the root cause (bad data, a downstream outage, a bug introduced by a recent deploy), then retry the parked jobs individually:
   ```bash
   curl -X POST http://localhost:3000/api/v1/queues/dead-letter/jobs/<jobId>/retry
   ```
   Do not blanket-retry or purge the dead-letter queue (`POST /api/v1/queues/dead-letter/purge`) without reading what's in it first — purging a `blockchain` or payment-adjacent job silently drops real work instead of completing it.
3. **A single queue needs to be paused** (e.g. to stop making an outage worse while you fix the cause) — `POST /api/v1/queues/:queueName/pause`, then `resume` once fixed.
4. **A worker process stopped consuming without crashing** — restart the worker pods; this is a symptom to also note in the postmortem, since a silently-dead consumer loop without crashing (and without a corresponding liveness probe catching it) is itself a gap worth a follow-up.
5. Confirm recovery: `waiting`/`delayed` counts draining back toward zero and the dead-letter count stable or falling.

---

## Escalation

Standard policy in [`error-escalation.service.ts`](../../../src/modules/monitoring/error-escalation.service.ts): on-call → team (15 min) → management (30 min) for actionable alerts. Treat a backlog on the `blockchain` queue as high-severity regardless of raw count, since it's the queue most likely to be blocking a stuck payment (see [PAYMENT_STUCK_RUNBOOK.md](./PAYMENT_STUCK_RUNBOOK.md)).

The same backlog pattern applies to the business-process alerts `DisputeResolutionDelayed` and `KYCVerificationBacklog` in [ALERTING_RULES.md](../../ALERTING_RULES.md), which track human/process backlogs rather than the job queue — those need headcount/process escalation (e.g. "allocate more resources" per that doc), not a queue restart.

---

## Review

Review quarterly alongside the rest of this directory — see [README.md](./README.md) — and whenever a new worker queue is added to `queues.constants.ts`.
