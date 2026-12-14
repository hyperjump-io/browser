# Documents (`src/documents/`)

`browse` retrieves a document through a session, parses it, and returns the
target a URL identifies in it, following references. It's what makes this
a hypermedia browser, and the stack is how it retrieves.

## Targets

A target is a node and the document it's in, because a reference only
means something in its document. unist meets the same need inside one
tree: `unist-util-visit` gives a node's `parent` with it. A node of a
contained document has its container, because the contained document is
found from the container and not the other way.

Rejected:

- `browse` returning only the node. The caller would look up its document
  again to follow a reference in it.
- Finding a node's document from its location. It searches for what
  `browse` already had, and two documents can say they contain a document
  with the same URL.
- A map from every node to its document. It's a walk of every tree for
  what a target already has.
- A node that refers to its document. unist trees are JSON-serializable,
  and that one would be cyclic.
- A target whose document is the contained document its node is in. The
  container couldn't be found from it.
- A public way to make a target, like `documentTarget(document, mediaType)`
  or `{ ...target, node }`. Code that makes one is missing a function, and
  it's wrong when a target has more than it copied.
- A class for a target. It holds no state.
- Visiting a missing root, or taking only documents that aren't
  `failure`. A walk would give a target `browse` says isn't there, or a
  tree with a valid root couldn't be read without a cast.

## `browse`

- It's a function of a session, `browse(session, url)`, not a method. A
  session is retrieval, and retrieval never imports document code (see
  [Packaging](packaging.md)).
- It's named for what a browser does with a URL: retrieve the page, go to
  what the fragment identifies, and follow redirects without being asked.
- A request a reference causes has the referring document's record as its
  `initiator`, so a trace shows it under that document (see
  [`file:` from `file:`](file-references.md)).
- `reference: "manual"` is how code reads a document as a whole, like
  finding every reference in it. There's no `"error"`, because nothing
  needs a reference to be a failure.
- `maxReferences` defaults to 20. None of the 7,133 references in the
  SchemaStore schemas of `sourcemeta/jsonschema-benchmark` went past two
  in a row. It's a session option, not `browse`'s, so the `jref*`
  functions are covered without passing it on.
- `browse` takes no `signal`. A document being retrieved is shared, so one
  caller's abort can't abort its request, and `maxReferences` bounds what
  it retrieves.
- The `jref*` functions take no `priority`: what they read is needed now
  (see [Priorities](priorities.md)).

Rejected:

- `browse` as a method of `Hyperjump`, or of a class `Hyperjump` extends.
  Retrieval would import documents, or a second class would do what a
  function does.
- `get`, `getTarget`, `dereference`, `resolve`, `load`, and
  `fetchDocument`. Too generic, a word users must learn first, jargon that
  suggests inlining every reference, what's done to a relative URL, or
  names that say it returns a document.
- `getDocument(session, url)` beside `browse`. `browse` with
  `reference: "manual"` already returns it.
- A `follow: false` option. A boolean doesn't say what else could be done,
  and a request's option for the same choice is `redirect`.

## Media types and types

`documents.d.ts` adds `mediaTypes` to `HyperjumpConfig`, so it's checked
where a session is made without the session's declaration knowing
documents (see [Media types](media-types.md)).

Rejected:

- A configuration typed as whatever it's given. TypeScript infers from an
  object literal only when it shares a property with the declared type, so
  `new Hyperjump({ mediaTypes })` was an error.
- `browse` typed as returning a JRef node whatever the media types are.
- The media types as an option of `browse`. Every call would pass them, and
  a session's documents were parsed with one list.

## What a session keeps

A session keeps every document it retrieves for as long as it lives (see
[State lives as long as what it's for](../principles/state-lifetimes.md)).

Rejected:

- Keeping documents by what caused them. A document would be retrieved
  again for each referrer, and two targets of one URL would have different
  documents.
- Giving the session a document it didn't retrieve. It would answer for a
  URL it wasn't retrieved from.

## Fragments

What a fragment identifies is a pure function of the document and its
`anchors` (`fragmentPointer`), so nothing needs the plugin once a document
is parsed, and a tree from anywhere can be read. A fragment that isn't an
anchor or a JSON Pointer is `ERR_ANCHOR_NOT_FOUND`, checked before
`jsonPointerGet`, whose `TypeError` is for a caller's mistake.

Rejected:

- The plugin on every entry and target, for `fragmentPointer`. A unified
  tree has no plugin, and one plugin can make documents whose fragments
  differ.
- A document that names its media type. A session without the plugin
  couldn't browse it.
- A plugin's `parse` returning a target, or the root's target on a unified
  file's `data`. A unified tree doesn't come from `parse`, and `data` goes
  stale when a transformer returns a new tree.

## Embedded documents

- An embedded document's fragments are its own, though it shares its
  container's set and record.
- Its URL is parsed when its container loads. One that isn't a URL keeps
  the container from being used.

Rejected:

- A document listing itself in `embedded`. The tree would be cyclic.
- Retrieving the URL for a self-reference. An editor's unsaved tree would
  be read from disk.

## Requests

`Accept` is set as a request header, so it wins over the session's
`headers`.

## Errors

A network error is the session's and a syntax error is the plugin's.
Anything else that keeps a document from being used is an `Error` with a
`cause.code` (see [Errors](errors.md)). It isn't a `TypeError`, because a
server answered.

Rejected:

- One error that wraps every reason, like a `RetrievalError`. Code would
  dig in the cause, and a network error would stop being what `fetch`
  rejects with.
- Error classes (see [Errors](errors.md)).

## Known limitations

- `browse` takes nodes to be a JSON AST, with references as
  `jref-reference` nodes that have an `href`.
- A media type whose fragments aren't names or JSON Pointers, like CSV's
  `#row=5`, can't say so with `anchors`.
