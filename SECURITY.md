# Security Policy

## Reporting a Vulnerability

If you believe you have found a security vulnerability in Arbitra, please
report it responsibly rather than opening a public issue.

- **Email:** security@arbitra.dev
- **Do not** disclose the issue publicly (GitHub issues, pull requests, social
  media) until we have had a chance to investigate and release a fix.

Include as much detail as you can:

- A description of the vulnerability and its potential impact
- Steps to reproduce (proof-of-concept code or a sample request, if
  applicable)
- The affected component, endpoint, or version

## Response SLA

| Stage                     | Timeline                     |
| ------------------------- | ----------------------------- |
| Acknowledgment             | Within 48 hours of report     |
| Initial triage & severity  | Within 5 business days        |
| Fix plan communicated      | Within 7 days of acknowledgment |
| Fix released               | Depends on severity; critical issues are prioritized |

We will keep you updated on progress throughout the process.

## Scope

In scope:

- The Arbitra backend API and its authentication, authorization, and data
  handling
- The Arbitra frontend application
- Smart contracts in `contract/`
- Infrastructure configuration in `infra/`

Out of scope:

- Denial-of-service attacks against shared infrastructure
- Issues requiring physical access to a user's device
- Social engineering against Arbitra staff or users
- Third-party services and dependencies (report those upstream)

## Recognition

We maintain a bug bounty program for valid, responsibly disclosed
vulnerabilities. Rewards are scaled to severity and impact and are at the
discretion of the Arbitra security team. Researchers who report valid issues
will be credited (with permission) in our security acknowledgments unless
they prefer to remain anonymous.

## Safe Harbor

We will not pursue legal action against researchers who:

- Make a good-faith effort to avoid privacy violations, data destruction, and
  service disruption
- Report findings promptly and do not exploit them beyond what is necessary
  to demonstrate the vulnerability
- Give us a reasonable amount of time to remediate before any public
  disclosure
