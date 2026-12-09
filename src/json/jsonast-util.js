import { map } from "@hyperjump/pact";
import { parseJson } from "./json-parser.js";
import { stringifyJson } from "./json-stringify.js";

export { jsonSyntaxErrorMessage, jsonWarningMessage } from "./json-parser.js";
import { relativeFileUrl } from "../file-urls.js";
import { codedError } from "./coded-error.js";
import { appendToLocation } from "./location.js";
import { parseDocumentUrl } from "./document-url.js";
import { isJsonPointer } from "./json-pointer-syntax.js";

/**
 * @import {
 *   Json,
 *   JsonArrayNode,
 *   JsonDocumentNode,
 *   JsonInvalidNode,
 *   JsonNode,
 *   JsonObjectNode,
 *   JsonPropertyNameNode,
 *   JsonErrorNode,
 *   JsonPropertyNode,
 *   ReadonlyJson
 * } from "./jsonast.js"
 * @import * as API from "./jsonast-util.d.ts"
 */

/** @type typeof API.fromJson */
export const fromJson = (json, url, options = {}) => {
  const documentUrl = parseDocumentUrl(url);
  const { status, node, errors, warnings, comments } = parseJson(json, documentUrl, options);

  // The status is what decides the type of the children, which is checked
  // by the tests rather than the type system
  const document = /** @type JsonDocumentNode */ ({
    type: "json-document",
    status: status,
    children: [node],
    comments: comments,
    url: documentUrl
  });
  return { document, errors, warnings };
};

// A function's return type isn't inferred as a type predicate, so the
// function is cast to the declared type rather than annotated with it.
// eslint-disable-next-line @stylistic/no-extra-parens
export const hasStatus = /** @type typeof API.hasStatus */ ((document, ...statuses) => {
  return /** @type string[] */ (statuses).includes(document.status);
});

/** @type typeof API.fromJs */
export const fromJs = (js, location) => {
  // A location without a fragment is a document's, whose root is `#`
  const { href } = new URL(location);
  return jsToNode(js, href.includes("#") ? href : `${href}#`);
};

/** @type typeof API.toJson */
export const toJson = (node, options = {}) => stringifyJson(node, options);

// RFC 6901: array-index = %x30 / ( %x31-39 *(%x30-39) )
const arrayIndexPattern = /^(?:0|[1-9][0-9]*)$/;

/** @type typeof API.jsonStep */
export const jsonStep = (key, node) => {
  switch (node.jsonType) {
    case "object": {
      let found = false;
      let result;
      for (const propertyNode of node.children) {
        const [keyNode, valueNode] = propertyNode.children;
        if (keyNode.value === key) {
          // RFC 6901: If a referenced member name is not unique in an object,
          // the member that is referenced is undefined, and evaluation fails.
          if (found) {
            throw pointerError(`Property '${key}' is not unique`, "ERR_POINTER_DUPLICATE_PROPERTY", appendToLocation(key, node.location));
          }
          found = true;
          result = memberValue(valueNode);
        }
      }
      if (!found) {
        throw pointerError(`Property '${key}' doesn't exist`, "ERR_POINTER_NOT_FOUND", appendToLocation(key, node.location));
      }
      return result;
    }
    case "array": {
      if (key !== "-" && !arrayIndexPattern.test(key)) {
        throw pointerError(`'${key}' is not a valid array index`, "ERR_POINTER_INVALID_INDEX", appendToLocation(key, node.location));
      }
      const index = key === "-" ? node.children.length : parseInt(key, 10);
      // `-` is the item after the last one (RFC 6901), so it never exists.
      // An index is said as it's written, not as the number it parses to.
      if (!node.children[index]) {
        const message = key === "-" ? "'-' is after the last item, so it doesn't exist" : `Index '${key}' doesn't exist`;
        throw pointerError(message, "ERR_POINTER_NOT_FOUND", appendToLocation(key, node.location));
      }
      return memberValue(node.children[index]);
    }
    default: {
      throw pointerError("Can't index into scalar value", "ERR_POINTER_NOT_INDEXABLE", appendToLocation(key, node.location));
    }
  }
};

/**
 * Why a pointer couldn't be followed, at the location it couldn't reach or
 * couldn't go through
 *
 * @type (message: string, code: string, location: string) => Error
 */
const pointerError = (message, code, location) => codedError(`${message} at ${relativeFileUrl(location)}`, { code }, location);

/** @type typeof API.jsonPointerGet */
export const jsonPointerGet = (pointer, tree) => {
  let parent = tree;
  let parentSegment;
  let node = memberValue(tree);
  for (const segment of pointerSegments(pointer)) {
    if (node === undefined) {
      const location = parentSegment === undefined ? tree.location : appendToLocation(parentSegment, parent.location);
      throw pointerError("Can't index into a missing value", "ERR_POINTER_NOT_INDEXABLE", location);
    }
    if (node.type === "json-invalid") {
      throw pointerError("Can't index into an invalid value", "ERR_POINTER_NOT_INDEXABLE", node.location);
    }

    // A pointer applies to the document as it's written, so a reference
    // partway along it is the JSON it's written as
    node = writtenAs(node);
    parent = node;
    parentSegment = segment;
    node = jsonStep(segment, node);
  }

  return node;
};

// eslint-disable-next-line @stylistic/no-extra-parens
export const jsonValue = /** @type typeof API.jsonValue */ ((/** @type JsonNode<unknown, JsonErrorNode> | JsonPropertyNameNode */ given) => {
  const node = writtenAs(given);
  switch (node.jsonType) {
    case "array":
      return node.children.map((itemNode) => isErrorNode(itemNode) ? null : jsonValue(itemNode));
    case "object": {
      // Entries make own properties, like JSON.parse does, so a "__proto__"
      // key is a property, not the object's prototype
      /** @type [string, Json][] */
      const entries = [];
      for (const propertyNode of node.children) {
        const [keyNode, valueNode] = propertyNode.children;
        if (!isErrorNode(valueNode)) {
          entries.push([keyNode.value, jsonValue(valueNode)]);
        }
      }
      return Object.fromEntries(entries);
    }
    default:
      return node.value;
  }
});

/** @type typeof API.jsonObjectHas */
export const jsonObjectHas = (key, node) => {
  if (node.jsonType === "object") {
    for (const propertyNode of node.children) {
      if (propertyNode.children[0].value === key) {
        return true;
      }
    }
  }

  return false;
};

// The iterators are pact's and not generators, which are slower

/** @type readonly never[] */
const none = [];

/** @type (itemNode: any) => any */
const item = (itemNode) => memberValue(itemNode);
/** @type (propertyNode: any) => string */
const key = (propertyNode) => propertyNode.children[0].value;
/** @type (propertyNode: any) => any */
const value = (propertyNode) => memberValue(propertyNode.children[1]);
/** @type (propertyNode: any) => [string, any] */
const entry = (propertyNode) => [propertyNode.children[0].value, memberValue(propertyNode.children[1])];

const items = map(item);
const keys = map(key);
const values = map(value);
const entries = map(entry);

/** @type typeof API.jsonArrayIter */
export const jsonArrayIter = (node) => items(node.jsonType === "array" ? node.children : none);

/** @type typeof API.jsonObjectKeys */
export const jsonObjectKeys = (node) => keys(node.jsonType === "object" ? node.children : none);

/** @type typeof API.jsonObjectValues */
export const jsonObjectValues = (node) => values(node.jsonType === "object" ? node.children : none);

/** @type typeof API.jsonObjectEntries */
export const jsonObjectEntries = (node) => entries(node.jsonType === "object" ? node.children : none);

/** @type (pointer: string) => string[] */
const pointerSegments = (pointer) => {
  if (!isJsonPointer(pointer)) {
    throw TypeError(`'${pointer}' isn't a JSON Pointer`);
  }

  /** @type string[] */
  const segments = [];
  let segmentStart = 1;
  let segmentEnd = 0;

  while (segmentEnd < pointer.length) {
    const position = pointer.indexOf("/", segmentStart);
    segmentEnd = position === -1 ? pointer.length : position;
    const segment = pointer.slice(segmentStart, segmentEnd);
    segmentStart = segmentEnd + 1;

    segments.push(unescapePointerSegment(segment));
  }

  return segments;
};

/** @type (segment: string) => string */
const unescapePointerSegment = (segment) => segment.toString()
  .replace(/~1/g, "/")
  .replace(/~0/g, "~");

/**
 * The JSON a node is written as: itself, or for a node that isn't JSON,
 * like a reference, its one child
 *
 * @type <N>(node: N | API.WrittenAsJsonNode) => N
 */
const writtenAs = (node) => {
  let written = /** @type any */ (node);
  // The error nodes have no `jsonType` either, and no children
  while (!("jsonType" in written) && written.children !== undefined) {
    written = written.children[0];
  }
  return written;
};

/**
 * @param {JsonNode<unknown, JsonErrorNode> | JsonErrorNode} node
 * @returns {node is JsonErrorNode}
 */
const isErrorNode = (node) => node.type === "json-missing" || node.type === "json-invalid";

/**
 * A missing value from a failed parse is presented as `undefined`.
 *
 * @type (node: any) => any
 */
const memberValue = (node) => {
  return node.type === "json-missing" ? undefined : node;
};

/**
 * `fromJs` without checking its location, for each node it makes
 *
 * @type (js: ReadonlyJson, location: string) => JsonNode
 */
const jsToNode = (js, location) => {
  switch (typeof js) {
    case "boolean":
      return {
        type: "json",
        jsonType: "boolean",
        value: js,
        location: location
      };

    case "number":
      if (!Number.isFinite(js)) {
        throw TypeError(`${js} isn't a JSON number`);
      }
      return {
        type: "json",
        jsonType: "number",
        value: js,
        location: location
      };

    case "string":
      return {
        type: "json",
        jsonType: "string",
        value: js,
        location: location
      };

    case "object":
      if (js === null) {
        return {
          type: "json",
          jsonType: "null",
          value: js,
          location: location
        };
      }

      if (Array.isArray(js)) {
        return {
          type: "json",
          jsonType: "array",
          // An index never needs escaping or encoding
          children: js.map((item, index) => jsToNode(item, `${location}/${index}`)),
          location: location
        };
      }

      // An object without a prototype is a plain object too, as it is to
      // JSON.stringify
      const prototype = Object.getPrototypeOf(js);
      if (prototype === Object.prototype || prototype === null) {
        // `Array.isArray` doesn't narrow out readonly arrays
        const object = /** @type {{ readonly [property: string]: ReadonlyJson }} */ (js);
        /** @type JsonPropertyNode<JsonNode>[] */
        const properties = [];
        for (const key in object) {
          properties.push({
            type: "json-property",
            children: [
              {
                type: "json-property-name",
                jsonType: "string",
                value: key
              },
              jsToNode(object[key], appendToLocation(key, location))
            ]
          });
        }

        return {
          type: "json",
          jsonType: "object",
          children: properties,
          location: location
        };
      }

      const type = js.constructor?.name ?? "*anonymous*";
      throw TypeError(`Not a JSON compatible type: ${type}`);

    default:
      throw TypeError(`Not a JSON compatible type: ${typeof js}`);
  }
};
