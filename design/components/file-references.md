# `file:` from `file:` (`src/file-references.js`)

A document from the web shouldn't read the application's files.
`allowRetrieval` limits files to the working directory, but a document from
anywhere could still refer to one there and get it into results or errors.
So only a `file:` document can refer to a `file:` URL.

- It's checked everywhere `allowRetrieval` is (see
  [Where it's checked](allow-retrieval.md#where-its-checked)), and first,
  since adding the URL to `allowRetrieval` wouldn't help. It's checked
  before the registry is asked, and on a registry response whose URL is
  another one, so a layer that answers a URL like `urn:` with a file can't
  take a document from the web to one.
- A document the session has is checked before it's given (see
  [Documents](documents.md)). Otherwise what a document from the web got
  would depend on what was browsed first.
- There's no option to turn it off. A document whose file references are
  meant to be followed is a file.
- A `data:` document isn't a file. Its content could be from anywhere.

## Absolute `file:` URLs

A document that names a file by an absolute `file:` URL says where files
are on a machine and only works there. A JRef `$ref` that's one is a syntax
error (see [The JSON AST](json-ast.md)), and a document that isn't a file
can't say it is one or contains one (see [Documents](documents.md)).

## Embedded documents

A request an embedded document causes has its container's record as its
initiator, so it's judged by where it was found, not the URL it says it
has.

Rejected:

- Judging an embedded document by its own URL. A document from the web
  would say it contains a `file:` document.
- A layer. The stack is shared, and the HTTP cache would answer before it.
- Refusing a `file:` URL without an initiator. That's how the application
  reads its files.
- Checking a document without a record in `browse`, before it fetches. It
  wouldn't see redirects or a layer that answers with a file.
- A made-up record for a document the session didn't retrieve. A trace
  would show a request that wasn't made.
- Treating a document without a record as the application's. Its content
  could be from anywhere, like stdin.

## Known limitations

- A document being retrieved is shared by whoever asks, and retrieved for
  the first. If it's refused for that one, the others get the refusal too.
  They can ask again.
- It's only as good as the initiators callers give. One that's left out
  makes the request the application's.
- A `Response` from outside a session has no record, so it's no initiator.
- A parser that takes a document's URL from its content makes a document
  from the web a file if it says it is one.
