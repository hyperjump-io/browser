# The file cache store (`src/http-cache/file-cache-store.js`)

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

- Between processes, the last write wins, and `maxSize` is only about
  right.
