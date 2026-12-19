# GraphQL Query Batching

**Status: not available.** The backend exposes a REST API under `/api` and has no GraphQL endpoint or GraphQL dependency. A JSON array of queries therefore cannot be submitted.

The `/batch` routes are unrelated: they queue bulk data imports and report job status. They do not combine several API calls into one request.

## Prerequisite

Batching needs a GraphQL endpoint first. It is a transport feature of the GraphQL server, so the server library determines how it is enabled.

## Requirements for Batching

| Behaviour | Requirement |
| --- | --- |
| Request | Accept an array of operations |
| Execution | Run operations concurrently |
| Response | Return one result per operation, in request order |
| Errors | An error in one operation must not discard the other results |

## Safeguards to Design First

- **Rate limiting:** the global `ThrottlerGuard` limits HTTP requests. A batch of many operations could count as a single request, so count or cap operations too.
- **Batch size:** set a maximum number of operations. The request body size limit (1 MB of JSON by default) does not bound the work a small batch can cause.
- **Query cost:** limit depth and complexity for each operation and for the batch as a whole.
- **Database pool:** concurrent operations share one pool. See [Connection Pooling](../../../docs/database-performance-optimization.md#5-connection-pooling).
- **Authorization:** check access for every operation, not once per batch.
- **Mutations:** decide whether mutations may be batched, since concurrent execution does not preserve their order.

## Verifying the Improvement

Compare the same operations sent individually and as one batch, against the same data. Record total latency, the number of HTTP requests and database pool usage.
