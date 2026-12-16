import { hasStatus as jsonHasStatus, jsonSyntaxErrorMessage } from "../json/jsonast-util.js";
import { parseJson } from "../json/json-parser.js";
import { parseDocumentUrl } from "../json/document-url.js";
import { appendToLocation } from "../json/location.js";
import { isEscaped, unescapedName } from "./jref-names.js";

/**
 * @import { JsonTolerantObjectNode } from "../json/json-parser.js"
 * @import { JrefDocumentNode, JrefErrorNode, JrefInvalidReferenceNode, JrefReference } from "./jref-ast.d.ts"
 * @import * as API from "./jref-util.d.ts"
 */

// eslint-disable-next-line @stylistic/no-extra-parens
export const hasStatus = /** @type typeof API.hasStatus */ (jsonHasStatus);

/** @type typeof API.fromJref */
export const fromJref = (jref, url, options = {}) => {
  const documentUrl = parseDocumentUrl(url);
  /** @type API.JrefSyntaxError[] */
  const referenceErrors = [];
  const result = parseJson(jref, documentUrl, options, (node) => reference(node, documentUrl, referenceErrors));

  // The reference errors are found inner objects first, so they're sorted
  // into document order with the others
  const errors = referenceErrors.length === 0
    ? result.errors
    : [...result.errors, ...referenceErrors]
        .sort((a, b) => a.place.start.line - b.place.start.line || a.place.start.column - b.place.start.column);

  // The status is what decides the type of the children, which is checked
  // by the tests rather than the type system
  const document = /** @type JrefDocumentNode */ ({
    type: "jref-document",
    status: referenceErrors.length === 0 ? result.status : "failure",
    children: [result.node],
    comments: result.comments,
    warnings: result.warnings,
    url: documentUrl,
    anchors: {}
  });
  return { document, errors, warnings: result.warnings };
};

/** @type typeof API.jrefSyntaxErrorMessage */
export const jrefSyntaxErrorMessage = (error) => {
  if (error.source !== "jref") {
    return jsonSyntaxErrorMessage(error);
  }
  // The URL says where files are on a machine, so the message doesn't say it
  switch (error.ruleId) {
    case "absolute-file-reference":
      return "A reference can't be an absolute file: URL. Use a relative reference to refer to a file.";
    case "duplicate-reference":
      return "An object can't have more than one '$ref'";
    case "non-string-reference":
      return "A reference's '$ref' must be a string";
    case "unknown-reference-property":
      return `A reference can't have the property '${error.actual}'`;
    default:
      return `'${error.actual}' is not a valid reference`;
  }
};

/**
 * The reference an object with a `$ref` is, whose one child is the object,
 * the JSON it's written as, or an invalid reference with an error in
 * `errors`. An object without a `$ref` isn't one, and its escaped names,
 * like `$$ref`, are unescaped. It's told of the object with its names as
 * they're written, so a `$ref` is a reference and a `$$ref` is a property
 * named `$ref`. A reference's own object keeps its names as they're
 * written, so it's written back as it was.
 *
 * @type (node: JsonTolerantObjectNode, url: string, errors: API.JrefSyntaxError[]) => JrefReference<JrefErrorNode> | JrefInvalidReferenceNode | undefined
 */
const reference = (node, url, errors) => {
  // More than one `$ref` is ambiguous, as a JSON Pointer to a name that's
  // there more than once is, and readers of JSON don't agree on which wins.
  // They're counted without a list, since almost every object has none.
  let refs = 0;
  let escaped = false;
  for (const propertyNode of node.children) {
    const keyNode = propertyNode.children[0];
    if (keyNode.value === "$ref") {
      if (++refs === 2) {
        errors.push({
          source: "jref",
          ruleId: "duplicate-reference",
          place: /** @type NonNullable<typeof keyNode.position> */ (keyNode.position)
        });
      }
    } else if (!escaped && isEscaped(keyNode.value)) {
      escaped = true;
    }
  }
  if (refs === 0) {
    if (escaped) {
      unescapeNames(node);
    }
    return undefined;
  }

  // A reference has no other properties, because JRef doesn't define any.
  // Each one is an error, so a document can't depend on what one means,
  // but the reference is still one.
  let href;
  for (const propertyNode of node.children) {
    const keyNode = propertyNode.children[0];
    const valueNode = propertyNode.children[1];
    if (keyNode.value !== "$ref") {
      errors.push({
        source: "jref",
        ruleId: "unknown-reference-property",
        place: /** @type NonNullable<typeof keyNode.position> */ (keyNode.position),
        actual: isEscaped(keyNode.value) ? unescapedName(keyNode.value) : keyNode.value
      });
    } else if (refs !== 1 || !("jsonType" in valueNode)) {
      // A value that couldn't be parsed has its own error, and so does a
      // `$ref` that isn't the only one
    } else if (valueNode.jsonType !== "string") {
      errors.push({
        source: "jref",
        ruleId: "non-string-reference",
        // fromJson gives every node a position
        place: /** @type NonNullable<typeof valueNode.position> */ (valueNode.position)
      });
    } else {
      href = resolveReference(valueNode.value, url);
      // An absolute file: URL resolves to one, so the reference is parsed
      // again only for a reference that resolves to one
      const absoluteFile = href?.startsWith("file:") === true && isAbsoluteFileUrl(valueNode.value);
      if (href === undefined || absoluteFile) {
        href = undefined;
        errors.push({
          source: "jref",
          ruleId: absoluteFile ? "absolute-file-reference" : "invalid-reference",
          place: /** @type NonNullable<typeof valueNode.position> */ (valueNode.position),
          actual: valueNode.value
        });
      }
    }
  }

  // The object's own type is JSON's, whose objects can't have a reference
  // in them, which JRef's can
  const objectNode = /** @type JrefReference<JrefErrorNode>["children"][0] */ (node);
  /** @type JrefReference<JrefErrorNode> | JrefInvalidReferenceNode */
  const referenceNode = href === undefined
    ? { type: "jref-invalid-reference", children: [objectNode], location: node.location, position: node.position }
    : { type: "jref-reference", href, children: [objectNode], location: node.location, position: node.position };
  // The trail to a duplicate name goes through the reference too
  if (node.duplicateNames) {
    referenceNode.duplicateNames = true;
  }
  return referenceNode;
};

/**
 * Unescape an object's escaped names, like `$$ref`, which is the name
 * `$ref`. The locations in a value were made from its name as it's written,
 * so they're made again from the name. It's rare, so parsing doesn't pay
 * for it otherwise.
 *
 * @type (node: JsonTolerantObjectNode) => void
 */
const unescapeNames = (node) => {
  for (const propertyNode of node.children) {
    const [keyNode, valueNode] = propertyNode.children;
    if (isEscaped(keyNode.value)) {
      keyNode.value = unescapedName(keyNode.value);
      relocate(valueNode, valueNode.location.length, appendToLocation(keyNode.value, node.location));
    }
  }
};

/**
 * Give a node and everything in it the location `location` in place of the
 * first `length` characters of their locations. A reference's object is in
 * it too.
 *
 * @type (node: any, length: number, location: string) => void
 */
const relocate = (node, length, location) => {
  node.location = location + node.location.slice(length);
  if (node.children === undefined) {
    return;
  }
  for (const child of node.children) {
    relocate(child.type === "json-property" ? child.children[1] : child, length, location);
  }
};

/**
 * The reference resolved against the document's URL, or `undefined` if it
 * isn't a URL, like `b` against `urn:example:a`
 *
 * @type (reference: string, url: string) => string | undefined
 */
const resolveReference = (reference, url) => URL.parse(reference, url)?.href;

/**
 * Whether a reference is a `file:` URL by itself, not one that's relative to
 * a file. A document that has one says where files are on the machine it
 * was written on, wherever it goes.
 *
 * @type (reference: string) => boolean
 */
const isAbsoluteFileUrl = (reference) => URL.parse(reference)?.protocol === "file:";
