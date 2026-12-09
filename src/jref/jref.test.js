import { describe, test, expect } from "vitest";
import { unified } from "unified";
import { VFileMessage } from "vfile-message";
import { jrefParse } from "./jref-parse.js";
import { jrefStringify } from "./jref-stringify.js";
import { fromJs } from "../json/jsonast-util.js";

/**
 * @import { JrefNode } from "./jref-ast.d.ts"
 */

// The plugins as a processor would use them
const jref = unified()
  .use(jrefParse)
  .use(jrefStringify)
  .freeze();

describe("jref processor", () => {
  test("a file without a path or a url fails, because it has no URL", () => {
    expect(() => jref.parse(`{ "$ref": "foo.jref" }`)).to.throw(VFileMessage);
  });

  test("a file without a path has the url option's URL", () => {
    const tree = unified().use(jrefParse, { url: "HTTPS://example.com/a/doc.jref" })
      .parse(`{ "$ref": "foo.jref" }`);

    expect(tree.url).to.equal("https://example.com/a/doc.jref");
    const node = /** @type JrefNode & { type: "jref-reference" } */ (tree.children[0]);
    expect(node.href).to.equal("https://example.com/a/foo.jref");
  });

  test("a file with a path and a url fails", () => {
    const parse = () => unified().use(jrefParse, { url: "https://example.com/doc.jref" })
      .parse({ path: "/doc.jref", value: `{}` });
    expect(parse).to.throw("can't have a 'url' option too");
  });

  test("a url that isn't a URL fails", () => {
    const parse = () => unified().use(jrefParse, { url: "doc.jref" })
      .parse(`{}`);
    expect(parse).to.throw("isn't a URL without a fragment");
  });

  test("a file's references are stringified as they were written", async () => {
    const result = await jref.process({ path: "/doc.jref", value: `{ "$ref": "foo.jref" }` });

    expect(String(result)).to.equal(`{"$ref":"foo.jref"}\n`);
  });

  test("escaped names are stringified escaped", async () => {
    const value = `{"$$ref":"#/a","$$$ref":1,"b":{"$ref":"#/c"},"$foo":2}`;
    const result = await jref.process({ path: "/doc.jref", value });

    expect(String(result)).to.equal(`${value}\n`);
  });

  test.each([
    `{"$ref":"/a","$$ref":"/b"}`,
    `{"$ref":"/a","title":"A","$$$ref":1}`,
    `{"$ref":"/a","$ref":"/b","$$ref":1}`,
    `{"$ref":42,"$$ref":1}`,
    `{"$ref":"/a","b":{"$$ref":1}}`
  ])("a reference is written as it was written: %s", async (value) => {
    const processor = unified()
      .use(jrefParse, { accept: "failure" })
      .use(jrefStringify);
    const result = await processor.process({ path: "/doc.jref", value });

    expect(String(result)).to.equal(`${value}\n`);
  });

  test("a $ref of an object that isn't a reference is escaped", () => {
    const url = "https://example.com/doc.jref";
    const tree = jref.parse({ path: "/doc.jref", value: `null` });
    tree.children = [fromJs({ $ref: "#/a", $$ref: 1, $ref1: 2 }, url)];

    expect(jref.stringify(tree)).to.equal(`{"$$ref":"#/a","$$$ref":1,"$ref1":2}\n`);
  });

  test("a relative path is resolved against the file's cwd", () => {
    const tree = jref.parse({ cwd: "/foo", path: "bar/main.jref", value: `{ "$ref": "baz.jref" }` });

    expect(tree.url).to.equal("file:///foo/bar/main.jref");
    const node = /** @type JrefNode & { type: "jref-reference" } */ (tree.children[0]);
    expect(node.href).to.equal("file:///foo/bar/baz.jref");
  });

  test("syntax errors keep their position, source, and ruleId", () => {
    try {
      jref.processSync({ path: "/foo/main.jref", value: `{ "foo" 1 }` });
      expect.fail("Expected a VFileMessage");
    } catch (error) {
      expect(error).to.be.instanceof(VFileMessage);
      const message = /** @type VFileMessage */ (error);
      expect(message.reason).to.equal("Expected a colon");
      expect(message.line).to.equal(1);
      expect(message.column).to.equal(3);
      expect(message.source).to.equal("json");
      expect(message.ruleId).to.equal("colon-expected");
      expect(message.fatal).to.equal(true);
    }
  });
});
