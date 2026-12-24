# Zero-trust for internal/infra endpoints

## What this covers

`Arbitra` is a single deployable NestJS process (`backend/src/main.ts`) — there
are no separate internal microservices to put mTLS between. The real
zero-trust gap in this codebase was that `MonitoringController`'s infra-only
endpoints (`/metrics`, `/cache/stats`, `/api/database/health`, `/history`,
`/pool`, `/size`, `/queries`) had **no authentication at all**: anyone who
could reach the process could read database pool internals, slow-query
details and cache stats.

This is now fixed at the application layer:

- **Every request verified**: `ServiceAuthGuard` requires a service JWT in
  `Authorization: Bearer <token>`, signed with `SERVICE_JWT_SECRET` — a secret
  kept separate from the end-user `JWT_SECRET` so a leaked user session token
  can never be replayed against these endpoints, and vice versa.
- **Authorization policy (who can call what)**: `@RequireServiceScope('monitoring:metrics' | 'monitoring:cache' | 'monitoring:database')`
  plus `ServiceScopeGuard` checks the caller's own token actually grants the
  scope the route needs, instead of any valid service token unlocking
  everything.
- **Audit logging**: `/metrics`, `/cache/stats` and `/api/database/*` were
  added to `AuditInterceptor`'s sensitive-path list, and the interceptor now
  falls back to the caller's service identity (`service:<name>`) as the audit
  actor when there is no end-user session, so every inter-service call is
  logged the same way sensitive user-facing reads already are.

A service token is minted out-of-band (e.g. by whatever deploys the
Prometheus scraper or an internal ops dashboard) with `jwtService.sign({
service, scopes }, { secret: SERVICE_JWT_SECRET })` — this PR does not add an
endpoint to mint these, since the existing infra operators mint it, not an
end user.

## What this does not cover

**mTLS between services is not implemented.** With one process and no
internal network boundary to terminate TLS on, there is nothing in
application code to add it to — mutual TLS belongs at the ingress or
service-mesh layer (e.g. a reverse proxy or mesh sidecar terminating client
certs before traffic reaches this process), which is an infrastructure/
deployment decision outside this repository's code. If `Arbitra` is ever
split into genuinely separate deployable services, that's the point to
revisit mTLS; until then, the JWT-based scheme above is the proportionate
zero-trust control for a monolith's internal-only endpoints.
