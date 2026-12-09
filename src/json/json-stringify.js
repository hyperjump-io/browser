import { relativeFileUrl } from "../file-urls.js";
import { codedError } from "./coded-error.js";

/**
 * @import {
 *   JsonArrayNode,
 *   JsonErrorNode,
 *   JsonInvalidNode,
 *   JsonNode,
 *   JsonObjectNode,
 *   JsonPropertyNode
 * } from "./jsonast.d.ts"
 * @import { AnyJsonNode, ToJsonOptions, WrittenAsJsonNode } from "./jsonast-util.d.ts"
 */

/**
 * The properties to write for an object, with the names to write them
 * with. `asWritten` says the object is what a node that isn't JSON, like a
 * reference, is written as.
 *
 * @typedef {(objectNode: JsonObjectNode<unknown>, asWritten: boolean) => JsonPropertyNode<unknown>[]} PropertiesToWrite
 */

/**
 * Stringify a node the way `toJson` does. `propertiesToWrite` is for a
 * media type that escapes names, like JRef.
 *
 * @type (node: AnyJsonNode | JsonErrorNode | WrittenAsJsonNode, options?: ToJsonOptions, propertiesToWrite?: PropertiesToWrite) => string
 */
export const stringifyJson = (node, options = {}, propertiesToWrite = children) => {
  const valueNode = presentValue(node);
  return valueNode ? stringifyValue(valueNode, indentation(options.space), 1, propertiesToWrite) : "";
};

/** @type PropertiesToWrite */
const children = (objectNode) => objectNode.children;

/**
 * The indentation for each level from a `space` option, the way
 * `JSON.stringify` reads its `space`: a number is that many spaces and a
 * string is itself, each up to 10
 *
 * @type (space: string | number | undefined) => string
 */
const indentation = (space) => {
  if (typeof space === "number") {
    return " ".repeat(Math.max(0, Math.min(10, Math.trunc(space))));
  }
  return (space ?? "").slice(0, 10);
};

/**
 * The value to write for a node, or `undefined` for a missing value, which
 * is written the way `JSON.stringify` writes `undefined`. An invalid value
 * can't be represented in JSON, so it's an error. A node that isn't JSON,
 * like a reference, is written as its one child.
 *
 * @type (node: unknown) => JsonNode<unknown> | WrittenAsJsonNode | undefined
 */
const presentValue = (node) => {
  const presented = /** @type JsonNode<unknown, JsonErrorNode> | JsonErrorNode | WrittenAsJsonNode */ (node);
  switch (presented.type) {
    case "json-missing":
      return undefined;
    case "json-invalid": {
      const invalidNode = /** @type JsonInvalidNode */ (presented);
      throw codedError(`Can't convert an invalid value to JSON: '${invalidNode.raw}' at ${relativeFileUrl(invalidNode.location)}`, { code: "ERR_INVALID_VALUE" }, invalidNode.location);
    }
    default:
      return /** @type JsonNode<unknown> | WrittenAsJsonNode */ (presented);
  }
};

/** @type (node: JsonNode<unknown> | WrittenAsJsonNode, space: string, depth: number, propertiesToWrite: PropertiesToWrite, asWritten?: boolean) => string */
const stringifyValue = (node, space, depth, propertiesToWrite, asWritten = false) => {
  if (node.jsonType === undefined) {
    const written = /** @type JsonNode<unknown> | WrittenAsJsonNode */ (node.children[0]);
    return stringifyValue(written, space, depth, propertiesToWrite, true);
  }
  switch (node.jsonType) {
    case "array":
      return stringifyArray(node, space, depth, propertiesToWrite);
    case "object":
      return stringifyObject(node, space, depth, propertiesToWrite, asWritten);
    default:
      return JSON.stringify(node.value);
  }
};

/** @type (node: JsonArrayNode<unknown>, space: string, depth: number, propertiesToWrite: PropertiesToWrite) => string */
const stringifyArray = (node, space, depth, propertiesToWrite) => {
  if (node.children.length === 0) {
    return "[]";
  }

  const padding = space ? `\n${space.repeat(depth - 1)}` : "";

  /** @type string[] */
  const items = [];
  for (const item of node.children) {
    const itemNode = presentValue(item);
    items.push(itemNode === undefined ? "null" : stringifyValue(itemNode, space, depth + 1, propertiesToWrite));
  }
  return "[" + padding + space + items.join(`,${padding}${space}`) + padding + "]";
};

/** @type (node: JsonObjectNode<unknown>, space: string, depth: number, propertiesToWrite: PropertiesToWrite, asWritten: boolean) => string */
const stringifyObject = (node, space, depth, propertiesToWrite, asWritten) => {
  const padding = space ? `\n${space.repeat(depth - 1)}` : "";
  const colonSpacing = space ? " " : "";

  /** @type string[] */
  const properties = [];
  for (const propertyNode of propertiesToWrite(node, asWritten)) {
    const [keyNode, valueNode] = propertyNode.children;
    const presentValueNode = presentValue(valueNode);
    if (presentValueNode !== undefined) {
      const stringifiedValue = stringifyValue(presentValueNode, space, depth + 1, propertiesToWrite);
      properties.push(JSON.stringify(keyNode.value) + ":" + colonSpacing + stringifiedValue);
    }
  }
  if (properties.length === 0) {
    return "{}";
  }
  return "{" + padding + space + properties.join(`,${padding}${space}`) + padding + "}";
};
