# Payment Stuck Runbook

**Project:** Arbitra Platform
**Version:** 1.0
**Last Updated:** December 2026
**Owner:** Payments On-Call Engineer
**Classification:** Internal — Confidential

---

## Purpose

Procedures for `PaymentProcessingFailure`, `StellarBlockchainUnavailable`, and `EscrowTransactionFailure` alerts (see [ALERTING_RULES.md](../../ALERTING_RULES.md)) — a payment has not reached a terminal state (`completed`, `failed`, or `refunded`) in the expected time.

**Severity:** 🔴 Critical — funds-at-risk, matches P1 in [INCIDENT_RESPONSE_RUNBOOK.md](./INCIDENT_RESPONSE_RUNBOOK.md) ("Payment processing failure").

---

## Symptoms

- `PaymentProcessingFailure` firing (`payment_processing_errors_total` rate > 0.1/s)
- A payment record stuck in `PaymentStatus.PENDING` (see `payment.entity.ts`) well past its expected processing window
- `StellarBlockchainUnavailable` firing alongside stuck payments that settle on-chain
- `EscrowTransactionFailure` firing for an escrow-backed payment

---

## Diagnosis

### 1. Find the stuck payment(s)

```sql
-- Payments pending longer than 10 minutes
SELECT id, "userId", status, amount, "processedAt", "createdAt"
FROM payments
WHERE status = 'pending' AND "createdAt" < now() - interval '10 minutes'
ORDER BY "createdAt" ASC;
```

`PaymentStatus` is one of `pending`, `completed`, `failed`, `refunded`, `partial_refund` (`payment.entity.ts`) — a payment that never leaves `pending` is the signature of this runbook, as opposed to one that reached `failed` (a different, already-resolved outcome; investigate separately if the failure rate itself is abnormal).

### 2. Isolate the failure point

```bash
kubectl logs -n production -l app=arbitra-backend | grep -i "payment"
```

- **Payment gateway errors** (non-Stellar payments) — check the gateway's own status page and the error type breakdown:
  ```bash
  curl "http://prometheus:9090/api/v1/query?query=rate(payment_processing_errors_total[5m])%20by%20(error_type)"
  ```
- **Stellar settlement stuck** — check `StellarBlockchainUnavailable` (`stellar_api_errors_total > 10` in 5 minutes):
  ```bash
  curl https://status.stellar.org
  curl "http://prometheus:9090/api/v1/query?query=stellar_api_rate_limit_remaining"
  ```
- **Escrow-backed payment** — check the escrow transaction's own state separately from the payment record; an escrow failure can leave the payment row pending even though the gateway side succeeded.

### 3. Check for a stuck background job

If payments are normally advanced by a queued job (see `backend/src/modules/queues`), confirm the relevant queue isn't backlogged or dead-lettering this payment — see [QUEUE_BACKLOG_RUNBOOK.md](./QUEUE_BACKLOG_RUNBOOK.md) and the `dead-letter` queue in particular for a job that failed and was parked rather than retried.

---

## Resolution

1. **Gateway down / rate-limited** — wait for gateway recovery; do not manually mark the payment `completed` without confirming settlement with the gateway/chain first (never trust an unconfirmed client report as real — same principle as `verified: false` on self-reported records elsewhere in this codebase).
2. **Stellar unavailable** — confirm via `https://status.stellar.org`; once the network recovers, the retry/backoff path should resolve pending transactions automatically. If credentials or rate limits are the cause (not a real outage), fix those instead of waiting.
3. **Stuck in a dead-lettered job** — inspect the dead-letter queue entry for the failure reason before replaying it; replaying a payment job blindly can double-charge if the first attempt actually succeeded downstream.
4. **Escrow transaction failed** — follow the escrow-specific reconciliation process; do not resolve the payment side independently of the escrow state, or the two will disagree.
5. Once the payment reaches a terminal state, verify the user-facing record and the ledger/gateway agree before closing out.
6. Confirm recovery: `PaymentProcessingFailure` alert resolves and no new payments are entering `pending` without progressing.

---

## Escalation

Payment incidents are funds-at-risk — page on-call immediately rather than waiting for the standard 15/30-minute escalation tiers in [`error-escalation.service.ts`](../../../src/modules/monitoring/error-escalation.service.ts). If the root cause is a third-party outage (gateway or Stellar network) outside the team's control, still escalate for visibility and customer communication, even though there's no code-side fix to apply immediately.

---

## Review

Review quarterly alongside the rest of this directory — see [README.md](./README.md) — and immediately after any incident involving a stuck payment, to capture what diagnosis step actually found the cause.
