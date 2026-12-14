# HTTP cache (`src/http-cache/http-cache.js`)

An HTTP cache by RFC 9111, with the Fetch standard's cache modes. By default
it's a private cache, like a browser's.

- A 301 or a 308 without a lifetime is fresh for a day. That saves the
  round trips, and a redirect set by mistake goes away.
- The cache mode is `ctx.cacheMode`, not on the request, because Node.js's
  `fetch` refuses `only-if-cached` there unless the mode is `same-origin`,
  and then sends it.
- Counting how many times each URL is invalidated, to keep a response on
  its way from putting back what was removed, was rejected. It would grow
  with every URL ever invalidated. Only what's in flight is kept.
- `maxBodySize` is 16 MB because that's many times the biggest schema in
  SchemaStore, 815 KB.
  - A limit on the URLs `MemoryCacheStore` keeps was rejected. It doesn't
    limit memory.
- The store is the layer's, so sessions on a stack share it, like a
  browser's tabs (see
  [State lives as long as what it's for](../principles/state-lifetimes.md)).

## Where it goes

Above the layers that send requests, so a hit never sends one.

Rejected:

- `http-cache-semantics`. It doesn't do `stale-while-revalidate` or more
  than one variant for a URL.
- Partial content. Nothing here sends a `Range`, and resuming doesn't work
  for a compressed response, whose stored bytes are decoded.
- A store that does the HTTP. Writing a store would mean writing a cache.

## The file cache store (`src/http-cache/file-cache-store.js`)

- A URL is one file with all its `Vary` variants.
- Files are in 256 directories, so no directory gets too big.
- A directory it's given keeps its mode.

Rejected:

- Taking over the whole directory. A shared one would lose others' files.
- A file for each variant. Replacing a variant across files can't be
  atomic.
- JSON for the whole file. Binary bodies would change or grow a third.
- An index file of sizes and times. Every process would write it with every
  put.

## Known limitations

- Requests for the same URL that miss at the same time are each sent. A
  session's document cache keeps one session from asking twice, so only
  sessions that ask at once send it twice.
- Between processes, the file cache store's last write wins, and its
  `maxSize` is only about right.
