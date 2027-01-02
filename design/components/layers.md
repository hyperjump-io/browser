# Layers (`src/layers.js`)

A stack is layers, each wrapping the one below it. A layer answers a
request itself, like a cache hit, changes the request or the response, or
passes the request on.

- A layer has an `inner`, so a stack can be walked (`layersOf`, the
  library's own) and a layer found by its class (`findLayer`), like by an
  application that purges its cache. A layer doesn't find another (see
  [How layers communicate](../principles/how-layers-communicate.md)).
- Each built-in layer is a class, with a function that makes a
  `Decorator`, like `httpCache()`. A class can have methods, like `purge`,
  and state that outlives a session, like a cache store.

## The order

Some layers only work in some places. Each one's document says why.

| Layer | Goes | Because |
| --- | --- | --- |
| `HttpCache` | above the throttle and the scheduler | a hit never waits |
| `Throttle` | above the scheduler | what a page asks for first is what the scheduler gets first |
| `Scheduler` | right above the transport | only requests that are sent use a connection |

Nothing checks the order. An order that's wrong still works, only not as
well.

## Response meta (`src/response-meta.js`)

What's known about a response that isn't part of it, like which layer made
it, is its meta (see
[Requests and responses are the platform's](../principles/platform-requests-and-responses.md)).

- It's in a `WeakMap` by response, so it goes away with the response.
- It's added to, not replaced (`setResponseMeta`), so each layer adds what
  it knows without knowing what the others said.
- A cloned or rebuilt response doesn't have it, so `cloneResponse` and
  `replaceBody` copy it. Both keep the response's URL and `redirected`.
- `trackBody` is how a layer holds something as long as a transfer lasts,
  like a connection slot, so aborting frees what a layer holds.

## The context

The context (`FetchContext`) has only the fields the session gives (see
[How layers communicate](../principles/how-layers-communicate.md)). A
layer that makes a new request gives it a `signal`.

Rejected:

- A `signal` on the context too. A layer could give one and not the other,
  and `fetch` reads only the request's.
- Layers as a list of `handle(request, ctx, next)` given to the session. A
  layer couldn't have methods, the stack wasn't a value, and a transport
  was a special case.
- A layer that makes identical requests in flight one request. A browser
  doesn't do it for `fetch`, and a document referred to twice is already
  fetched once by the session's documents. Doing it in the HTTP cache would
  only help stacks with a cache (see [HTTP cache](http-cache.md)).
- A layer that batches requests. It needs a server with a batch endpoint.
- `(next) => fetch` functions without a context. A layer couldn't keep
  per-session state, follow a priority, or say what it did.
