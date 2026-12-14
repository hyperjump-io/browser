# The scheduler and the throttle

Where each goes is in [Layers](layers.md#the-order).

## The scheduler (`src/layers/scheduler.js`)

Connection limits and priorities, shared by every session on the stack.

- A waiting request whose priority changes moves among its new peers by
  when it came. A change after it started does nothing (see
  [Priorities](priorities.md)).
- A request holds its slot until its body is done, which is when a
  browser's connection is free.
- Aborting a waiting request takes it out, unsent. Aborting one with a
  response fails its body, which frees its slot.

Rejected:

- Limits for each session. A browser's tabs share its connections (see
  [State lives as long as what it's for](../principles/state-lifetimes.md)).

## The throttle (`src/layers/throttle.js`)

A page's low-priority requests are held back while its important ones load,
like Chrome's resource scheduler.

- A page is a session. Its counts are in the session's state.

Rejected:

- Throttling in the scheduler. Its state is the network's, shared by every
  session, and the throttle's is a page's (see
  [State lives as long as what it's for](../principles/state-lifetimes.md)).
- Chrome's phases, like before the document's body has started. A session
  doesn't know about documents.

## Known limitations

- A body nobody reads, cancels, or aborts holds its slot, as Node.js's
  `fetch` holds a connection.
