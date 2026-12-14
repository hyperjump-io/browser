# Redirects (`src/redirects.js`)

The session follows redirects one at a time, each as a new request down the
stack, so every layer sees each URL: the HTTP cache stores a cacheable 301,
a layer that answers a URL answers where a redirect leads, and the
scheduler sees the URLs really fetched.

- `maxRedirects` that isn't a whole number from 0, or `Infinity`, throws,
  because `NaN` would never end a loop.
- `maxRedirects` and `redirectSchemes` are session options. They're about
  what a session fetches, not how the stack fetches.
- In a browser, with `"follow"`, a redirect is sent again with
  `redirect: "follow"`.
  - Sending with `"follow"` in the first place was rejected. The session's
    headers for the first URL would go wherever it leads, and the session
    would have to know it's in a browser.
  - Returning the opaque redirect for `"follow"` was rejected. It's a
    response the caller can't read, as if it were the answer.

Rejected:

- `file:` as an opt-in in `redirectSchemes`. Any server the session fetches
  from could read any allowed file, as a `file:` document whose references
  read more, and the stack can't tell a layer's redirect from a server's.
- Ignoring `file:` in `redirectSchemes`. A session would seem to allow what
  it doesn't.
- A `Redirects` layer at the top of the stack. A layer above saw only the
  first request, nothing checked it was at the top, and what's decided for
  each URL would have to be below it.
- Letting the runtime follow them. Layers would see only the first URL, the
  cache couldn't store a redirect, and a server could send a request
  anywhere the transport goes.

## Known limitations

- A request's own headers follow every step, so a credential like
  `X-API-Key` goes wherever a redirect leads. A credential that should stay
  with its URL goes in the session's `headers`.
- In a browser, the browser follows redirects. Layers see only the first
  request, its rules apply instead of `redirectSchemes`, and only the final
  URL is checked against `allowRetrieval`, after it was sent, which is what
  CORS protects anyway.
