# Service Worker Caching

What [`public/sw.js`](../public/sw.js) does today. It only handles same-origin
`GET` requests; everything else goes straight to the network.

## Strategy by request type

The first matching row applies.

| Request                                   | Strategy               | If the network fails                     |
| ----------------------------------------- | ---------------------- | ---------------------------------------- |
| Path starts with `/api/`                  | Network only           | `503` JSON `{ "offline": true }`         |
| Page navigation                           | Network first          | Cached page, then `/offline`             |
| Style, script, image, font, worker        | Stale-while-revalidate | Cached copy, if there is one             |
| Any other same-origin `GET`               | Network first          | Cached copy, otherwise a network error   |

An API served from another origin is not intercepted at all.

## Caches and versioning

| Cache                  | Contents                                  |
| ---------------------- | ----------------------------------------- |
| `arbitra-pwa-v3-static`  | `PRECACHE_URLS`, added at install       |
| `arbitra-pwa-v3-runtime` | Responses stored while the app is used  |

On activation the worker deletes every cache except the two for its own
`VERSION`. Bump `VERSION` when a change requires old entries to be discarded.
Precaching uses `cache.addAll`, so one failing URL fails the whole install.

## Limitations

- Responses are cached without checking `response.ok`, so an error response can
  replace a good cached copy.
- The runtime cache has no size or age limit.
- Cached pages are not cleared on logout.
- Static assets are not cache-first: every hit also starts a network request.
- Network-first requests have no timeout; the fallback is used only after the
  request fails.
- The background refresh is not wrapped in `event.waitUntil`, so the browser may
  stop the worker before the cache is updated.
