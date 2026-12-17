# The JSON AST (`src/json/`, `src/jref/`)

Documents are unist ASTs with positions, so they work with unified, and
editors can find the node at the cursor.

## Parsing

The parser is a hand-written recursive descent parser, ported from
`json-language-server`, and it never throws (see
[Parsing never fails](../principles/parsing-never-fails.md)). Recovery
runs in linear time.

- A byte order mark is `recovered`. `success` was rejected, because
  `JSON.parse` fails on it and an editor should say so. Failing was
  rejected, because the tree has everything.
- A number past a JavaScript number's range is a failure. `Infinity`, as
  `JSON.parse` has it, was rejected: `toJson` would write `null` without
  an error. Writing back `1e999` was rejected too, since `jsonValue` would
  give a value that isn't JSON.
- Points are found in document order. Finding a container's start point
  backward when it ended was a quarter of parsing a document of many
  lines. Finding lines forward from the last point's line, with a
  container making one array of children instead of one for each kind,
  made it 18% faster.
- Garbage collection is a third of parsing, since every node survives, so
  nothing is built on the way to a node: a scalar isn't an object of its
  type and value, a property returns only its node, the comma after an item
  is variables, not an object.
- Gathering children on one stack and slicing each container's array at
  its exact size made the tree 6% smaller, with no measurable change in
  time. The scanner's two reused tokens made parsing 3–13% faster.
- A second parser for valid JSON, tried first with the tolerant one as the
  fallback, was rejected. It made a valid document 24–38% faster, but one
  with an error near its end, as while typing at the end, took twice as
  long, and the two parsers would have to make the same tree.
- A duplicate property name is a warning, not an error. RFC 8259 allows
  it and says what a reader does is unpredictable: `JSON.parse` and
  `jsonValue` take the last, and `jsonStep` fails. Warnings don't change
  the status, because the tree has everything that was written.
  - An error was rejected. Every error makes a document `recovered`, and
    an application that accepts only `success` would refuse text that
    `JSON.parse` reads.
  - Dropping the earlier properties was rejected. The tree is what was
    written, and an editor needs both to show which one is extra.
- `duplicateNames` marks the path to a duplicate so a reader can tell
  whether there are any without reading the whole tree: scanning a tree
  for them took 35–157% as long as validating it against a schema. The
  parser knows as it finishes each container, because it counts the
  warnings, and the check makes parsing take 1.01–1.04 times as long.
  - A mark only on the object was rejected. Finding it would still mean
    reading the whole tree.
- The document has the parser's warnings, as `warnings`, next to
  `comments`, so a document from a media type keeps them: `browse` returns
  a target, not the parse result, and an application that reports a
  retrieved document's warnings gets them from the document. `fromJson`
  still returns them too. It's optional, because only the parser makes it.
  Rejected: rebuilding the warnings from `duplicateNames`, which would put
  the parser's job in every reader.

## Transforming

- The AST is what an application transforms, after parsing and before
  stringifying. The parser and `toJson` don't call the application's code.
  - A reviver and a replacer, like `JSON.parse`'s, were rejected. They're
    for values that can't be changed after they're built, and typing a
    reviver means typing a fold.
- `fromJref` makes references through a parser hook called for each
  object. It's only for objects, so it isn't a reviver, and it isn't
  exported. It costs `fromJson` nothing measurable.
  - A second pass over the tree was rejected. It cost 4–11%, mostly
    reading the tree again after it's left the CPU's cache.
  - A private reviver was rejected. It's a fold, and calling it at every
    node made `fromJson` up to 7% slower.
- A `$ref` that doesn't resolve with `URL.parse` is a failure, so every
  reference in a `success` or `recovered` tree can be followed.
- The JRef spec says every object with a `$ref` is a reference, and
  leaves what other properties do undefined.
  - Ignoring other properties, as the JSON Reference drafts and v1 do, was
    rejected. A document whose properties mean something to one reader
    would read as valid everywhere else.
  - A plain object for a `$ref` that isn't a string was rejected. A reference
    with a typo would be read as data without an error.
- An object with more than one `$ref` is an error.
  - The first or last `$ref` winning was rejected. Either one reads an
    ambiguous document without saying so.
  - An annotation that isn't an error, or a `reference` with an optional
    `href`, was rejected. Every complete tree could have references that
    can't be followed.
  - `"invalid-reference"` as a `JsonSyntaxErrorCode` was rejected. The
    JSON parser never makes it.
- Escaped names are unescaped after `fromJref` decides whether an object
  is a reference, and the locations in the property's value are made
  again. Escaped names are rare, so only a document that has one pays for
  it.
  - Unescaping a reference's own `$$ref` was rejected. The object would
    have two `$ref`s, and it would be written back as a second `$ref`.
  - Unescaping as the parser reads a name was rejected. A `$ref` and a
    `$$ref` would both be `$ref` by the time the object is a reference or
    not, so the tree would have to keep how each name is written.

## References

- Every media type with references makes a `jref-reference`, so `browse`,
  the walks, and unist tooling find all of them the same way.
  - An object with `jsonType: "object"` and an `href` was rejected. A
    reference isn't JSON, so the walks went into it and
    `jrefObjectKeys` gave `["$ref"]`, and a property next to the `$ref`
    was a member of a value that's somewhere else.
  - An object with the other properties beside its `$ref` in an
    `otherProperties` list was rejected. unist tooling doesn't go
    through it, and the tree isn't the document as it's written.
  - A reference type for each media type, like JSON Schema's own, was
    rejected. Each one would need its own `follow`.
- A reference has no `jsonType`, so to the member functions and the walks
  it's a scalar, even with `reference: "manual"`. `jrefJsonType` and
  `jrefValue` throw for one keyed on the missing `jsonType`, not on its
  `type`.
- A JSON Pointer treats a reference as a scalar too, as JRef says.
  - Going into a reference as it's written was rejected. It contradicts
    the spec, and a pointer that means one thing in JRef and another in
    a schema needs each document to say which, which isn't worth it for
    a draft-04 `$ref` with `definitions` next to it.
- `toJson` and `jsonValue` write the names the tree has, so only
  `jrefStringify` writes JRef as it was parsed. Reading the document as
  it's written, like linting or bundling do, is unist's job.
  - Escaping names in `toJson` and `jsonValue` was rejected. JSON's
    functions would need a hook that only JRef uses, and `jrefStringify`
    already escapes them.
- `jref-` is in the type because these are unist nodes in any unified
  pipeline, and `reference` is too generic not to be some other tree's.

## Nodes

- A node's annotations say what it is in its media type, like a
  reference's `href`. What an application learns about a node goes in
  unist's `data`.
  - Annotations in a map by `location` were rejected. Every traversal would
    need the map, and `type === "jref-reference"` wouldn't narrow.
- An overload of `jsonValue` for each `jsonType` was rejected. It only
  types a node narrowed to one.
- Nodes share points where their positions meet, which made parsing 3–7%
  faster. A transformer that changes a point in place changes every
  position that has it, so one that moves a node gives it a new position.
  - Freezing the tree was rejected. It's what an application transforms,
    and freezing cost a quarter of parsing or more, even for only the
    positions as they're made.

## Locations

- A location is an `href` (see
  [Identifiers are URLs](../principles/identifiers-are-urls.md)). The
  cache of encoded segments made `fromJs` two to three times faster and
  parsing take 0.82–0.92 times as long. SchemaStore's `package.json`
  corpus has 7,453 different names in 161,581.
  - Skipping the cache for a name that encodes to itself was rejected.
    Checking the name took as long as looking it up.
- Making up a URL for a file with no `path` or `url` was rejected.
  Relative references would resolve against a URL nothing said the
  document has.
- `fromJson` and `fromJref` return `{ document, errors }`, like
  `mdast-util-from-markdown`'s `fromMarkdown`, and media types and the
  unified plugins make documents with them, so a document is the same
  wherever it's parsed.
  - A result of the root, status, and comments was rejected. Everything
    that made a document built one from it by hand.
  - Parsing with a media type's `parse` was rejected. It's how a session
    picks a parser, and it throws for a syntax error.

## Known limitations

- A name with a lone surrogate has a location that doesn't lead back to
  it, because a URL makes it U+FFFD. A syntax error, or reading it as
  U+FFFD, was rejected, because either changes what `JSON.parse` reads.
- Node.js 26.3.1 resolves `x#a` against `urn:example:a`, which the URL
  Standard doesn't, so there that `$ref` is a reference. It's the
  platform's, so it isn't worked around.
