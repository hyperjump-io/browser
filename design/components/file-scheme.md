# The `file:` scheme (`src/transports/file-scheme.js`)

`file:` URLs are fetched on a server the way a browser fetches them, with
`nodeTransport()`.

- What isn't a file, like a directory, a FIFO, or a device, is found from
  the open file.
  - Checking the path before opening it was rejected. It can change between
    the check and the open.
- No `Content-Type`: whoever reads the response says what it is.
- A `root` that can't be read is a network error naming `root`, so it
  isn't taken for a missing file. A session's `allowRetrieval` applies on
  top (see [What a session can fetch](allow-retrieval.md)).
- The path as written is checked against `root` before symlinks are
  followed, so the error doesn't tell whether a file outside `root` exists.
- The response's URL is the file's real path, with the query asked for, so
  a file reached through a symlink resolves references against its own
  directory.

Rejected:

- The requested URL as the response's URL for a symlink. References would
  resolve against the link's directory, and one file would be two
  documents.
- A `Content-Type` from a table of extensions. The transport would decide
  what files are, and a table can't know an application's types.
- `file:` in `defaultTransport()`. It needs Node.js.

## Known limitations

- The real path is found, then the file is opened, so someone who can
  change links in `root` meanwhile can get outside it.
- A file that changes during a read is read partly old and partly new.
