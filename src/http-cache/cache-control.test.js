import { describe, expect, test } from "vitest";
import { parseCacheControl } from "./cache-control.js";

describe("parseCacheControl", () => {
  test("parses ordinary directives", () => {
    expect([...parseCacheControl("max-age=60, no-cache")]).to.eql([
      ["max-age", "60"],
      ["no-cache", ""]
    ]);
  });

  test("preserves commas inside quoted values", () => {
    const directives = parseCacheControl(
      "max-age=60, extension=\"a,no-store,b\""
    );

    expect([...directives]).to.eql([
      ["max-age", "60"],
      ["extension", "a,no-store,b"]
    ]);

    expect(directives.has("no-store")).to.equal(false);
  });

  test("parses directives after quoted values", () => {
    expect([...parseCacheControl(
      "extension=\"a,b\", max-age=60"
    )]).to.eql([
      ["extension", "a,b"],
      ["max-age", "60"]
    ]);
  });

  test("handles escaped quotes inside quoted values", () => {
    expect([...parseCacheControl(
      "extension=\"a\\\"b,c\", max-age=60"
    )]).to.eql([
      ["extension", "a\"b,c"],
      ["max-age", "60"]
    ]);
  });

  test("handles escaped backslashes inside quoted values", () => {
    expect([...parseCacheControl(
      "extension=\"a\\\\b,c\""
    )]).to.eql([
      ["extension", "a\\b,c"]
    ]);
  });

  test("recognizes a directive after a quoted extension", () => {
    expect([...parseCacheControl("extension=\"a,b\", no-store")]).to.eql([
      ["extension", "a,b"],
      ["no-store", ""]
    ]);
  });

  test("parses quoted numeric values and embedded equals signs", () => {
    expect([...parseCacheControl("max-age=\"60\", extension=\"a=b,c\"")]).to.eql([
      ["max-age", "60"],
      ["extension", "a=b,c"]
    ]);
  });

  test("keeps the first occurrence of a directive", () => {
    expect([...parseCacheControl(
      "max-age=60, MAX-AGE=120"
    )]).to.eql([
      ["max-age", "60"]
    ]);
  });

  test("ignores empty list elements", () => {
    expect([...parseCacheControl(
      ", max-age=60, , no-cache,"
    )]).to.eql([
      ["max-age", "60"],
      ["no-cache", ""]
    ]);
  });

  test.each([
    ["a quote that never closes", "max-age=60, extension=\"abc, no-store"],
    ["a quote inside a token", "max-age=60, extension=5\", no-store"],
    ["a quote in a directive name", "max-age=60, ext\"ension, no-store"],
    ["text after a quoted value", "max-age=60, extension=\"a\"b\", no-store"],
    ["an unclosed quote before a quoted value", "extension=\"abc, no-store, other=\"a,b\""]
  ])("recognizes a directive after %s", (_description, value) => {
    expect(parseCacheControl(value).has("no-store")).to.equal(true);
  });
});
