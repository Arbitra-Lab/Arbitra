import { SetMetadata } from '@nestjs/common';

export const SERVICE_SCOPE_KEY = 'service_scope';

/**
 * Marks an endpoint as callable only by a service-to-service JWT whose
 * `scopes` claim includes the given scope. Used on internal/infra endpoints
 * (monitoring, database introspection, etc.) that no end user should reach.
 */
export const RequireServiceScope = (scope: string) =>
  SetMetadata(SERVICE_SCOPE_KEY, scope);
