# Tracing (`src/trace.js`)

A `Trace` records what a session fetches, like a devtools network panel,
from the session's observers and the records (see
[Fetch records](fetch-records.md)).

- Waiting is read from the throttle's and the scheduler's marks. Reading
  marks is what traces are for (see
  [How layers communicate](../principles/how-layers-communicate.md)).

Rejected:

- Reading the layers' state, like the scheduler's queue. It shows only
  what's waiting now.
