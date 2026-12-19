# Threat Model

Threat model for Arbitra, using STRIDE (Spoofing, Tampering, Repudiation,
Information disclosure, Denial of service, Elevation of privilege). Arbitra
is an on-chain escrow and arbitration protocol on Stellar, with an off-chain
backend (`backend/`) and frontend (`frontend/`) that provide the usable
product around the on-chain `contract/` (Soroban) primitives.

This document is a starting inventory, not a completed audit. It should be
extended as new modules ship, and the "Review" section below should be
filled in once the security team has gone through it.

## Assets

| Asset | Where | Why it matters |
|---|---|---|
| Escrowed funds | `contract/` Soroban escrow primitive | Direct financial loss if drained, double-spent, or released incorrectly |
| Arbitration outcome / dispute resolution | `contract/` arbitration engine, `backend/src/modules/disputes` | An incorrect or manipulated ruling misallocates escrowed funds |
| User KYC / identity data | `backend/src/modules/kyc`, `screening`, `fraud` | PII and compliance data; disclosure or tampering has legal and reputational impact |
| Stellar account keys / signing material | `backend/src/modules/stellar`, deployment secrets | Compromise allows forging transactions, draining funds, or impersonating the protocol's own on-chain actions |
| Payment and ledger records | `backend/src/modules/payments`, `rent` | Source of truth for off-chain-tracked money movement; tampering enables fraud or disputes with no reliable record |
| Audit logs | `backend/src/modules/audit` | Needed to reconstruct what happened during an incident or dispute; must be tamper-evident |
| Rate-limit / fraud signals | `backend/src/modules/rate-limiting`, `fraud` | Protects against abuse; bypassing them enables scraping, credential stuffing, or fraudulent agreement creation |
| User sessions / auth tokens | `backend/src/modules/auth` | Session hijacking gives an attacker the victim's account |
| Jurisdiction / governance configuration | `backend/src/modules/jurisdictions`, `governance` | Controls which rules and arbiters apply to a dispute; misconfiguration or tampering can route a dispute to the wrong rules or arbiter |

## Threats, impact, likelihood, mitigations

### Spoofing

- **Threat:** An attacker impersonates a legitimate user or counterparty to
  create, accept, or dispute an agreement on their behalf.
  - **Impact:** High — funds move or a dispute resolves based on a forged
    identity.
  - **Likelihood:** Medium — requires bypassing Stellar's own
    transaction-signing requirement or compromising a user's session.
  - **Mitigations:** On-chain operations require a valid Stellar signature
    (`require_auth` at the contract layer), so spoofing an on-chain action
    needs the private key, not just a session. Off-chain, `auth` module
    session/token validation and `auth-endpoint-security.spec.ts` (run in CI
    via `security-testing.yml`) cover impersonation at the API layer.
- **Threat:** An attacker spoofs the backend-to-chain event feed (fake
  deposit/dispute events) to trick off-chain systems into acting on an event
  that never happened on-chain.
  - **Impact:** High — could trigger a payout or notification based on a
    fabricated event.
  - **Likelihood:** Low — `backend/src/modules/stellar/services/event-reconciliation.service.ts`
    and the chain indexers read directly from Stellar RPC, not from an
    externally-writable queue.
  - **Mitigations:** Treat any event source that is not read directly from
    Stellar RPC/Horizon as untrusted; the reconciliation service's job is
    specifically to catch divergence between what the backend believes
    happened and what the chain actually recorded.

### Tampering

- **Threat:** An attacker tampers with escrow or dispute contract state to
  release funds outside the agreed conditions.
  - **Impact:** Critical — direct fund loss.
  - **Likelihood:** Low, if the contract's own authorization and state
    machine are correct — this is the highest-value target, so it gets the
    highest-value mitigations.
  - **Mitigations:** `contract/` unit and e2e tests (`soroban-contract-e2e.yml`),
    the contract's own `require_auth` checks per state transition,
    `rent-reconciliation.service.ts` and `event-reconciliation.service.ts`
    detecting on-chain/off-chain divergence after the fact.
- **Threat:** An attacker tampers with payment or ledger records stored in
  the backend's database (e.g. via SQL injection, or a compromised
  admin account) to misrepresent a payment that never happened on-chain.
  - **Impact:** High — fraudulent claims of payment, or hidden discrepancy
    with the on-chain record.
  - **Likelihood:** Medium — the usual web-application attack surface.
  - **Mitigations:** `sql-injection.spec.ts` and `api-input-fuzz.spec.ts` run
    on every backend PR via `security-testing.yml`; `audit` module records
    who changed what; `ledger.service.ts` should always be reconciled
    against the on-chain record rather than trusted as sole source of truth
    for anything that also exists on-chain.
- **Threat:** An attacker tampers with audit logs to cover their tracks
  after another attack.
  - **Impact:** Medium-high — undermines incident response and dispute
    evidence.
  - **Likelihood:** Low-medium, depends on who has write access to the
    audit store.
  - **Mitigations:** `audit-retention.service.ts` governs retention; audit
    writes should be append-only at the database/application layer, and no
    user-facing endpoint should be able to delete or rewrite an audit
    record.

### Repudiation

- **Threat:** A party to a dispute denies having agreed to the terms, or
  denies having received a payout, with no reliable record to settle the
  disagreement.
  - **Impact:** Medium — disputes become he-said-she-said instead of
    verifiable.
  - **Likelihood:** Medium, absent strong logging discipline.
  - **Mitigations:** On-chain actions are inherently non-repudiable (a
    signed Stellar transaction is public and immutable); off-chain actions
    that affect a dispute's outcome should be logged by the `audit` module
    with enough detail (actor, timestamp, before/after state) to resolve a
    repudiation claim without relying on an operator's memory.

### Information disclosure

- **Threat:** KYC or other PII is exposed, via an authorization bug, a
  verbose error message, or a misconfigured storage bucket.
  - **Impact:** Critical — legal exposure (`data-protection-and-privacy.md`),
    reputational harm, and potential harm to the affected user.
  - **Likelihood:** Medium — this class of bug is common across web
    applications handling PII.
  - **Mitigations:** `kyc` and `screening` modules should apply the
    principle of least privilege to who can read verification data;
    `data-protection-and-privacy.md` and `operations-data-protection-boundaries.md`
    document the intended boundaries; the Trivy secret scan in
    `security-testing.yml` catches credentials accidentally committed, which
    is a common path to broader data exposure.
- **Threat:** Stellar signing keys used by the backend (for any operation
  the backend itself signs, as opposed to the user) are exposed via logs,
  error messages, or a compromised CI secret.
  - **Impact:** Critical — direct ability to move funds or forge contract
    calls the backend is trusted to make.
  - **Likelihood:** Low, if secrets are handled correctly; high-impact if it
    happens.
  - **Mitigations:** Secret detection in CI (Trivy `scanners: ... ,secret`),
    never logging secret material, and rotating any key that may have been
    exposed rather than assuming exposure without proof is safe.

### Denial of service

- **Threat:** An attacker floods an API endpoint (agreement creation,
  dispute filing, KYC submission) to exhaust backend resources or the
  Stellar account's fee budget.
  - **Impact:** Medium-high — degrades the product for legitimate users, and
    can burn real XLM in fees if the flood reaches chain-submission code
    paths.
  - **Likelihood:** Medium — public APIs are an obvious target.
  - **Mitigations:** `rate-limiting` module and its analytics service;
    `rate-limiting-tests.md` covers the intended behavior; background jobs
    (reconciliation, cleanup) should be scheduled to avoid competing with
    user-facing request load, which is the subject of a separate scheduling
    issue (#628) rather than this document.
- **Threat:** An attacker spams dispute filings or low-value agreements to
  exhaust arbiter capacity or off-chain processing queues.
  - **Impact:** Medium — degrades dispute-resolution quality/latency for
    legitimate disputes.
  - **Likelihood:** Medium.
  - **Mitigations:** `fraud` module signals, `dispute-sla-reconciler.service.ts`
    tracking SLA breaches (which would surface this pattern), and the
    `queues` module's dead-letter/monitoring services for detecting backlog
    growth.

### Elevation of privilege

- **Threat:** A regular user gains admin or arbiter privileges (e.g. via an
  authorization bug in role checks, or a forged JWT/session claim).
  - **Impact:** Critical — an elevated attacker could rule on disputes,
    access KYC data broadly, or reconfigure jurisdictions/governance.
  - **Likelihood:** Low-medium, depends on how consistently role checks are
    applied across every admin-facing endpoint.
  - **Mitigations:** `auth-endpoint-security.spec.ts` in the security CI job;
    role/permission checks should be enforced at the guard/middleware level
    rather than ad hoc per controller, so a missed check in one new endpoint
    cannot silently grant access.
- **Threat:** A compromised CI pipeline or dependency is used to inject code
  that grants an attacker elevated access in a future deployment (supply
  chain attack).
  - **Impact:** Critical.
  - **Likelihood:** Low, but the impact is high enough to warrant the
    existing controls.
  - **Mitigations:** `container-image-scan.yml`, dependency scanning in
    `security-testing.yml`, and pinned/reviewed CI action versions.

## Review and maintenance

- **Status:** Initial draft. Not yet reviewed or approved by the security
  team — that review, and sign-off, is a required follow-up before this
  document can be considered the team's agreed threat model rather than a
  starting proposal.
- **Update cadence:** Intended to be reviewed quarterly, and whenever a new
  module that touches funds, PII, or privileged roles is added. Record the
  review date and reviewer below once a review has happened:

| Date | Reviewer | Notes |
|---|---|---|
| — | — | Not yet reviewed |
