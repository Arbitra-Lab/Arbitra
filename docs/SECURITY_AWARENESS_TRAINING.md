# Security Awareness Training Program

This document defines the security awareness program referenced in
[SECURITY.md](../SECURITY.md). It covers training cadence, phishing
simulations, and guidelines. Tracking training completion and running
phishing simulations requires an HR/LMS and a simulation vendor that are
outside this repository's scope; this document is the policy those tools
should be configured against.

## Annual Security Training

- All employees and contractors with access to production systems complete
  security awareness training annually.
- Topics: phishing recognition, password hygiene, data handling, incident
  reporting, and secure coding basics (for engineering staff).
- New hires complete training within their first two weeks.

## Phishing Simulations

- Quarterly simulated phishing campaigns, run through a third-party
  simulation platform.
- Results (click rate, report rate) are reviewed by the security team after
  each campaign.
- Employees who fail a simulation receive immediate, targeted follow-up
  training.

## Security Guidelines

- **Password policy:** minimum 12 characters, no reuse across the last 5
  passwords, MFA required for all accounts with access to production or
  customer data.
- **Data handling:** customer data is only accessed on a need-to-know basis;
  no customer data leaves approved systems (no local copies, no personal
  email/cloud storage).
- **Incident reporting:** suspected phishing or security incidents are
  reported immediately to security@arbitra.dev.

## Tracking

Training completion and simulation results are tracked per employee and
reviewed quarterly. This requires integration with the organization's HR/LMS
platform, which is a decision for the Arbitra team to make outside of this
codebase.
