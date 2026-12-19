# Response Compression

How API responses are compressed today, and what is not covered.

## Where compression happens

Compression is done by Nginx, in [`backend/nginx/nginx.conf`](../../nginx/nginx.conf)
(mounted by `docker-compose.production.yml`). The NestJS application does not
compress: `compression` is listed in `backend/package.json`, but `src/main.ts`
never registers it. A client that reaches the app directly, such as in local
development, receives uncompressed responses.

## Current Nginx settings

| Directive         | Value   | Effect                                              |
| ----------------- | ------- | --------------------------------------------------- |
| `gzip`            | `on`    | Gzip for clients that send `Accept-Encoding: gzip`  |
| `gzip_comp_level` | `6`     | Trade-off between CPU time and size (range 1–9)     |
| `gzip_min_length` | `1000`  | Skip bodies whose `Content-Length` is under 1000 B  |
| `gzip_proxied`    | `any`   | Compress even when the request came through a proxy |
| `gzip_vary`       | `on`    | Send `Vary: Accept-Encoding` for caches             |
| `gzip_types`      | see file | JSON, JavaScript, CSS, XML and plain text          |

`text/html` is always compressed by Nginx and does not need to be listed.
A response without a `Content-Length` header is compressed whatever its size.

## Not covered

- **Brotli** is not configured. It needs an Nginx build with the Brotli module,
  or compression in the application.
- Types outside `gzip_types`, for example `image/svg+xml` and
  `application/problem+json`, are sent uncompressed.
- Size reduction and CPU overhead have not been measured.
- `src/common/__tests__/api-compression.integration.spec.ts` tests a
  `CompressionService` class defined inside the spec file. It does not exercise
  the application or the Nginx configuration.

## Checking a deployment

```bash
curl -s -D - -o /dev/null -H 'Accept-Encoding: gzip' \
  https://<api-host>/api/<endpoint>
```

A compressed response has `Content-Encoding: gzip`. Pick an endpoint whose body
is larger than 1000 bytes.
