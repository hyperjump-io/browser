import type { Data, Position } from "unist";
import type { JrefReferenceNode, JsonCommentNode, JsonErrorNode, JsonNode, JsonObjectNode, JsonParseStatus, JsonStatusChildren } from "../json/jsonast.d.ts";
import type { JsonWarning } from "../json/jsonast-util.d.ts";

/**
 * A JRef reference: a `JrefReferenceNode` whose child is the
 * `{ "$ref": ... }` object it's written as. `X` works the same way as it
 * does for `JsonNode`. It's an interface, which a type can refer to
 * itself through, but it's a `JrefReferenceNode`.
 */
export interface JrefReference<X = never> extends JrefReferenceNode<unknown, JsonObjectNode<{ type: "json" }, JrefReference<X> | X>> {}

/**
 * A JRef value: JSON, where any value can be a reference. `X` works the
 * same way as it does for `JsonNode`.
 */
export type JrefNode<X = never> = JsonNode<{ type: "json" }, JrefReference<X> | X> | JrefReference<X>;

/**
 * An object with a `$ref` that isn't a valid reference: its `$ref` isn't a
 * string or doesn't resolve to a URL against the document's URL, or it has
 * more than one `$ref`. It's a reference without an `href`, so it isn't
 * JSON either, and its one child is the object it's written as. Only a
 * parse whose status is `failure` produces these.
 */
export type JrefInvalidReferenceNode = {
  type: "jref-invalid-reference";
  /** It isn't JSON */
  jsonType?: undefined;
  /** The JSON it's written as */
  children: [JsonObjectNode<{ type: "json" }, JrefReference<JrefErrorNode> | JrefErrorNode>];
  location: string;

  /** Whether the object it's written as, or an object in it, has a property name more than once */
  duplicateNames?: true;
  data?: Data;
  position?: Position;
};

/**
 * The nodes a JRef parse uses in place of a value it couldn't recover or a
 * reference that isn't valid.
 */
export type JrefErrorNode = JsonErrorNode | JrefInvalidReferenceNode;

/**
 * A JRef value from a parse whose status is `failure`.
 */
export type JrefTolerantNode = JrefNode<JrefErrorNode>;

/**
 * A JRef document. `S` works the same way as it does for `JsonDocumentNode`.
 */
export type JrefDocumentNode<S extends JsonParseStatus = JsonParseStatus> = {
  type: "jref-document";
  status: S;
  children: JsonStatusChildren<S, JrefNode, JrefTolerantNode | JrefInvalidReferenceNode>;
  /** See `JsonDocumentNode` */
  comments: JsonCommentNode[];
  /** See `JsonDocumentNode` */
  warnings?: JsonWarning[];
  url: string;
  /**
   * The names a fragment can be, with the JSON Pointer each identifies.
   * JRef has none, and a document with `anchors` says a fragment that
   * isn't one is a JSON Pointer, which is what JRef's are.
   */
  anchors: Record<string, string>;
  data?: Data;
};
