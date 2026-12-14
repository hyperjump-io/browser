# The scheduler (`src/layers/scheduler.js`)

Connection limits and priorities, shared by every session on the stack.
Where it goes is in [Layers](layers.md#the-order).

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

## Known limitations

- A body nobody reads, cancels, or aborts holds its slot, as Node.js's
  `fetch` holds a connection.
