# Media types (`src/media-types/`)

A media type plugin parses a response into a document. JSON and JRef are
built in.

- What a list of plugins means is three pure functions of it
  (`acceptHeader`, `mediaTypeForContentType`, `mediaTypeForExtension`),
  tested without fetching.
- Nothing in the stack knows media types. `browse` chooses the plugin and
  sets `Accept`.
- A `Content-Type`'s parameters aren't parsed, because a parameter can't
  change which plugin parses.
- A plugin checks the URLs it reads. A URL it gives `browse` that isn't one
  is the plugin's bug, so `browse` throws `new URL`'s `TypeError`.

Rejected:

- Matching an extension's case. On a file system that ignores case,
  nothing else does, and Apache and nginx don't.
- Giving a plugin's bad URL a `cause.code`. A plugin's bug would look like
  a problem with the document.
- `parse` without the session. Whatever wraps `browse` would keep its own
  documents next to the session's.
- Plugins made for each session. The session is made from the
  configuration that has the plugins.
- Classes or factory functions. A plugin holds no state, and its only
  option is spread into the value.
- The `content-type` package. Only the media type is read, which is a few
  lines.
- Matching only a plugin's own media type. A suffix is how the JSON plugin
  parses every media type that's JSON.
- A later plugin replacing an earlier one for the same media type. The
  list would be a configuration language. An application writes it out.
- A `VFileMessage` for a syntax error. It would be a dependency for what
  the cause already has.

## Known limitations

- A plugin that reads parameters gets the whole `Content-Type`, not the
  value it was chosen for.
- A plugin that gets the document it's parsing waits for itself.
- What a plugin gets has the priority it asks for, not the document's.
