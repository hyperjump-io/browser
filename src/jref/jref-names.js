/**
 * @import { JsonObjectNode, JsonPropertyNode } from "../json/jsonast.d.ts"
 */

/**
 * A name that's two or more `$` and `ref`. It's escaped: one `$` is removed
 * to get the name, so `$$ref` is the name `$ref`.
 */
const escapedName = /^\$\$+ref$/;

// A name that's one or more `$` and `ref`, which is escaped when it's written
const nameToEscape = /^\$+ref$/;

// Most names don't start with `$`, and checking that first is quicker than
// the pattern
const DOLLAR = 0x24;

/** @type (name: string) => boolean */
export const isEscaped = (name) => name.charCodeAt(0) === DOLLAR && escapedName.test(name);

/** @type (name: string) => string */
export const unescapedName = (name) => name.slice(1);

/**
 * The properties to write for an object. A plain object's names are
 * escaped. The object a reference is written as is written as it is, since
 * its `$ref` is what makes it a reference and its other names are as they
 * were written.
 *
 * @type (objectNode: JsonObjectNode<unknown>, asWritten: boolean) => JsonPropertyNode<unknown>[]
 */
export const propertiesToWrite = (objectNode, asWritten) => asWritten ? objectNode.children : escapeNames(objectNode.children);

/**
 * The properties with their names escaped. Most objects have none to
 * escape, so they're the same properties.
 *
 * @type (properties: JsonPropertyNode<unknown>[]) => JsonPropertyNode<unknown>[]
 */
const escapeNames = (properties) => properties.some(needsEscape) ? properties.map(escapeName) : properties;

/** @type (propertyNode: JsonPropertyNode<unknown>) => boolean */
const needsEscape = (propertyNode) => nameToEscape.test(propertyNode.children[0].value);

/** @type (propertyNode: JsonPropertyNode<unknown>) => JsonPropertyNode<unknown> */
const escapeName = (propertyNode) => {
  if (!needsEscape(propertyNode)) {
    return propertyNode;
  }
  const [keyNode, valueNode] = propertyNode.children;
  return { ...propertyNode, children: [{ ...keyNode, value: "$" + keyNode.value }, valueNode] };
};
