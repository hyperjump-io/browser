# The JSON AST (`src/json/`, `src/jref/`)

Documents are unist ASTs with positions, so they work with unified, and
editors can find the node at the cursor.

## Parsing

The parser is a hand-written recursive descent parser, ported from
`json-language-server`, and it never throws (see
[Parsing never fails](../principles/parsing-never-fails.md)). A
document's status is `success`, `recovered` (every error was resolved by
reading the intent, like a trailing comma), or `failure`.

- Only a failure has `json-invalid` and `json-missing` nodes. `JsonNode`'s
  type parameter for them defaults to `never`, and `hasStatus` narrows by
  status.
- Syntax errors are plain objects in `errors`. The unified plugins make
  them `VFileMessage`s, with an `accept` option for the worst status that
  passes. The media type plugins throw (see [Media types](media-types.md)).
- An unclosed container, or a property with no value, extends to where
  parsing stopped, so the cursor is inside it while typing at the end, as
  in `json-language-server`.
- `allowComments` supports JSONC. Nesting is limited to 1000 levels, and
  recovery runs in linear time.
- A byte order mark is `byte-order-mark`, and the status is `recovered`.
  `readFile` and a `VFile` leave one in the text, and RFC 8259 lets a parser
  ignore it.
  - `success` was rejected, because `JSON.parse` fails on it and an editor
    should say so. Failing was rejected, because the tree has everything.
- A number past a JavaScript number's range, like `1e999`, is
  `number-out-of-range`, a failure, so no tree has a number that can't be
  written back. A number too small, like `1e-999`, is 0, and a whole
  number past 2^53 loses precision, as in `JSON.parse`. Each is still a
  JSON number.
  - `Infinity`, as `JSON.parse` has it, was rejected. `toJson` would write
    `null` without an error. Writing back `1e999` was rejected too, since
    `jsonValue` would give a value that isn't JSON.
- Points are found in document order. A container's or a property's start
  point is found where it starts, not when it ends. Finding one backward
  searched the line starts and lost the line the parser was on, which was a
  quarter of parsing a document of many lines.
- Lines are found going forward from the last point's line. A table of
  every line's start is made only for a point behind it, like an error's
  after parsing, or for text with a `\r`. With a container making one
  array of children instead of one for each kind, it made parsing a
  document of many lines 18% faster.
- Garbage collection is a third of parsing, since every node survives, so
  nothing is built on the way to a node: a scalar isn't an object of its
  type and value, a property returns only its node, the comma after an item
  is variables, not an object.
- A container's children are gathered on one stack for every container
  being parsed, and its array is sliced from it at its exact size when it
  closes. An array that's pushed to has room for 16 children from the
  first push, so it took 184 bytes for two. It made the tree 6% smaller,
  with no measurable change in how long parsing takes.
- The scanner writes each token into one of the parser's two tokens, the
  current one and the one looking ahead, instead of making an object for
  it. It made parsing 3–13% faster.
- A second parser for valid JSON, tried first with the tolerant one as the
  fallback, was rejected. It made a valid document 24–38% faster, but one
  with an error near its end, as while typing at the end, took twice as
  long, and the two parsers would have to make the same tree.
- The scanner finds a token like `{` or `,` by its character code in an
  array. An object with keys like those is a dictionary, and scanning took
  twice as long.

- A property whose name an earlier property of its object has is a
  warning (`duplicate-property-name`), not an error. RFC 8259 allows it and
  says what a reader does is unpredictable: `JSON.parse` and `jsonValue`
  take the last, and `jsonStep` fails. Warnings are returned next to the
  errors and don't change the status, because the tree has everything
  that was written.
  - An error was rejected. Every error makes a document `recovered`, and
    an application that accepts only `success` would refuse text that
    `JSON.parse` reads.
  - Dropping the earlier properties was rejected. The tree is what was
    written, and an editor needs both to show which one is extra.
- The object with the duplicate, and every array, object, and reference
  it's in, has `duplicateNames: true`. What a reader does about
  duplicates is its own choice, and it needs to know whether there are
  any without reading the whole tree: scanning a tree for them took
  35–157% as long as validating it against a schema. From the root, only
  the marked nodes lead to one. The parser knows as it finishes each
  container, because it counts the warnings. `fromJref` copies the mark
  from an object to the reference that it makes of it.
  - Names are compared with each other in an object with 8 properties or
    fewer, and with a set in a bigger one. Parsing takes 1.01–1.04 times
    as long with the check.
  - A mark only on the object was rejected. Finding it would still mean
    reading the whole tree.

## Transforming

- The AST is what an application transforms, after parsing and before
  stringifying. The parser and `toJson` don't call the application's code.
  - A reviver and a replacer, like `JSON.parse`'s, were rejected. They're
    for values that can't be changed after they're built, and typing a
    reviver means typing a fold.
- `fromJref` makes each object with a `$ref` a reference as the parser
  makes the object. The parser tells it of each object, inner ones
  first, and a node it returns is in the object's place. It's only for
  objects, so it isn't a reviver, and it isn't exported. `fromJref` takes
  about as long as `fromJson`, and the hook costs `fromJson` nothing
  measurable.
  - A second pass over the tree was rejected. It cost 4–11%, mostly
    reading the tree again after it's left the CPU's cache.
  - A private reviver was rejected. It's a fold, and calling it at every
    node made `fromJson` up to 7% slower.
- A `$ref` that doesn't resolve with `URL.parse`, like `b` against
  `urn:example:a`, makes a `jref-invalid-reference`, with a
  `JrefSyntaxError`, and the status `failure`. So every reference in a
  `success` or `recovered` tree can be followed.
- An object with a `$ref` that isn't a string, like `{ "$ref": 42 }`, is
  a `non-string-reference`, which makes a `jref-invalid-reference`. Each
  property of a reference other than `$ref` is an
  `unknown-reference-property`, and the reference is still one, with the
  property in its object. The JRef spec says every object with a `$ref`
  is a reference, and leaves what other properties do undefined. JRef
  defines none, so an error keeps a document from depending on what one
  means.
  - Ignoring other properties, as the JSON Reference drafts and v1 do, was
    rejected. A document whose properties mean something to one reader
    would read as valid everywhere else.
  - A plain object for a `$ref` that isn't a string was rejected. A typo'd
    reference would be read as data without an error.
- A `$ref` whose value couldn't be parsed makes a `jref-invalid-reference`
  with only its JSON syntax error, which says what's wrong.
- A `$ref` that's an absolute `file:` URL is an `absolute-file-reference`
  (see [`file:` from `file:`](file-references.md#absolute-file-urls)).
- An object with more than one `$ref` is a `duplicate-reference`. Two
  readers could disagree about where it refers, which is why RFC 6901 and
  `jsonStep` fail on a duplicated name too.
  - The first or last `$ref` winning was rejected. Either one reads an
    ambiguous document without saying so.
  - An annotation that isn't an error, or a `reference` with an optional
    `href`, was rejected. Every complete tree could have references that
    can't be followed.
  - `"invalid-reference"` as a `JsonSyntaxErrorCode` was rejected. The
    JSON parser never makes it.
- A name that's two or more `$` and `ref` is escaped, as the JRef spec
  says: `$$ref` is the name `$ref`. `fromJref` is told of an object with
  its names as they're written, so a `$ref` makes a reference and a
  `$$ref` is a property named `$ref`. In an object that isn't a reference,
  it then removes the `$` and makes the locations in the property's value
  again, so locations and JSON Pointers use the name. Escaped names are
  rare, so only a document that has one pays for it, and a name is checked
  for a `$` before the pattern, which kept parsing as fast as it was.
  `jrefStringify` escapes a plain object's names again.
  - A reference's own object keeps its names as they're written, so a
    `$$ref` next to its `$ref` stays `$$ref`, and `jrefStringify` writes
    the object as it is. It's an `unknown-reference-property` whose
    `actual` is the name, `$ref`. Unescaping it would give the object two
    `$ref`s, and it would be written back as a second `$ref`.
  - Unescaping as the parser reads a name was rejected. A `$ref` and a
    `$$ref` would both be `$ref` by the time the object is a reference or
    not, so the tree would have to keep how each name is written.

## References

- A reference is a `JrefReferenceNode`: `type: "jref-reference"`, an
  `href`, and one child, the JSON it's written as, like JRef's
  `{ "$ref": ... }` object. Every media type with references makes it,
  with its own annotations and its own child, so `browse`, the walks, and
  unist tooling find all of them the same way.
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
  `jrefValue` throw `ERR_NOT_JSON` for one, keyed on the missing
  `jsonType`, not on its `type`, and code tells one with
  `jrefIsReference` and reads it with `jrefHref`.
- A JSON Pointer treats a reference as a scalar too, as JRef says, so
  `jsonPointerGet`, and so a fragment `browse` finds, can end at one but
  can't go into it.
  - Going into a reference as it's written was rejected. It contradicts
    the spec, and a pointer that means one thing in JRef and another in
    a schema needs each document to say which, which isn't worth it for
    a draft-04 `$ref` with `definitions` next to it.
- The functions that read JSON as it's written, `toJson` and `jsonValue`,
  write a reference as its child. They write the names the tree has, so
  a JRef tree's escaped names are written unescaped, and only
  `jrefStringify` writes JRef as it was parsed. Reading the document as
  it's written, like linting or bundling do, is unist's job, with
  `visit` over the tree.
  - Escaping names in `toJson` and `jsonValue` was rejected. JSON's
    functions would need a hook that only JRef uses, and `jrefStringify`
    already escapes them.
- `jref-` is in the type because these are unist nodes in any unified
  pipeline, and `reference` is too generic not to be some other tree's.
- `jref-invalid-reference` is the same wrapper without `href`, so it isn't
  JSON either, and it's still written as it was.

## Nodes

- Property nodes have positions and a type parameter for annotations, and
  the utilities are generic over it. A node's annotations say what it is
  in its media type, like a reference's `href`. What an application learns
  about a node goes in unist's `data`.
  - Annotations in a map by `location` were rejected. Every traversal would
    need the map, and `type === "jref-reference"` wouldn't narrow.
- `jsonValue` makes properties as own properties, like `JSON.parse`, so a
  `"__proto__"` key can't set the prototype. Its return type is the value
  of the node's `jsonType`.
  - An overload for each `jsonType` was rejected. It only types a node
    narrowed to one.
- The iterators are `@hyperjump/pact`'s, a `map` over the children.
  - Generators were rejected. They show up when profiling, and reading
    members is most of what browsing does.
- Nodes share points where their positions meet. A property starts at its
  name's start point and ends at its value's end point, and an empty
  position starts and ends at one point. It made parsing 3–7% faster. A
  transformer that changes a point in place changes every position that
  has it, so one that moves a node gives it a new position.
  - Freezing the tree was rejected. It's what an application transforms,
    and freezing cost a quarter of parsing or more, even for only the
    positions as they're made.

## Locations

- A node's location is its document's URL with a JSON Pointer fragment,
  percent-encoded with what the URL Standard encodes in a fragment, and
  `%`. It's an `href` (see
  [Identifiers are URLs](../principles/identifiers-are-urls.md)).
  `appendToLocation` caches each segment's encoded form and doesn't encode
  array indexes. Encoding was most of what `fromJs` took, and the cache
  made it two to three times faster (0.35–0.54 times as long on
  SchemaStore's `package.json`, `tsconfig.json`, and OpenAPI 3.0
  corpora), and parsing take 0.82–0.92 times as long. It holds names of up to 100
  characters and is cleared when it reaches 10,000. `package.json`'s
  161,581 names have 7,453 different ones.
  - Skipping the cache for a name that encodes to itself was rejected.
    Checking the name took as long as looking it up.
- `fromJson` and `fromJref` are given the document's URL and parse it. One
  with a fragment throws, because its locations would have two.
- The unified plugins make the URL from the file's `path` and `cwd`, or
  from the `url` option for a file without a path. A file with neither, or
  with both, fails the parse.
  - Making up a URL was rejected. Relative references would resolve
    against a URL nothing said the document has.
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
