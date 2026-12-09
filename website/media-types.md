# Media types

A Hyperjump session can get documents in JRef and JSON. To get documents in
another format, give the session a media type plugin for it in its `mediaTypes`:

```typescript
import {
  Hyperjump,
  defaultMediaTypes,
  fromJs,
  type DocumentNode,
  type JsonNode,
  type MediaTypePlugin
} from "@hyperjump/browser";
import { parse } from "yaml";

const yamlMediaType: MediaTypePlugin<DocumentNode<JsonNode>> = {
  mediaType: "application/yaml",
  extensions: [".yaml", ".yml"],
  parse: async (response) => {
    const value = parse(await response.text());
    return {
      type: "yaml-document",
      children: [fromJs(value, response.url)],
      url: response.url
    };
  }
};

const session = new Hyperjump({
  mediaTypes: [...defaultMediaTypes, yamlMediaType]
});
```

`mediaTypes` is the whole list, so include `defaultMediaTypes` to keep JRef and
JSON.

The plugin's type says what its documents' nodes are, which here is
`JsonNode`. A reference can lead to a document in any of a session's media
types, so `browse` and the `jref` functions return a target whose node is a node of
any of them. With this session, that's a JRef node or a JSON node. If a
plugin's type is only `MediaTypePlugin`, TypeScript doesn't know what the
session's documents and nodes are, and they're `unknown`.

## A plugin

A plugin is a plain object:

| Property | Description |
| --- | --- |
| `mediaType` | The media type, such as `application/yaml`, or a range such as `text/*` |
| `extensions` | The names that files of this media type have. An extension starts with `.`, such as `.yaml`. A whole filename starts with `/`, such as `/.bowerrc`. |
| `quality` | The media type's quality in the `Accept` header, from 0 to 1. Without it, servers take the quality to be 1. |
| `parse(response, session)` | Parses a response into a document. The response's `url` is the document's URL, and the document it returns has that `url`, unless the format says what a document's URL is, such as with an identifier. If the response can't be a document, it throws. The session is for a format that needs other documents to parse one, which it gets with `browse(session, url, { initiator: response, reference: "manual" })`. |

If a document contains other documents that have URLs of their own, return them
as the document's `embedded` property: an object of documents by their URLs. A
reference in the document, or in one of the documents it contains, finds them
there, and the Hyperjump session doesn't retrieve them. A reference in any other
document doesn't find them, so a document can't change what other documents get.
Only a document from a file can contain a document with a `file:` URL, or say
that its own URL is one. Whether it's from a file is by the URL of its response,
not the URL it says it has. The session can't use any other document that does,
and `browse` rejects with an error whose `cause.code` is
`"ERR_ABSOLUTE_FILE_URL"`.

A document says what its fragments identify with its `anchors` property: an
object that has the JSON Pointer to a node for each fragment that names one.
A fragment that isn't in `anchors` is a JSON Pointer. A document without
`anchors` has no fragments, so a fragment on its URL identifies the whole
document. For a format whose fragments are only JSON Pointers, as JRef's are,
return `anchors: {}`.

For `browse` to find values in a document and follow its references, the
document's root has to be a JSON AST node. `fromJs` makes one from a JavaScript
value. A reference is a node whose `type` is `"jref-reference"`, with the URL
it refers to as its `href`. Its one child is the JSON it's written as. It has
no `jsonType`, because it isn't JSON. The `JrefReferenceNode` type describes
it.

## Which plugin parses a response

A Hyperjump session chooses the plugin from the response's `Content-Type`
header. The most specific match wins:

1. A plugin for that media type
2. A plugin for its structured suffix. The JSON plugin parses
   `application/problem+json` because its suffix is `json`.
3. A plugin for a range that includes it, such as `application/*`

When two plugins match equally, the one that comes first in the list wins. To
use your own plugin for a media type that a default handles, put yours before
the defaults:

```typescript
const session = new Hyperjump({
  mediaTypes: [myJsonMediaType, ...defaultMediaTypes]
});
```

A response with more than one `Content-Type` has the last one that's a media
type, as it does in a browser.

A file doesn't have a `Content-Type`, so a session chooses the plugin from the
file's name. The longest extension that matches wins, so a plugin for
`.schema.json` gets `person.schema.json` and the JSON plugin gets
`person.json`. Case doesn't matter, so the JSON plugin gets `PERSON.JSON`
too.

If no plugin matches, `browse` rejects with an error whose `cause.code` is
`"ERR_UNSUPPORTED_MEDIA_TYPE"`.

`mediaTypeForContentType(mediaTypes, contentType)` chooses the same way, so
you can find the plugin for a response that you fetched yourself. It's
`undefined` if no plugin matches:

```typescript
import { defaultMediaTypes, mediaTypeForContentType } from "@hyperjump/browser";

const response = await session.fetch("https://example.com/person.json");
const plugin = mediaTypeForContentType(defaultMediaTypes, response.headers.get("content-type"));
```

## The `Accept` header

A Hyperjump session sends an `Accept` header that lists its media types in
order. To tell servers which one you prefer, give a plugin a `quality`. The
built-in plugins are plain objects too, so copy one to change it:

```typescript
import {
  Hyperjump,
  jrefMediaType,
  jsonMediaType
} from "@hyperjump/browser";

const session = new Hyperjump({
  mediaTypes: [jrefMediaType, { ...jsonMediaType, quality: 0.5 }]
});
```

```text
Accept: application/reference+json, application/json; q=0.5, */*; q=0.001
```
