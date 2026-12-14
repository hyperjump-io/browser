# Fetch records (`src/fetch-record.js`)

Every `session.fetch` has a record: what was asked for, what caused it,
what each layer did, and how it ended.

- A record is made for every request, watched or not, because a later
  request names an earlier one's record as its initiator.
- Marks are for watching: no layer reads another's (see
  [How layers communicate](../principles/how-layers-communicate.md)).
- Only the session makes a record and writes its response, through state
  in a `WeakMap`. To everyone else it's read-only. `FetchRecord` is
  exported for `instanceof`, with a private declared constructor, so
  `new FetchRecord()` is a type error, not a record that throws when it's
  made.
- `initiator` isn't only for watching: only a `file:` initiator can refer
  to a `file:` URL (see [`file:` from `file:`](file-references.md)).
  `referrer` is worked out when the request starts, and the `file:` rule
  judges by it.
- An observer's error is thrown again later, as uncaught.
- A body is wrapped only while someone is watching, because it costs a
  stream for every response. So `endTime` and `bodySize` are known only for
  watched requests.

Rejected:

- Sessions as `EventTarget`s. The session needs to know whether anyone is
  watching or wants bodies.
- Records only while something is watching. An initiator from before would
  be missing.

## Traces (`src/trace.js`)

A `Trace` records what a session fetches, like a devtools network panel,
from the session's observers and the records. Waiting is read from the
throttle's and the scheduler's marks, because reading marks is what traces
are for (see
[How layers communicate](../principles/how-layers-communicate.md)).

Rejected:

- Reading the layers' state, like the scheduler's queue. It shows only
  what's waiting now.
