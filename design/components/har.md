# HAR export (`src/har.js`)

A trace's records as a HAR 1.2 log, so a trace opens in Chrome's or
Firefox's network panel.

- Each redirect the session followed is an entry of its own, as browsers
  record them. Only the last step has its response's headers.
- `fetch` doesn't say DNS, connect, or TLS times, so they're `-1`, which
  HAR allows.
- `_source`, `_cache`, `_error`, and `_marks` say what the stack did.
- Tests check the output against the HAR 1.2 schema (`har-validator`).

Rejected:

- The record's request headers on every redirect step. After a redirect to
  another origin, the HAR would show credentials the session didn't send
  there.

## Known limitations

- A credential in another header, like `X-API-Key`, or in a query, is kept.
