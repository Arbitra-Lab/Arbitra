# Database Read Replicas

Current state, and what to check before routing reads to a replica.

## Current state

- The application connects to a single PostgreSQL host (`DB_HOST`). The TypeORM
  configuration in `src/app.module.ts` has no `replication` block, so all reads
  and writes use that host.
- Terraform (`infra/terraform/modules/region`) creates a cross-region read
  replica for failover. In that region `DB_HOST` is the replica itself, which
  rejects writes until it is promoted.

## How TypeORM routes queries with `replication`

| Operation                              | Default target                       |
| -------------------------------------- | ------------------------------------ |
| Repository `find*`, query builder reads | Replica                             |
| `dataSource.query()` (raw SQL)         | Primary                              |
| `createQueryRunner()`                  | Primary, unless `'slave'` is passed  |

Setting `replication.defaultMode: 'master'` keeps reads on the primary. A read
can then opt in to a replica:

```typescript
const queryRunner = dataSource.createQueryRunner('slave');
try {
  return await dataSource
    .createQueryBuilder(Property, 'property', queryRunner)
    .getMany();
} finally {
  await queryRunner.release();
}
```

## Before enabling it

- Prefer opting in (`defaultMode: 'master'`). With the default, existing reads
  move to the replica, including reads that directly follow a write.
- Keep payment and escrow reads on the primary.
- Each host gets its own pool, so total connections grow with every replica.
- Keep migrations (`src/database/data-source.ts`) pointed at the primary.
- Monitor replication lag and decide what happens when it is too high.
- Measure read throughput before and after. No benchmark exists yet.
