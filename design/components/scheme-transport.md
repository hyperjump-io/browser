# The scheme transport (`src/transports/scheme-transport.js`)

The bottom of a stack gives a request to the fetcher for its URL's scheme.

- Schemes are keys with the colon, as `URL.protocol` says them, so nothing
  is added to look one up.
- `with(schemes)` makes a copy, so a transport never changes.
- `networkFetcher` marks `network:start`, with the priority the request
  has then, and `network:response`.
- `networkFetcher` gives the runtime the cache mode (`ctx.cacheMode`). The
  runtime adding the Fetch standard's headers for it means a browser makes
  no CORS preflight for them.
  - Adding the headers in the session or the HTTP cache was rejected. A
    browser would make a preflight, and its cache wouldn't follow the mode.
  - Letting a browser answer `only-if-cached` with `mode: "same-origin"`
    was rejected. It's one origin, and the HTTP cache layer is how a stack
    has `only-if-cached`.
- `nodeTransport()` adds `file:` (see [The `file:` scheme](file-scheme.md)).
  Its `schemes` can replace any of them.
