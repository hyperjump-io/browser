# Errors (`src/response-meta.js`, `src/json/coded-error.js`)

Every failure an application might handle has a message for a person and a
`cause.code` for code. The codes are listed in
[`website/errors.md`](../../website/errors.md).

- A failure to retrieve is a network error (`networkError`). Any other
  failure, like a pointer that isn't found or a document that can't be
  used, is an `Error` (`codedError`). A failure is never an error response
  (see [Like a web browser](../principles/like-a-web-browser.md)).
- A failure an option causes names the option, like `allowRetrieval`, so
  whoever reads it knows what to change.
- A code the library makes is named like Node.js's, and is Chrome's where
  Chrome has a name for the network error.
- A browser's `fetch` tells a page nothing about why it failed, so a page
  can't probe what's behind a URL. Here the caller is the application and
  only documents are untrusted, so the reason goes to the caller.
- A mistake in how a function is called is a `TypeError` or a `RangeError`
  with no code, as the platform's are: a URL that isn't one, a pointer
  that isn't a JSON Pointer, a value `fromJs` can't represent. It's a bug
  to fix, not something to catch.
- The unified plugins report syntax errors as `VFileMessage`s, which is how
  unified reports.

Rejected:

- Only a message, as in a browser. Code that reacts to a failure would
  match text that's meant for a person and changes.
- Error classes, like `RetrievalNotAllowedError`. A caller would import
  them, and `instanceof` fails with two copies of the package installed. A
  code is a value.
- A `code` on the `TypeError` itself. Node.js's `fetch` gives the reason in
  `cause`, so it would be in two places depending on who made the error.
- Codes of the library's own for the system's failures, like
  `ERR_FILE_NOT_FOUND`. Every system code would need one, and translating
  loses what the system's error says.
- One code for every pointer failure. A property that isn't there is often
  fine, and a step that makes no sense isn't.
- A syntax error's `ruleId` as the code. Code would have to list every rule
  to know it's a syntax error.
- A `TypeError` for `toJson` with an invalid value. The tree is a
  document's data, so it's a failure, not a mistake in the call.
