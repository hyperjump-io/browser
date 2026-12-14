# Sessions (`src/hyperjump.js`)

A session is the requests that belong together, like a page load's. It sits
on a stack it's given and gives the stack what the stack can't know: what
it can fetch (see [What a session can fetch](allow-retrieval.md) and
[`file:` from `file:`](file-references.md)), the
[headers](request-headers.md) for each URL, [redirects](redirects.md), a
signal, and state. The class is `Hyperjump`, and a layer has the session as
`ctx.session`.

- The default stack (`#default-stack`):
  - In Node.js it has the scheduler, because Node.js opens a connection for
    every `fetch`, so 50 requests to one origin would open 50 connections.
    A browser limits connections itself.
  - It has no HTTP cache. A default stack lives as long as its session, so
    the cache would go with it, and a browser caches already.
- `priority` and `initiator` aren't given to `new Request`, because
  runtimes ignore them or reject some values. They go to the stack as
  context (see [Layers](layers.md)).
- For `state`, see
  [State lives as long as what it's for](../principles/state-lifetimes.md).

Rejected:

- Child sessions, nested like an iframe. There's no use case for one.
- A `baseURL` option. A document's references resolve against its own URL,
  and a caller with a base resolves against it (`new URL(path, base)`). A
  base the session held would also decide what's local, so
  `allowRetrieval`'s default would stop being the working directory or
  the page.
- A stack that's private to the session, because calling the stack directly
  isn't checked by `allowRetrieval`. Whatever has the stack is the
  application or its layers, which could call `fetch` anyway (see
  [What a session can fetch](allow-retrieval.md)).
- `fork()`. A sibling is `new Hyperjump({ ...config, headers })`.
- `new Hyperjump(stack, options)`. An application would keep two values for
  one configuration.
- One default stack shared by every session without one. Sessions that
  never said they belong together would share the scheduler's limits.
- A class that holds the configuration and makes sessions. A plain object
  holds it already.
