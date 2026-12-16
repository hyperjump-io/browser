import { describe, test, expect } from "vitest";
import {
  fromJson,
  jsonSyntaxErrorMessage,
  jsonWarningMessage,
  jsonArrayIter,
  jsonObjectEntries,
  jsonObjectHas,
  jsonObjectKeys,
  jsonPointerGet,
  jsonStep,
  toJson
} from "./jsonast-util.js";
import { coded } from "../test-helpers/errors.js";
import { fromJref, hasStatus, jrefSyntaxErrorMessage } from "../jref/jref-util.js";

/** The document URL for tests that don't care what it is */
const url = "https://example.com/doc.json";

/**
 * @import { Position } from "unist"
 * @import { JsonDocumentNode, JsonErrorNode, JsonNode, JsonPropertyNode, JsonTolerantNode } from "./jsonast.d.ts"
 * @import { JsonOptions, JsonSyntaxError } from "./jsonast-util.d.ts"
 * @import { JrefDocumentNode, JrefErrorNode, JrefInvalidReferenceNode, JrefNode, JrefReference } from "../jref/jref-ast.d.ts"
 */

/**
 * @typedef {JsonTolerantNode | JsonErrorNode} TolerantValue
 */

/**
 * @typedef {{
 *   code: string | undefined;
 *   offset: number | undefined;
 *   length: number;
 *   found?: string;
 * }} TestError
 */

describe("tolerant parse", () => {
  test("a valid document has no errors", () => {
    const { errors } = parse(`{ "a": 1 }`);

    expect(errors).toEqual([]);
  });

  test("a trailing comma in an object points at the comma", () => {
    const { errors } = parse(`{ "a": 1, }`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 8, length: 1 }
    ]);
  });

  test("a trailing comma in an array points at the comma", () => {
    const { errors } = parse(`[1, 2, ]`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 5, length: 1 }
    ]);
  });

  test("an unquoted property key points at the key", () => {
    const { errors } = parse(`{ a: 1 }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 2, length: 1 }
    ]);
  });

  test("a single quoted property key points at the key", () => {
    const { errors } = parse(`{ 'a': 1 }`);

    expect(errors).toEqual([
      { code: "property-key-single-quoted", offset: 2, length: 3 }
    ]);
  });

  test("a single quoted string value points at the value", () => {
    const { errors } = parse(`{ "a": 'x' }`);

    expect(errors).toEqual([
      { code: "string-single-quoted", offset: 7, length: 3 }
    ]);
  });

  test("a missing comma points at the value it should follow", () => {
    const { errors } = parse(`{
      "a": 1
      "b": 2
    }`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 13, length: 1 }
    ]);
  });

  test("a missing colon points at the key it should follow", () => {
    const { errors } = parse(`{ "a" 1 }`);

    expect(errors).toEqual([
      { code: "colon-expected", offset: 2, length: 3 }
    ]);
  });

  test("a property name with nothing after it is missing both a colon and a value", () => {
    const { errors } = parse(`{"a"}`);

    expect(errors).toEqual([
      { code: "colon-expected", offset: 1, length: 3 },
      { code: "value-expected", offset: 1, length: 3 }
    ]);
  });

  test("a property with no value points at the colon rather than the next line", () => {
    const { errors } = parse(`{
      "a":
    }`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 11, length: 1 }
    ]);
  });

  test("an unclosed object points at its last property", () => {
    const { errors } = parse(`{
      "a": 1,
      "b": 2`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 22, length: 6 }
    ]);
  });

  test("an unclosed empty object points at the opening brace", () => {
    const { errors } = parse(`{`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 0, length: 1 }
    ]);
  });

  test("an unclosed array points at its last item", () => {
    const { errors } = parse(`{ "a": [1, 2 }`);

    expect(errors).toEqual([
      { code: "bracket-not-closed", offset: 11, length: 1 }
    ]);
  });

  test("an unclosed empty array points at the opening bracket", () => {
    const { errors } = parse(`{ "a": [ }`);

    expect(errors).toEqual([
      { code: "bracket-not-closed", offset: 7, length: 1 }
    ]);
  });

  test("an unterminated string points at the string", () => {
    const { errors } = parse(`{ "a": "x }`);

    expect(errors).toEqual([
      { code: "string-not-closed", offset: 7, length: 4 }
    ]);
  });

  test("an invalid escape points at the escape sequence", () => {
    const { errors } = parse(`{ "a": "x\\q" }`);

    expect(errors).toEqual([
      { code: "invalid-escape", offset: 9, length: 2 }
    ]);
  });

  test("an invalid unicode escape points at the escape sequence", () => {
    const { errors } = parse(`{ "a": "x\\u12G4" }`);

    expect(errors).toEqual([
      { code: "invalid-escape", offset: 9, length: 4 }
    ]);
  });

  test("an invalid unicode escape after a valid one points at the invalid one", () => {
    const { errors } = parse(`{ "a": "\\u0041\\uZZ" }`);

    expect(errors).toEqual([
      { code: "invalid-escape", offset: 14, length: 2 }
    ]);
  });

  test("a number with a leading zero is invalid", () => {
    const { errors } = parse(`{ "a": 01 }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 2, found: "01" }
    ]);
  });

  test("a padded number reports once across the whole run", () => {
    const { errors } = parse(`{ "a": 007 }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 3, found: "007" }
    ]);
  });

  test("a number with two decimal points reports once", () => {
    const { errors } = parse(`{ "a": 1.2.3 }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 5, found: "1.2.3" }
    ]);
  });

  test("a number too big to be a JavaScript number is out of range, as RFC 8259 allows", () => {
    const { errors } = parse(`[1e999, -1e999, 1e-999]`);

    expect(errors, "one too small is 0, which a number can be").toEqual([
      { code: "number-out-of-range", offset: 1, length: 5, found: "1e999" },
      { code: "number-out-of-range", offset: 8, length: 6, found: "-1e999" }
    ]);
    const { document } = fromJson(`[1e999]`, url);
    expect(document.status).toBe("failure");
    expect(/** @type any */ (document.children[0]).children[0].type).toBe("json-invalid");
  });

  test("a byte order mark at the start is skipped and reported, as RFC 8259 allows", () => {
    const { errors } = parse(`\uFEFF{ "a": 1 }`);
    expect(errors).toEqual([{ code: "byte-order-mark", offset: 0, length: 1 }]);

    const { document } = fromJson(`\uFEFF{ "a": 1 }`, url);
    expect(document.status, "the tree has everything").toBe("recovered");
    expect(toJson(document.children[0])).toBe(`{"a":1}`);
    expect(document.children[0].position?.start.offset, "positions are in the text").toBe(1);
    expect(jsonSyntaxErrorMessage(fromJson(`\uFEFF1`, url).errors[0])).toBe("A byte order mark isn't allowed at the start of JSON");
  });

  test("a byte order mark anywhere else isn't one", () => {
    expect(parse(`[\uFEFF1]`).errors.map((error) => error.code)).not.toContain("byte-order-mark");
    expect(fromJson(`\uFEFF`, url).document.status, "a BOM alone still has no value").toBe("failure");
  });

  test("hex notation is not a valid JSON number", () => {
    const { errors } = parse(`{ "a": 0x1F }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 4, found: "0x1F" }
    ]);
  });

  test("digit separators are not valid JSON numbers", () => {
    const { errors } = parse(`{ "a": 1_000 }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 5, found: "1_000" }
    ]);
  });

  test("NaN is reported as an invalid literal", () => {
    const { errors } = parse(`{ "a": NaN }`);

    expect(errors).toEqual([
      { code: "invalid-literal", offset: 7, length: 3, found: "NaN" }
    ]);
  });

  test("a capitalised boolean is reported as an invalid literal", () => {
    const { errors } = parse(`{ "a": True }`);

    expect(errors).toEqual([
      { code: "invalid-literal", offset: 7, length: 4, found: "True" }
    ]);
  });

  test("a control character inside a string points at the character", () => {
    const { errors } = parse(`{ "a": "x\ty" }`);

    expect(errors).toEqual([
      { code: "invalid-character", offset: 9, length: 1 }
    ]);
  });

  test("a number that stops after the decimal point is invalid", () => {
    const { errors } = parse(`{ "a": 1. }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 2, found: "1." }
    ]);
  });

  test("a number that stops after the exponent is invalid", () => {
    const { errors } = parse(`{ "a": 1e }`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 7, length: 2, found: "1e" }
    ]);
  });

  test("everything after the end of the document is reported", () => {
    const { errors } = parse(`{
      "a": 1
    }
    {
      "b": 2
    }`);

    expect(errors).toEqual([
      { code: "end-of-file-expected", offset: 25, length: 20 }
    ]);
  });

  test("trailing whitespace is not part of the content after the document", () => {
    const { errors } = parse(`{
      "a": 1
    }
    {
      "b": 2
    }
    `);

    expect(errors).toEqual([
      { code: "end-of-file-expected", offset: 25, length: 20 }
    ]);
  });
});

describe("recovery", () => {
  test("a trailing comma inside a nested object is reported once", () => {
    const { errors } = parse(`{
      "a": {
        "b": 1,
      }
    }`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 29, length: 1 }
    ]);
  });

  test("a trailing comma inside a nested array is reported once", () => {
    const { errors } = parse(`{ "a": [1, 2,], "b": 3 }`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 12, length: 1 }
    ]);
  });

  test("three mistakes in one object give three errors", () => {
    const { errors } = parse(`{
      a: 1,
      "b" 2,
      'c': 3
    }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 8, length: 1 },
      { code: "colon-expected", offset: 20, length: 3 },
      { code: "property-key-single-quoted", offset: 33, length: 3 }
    ]);
  });

  test("a doubled comma between properties is reported once", () => {
    const { errors } = parse(`{ "a": 1,, "b": 2 }`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 8, length: 1 }
    ]);
  });

  test("a gap between array items is reported once", () => {
    const { errors } = parse(`[1, , 2]`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 2, length: 1 }
    ]);
  });

  test("each single quoted array item is reported separately", () => {
    const { errors } = parse(`['a', 'b']`);

    expect(errors).toEqual([
      { code: "string-single-quoted", offset: 1, length: 3 },
      { code: "string-single-quoted", offset: 6, length: 3 }
    ]);
  });

  test("an invalid number inside an array points at the number", () => {
    const { errors } = parse(`[01, 2]`);

    expect(errors).toEqual([
      { code: "number-invalid", offset: 1, length: 2, found: "01" }
    ]);
  });

  test("an invalid literal inside an array carries the text found", () => {
    const { errors } = parse(`[NaN, 1]`);

    expect(errors).toEqual([
      { code: "invalid-literal", offset: 1, length: 3, found: "NaN" }
    ]);
  });

  test("a number directly against a string is three separate mistakes", () => {
    const { errors } = parse(`{ "a": 1"b" }`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 7, length: 1 },
      { code: "colon-expected", offset: 8, length: 3 },
      { code: "value-expected", offset: 8, length: 3 }
    ]);
  });

  test("a missing value deep inside nested containers is reported once", () => {
    const { errors } = parse(`{
      "a": [
        {
          "b":
        }
      ]
    }`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 38, length: 1 }
    ]);
  });

  test("an unclosed outer object is reported once when the inner one closes", () => {
    const { errors } = parse(`{
      "a": {
        "b": 1
      }`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 8, length: 29 }
    ]);
  });

  test("an unterminated string that runs to the end of the document does not also report the containers", () => {
    const { errors } = parse(`{ "a": { "b": "x } }`);

    expect(errors).toEqual([
      { code: "string-not-closed", offset: 14, length: 6 }
    ]);
  });

  test("a mistake after a well formed nested object is still found", () => {
    const { errors } = parse(`{
      "a": {
        "b": 1
      },
      c: 2
    }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 45, length: 1 }
    ]);
  });

  test("two trailing commas in different containers are both reported", () => {
    const { errors } = parse(`{
      "a": [1,],
      "b": {
        "c": 1,
      }
    }`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 15, length: 1 },
      { code: "trailing-comma", offset: 46, length: 1 }
    ]);
  });

  test("a truncated document reports every container left open", () => {
    const { errors } = parse(`{
      "a": {
        "b": {
          "c": [1, 2`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 8, length: 42 },
      { code: "brace-not-closed", offset: 23, length: 27 },
      { code: "brace-not-closed", offset: 40, length: 10 },
      { code: "bracket-not-closed", offset: 49, length: 1 }
    ]);
  });

  test("a container left open points at its last item without the whitespace or comments after it", () => {
    const { errors } = parse(`[[1, 2 /* c */   `, { allowComments: true });

    expect(errors).toEqual([
      { code: "bracket-not-closed", offset: 1, length: 5 },
      { code: "bracket-not-closed", offset: 5, length: 1 }
    ]);
  });

  test("a container left open whose last item is a character that isn't whitespace in JSON points at it", () => {
    const { errors } = parse(`{ `);

    expect(errors).toContainEqual({ code: "brace-not-closed", offset: 1, length: 1 });
  });

  test("an unterminated string that ends at a newline does not hide a later unclosed array", () => {
    const { errors } = parse(`{
      "a": "x
      "b": [1, 2
    }`);

    expect(errors).toEqual([
      { code: "string-not-closed", offset: 13, length: 2 },
      { code: "comma-expected", offset: 13, length: 2 },
      { code: "bracket-not-closed", offset: 31, length: 1 }
    ]);
  });

  test("recovery keeps the rest of the tree usable", () => {
    const { root } = parse(`{
      a: 1,
      "b" 2,
      'c': 3
    }`);

    expect(propertyNames(root).length).toBe(3);
    expect(propertyNames(root)).toEqual(["a", "b", "c"]);
  });

  test("a property with no value does not take the next property's key as its value", () => {
    const { root, errors } = parse(`{
      "a":
      "b": 1,
      "c": 2
    }`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 11, length: 1 }
    ]);
    expect(propertyNames(root)).toEqual(["a", "b", "c"]);
  });

  test("a property missing its colon does not take the next property's key as its value", () => {
    const { root, errors } = parse(`{ "a" "b": 1, "c": 2 }`);

    expect(errors).toEqual([
      { code: "colon-expected", offset: 2, length: 3 },
      { code: "value-expected", offset: 2, length: 3 }
    ]);
    expect(propertyNames(root)).toEqual(["a", "b", "c"]);
  });

  test("a property with no value does not include the comma after it", () => {
    const { root } = parse(`{ "a": , "b": 1 }`);

    expect(span(property(root, 0))).toEqual({ offset: 2, length: 5 });
  });

  test("a property with no value does not include the closing brace", () => {
    const { root } = parse(`{ "a": }`);

    expect(span(property(root, 0))).toEqual({ offset: 2, length: 5 });
  });

  test("a property with no colon or value does not include the closing brace", () => {
    const { root } = parse(`{ "a" }`);

    expect(span(property(root, 0))).toEqual({ offset: 2, length: 4 });
  });

  test("a stray token in an array does not hide the items after it", () => {
    const { root, errors } = parse(`[1, : 2]`);

    expect(errors).toEqual([
      { code: "unexpected-token", offset: 4, length: 1, found: ":" }
    ]);
    expect(itemValues(root)).toEqual([1, 2]);
  });

  test("a stray token before a comma in an array is reported once", () => {
    const { root, errors } = parse(`[1, :, 2]`);

    expect(errors).toEqual([
      { code: "unexpected-token", offset: 4, length: 1, found: ":" }
    ]);
    expect(itemValues(root)).toEqual([1, 2]);
  });

  test("a stray token in a nested array does not hide the properties after it", () => {
    const { root, errors } = parse(`{ "a": [1, : 2], "b": 3 }`);

    expect(errors).toEqual([
      { code: "unexpected-token", offset: 11, length: 1, found: ":" }
    ]);
    expect(propertyNames(root)).toEqual(["a", "b"]);
  });

  test("a colon in place of a comma in an array is unexpected and leaves the comma missing", () => {
    const { root, errors } = parse(`[1 : 2]`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 1, length: 1 },
      { code: "unexpected-token", offset: 3, length: 1, found: ":" }
    ]);
    expect(itemValues(root)).toEqual([1, 2]);
  });

  test("consecutive stray tokens in an array are reported as one error", () => {
    const { root, errors } = parse(`[1, : : 2]`);

    expect(errors).toEqual([
      { code: "unexpected-token", offset: 4, length: 3, found: ": :" }
    ]);
    expect(itemValues(root)).toEqual([1, 2]);
  });

  test("a comma after skipped text is not an extra comma", () => {
    const { errors } = parse(`[1 :, 2]`);

    expect(errors).toEqual([
      { code: "unexpected-token", offset: 3, length: 1, found: ":" }
    ]);
  });

  test("a number used as a property key is an unquoted key", () => {
    const { root, errors } = parse(`{ 1: 2, "b": 3 }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 2, length: 1 }
    ]);
    expect(propertyNames(root)).toEqual(["1", "b"]);
  });

  test("an invalid number used as a property key is only reported as an unquoted key", () => {
    const { errors } = parse(`{ 01: 2 }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 2, length: 2 }
    ]);
  });

  test("a keyword used as a property key is an unquoted key", () => {
    const { root, errors } = parse(`{ true: 1 }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 2, length: 4 }
    ]);
    expect(property(root, 0).children[0].value).toBe("true");
  });

  test("a keyword alone in an object is a key missing its colon and value", () => {
    const { root, errors } = parse(`{ true, "b": 1 }`);

    expect(errors).toEqual([
      { code: "property-key-not-quoted", offset: 2, length: 4 },
      { code: "colon-expected", offset: 2, length: 4 },
      { code: "value-expected", offset: 2, length: 4 }
    ]);
    expect(propertyNames(root)).toEqual(["true", "b"]);
  });

  test("a colon with no key is a property with an empty key", () => {
    const { root, errors } = parse(`{ "a": 1, : 2, "b": 3 }`);

    expect(errors).toEqual([
      { code: "property-key-expected", offset: 10, length: 1 }
    ]);
    expect(propertyNames(root)).toEqual(["a", "", "b"]);
    expect(property(root, 1).children[1]).toMatchObject({ value: 2 });
  });

  test("a colon in place of a comma in an object starts a property with an empty key", () => {
    const { root, errors } = parse(`{ "a": 1 : 2, "b": 3 }`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 7, length: 1 },
      { code: "property-key-expected", offset: 9, length: 1 }
    ]);
    expect(propertyNames(root)).toEqual(["a", "", "b"]);
  });

  test("a container with no key is the value of a property with an empty key", () => {
    const { root, errors } = parse(`{ "a": 1, { "x": 1 } }`);

    expect(errors).toEqual([
      { code: "property-key-expected", offset: 10, length: 1 }
    ]);
    expect(property(root, 1).children[0].value).toBe("");
    expect(property(root, 1).children[1]).toMatchObject({ jsonType: "object" });
  });

  test("a doubled colon is unexpected and the value after it is kept", () => {
    const { root, errors } = parse(`{ "a": : 1 }`);

    expect(errors).toEqual([
      { code: "unexpected-token", offset: 7, length: 1, found: ":" }
    ]);
    expect(property(root, 0).children[1]).toMatchObject({ value: 1 });
  });

  test("a doubled colon with no value reports the missing value at the first colon", () => {
    const { errors } = parse(`{ "a": : }`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 5, length: 1 },
      { code: "unexpected-token", offset: 7, length: 1, found: ":" }
    ]);
  });

  test("a comma-only array reports trailing-comma on the comma", () => {
    const { errors } = parse(`[,]`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 1, length: 1 }
    ]);
  });

  test("a deleted closing line produces minimal errors", () => {
    const { errors } = parse(`{
      "a": 1,
      "b": [
        2
      "c": 3
    }`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 37, length: 1 },
      { code: "bracket-not-closed", offset: 37, length: 1 }
    ]);
  });

  test("an unclosed array followed by a property produces minimal errors", () => {
    const { errors } = parse(`{
      "a": 1,
      "b": [ 2
      "c": 3
    }`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 29, length: 1 },
      { code: "bracket-not-closed", offset: 29, length: 1 }
    ]);
  });

  test("a comma-only object reports trailing-comma on the comma", () => {
    const { errors } = parse(`{,}`);

    expect(errors).toEqual([
      { code: "trailing-comma", offset: 1, length: 1 }
    ]);
  });

  test("a leading comma in an array points at the bracket the value should follow", () => {
    const { errors } = parse(`[, 1]`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 0, length: 1 }
    ]);
  });

  test("an empty unclosed array followed by a property is reported once", () => {
    const { errors } = parse(`{
      "a": [
      "b": 1
    }`);

    expect(errors).toEqual([
      { code: "bracket-not-closed", offset: 13, length: 1 }
    ]);
  });

  test("nested unclosed arrays followed by a property report the missing comma once", () => {
    const { errors } = parse(`{
      "a": [
        [ 1
      "b": 2
    }`);

    expect(errors).toEqual([
      { code: "bracket-not-closed", offset: 23, length: 3 },
      { code: "comma-expected", offset: 25, length: 1 },
      { code: "bracket-not-closed", offset: 25, length: 1 }
    ]);
  });

  test("an unclosed array does not hide a later missing comma", () => {
    const { errors } = parse(`{ "x": { "a": [1 }, "b": 1 "c": 2 }`);

    expect(errors).toEqual([
      { code: "bracket-not-closed", offset: 15, length: 1 },
      { code: "comma-expected", offset: 25, length: 1 }
    ]);
  });

  test("a comment between a property name and its colon does not hide the property", () => {
    const { errors } = parse(`{
      "a": [ 1
      "b" /* x */: 2
    }`, { allowComments: true });

    expect(errors).toEqual([
      { code: "comma-expected", offset: 15, length: 1 },
      { code: "bracket-not-closed", offset: 15, length: 1 }
    ]);
  });
});

describe("comments", () => {
  test("a line comment is not allowed in JSON", () => {
    const { errors } = parse(`{
      // hi
      "a": 1
    }`);

    expect(errors).toEqual([
      { code: "comment-not-allowed", offset: 8, length: 5 }
    ]);
  });

  test("a block comment is not allowed in JSON", () => {
    const { errors } = parse(`{ /* hi */ "a": 1 }`);

    expect(errors).toEqual([
      { code: "comment-not-allowed", offset: 2, length: 8 }
    ]);
  });

  test("comments are allowed in JSONC", () => {
    const { errors } = parse(`{
      // hi
      "a": /* one */ 1
    }`, { allowComments: true });

    expect(errors).toEqual([]);
  });

  test("an unclosed block comment in JSONC is reported once", () => {
    const { errors } = parse(`{ "a": 1 /* hi }`, { allowComments: true });

    expect(errors).toEqual([
      { code: "comment-not-closed", offset: 9, length: 7 }
    ]);
  });

  test("an unclosed block comment in JSON is only reported as not allowed", () => {
    const { errors } = parse(`{ "a": 1 /* hi }`);

    expect(errors).toEqual([
      { code: "comment-not-allowed", offset: 9, length: 7 }
    ]);
  });

  test("a comment directly after a number does not make the number invalid", () => {
    const { errors } = parse(`{ "a": 1/* one */ }`, { allowComments: true });

    expect(errors).toEqual([]);
  });
});

describe("tolerant AST", () => {
  test("a property with no value has a zero width missing value after its colon", () => {
    const { root } = parse(`{ "a": }`);

    expect(property(root, 0).children[1]).toEqual({
      type: "json-missing",
      location: `${url}#/a`,
      position: {
        start: { line: 1, column: 7, offset: 6 },
        end: { line: 1, column: 7, offset: 6 }
      }
    });
  });

  test("a property with no value covers the whitespace where the value would go", () => {
    const { root } = parse(`{ "foo": `);

    expect(span(property(root, 0))).toEqual({ offset: 2, length: 7 });
    expect(span(property(root, 0).children[1])).toEqual({ offset: 8, length: 0 });
  });

  test("a property with no colon has a missing value after its name", () => {
    const { root } = parse(`{ "a" }`);

    expect(span(property(root, 0).children[1])).toEqual({ offset: 5, length: 0 });
  });

  test("a property with a value spans from its name to the end of its value", () => {
    const { root } = parse(`{ "a": [1, 2] }`);

    expect(span(property(root, 0))).toEqual({ offset: 2, length: 11 });
  });

  test("a property with no key has an empty name and its value is located under it", () => {
    const { root } = parse(`{ : 1 }`);

    expect(property(root, 0).children[1]).toMatchObject({ value: 1, location: `${url}#/` });
  });

  test("a gap in an array is a missing item that keeps the items after it in place", () => {
    const { root } = parse(`[1, , 2]`);

    expect(itemValues(root)).toEqual([1, "json-missing", 2]);
    expect(root).toMatchObject({
      children: [
        { location: `${url}#/0` },
        { type: "json-missing", location: `${url}#/1` },
        { location: `${url}#/2` }
      ]
    });
  });

  test("a gap is zero width and comes right after the comma before it", () => {
    const { root } = parse(`[1,   , 2]`);

    expect(root).toMatchObject({ children: [{}, { position: { start: { offset: 3 }, end: { offset: 3 } } }, {}] });
  });

  test("a leading comma is a gap at the start of an array", () => {
    expect(itemValues(tree(`[, 1]`))).toEqual(["json-missing", 1]);
  });

  test("a trailing comma isn't a gap", () => {
    expect(itemValues(tree(`[1, 2, ]`))).toEqual([1, 2]);
  });

  test("a comma alone in an array isn't a gap", () => {
    expect(itemValues(tree(`[,]`))).toEqual([]);
  });

  test("a doubled comma before the end of an array is a gap and a trailing comma", () => {
    const { root, errors } = parse(`[1,,]`);

    expect(errors).toEqual([
      { code: "value-expected", offset: 2, length: 1 },
      { code: "trailing-comma", offset: 3, length: 1 }
    ]);
    expect(itemValues(root)).toEqual([1, "json-missing"]);
  });

  test("an unclosed object covers the whitespace after its last token", () => {
    const { root } = parse(`{ "a": 1\n\n  `);

    expect(root).toMatchObject({ jsonType: "object" });
    expect(span(root)).toEqual({ offset: 0, length: 12 });
  });

  test("an unclosed array followed by a property extends to the property", () => {
    const { root } = parse(`{ "a": [1, 2\n  "b": 3 }`);

    expect(span(property(root, 0).children[1])).toEqual({ offset: 7, length: 8 });
    expect(span(property(root, 0))).toEqual({ offset: 2, length: 13 });
  });

  test("an unclosed empty object covers the whitespace after its brace", () => {
    const { root } = parse(`{  `);

    expect(span(root)).toEqual({ offset: 0, length: 3 });
  });

  test("an unclosed container's error doesn't include the whitespace", () => {
    const { errors } = parse(`{ "a": [1, 2\n  "b": 3 }`);

    expect(errors).toEqual([
      { code: "comma-expected", offset: 11, length: 1 },
      { code: "bracket-not-closed", offset: 11, length: 1 }
    ]);
  });

  test("an unterminated string keeps what was typed", () => {
    const { root } = parse(`{ "a": "x\\n`);

    expect(property(root, 0).children[1]).toMatchObject({ jsonType: "string", value: "x\n" });
  });

  test("an invalid escape is kept as written", () => {
    const { root } = parse(`"a\\qb"`);

    expect(root).toMatchObject({ jsonType: "string", value: "a\\qb" });
  });

  test("a single quoted string has its quotes removed", () => {
    const { root } = parse(`{ 'a': 'it\\'s' }`);

    expect(propertyNames(root)).toEqual(["a"]);
    expect(property(root, 0).children[1]).toMatchObject({ jsonType: "string", value: "it's" });
  });

  test("an invalid literal is an invalid node with the text as written", () => {
    const { root } = parse(`[True]`);

    expect(root).toMatchObject({
      children: [
        {
          type: "json-invalid",
          raw: "True",
          location: `${url}#/0`,
          position: {
            start: { line: 1, column: 2, offset: 1 },
            end: { line: 1, column: 6, offset: 5 }
          }
        }
      ]
    });
  });

  test("an invalid number is an invalid node", () => {
    expect(tree(`1_000`)).toMatchObject({ type: "json-invalid", raw: "1_000" });
  });

  test("an empty document is a missing root", () => {
    const { root, errors } = parse(`  `);

    expect(root).toEqual({
      type: "json-missing",
      location: `${url}#`,
      position: {
        start: { line: 1, column: 1, offset: 0 },
        end: { line: 1, column: 1, offset: 0 }
      }
    });
    expect(errors).toEqual([
      { code: "value-expected", offset: 0, length: 0 }
    ]);
  });

  test("errors have a line and column", () => {
    const { errors } = fromJson(`{\n  "a": 1,\n}`, url);

    expect(errors).toEqual([{
      source: "json",
      ruleId: "trailing-comma",
      place: {
        start: { line: 2, column: 9, offset: 10 },
        end: { line: 2, column: 10, offset: 11 }
      }
    }]);
    expect(jsonSyntaxErrorMessage(errors[0])).toBe("Trailing commas are not allowed");
  });

  test("errors with found text include it as the actual value", () => {
    const { errors } = fromJson(`[True]`, url);

    expect(errors[0].actual).toBe("True");
    expect(jsonSyntaxErrorMessage(errors[0])).toBe("'True' is not a valid value");
  });

  test("lines can end with CRLF", () => {
    const { errors } = fromJson(`{\r\n  "a": 1,\r\n}`, url);

    expect(errors[0].place).toMatchObject({ start: { line: 2, column: 9 } });
  });
});

describe("a container where a property name is expected", () => {
  test("in an object in an array, followed by the end of the array, is the next item", () => {
    const { root, errors } = parse(`[
  { "a": 1,
  { "b": 2 }
]`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 6, length: 6 }
    ]);
    expect(root).toMatchObject({ children: [{ jsonType: "object" }, { jsonType: "object", location: `${url}#/1` }] });
    expect(propertyNames(item(root, 1))).toEqual(["b"]);
  });

  test("with no comma before it is also the next item", () => {
    const { root, errors } = parse(`[
  { "a": 1
  { "b": 2 }
]`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 6, length: 6 },
      { code: "comma-expected", offset: 11, length: 1 }
    ]);
    expect(itemValues(root)).toHaveLength(2);
  });

  test("followed by a comma and another value is the next item", () => {
    const { root, errors } = parse(`[{ "a": 1, { "b": 2 }, { "c": 3 }]`);

    expect(errors).toEqual([
      { code: "brace-not-closed", offset: 3, length: 6 }
    ]);
    expect(itemValues(root)).toHaveLength(3);
  });

  test("followed by the end of the object is the value of a property with no name", () => {
    const { root, errors } = parse(`[{ "a": 1, { "b": 2 } }]`);

    expect(errors).toEqual([
      { code: "property-key-expected", offset: 11, length: 1 }
    ]);
    expect(itemValues(root)).toHaveLength(1);
    expect(propertyNames(item(root, 0))).toEqual(["a", ""]);
  });

  test("followed by another property is the value of a property with no name", () => {
    const { root, errors } = parse(`[{ "a": 1, { "b": 2 }, "c": 3 }]`);

    expect(errors).toEqual([
      { code: "property-key-expected", offset: 11, length: 1 }
    ]);
    expect(propertyNames(item(root, 0))).toEqual(["a", "", "c"]);
  });

  test("in an object that isn't in an array is the value of a property with no name", () => {
    const { root } = parse(`{ "a": { "b": 1, { "c": 2 } ]`);

    expect(propertyNames(property(root, 0).children[1])).toEqual(["b", ""]);
  });
});

describe("duplicate property names", () => {
  /** @type (json: string) => [string, number | undefined][] */
  const warned = (json) => fromJson(json, url).warnings.map((warning) => [warning.actual, warning.place.start.offset]);

  test("a name an earlier property has is a warning, where the later name is", () => {
    const { document, errors, warnings } = fromJson(`{ "a": 1, "b": 2, "a": 3 }`, url);

    expect(errors).to.eql([]);
    expect(document.status).to.equal("success");
    expect(warnings).to.eql([{
      source: "json",
      ruleId: "duplicate-property-name",
      place: { start: { line: 1, column: 19, offset: 18 }, end: { line: 1, column: 22, offset: 21 } },
      actual: "a"
    }]);
    expect(jsonWarningMessage(warnings[0])).to.equal("'a' is a property of this object more than once");
    expect(document.warnings).to.equal(warnings);
  });

  test("each later one is a warning", () => {
    expect(warned(`{ "a": 1, "a": 2, "b": 3, "a": 4, "b": 5 }`)).to.eql([["a", 10], ["a", 26], ["b", 34]]);
  });

  test("in an object with many properties", () => {
    const properties = Array.from({ length: 20 }, (_, index) => `"p${index}": ${index}`);
    const json = `{ ${[...properties, `"p3": 0`, `"__proto__": 1`, `"__proto__": 2`].join(", ")} }`;

    expect(warned(json).map(([name]) => name)).to.eql(["p3", "__proto__"]);
  });

  test("names are compared as they're read, not as they're written", () => {
    expect(warned(`{ "a": 1, "\u0061": 2 }`)).to.eql([["a", 10]]);
  });

  test("the same name in different objects isn't one", () => {
    expect(warned(`{ "a": { "a": 1 }, "b": [{ "a": 1 }, { "a": 2 }] }`)).to.eql([]);
  });

  test("the object and what it's in say there's one", () => {
    const root = /** @type any */ (tree(`{ "a": [{ "b": 1 }, { "c": 1, "c": 2 }], "d": { "e": 1 } }`));
    const [first, second] = root.children[0].children[1].children;

    expect(root.duplicateNames).to.equal(true);
    expect(root.children[0].children[1].duplicateNames).to.equal(true);
    expect(second.duplicateNames).to.equal(true);
    expect("duplicateNames" in first).to.equal(false);
    expect("duplicateNames" in root.children[1].children[1]).to.equal(false);
  });

  test("a document without one says nothing", () => {
    expect(fromJson(`{ "a": 1, "b": [{ "a": 1 }] }`, url).warnings).to.eql([]);
    expect("duplicateNames" in tree(`{ "a": 1, "b": [{ "a": 1 }] }`)).to.equal(false);
  });

  test("fromJref warns too", () => {
    expect(fromJref(`{ "a": 1, "a": 2 }`, url).warnings.map((warning) => warning.actual)).to.eql(["a"]);
  });

  test("a reference in fromJref's tree says there's one in the object it's written as", () => {
    const root = /** @type any */ (fromJref(`{ "a": { "$ref": "#/b", "x": 1, "x": 2 }, "b": { "$ref": "#/c" } }`, url).document.children[0]);
    const [a, b] = root.children.map((/** @type any */ property) => property.children[1]);

    expect(root.duplicateNames).to.equal(true);
    expect(a).to.include({ type: "jref-reference", duplicateNames: true });
    expect(a.children[0].duplicateNames).to.equal(true);
    expect("duplicateNames" in b).to.equal(false);
  });
});

describe("nesting depth", () => {
  /** @type (depth: number) => string */
  const nested = (depth) => "[".repeat(depth) + "]".repeat(depth);

  test("1000 levels is allowed", () => {
    expect(parse(nested(1000)).errors).toEqual([]);
  });

  test("a container past 1000 levels is reported once and kept as an invalid node", () => {
    const { root, errors } = parse(`[${nested(1000)}, 1]`);

    expect(errors).toEqual([
      { code: "max-depth-exceeded", offset: 1000, length: 1 }
    ]);

    /** @type TolerantValue */
    let node = root;
    for (let level = 0; level < 1000; level++) {
      node = item(node, 0);
    }
    expect(node).toMatchObject({ type: "json-invalid", raw: "[]" });
  });

  test("parsing continues after a container that's too deep", () => {
    const { root } = parse(`[${nested(1000)}, 1]`);

    expect(itemValues(root)).toHaveLength(2);
    expect(item(root, 1)).toMatchObject({ value: 1, location: `${url}#/1` });
  });

  test("very deep input doesn't overflow the stack", () => {
    const { errors } = parse(nested(100000));

    expect(errors).toEqual([
      { code: "max-depth-exceeded", offset: 1000, length: 1 }
    ]);
  });

  test("a container that's too deep is a failure", () => {
    expect(fromJson(nested(1001), url).document.status).toBe("failure");
  });
});

describe("missing values in utilities", () => {
  const object = /** @type JsonTolerantNode */ (tree(`{ "a": 1, "b": }`));
  const array = /** @type JsonTolerantNode */ (tree(`[1, , 2]`));

  test("a property with a missing value is still a member of the object", () => {
    expect(jsonObjectHas("b", object)).toBe(true);
    expect([...jsonObjectKeys(object)]).toEqual(["a", "b"]);
  });

  test("a missing property value is undefined", () => {
    expect(jsonStep("b", object)).toBe(undefined);
    expect([...jsonObjectEntries(object)].map(([key, value]) => [key, value && toJson(value)])).toEqual([["a", "1"], ["b", undefined]]);
  });

  test("a missing array item is undefined", () => {
    expect(jsonStep("1", array)).toBe(undefined);
    expect([...jsonArrayIter(array)].map((item) => item && toJson(item))).toEqual(["1", undefined, "2"]);
  });

  test("the items after a gap keep their index", () => {
    expect(jsonStep("2", array)).toMatchObject({ value: 2 });
  });

  test("a property that doesn't exist is still an error", () => {
    expect(() => jsonStep("c", object)).toThrow(coded("ERR_POINTER_NOT_FOUND"));
  });

  test("a pointer can't go through a missing value", () => {
    expect(() => jsonPointerGet("/b/c", object)).toThrow(coded("ERR_POINTER_NOT_INDEXABLE"));
  });

  test("a missing property value is left out when stringified", () => {
    expect(toJson(object)).toBe(`{"a":1}`);
  });

  test("a missing array item is stringified as null", () => {
    expect(toJson(array)).toBe(`[1,null,2]`);
  });

  test("a missing root is stringified as an empty string", () => {
    expect(toJson(tree(``))).toBe(``);
  });
});

describe("invalid values in utilities", () => {
  const subject = /** @type JsonTolerantNode */ (tree(`{ "a": NaN }`));

  test("are returned as is", () => {
    expect(jsonStep("a", subject)).toMatchObject({ type: "json-invalid", raw: "NaN" });
  });

  test("a pointer can't go through an invalid value", () => {
    expect(() => jsonPointerGet("/a/b", subject)).toThrow(coded("ERR_POINTER_NOT_INDEXABLE"));
  });

  test("can't be stringified", () => {
    expect(() => toJson(subject)).toThrow(coded("ERR_INVALID_VALUE"));
  });
});

describe("JSONC", () => {
  test("comments don't appear in the AST", () => {
    const { root } = parse(`[1, /* two */ 2] // done`, { allowComments: true });

    expect(itemValues(root)).toEqual([1, 2]);
  });

  test("a document with comments is a success with the flag", () => {
    const { document: { status, children: [node] } } = fromJson(`{ "a": 1 } // done`, url, { allowComments: true });

    expect(status).toBe("success");
    expect(toJson(node)).toBe(`{"a":1}`);
  });

  test("a document with comments is recovered without the flag", () => {
    expect(fromJson(`{ "a": 1 } // done`, url).document.status).toBe("recovered");
  });

  test("a comment marker inside a string isn't a comment", () => {
    const { root, errors } = parse(`["// not a comment", "/* nor this */"]`, { allowComments: true });

    expect(errors).toEqual([]);
    expect(itemValues(root)).toEqual(["// not a comment", "/* nor this */"]);
  });

  test("a comment can end at a CRLF line ending", () => {
    const { root, errors } = parse(`[1, // one\r\n2]`, { allowComments: true });

    expect(errors).toEqual([]);
    expect(itemValues(root)).toEqual([1, 2]);
  });

  test("fromJref takes the flag", () => {
    const { document: { children: [node] } } = fromJref(`{ "$ref": "foo" /* a reference */ }`, "https://example.com/main.jref", { allowComments: true });

    expect(node).toMatchObject({ type: "jref-reference", href: "https://example.com/foo" });
  });

  test("fromJref reports no errors for comments with the flag", () => {
    const { errors } = fromJref(`[1] // done`, url, { allowComments: true });

    expect(errors).toEqual([]);
  });
});

describe("comments in the AST", () => {
  test("are listed in document order with their kind, text, and position", () => {
    const { document: { comments } } = fromJson(`// first\n{ "a" /* second */: 1 }`, url, { allowComments: true });

    expect(comments).toEqual([
      {
        type: "json-comment",
        kind: "line",
        value: " first",
        position: {
          start: { line: 1, column: 1, offset: 0 },
          end: { line: 1, column: 9, offset: 8 }
        }
      },
      {
        type: "json-comment",
        kind: "block",
        value: " second ",
        position: {
          start: { line: 2, column: 7, offset: 15 },
          end: { line: 2, column: 19, offset: 27 }
        }
      }
    ]);
  });

  test("an unclosed block comment runs to the end of the document", () => {
    const { document: { comments } } = fromJson(`1 /* open`, url, { allowComments: true });

    expect(comments).toMatchObject([{ kind: "block", value: " open" }]);
  });

  test("aren't collected without the flag", () => {
    const { document: { comments } } = fromJson(`1 // one`, url);

    expect(comments).toEqual([]);
  });

  test("aren't children of any node", () => {
    const { document: { children: [node] } } = fromJson(`[1, /* two */ 2]`, url, { allowComments: true });

    expect(itemValues(node)).toEqual([1, 2]);
  });

  test("are returned with the AST", () => {
    const { document: { children: [node], comments } } = fromJson(`// one\n[1]`, url, { allowComments: true });

    expect(toJson(node)).toBe(`[1]`);
    expect(comments).toMatchObject([{ kind: "line", value: " one" }]);
  });

  test("are returned with the AST from a JRef parse", () => {
    const { document: { children: [node], comments } } = fromJref(`{ "$ref": "foo" } // done`, "https://example.com/main.jref", { allowComments: true });

    expect(node).toMatchObject({ type: "jref-reference" });
    expect(comments).toMatchObject([{ kind: "line", value: " done" }]);
  });

  test("are returned even when there are syntax errors", () => {
    const { document: { status, comments } } = fromJson(`[1,] // done`, url, { allowComments: true });

    expect(status).toBe("recovered");
    expect(comments).toMatchObject([{ value: " done" }]);
  });
});

describe("parse status", () => {
  test("valid input is a success", () => {
    const result = fromJson(`{ "a": [1, "two", null] }`, url);

    expect(result.document.status).toBe("success");
    expect(result.errors).toEqual([]);
  });

  test.each([
    ["a trailing comma", `[1, 2, ]`],
    ["a missing comma", `[1 2]`],
    ["a missing colon", `{ "a" 1 }`],
    ["an unquoted property name", `{ a: 1 }`],
    ["a single quoted property name", `{ 'a': 1 }`],
    ["a single quoted string", `['a']`],
    ["an unclosed object", `{ "a": 1`],
    ["an unclosed array", `[1, 2`],
    ["an unterminated string", `["a`],
    ["an invalid escape", `["a\\qb"]`],
    ["a control character in a string", `["a\tb"]`],
    ["a stray colon", `[1, : 2]`],
    ["a comment", `[1] // one`],
    ["an extra comma between properties", `{ "a": 1,, "b": 2 }`],
    ["an unclosed object followed by the next array item", `[{ "a": 1, { "b": 2 }]`]
  ])("%s is recovered", (_description, json) => {
    expect(fromJson(json, url).document.status).toBe("recovered");
  });

  test.each([
    ["an empty document", ``],
    ["a missing property value", `{ "a": }`],
    ["a gap in an array", `[1, , 2]`],
    ["an invalid literal", `[NaN]`],
    ["an invalid number", `[01]`],
    ["a missing property name", `{ : 1 }`],
    ["a container with no property name", `{ "a": 1, { "b": 2 } }`],
    ["content after the document", `[1] [2]`],
    ["a container that's too deep", "[".repeat(1001) + "]".repeat(1001)]
  ])("%s is a failure", (_description, json) => {
    expect(fromJson(json, url).document.status).toBe("failure");
  });

  test("a recoverable error doesn't hide a failure", () => {
    expect(fromJson(`[1, 2, ] [3]`, url).document.status).toBe("failure");
  });

  test("a recovered AST is typed without error nodes", () => {
    const { document } = fromJson(`{ a: 1 }`, url);
    if (!hasStatus(document, "success", "recovered")) {
      expect.fail("Expected the parse to recover");
    }

    /** @type JsonNode */
    const node = document.children[0];
    expect(toJson(node)).toBe(`{"a":1}`);
  });
});

describe("hasStatus", () => {
  test("is true when the document has one of the statuses", () => {
    expect(hasStatus(jsonDocument(`[1,]`), "success", "recovered")).toBe(true);
  });

  test("is false when the document has none of the statuses", () => {
    expect(hasStatus(jsonDocument(`[1,,]`), "success", "recovered")).toBe(false);
  });

  test("narrows a document's children to nodes without errors", () => {
    const document = jsonDocument(`[1,]`);

    // @ts-expect-error Without narrowing, a child could be an error node
    /** @type JsonNode | undefined */ let child = document.children[0];

    if (hasStatus(document, "success", "recovered")) {
      child = document.children[0];
    }
    expect(child && toJson(child)).toBe(`[1]`);
  });

  test("narrows a JRef document's children", () => {
    const document = jrefDocument(`{ "$ref": "foo", }`);

    if (!hasStatus(document, "success", "recovered")) {
      expect.fail("Expected the parse to recover");
    }

    /** @type JrefNode */
    const child = document.children[0];
    expect(child).toMatchObject({ type: "jref-reference" });
  });

  test("the JRef version works for JSON documents too", () => {
    expect(hasStatus(jsonDocument(`[1]`), "success")).toBe(true);
  });
});

describe("jref with errors", () => {
  test("a $ref without a value is an invalid reference, with only the syntax error", () => {
    const { document: { children: [node] }, errors } = fromJref(`{ "$ref": }`, "https://example.com/main.jref");

    expect(node).toMatchObject({ type: "jref-invalid-reference", children: [{ jsonType: "object" }] });
    expect(node).not.toHaveProperty("jsonType");
    expect(errors.map((error) => error.ruleId)).toEqual(["value-expected"]);
  });

  test("references are still found around errors", () => {
    const { document: { children: [node] } } = fromJref(`[{ "$ref": "foo" }, , ]`, "https://example.com/main.jref");

    expect(node).toMatchObject({
      jsonType: "array",
      children: [{ type: "jref-reference", href: "https://example.com/foo" }, { type: "json-missing" }]
    });
  });
});

describe("invalid references", () => {
  const base = "https://example.com/main.jref";

  test("a $ref that isn't a URL is an invalid reference", () => {
    const result = fromJref(`{ "$ref": "//[" }`, base);

    expect(result.document.status).toBe("failure");
    expect(result.document.children[0]).toMatchObject({ type: "jref-invalid-reference", children: [{ jsonType: "object" }] });
    expect(result.document.children[0]).not.toHaveProperty("href");
    expect(result.document.children[0]).not.toHaveProperty("jsonType");
    expect(result.errors).toEqual([{
      source: "jref",
      ruleId: "invalid-reference",
      place: {
        start: { line: 1, column: 11, offset: 10 },
        end: { line: 1, column: 16, offset: 15 }
      },
      actual: "//["
    }]);
  });

  test("an invalid reference keeps the object it's written as", () => {
    const { document } = fromJref(`{ "$ref": "//[", "foo": 42 }`, base);
    const node = /** @type JrefInvalidReferenceNode */ (document.children[0]);

    expect(node.type).toBe("jref-invalid-reference");
    expect([...jsonObjectKeys(node.children[0])]).toEqual(["$ref", "foo"]);
    expect([...jsonObjectKeys(/** @type JsonNode */ (/** @type unknown */ (node)))], "it isn't JSON, so it has no members").toEqual([]);
  });

  test("a reference that doesn't resolve to a URL is an invalid reference", () => {
    const { document: { status, children: [node] }, errors } = fromJref(`{ "$ref": "b" }`, "urn:example:a");

    expect(status).toBe("failure");
    expect(node).toMatchObject({ type: "jref-invalid-reference" });
    expect(errors.map((error) => error.actual)).toEqual(["b"]);
  });

  test("an invalid reference makes a recovered parse a failure", () => {
    const { document: { status }, errors } = fromJref(`{ "$ref": "//[", }`, base);

    expect(status).toBe("failure");
    expect(errors.map((error) => error.ruleId)).toEqual(["invalid-reference", "trailing-comma"]);
  });

  test("errors are in document order", () => {
    const { errors } = fromJref(`[{ "$ref": "//[" }, , { "$ref": "//[" }]`, base);

    expect(errors.map((error) => error.ruleId)).toEqual(["invalid-reference", "value-expected", "invalid-reference"]);
  });

  test("valid references in the same document are still references", () => {
    const { document: { children: [node] } } = fromJref(`[{ "$ref": "//[" }, { "$ref": "foo" }]`, base);

    expect(node).toMatchObject({
      children: [{ type: "jref-invalid-reference" }, { type: "jref-reference", href: "https://example.com/foo" }]
    });
  });

  test.each([
    ["a relative URL", "main.jref"],
    ["a URL with a fragment", "https://example.com/main.jref#foo"],
    ["a string that isn't a URL", "https://["]
  ])("a document URL that's %s throws", (_description, url) => {
    expect(() => fromJref(`{ "$ref": "foo" }`, url)).toThrow(TypeError);
  });

  test.each([
    "file:///home/me/project/a.json",
    "FILE:/home/me/a.json",
    "file://server/share/a.json#/b"
  ])("a $ref that's an absolute file: URL is an invalid reference: %s", (reference) => {
    const result = fromJref(JSON.stringify({ $ref: reference }), "file:///home/me/project/main.jref");

    expect(result.document.status).toBe("failure");
    expect(result.document.children[0]).toMatchObject({ type: "jref-invalid-reference" });
    expect(result.errors).toMatchObject([{ source: "jref", ruleId: "absolute-file-reference", actual: reference }]);
  });

  test.each([
    [`{ "$ref": "/a", "$ref": "/b" }`, 16],
    [`{ "$ref": 1, "$ref": "/b" }`, 13],
    [`{ "$ref": "/a", "$ref": 1 }`, 16]
  ])("an object with more than one $ref is ambiguous, so it's an invalid reference: %s", (jref, offset) => {
    const result = fromJref(jref, base);

    expect(result.document.status).toBe("failure");
    expect(result.document.children[0]).toMatchObject({ type: "jref-invalid-reference" });
    expect(result.errors, "at the second $ref's name").toEqual([{
      source: "jref",
      ruleId: "duplicate-reference",
      place: { start: { line: 1, column: offset + 1, offset }, end: { line: 1, column: offset + 7, offset: offset + 6 } }
    }]);
  });

  test.each([
    [`{ "$ref": 42 }`, 10, 12],
    [`{ "$ref": null }`, 10, 14],
    [`{ "$ref": { "a": 1 } }`, 10, 20]
  ])("an object whose $ref isn't a string is an invalid reference: %s", (jref, start, end) => {
    const result = fromJref(jref, base);

    expect(result.document.status).toBe("failure");
    expect(result.document.children[0]).toMatchObject({ type: "jref-invalid-reference" });
    expect(result.errors, "at the $ref's value").toEqual([{
      source: "jref",
      ruleId: "non-string-reference",
      place: { start: { line: 1, column: start + 1, offset: start }, end: { line: 1, column: end + 1, offset: end } }
    }]);
  });

  test("the message for a $ref that isn't a string says so", () => {
    const { errors } = fromJref(`{ "$ref": 42 }`, base);

    expect(jrefSyntaxErrorMessage(errors[0])).toBe("A reference's '$ref' must be a string");
  });

  test("a reference with another property is still a reference, with an error", () => {
    const result = fromJref(`{ "$ref": "/a", "title": "A" }`, base);

    expect(result.document.status).toBe("failure");
    const node = /** @type JrefReference<JrefErrorNode> */ (result.document.children[0]);
    expect(node).toMatchObject({ type: "jref-reference", href: "https://example.com/a" });
    expect([...jsonObjectKeys(node.children[0])], "it's written with the property").toEqual(["$ref", "title"]);
    expect(result.errors, "at the property's name").toEqual([{
      source: "jref",
      ruleId: "unknown-reference-property",
      place: { start: { line: 1, column: 17, offset: 16 }, end: { line: 1, column: 24, offset: 23 } },
      actual: "title"
    }]);
  });

  test("each other property of a reference is an error, with the $ref's own", () => {
    const { errors } = fromJref(`{ "a": 1, "$ref": 42, "b": 2 }`, base);

    expect(errors.map((error) => [error.ruleId, error.actual])).toEqual([
      ["unknown-reference-property", "a"],
      ["non-string-reference", undefined],
      ["unknown-reference-property", "b"]
    ]);
  });

  test("the message for another property of a reference names it", () => {
    const { errors } = fromJref(`{ "$ref": "/a", "title": "A" }`, base);

    expect(jrefSyntaxErrorMessage(errors[0])).toBe("A reference can't have the property 'title'");
  });

  test("the message for more than one $ref says so", () => {
    const { errors } = fromJref(`{ "$ref": "/a", "$ref": "/b" }`, base);

    expect(jrefSyntaxErrorMessage(errors[0])).toBe("An object can't have more than one '$ref'");
  });

  test("a relative reference in a file is a reference", () => {
    const { document: { status, children: [node] } } = fromJref(`{ "$ref": "../other/a.json" }`, "file:///home/me/project/main.jref");

    expect(status).toBe("success");
    expect(node).toMatchObject({ type: "jref-reference", href: "file:///home/me/other/a.json" });
  });

  test("the message for an absolute file: URL doesn't say it", () => {
    const { errors } = fromJref(`{ "$ref": "file:///home/me/a.json" }`, base);

    expect(jrefSyntaxErrorMessage(errors[0])).toBe("A reference can't be an absolute file: URL. Use a relative reference to refer to a file.");
  });

  test("the message says the reference", () => {
    const { errors } = fromJref(`{ "$ref": "//[" }`, base);

    expect(jrefSyntaxErrorMessage(errors[0])).toBe("'//[' is not a valid reference");
  });

  test("JSON syntax errors have their own messages", () => {
    const { errors } = fromJref(`{ "$ref": "foo", }`, base);

    expect(jrefSyntaxErrorMessage(errors[0])).toBe("Trailing commas are not allowed");
  });
});

/** @type (syntaxError: JsonSyntaxError) => TestError */
const toError = (syntaxError) => {
  const place = syntaxError.place;
  /** @type TestError */
  const error = {
    code: syntaxError.ruleId,
    offset: place.start.offset,
    length: (place.end.offset ?? 0) - (place.start.offset ?? 0)
  };
  if (syntaxError.actual !== undefined) {
    error.found = syntaxError.actual;
  }
  return error;
};

/** @type (node: TolerantValue | undefined) => string[] */
const propertyNames = (node) => {
  return node && "jsonType" in node && node.jsonType === "object" ? node.children.map((property) => property.children[0].value) : [];
};

/**
 * The values of an array's items. Error nodes are shown as their type.
 *
 * @type (node: TolerantValue | undefined) => unknown[]
 */
const itemValues = (node) => {
  if (!node || !("jsonType" in node) || node.jsonType !== "array") {
    return [];
  }
  return node.children.map((item) => "value" in item ? item.value : item.type);
};

/** @type (node: TolerantValue | undefined, index: number) => JsonPropertyNode<{ type: "json" }, JsonErrorNode> */
const property = (node, index) => {
  if (!node || !("jsonType" in node) || node.jsonType !== "object") {
    throw Error("Expected an object");
  }
  return node.children[index];
};

/** @type (node: TolerantValue | undefined, index: number) => TolerantValue */
const item = (node, index) => {
  if (!node || !("jsonType" in node) || node.jsonType !== "array") {
    throw Error("Expected an array");
  }
  return node.children[index];
};

/**
 * A JSON document node, as something that parses a response makes one
 *
 * @type (json: string) => JsonDocumentNode
 */
const jsonDocument = (json) => {
  const { document: { status, children: [node], comments } } = fromJson(json, url);
  return /** @type JsonDocumentNode */ ({ type: "json-document", status, children: [node], comments, url });
};

/** @type (jref: string) => JrefDocumentNode */
const jrefDocument = (jref) => {
  const { document: { status, children: [node], comments } } = fromJref(jref, url);
  return /** @type JrefDocumentNode */ ({ type: "jref-document", status, children: [node], comments, url });
};

/** @type (json: string) => TolerantValue */
const tree = (json) => {
  return fromJson(json, url).document.children[0];
};

/** @type (node: { position?: Position }) => { offset: number | undefined, length: number } */
const span = (node) => {
  const position = /** @type Position */ (node.position);
  return {
    offset: position.start.offset,
    length: (position.end.offset ?? 0) - (position.start.offset ?? 0)
  };
};

/** @type (json: string, options?: JsonOptions) => { root: TolerantValue, errors: TestError[] } */
const parse = (json, options) => {
  const { document: { children: [node] }, errors } = fromJson(json, url, options);
  return { root: node, errors: errors.map(toError) };
};
