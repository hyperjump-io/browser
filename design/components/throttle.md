# The throttle (`src/layers/throttle.js`)

A page's low-priority requests are held back while its important ones load,
like Chrome's resource scheduler. Where it goes is in
[Layers](layers.md#the-order).

- A page is a session. Its counts are in the session's state.

Rejected:

- Throttling in the scheduler. Its state is the network's, shared by every
  session, and the throttle's is a page's (see
  [State lives as long as what it's for](../principles/state-lifetimes.md)).
- Chrome's phases, like before the document's body has started. A session
  doesn't know about documents.
