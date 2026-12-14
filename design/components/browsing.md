# Browsing (`src/documents/step.js`, `visit.js`, `select.js`, and `walk.js`)

Browsing is `browse` and the `jref*` functions that go on from where it
leads (see [Documents](documents.md)). The ones that step one level are
named for the `json*` functions, and the ones that walk are the unist
utilities, for a tree with its references followed. They take the session
first, then the counterpart's arguments with a target for the node.

- They take and give targets, not nodes, because a reference is followed
  from its document.
- Steps (`jrefStep` and the iterators) are for recursion that builds a
  result from what comes back, like compiling a document. A visitor can't
  return one, and a selector's results have no key or structure.
- They're async, because following a reference can retrieve a document,
  and what's needed next isn't known until a value is read.
- A walk or a step that starts at a reference follows it after the
  selector and options are checked, so a mistaken call retrieves nothing.
- They take a node of any tree. All they need is a `jref-reference` node
  with an `href`, so what's built on the browser can browse its own trees.

Rejected:

- Synchronous `jref*` functions with an async `follow`. It's as many
  `await`s, and a missed `follow` returns a reference instead of a value.
- A walk that gives the visitor errors and goes on, like `onError`. Code
  that carries on past a broken reference, like lint, browses as written
  and follows each with `browse`, so it has the reference and why it
  failed. A find would find less without saying so.
- Taking only nodes that aren't references, or throwing for one. Every
  caller would check `node.type` first, and untyped code would walk the
  reference as an object, which looks like an answer.
- The type of the node given, for what's returned. A reference can lead to
  another media type. A node with only `type: string` can't be narrowed.
- A `jrefPointerGet`. A JRef fragment's pointer doesn't go through
  references, so `browse` with a fragment is the one correct way.
- A public `targetFor(target, node)`. Applications would be making targets.

## Steps

- The iterators are `@hyperjump/pact`'s, a `map` over the node's
  children, so overlapping `next()` calls get members in order.

Rejected:

- Not taking the session in `jrefObjectKeys` and friends. Given a
  reference as written, they'd give nothing, which looks like an answer.
- A type predicate for each kind of value, like `isJrefString`. Following
  is async, so it can't narrow.
- `browse` with `href` and `referencedFrom` for `jrefFollow`. Every caller
  wrote the same three lines. `jrefSelect(session, ":scope", target)`
  works but doesn't say it follows.
- `jrefHref` giving `undefined` for a target that isn't a reference. Every
  URL would need a check, even where a test found only references.
- `jrefLocation` following the target. Where a reference leads is
  `jrefLocation(jrefFollow(...))`.
- Generators, or an async iterator class of this package's. Generators
  show up in profiles, and a class would rewrite pact's `map`.
- Stepping only through selectors. A selector is parsed for each step,
  keys need quoting, and `> *` loses its keys.

## As written

- A reference isn't JSON (see [References](json-ast.md#references)), so
  it's a scalar to the steps and the walks, followed or not. What it's
  written as is for unist tooling, like `visit`, which goes through
  `children`.
- With `reference: "manual"`, they're still async. An async step is
  300–400 nanoseconds a node, 12–21 times a synchronous one, which is a
  few percent of compiling a schema.

Rejected:

- Walking into a reference with `reference: "manual"`. Its `$ref` isn't a
  member of anything, and it would make a JRef reference and a JSON Schema
  reference look different to a walk.
- `unist-util-visit` and the `json*` functions, with a way to make a
  target from their nodes. Following a reference takes a target.
- Synchronous steps for reading as written. It's API for a few percent.
  It's worth another look for something that walks whole documents as
  written many times without parsing them again, like an editor.

## Visiting

- The visitor gets a key, not a unist `index`, which wouldn't find a
  reference's value.
- A test's arrays can't nest. A recursive test type makes inference too
  deep.

Rejected:

- `ERR_REFERENCE_CYCLE` for a recursive definition. It's a valid document.
- Visiting each location once. A visitor that keeps state by key or
  parent would miss every use of a shared value after the first.
- `unist-util-is` for tests. Its function tests take an index, and it
  throws for a key that isn't a number.

## Finding

Rejected:

- `unist-util-find`'s conditions. Its string matches a node whose `value`
  contains it, unlike `jrefVisit`'s.
- Returning nothing for a reference-only test. Untyped code gets no hint,
  and the walk runs until `maxDepth`.

## How deep a walk goes

- `jrefSelectAll` loses what it found when it throws `ERR_MAX_DEPTH`.

Rejected:

- Stopping at `maxDepth` and going on, or returning `{ nodes, truncated }`.
  Results that miss what's deeper look right, and every caller would have
  to check.
- Limiting references followed or documents retrieved. A broad, shallow
  walk, like every person in a film, is correct to retrieve.

## Stopping a walk

- A visit costs the document as a tree, which `maxDepth` doesn't bound, so
  walks take a `signal`, and visits take `maxRevisits` for applications
  that pass no signal.
- A walk waits for the next task every 1000 nodes (`STEPS_PER_TASK`),
  about a millisecond at 600 nanoseconds a node. It cost less than
  run-to-run noise in Node.js 26, Chromium 157, and Firefox 160, and a
  10 ms timer ran at about 11 ms instead of after the walk. Every 100 nodes
  cost a third of a walk in Chromium, where a wait is 16 µs.
- `maxRevisits` compares with nodes reached, so it's about a document's
  shape, not its size, and a hostile document's cost grows with its size:
  about 1 s for 1.6 KB and 13.5 s for 800 KB.
- Of the 57 SchemaStore schemas in `sourcemeta/jsonschema-benchmark`, a
  grammar (`cql2`) revisited 126,782 times, 180 for each node reached,
  and the largest (`biome`) 619,115 times, 25.5 for each. No other passed
  7 for each. The default of 250,000 fits `cql2` with twice the room it
  needs, and the comparison lets `biome` through.
- Keeping every node reached costs a followed visit about 30%. A set each
  for reached and visited cost 40%.

Rejected:

- Pausing by time. It reads a clock at each node.
- Counting revisits for each node. A padded document's work grows with
  the square of its size: 112 s for 21 KB.
- A limit on visits, or on revisits with no comparison. A correct broad
  walk makes many, and allowing `biome` lets a hostile document run as
  long.
- Comparing with references followed, not nodes. `biome`'s nested sharing
  made it an error.
- Another default. Smaller fails `cql2`. A million lets 1.6 KB run 4 s.

## Selecting

- `[key=...]` is a pseudo-attribute for the property name or index a value
  is at, since a value doesn't have its key. A media type shouldn't
  annotate nodes with a `key`.
- A selector that isn't supported is a `SyntaxError` with no code, a
  mistake in the call.
- What's returned is narrowed by `[jsonType=...]`, because reading a
  scalar is what selection is most for.

Rejected:

- `unist-util-select`. Following is async, and it matches the tree as
  written.
- `:key(director)`. It's longer for the selector used most.
- Not walking under a reference back to a node being walked, as visits do.
  A selector's partial matches differ by path, so it would miss matches.
- Comparing unquoted values as JSON. Keys and `jsonType` are strings, so
  common selectors would need quotes.
- `:has()`, for now. It follows references under a node even for
  `jrefSelect`.
- Sibling combinators and `:nth-child()`. Object members aren't ordered,
  and array items are reached by `[key=...]`.
- Narrowing by `type`, for now. A `type` is a media type's, and `jsonType`
  is known for every media type.
- Parsing the whole selector in the types. It's slow to check, and other
  properties don't say what kind of value a node is.

## Known limitations

- `:not()` and the attribute operators `^=`, `$=`, and `*=` aren't
  supported yet. They could be added without changing what's supported.
