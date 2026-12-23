# Penetration Testing Program

## Overview

This document defines Arbitra's penetration testing program: a recurring
cadence of external and internal security testing plus a public vulnerability
disclosure / bug bounty channel, so that security testing is not limited to
automated scanning alone (see [Vulnerability Management](./VULNERABILITY_MANAGEMENT.md)
for the broader triage/remediation process this program feeds into).

Use this document alongside:

- [Vulnerability Management](./VULNERABILITY_MANAGEMENT.md)
- [Security Audit](./SECURITY_AUDIT.md)
- [Security Best Practices](./SECURITY_BEST_PRACTICES.md)

---

## Program Components

| Component                     | Cadence   | Owner           | Scope                                                              |
| ------------------------------ | --------- | ---------------- | ------------------------------------------------------------------- |
| External penetration test      | Annual    | Security lead     | Full platform: API, web app, smart-contract-adjacent backend flows |
| Internal security audit        | Quarterly | Engineering lead  | Config review, threat model refresh, access review, code review    |
| Bug bounty / responsible disclosure | Continuous | Security lead | Public program, scoped per [Responsible Disclosure](./VULNERABILITY_MANAGEMENT.md#responsible-disclosure) |

The quarterly internal audit is already tracked in the
[Vulnerability Management Checklist](./VULNERABILITY_MANAGEMENT.md#quarterly);
this document adds the annual external engagement and the bug bounty program
around it.

---

## Annual External Penetration Test

1. **Engage a firm**: select an external firm with demonstrated application
   and API security testing experience (e.g. prior CREST/OSCP-certified
   assessors). This is a procurement/contracting decision made by the
   security lead and is outside the scope of what this repository's
   automation can execute.
2. **Scope**: production API surface, authentication/authorization flows,
   payment and custody-adjacent endpoints, and the admin/back-office
   surface. Exclude third-party infrastructure (cloud provider, CDN) unless
   explicitly authorized.
3. **Rules of engagement**: time-boxed test window, named point of contact,
   written authorization before testing begins, no destructive testing
   against production data.
4. **Findings intake**: every finding is logged as a security issue per the
   [Vulnerability Lifecycle](./VULNERABILITY_MANAGEMENT.md#vulnerability-lifecycle)
   and classified using the existing severity table, with the existing SLA
   clock (4h critical / 24h high / 7d medium / 30d low) starting at intake.
5. **Report**: the firm's final report and the internal remediation tracker
   are retained for the next cycle's comparison.

## Quarterly Internal Security Audit

Performed by engineering (not an external firm), covering:

- Configuration review (environment variables, IAM/role scopes, network
  policies).
- Threat model refresh for any components that changed materially since
  the last audit.
- Access review: remove stale credentials/API keys, confirm least-privilege
  on service accounts.
- A lightweight review pass of the top findings from the last automated
  scan (`pnpm audit`, Trivy, SAST) that remain open past their SLA.

This augments, and is tracked alongside, the existing
[Quarterly checklist](./VULNERABILITY_MANAGEMENT.md#quarterly) rather than
duplicating it.

## Bug Bounty Program

- **Platform**: a managed bug bounty platform (e.g. Bugcrowd or HackerOne)
  is the recommended channel once the program is ready to launch publicly;
  selecting and funding a specific platform is a business decision for the
  security lead, not something this repository's tooling can provision.
- **Scope**: same production surface as the annual pentest, explicitly
  excluding social engineering, physical attacks, and denial-of-service
  testing.
- **Rewards**: tiered by severity, aligned to the existing severity table
  in [Vulnerability Management](./VULNERABILITY_MANAGEMENT.md#severity-levels).
- **Until a managed platform is live**, the existing
  [Responsible Disclosure](./VULNERABILITY_MANAGEMENT.md#responsible-disclosure)
  channel remains the accepted intake path for externally reported
  vulnerabilities.

## Findings SLA Tracking

All findings from either the annual pentest or the bug bounty program are
tracked using the same severity/SLA table and remediation workflow already
defined in Vulnerability Management — there is intentionally no separate
tracker, so there is a single source of truth for open security findings
regardless of where they were discovered.

---

## Related Documentation

- [Vulnerability Management](./VULNERABILITY_MANAGEMENT.md)
- [Security Audit](./SECURITY_AUDIT.md)
- [Security Best Practices](./SECURITY_BEST_PRACTICES.md)
- [Incident Response](../INCIDENT_RESPONSE.md)
