# What a session can fetch (`src/allowed-urls.js`)

Documents aren't trusted, so a document shouldn't make an application fetch
whatever it names, like an internal address or a file outside the project.

- `allowRetrieval` has the rule `headers` keys have (see
  [Request headers](request-headers.md)).
- `allowed-urls.js` is given the context URL and the default, so its tests
  don't change the working directory.
- The default is what's local, so it differs by runtime (`#context-url`).
  It's data, so an application extends it by writing it out.

Rejected:

- One default for every runtime. `["./"]` refuses a page's documents
  elsewhere on its origin, and `["/"]` in Node.js is the whole filesystem.
- Allowing everything by default, with an opt-in. The threat is the same,
  and users would be safe only if they opted in.
- A predicate. Extending the default would mean calling it, and a predicate
  would have to know to compare a `file:` URL by its real path. A predicate
  beside the list has the problem the list solves.
- Globs. `?`, `*`, `[`, and `:` already mean something in URLs, and
  `https://*.example.com/` matched as text matches
  `https://evil.test/x.example.com/`. `URLPattern` entries could come later.
- A layer. The stack is shared, a layer above would answer first, and the
  HTTP cache would have to be below it.
- A second place for layers, before the check, for documents an
  application has. A layer that answers URLs is listed in `allowRetrieval`.
  The `registry` isn't a layer (see [The registry](registry.md)).

## Where it's checked

The session checks before the stack does anything: the URL that's asked
for, before its headers are found, where a redirect leads, before it's
followed (see [Redirects](redirects.md)), and a response's URL that isn't
the one asked for, like the real path of a symlink or where a browser's
redirect led. The [`file:` from `file:`](file-references.md) rule is
checked at each of these too.

Only the session checks. Code that calls the stack directly is trusted, and
a document can't call code. A layer that fetches for a document goes
through the session. A layer's own work, like revalidating, is for a URL
that was allowed.

What a layer answers without fetching, like the HTTP cache, has to be
allowed too, because the session can't know which layer will answer.

## Symlinks

- `file:` entries are compared by real path, like `file:` URLs, so a
  working directory reached through a symlink allows its own files.
- A path with no real path is checked where it would be (`#real-url`). An
  entry is treated the same, so a bad one doesn't break the others.
  - Checking it as written was rejected. A missing file under an entry
    reached through a symlink, like `/tmp` on macOS, would be refused.
- The `file:` scheme's `root` is the transport's limit, for every session
  (see [The `file:` scheme](file-scheme.md)). Each fetch finds the real
  path twice.

## Known limitations

- The URL is checked, not the address it connects to, so DNS that points at
  an internal address gets through. A `fetch` dispatcher could check it,
  but it needs `undici`.
- Someone who can change the filesystem can swap in a symlink between the
  `realpath` and the open. Documents are what's untrusted, not the
  filesystem.
