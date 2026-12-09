import { describe, test, expect } from "vitest";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { browse } from "./documents.js";
import { jrefSelect, jrefSelectAll } from "./select.js";
import { jrefArrayIter, jrefFollow, jrefHref, jrefIsReference, jrefJsonType, jrefLocation, jrefObjectEntries, jrefObjectHas, jrefObjectKeys, jrefObjectValues, jrefStep, jrefValue } from "./step.js";
import { jrefFind, jrefFindAll, jrefVisit } from "./visit.js";
import { Hyperjump } from "../hyperjump.js";
import { fetcher } from "../layers.js";
import { jrefParse } from "../jref/jref-parse.js";
import { fromJref } from "../jref/jref-util.js";
import { toJson } from "../json/jsonast-util.js";
import { coded } from "../test-helpers/errors.js";
import { jrefMediaType } from "../media-types/jref-media-type.js";
import { defaultMediaTypes } from "../media-types/media-types.js";
import { Trace } from "../trace.js";

/**
 * @import { HyperjumpConfig } from "../hyperjump.d.ts"
 * @import { Json } from "../json/jsonast.d.ts"
 * @import { JrefDocumentNode, JrefNode } from "../jref/jref-ast.d.ts"
 * @import { DocumentNode, MediaTypePlugin } from "../media-types/media-types.d.ts"
 */

describe("stepping", () => {
  describe("jrefStep", () => {
    test("is a property or an item", async () => {
      const { session } = site({ "/a": { foo: [1, 42] } });
      const foo = await jrefStep(session, "foo", await browse(session, "https://a.test/a"));
      expect(toJson((await jrefStep(session, "1", foo)).node)).to.equal(`42`);
    });

    test("follows a reference in the same document, and in another", async () => {
      const { session, requests } = site({
        "/a": { foo: 42, local: { $ref: "#/foo" }, other: { $ref: "/b#/bar" } },
        "/b": { bar: { $ref: "#/baz" }, baz: "here" }
      });
      const subject = await browse(session, "https://a.test/a");
      expect(toJson((await jrefStep(session, "local", subject)).node)).to.equal(`42`);
      const other = await jrefStep(session, "other", subject);
      expect(toJson(other.node)).to.equal(`"here"`);
      expect(other.node.location).to.equal("https://a.test/b#/baz");
      expect(requests).to.eql(["/a", "/b"]);
    });

    test("a member's target has the document it's in", async () => {
      const { session } = site({ "/a": { foo: 42, other: { $ref: "/b" } }, "/b": 1 });
      const subject = await browse(session, "https://a.test/a");
      const foo = await jrefStep(session, "foo", subject);
      expect(foo.document, "a member is in the same document").to.equal(subject.document);
      const other = await jrefStep(session, "other", subject);
      expect(other.document, "what a reference leads to is in its own").to.equal((await browse(session, "https://a.test/b")).document);
    });

    test("with reference: \"manual\", a reference isn't followed", async () => {
      const { session, requests } = site({ "/a": { other: { $ref: "/b" } }, "/b": 1 });
      const subject = await browse(session, "https://a.test/a");
      const other = await jrefStep(session, "other", subject, { reference: "manual" });
      expect(other.node).to.include({ type: "jref-reference", href: "https://a.test/b" });
      expect(other.document).to.equal(subject.document);
      expect(requests).to.eql(["/a"]);
      const href = other.node.type === "jref-reference" ? other.node.href : "";
      expect(toJson((await browse(session, href, { referencedFrom: other })).node), "and it can be followed from").to.equal(`1`);
    });

    test("a property or item that doesn't exist is an error with a code and its location", async () => {
      const { session } = site({ "/a": { foo: [] } });
      const subject = await browse(session, "https://a.test/a");
      await expect(jrefStep(session, "bar", subject)).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/a#/bar"));
      await expect(jrefStep(session, "0", await jrefStep(session, "foo", subject))).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/a#/foo/0"));
    });

    test("a reference that's followed is caused by the document it's in", async () => {
      const { session } = site({ "/a": { b: { $ref: "/b" } }, "/b": { c: { $ref: "/c" } }, "/c": 1 });
      const trace = new Trace(session);
      const b = await jrefStep(session, "b", await browse(session, "https://a.test/a"));
      await jrefStep(session, "c", b);
      expect(trace.tree().map(({ record, depth }) => `${depth} ${new URL(record.url).pathname}`)).to.eql(["0 /a", "1 /b", "2 /c"]);
    });

    test("a reference in a document the session didn't retrieve is still followed", async () => {
      const { session } = site({ "/b": 1 });
      const document = await jrefMediaType.parse({ text: async () => `{ "b": { "$ref": "/b" } }`, url: "https://a.test/mine" });
      expect(toJson((await jrefStep(session, "b", document)).node)).to.equal(`1`);
    });

    test("a tree from a unified pipeline is read as it is, and a node a unist utility finds in it is followed from it", async () => {
      const { session } = site({ "/b": { c: 1 }, "/c": 2 });
      const tree = unified()
        .use(jrefParse, { url: "https://a.test/mine" })
        .parse(`{ "b": { "$ref": "/b" }, "c": { "$ref": "/c" } }`);
      const c = await jrefSelect(session, "> [key=b] > [key=c]", tree);
      expect(c && toJson(c.node)).to.equal(`1`);

      /** @type string[] */
      const hrefs = [];
      visit(tree, "jref-reference", (node) => {
        hrefs.push(/** @type {{ href: string }} */ (/** @type unknown */ (node)).href);
      });
      expect(hrefs).to.eql(["https://a.test/b", "https://a.test/c"]);
      expect(toJson((await browse(session, hrefs[1], { referencedFrom: tree })).node)).to.equal(`2`);
    });

    test("a tree whose parse failed is read for what it has", async () => {
      const { session } = site({ "/b": 1 });
      const tree = unified()
        .use(jrefParse, { url: "https://a.test/mine", accept: "failure" })
        .parse(`{ "a": , "b": { "$ref": "/b" }, "c": @ }`);

      /** @type string[] */
      const visited = [];
      await jrefVisit(session, tree, (target, key) => {
        visited.push(`${key} ${target.node.type}`);
      });
      expect(visited, "a missing value isn't a member").to.eql(["undefined json", "b json", "c json-invalid"]);
      expect(toJson((await jrefStep(session, "b", tree)).node)).to.equal(`1`);
    });

    test("a tree with nothing in it has no value, so a walk of it visits nothing", async () => {
      const { session } = site({});
      const tree = unified()
        .use(jrefParse, { url: "https://a.test/mine", accept: "failure" })
        .parse(``);
      expect(tree.children.map(({ type }) => type)).to.eql(["json-missing"]);

      /** @type unknown[] */
      const visited = [];
      await jrefVisit(session, tree, (target) => {
        visited.push(target);
      });
      expect(visited).to.eql([]);
      expect(await jrefFind(session, tree, null)).to.equal(undefined);
      expect(await jrefFindAll(session, tree, null)).to.eql([]);
      expect(await jrefSelect(session, ":root", tree)).to.equal(undefined);
      expect(await jrefSelectAll(session, "*", tree)).to.eql([]);
      await expect(browse(session, "https://a.test/mine", { referencedFrom: tree })).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/mine#"));
    });

    test("a root that couldn't be parsed can't be stepped into, and has no value", async () => {
      const { session } = site({});
      /** @type (text: string) => JrefDocumentNode */
      const parse = (text) => unified()
        .use(jrefParse, { url: "https://a.test/mine", accept: "failure" })
        .parse(text);

      const empty = parse(``);
      await expect(jrefStep(session, "a", empty)).rejects.toThrow(coded("ERR_POINTER_NOT_INDEXABLE", "https://a.test/mine#"));
      await expect(jrefStep(session, "a", empty)).rejects.toThrow("Can't index into a missing value at https://a.test/mine#");
      await expect(jrefValue(session, empty)).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/mine#"));
      await expect(jrefJsonType(session, empty)).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/mine#"));

      const invalid = parse(`@`);
      await expect(jrefStep(session, "a", invalid)).rejects.toThrow(coded("ERR_POINTER_NOT_INDEXABLE", "https://a.test/mine#"));
      await expect(jrefStep(session, "a", invalid)).rejects.toThrow("Can't index into an invalid value at https://a.test/mine#");
      await expect(jrefValue(session, invalid)).rejects.toThrow(coded("ERR_INVALID_VALUE", "https://a.test/mine#"));
      await expect(jrefValue(session, invalid)).rejects.toThrow("Can't get the value of an invalid value: '@' at https://a.test/mine#");
      await expect(jrefJsonType(session, invalid)).rejects.toThrow(coded("ERR_INVALID_VALUE", "https://a.test/mine#"));
      await expect(jrefJsonType(session, invalid)).rejects.toThrow("Can't get the type of an invalid value: '@' at https://a.test/mine#");
    });

    test("a value that's missing from a parse that failed isn't there to step to or to get", async () => {
      const { session } = site({});
      const tree = unified()
        .use(jrefParse, { url: "https://a.test/mine", accept: "failure" })
        .parse(`{ "a": }`);
      await expect(jrefStep(session, "a", tree)).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/mine#/a"));
      await expect(jrefStep(session, "a", tree)).rejects.toThrow("There's no value at https://a.test/mine#/a");
      await expect(browse(session, "https://a.test/mine#/a", { referencedFrom: tree })).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/mine#/a"));
    });

    test("a value that's missing from a parse that failed isn't a member, to any of the object functions", async () => {
      const { session } = site({});
      const tree = unified()
        .use(jrefParse, { url: "https://a.test/mine", accept: "failure" })
        .parse(`{ "a": , "b": 1 }`);
      expect(await jrefObjectHas(session, "a", tree)).to.equal(false);
      expect(await jrefObjectHas(session, "b", tree)).to.equal(true);
      expect(await Array.fromAsync(jrefObjectKeys(session, tree))).to.eql(["b"]);
      expect((await Array.fromAsync(jrefObjectEntries(session, tree))).map(([key]) => key)).to.eql(["b"]);
      expect(await Array.fromAsync(jrefObjectValues(session, tree))).to.have.length(1);
    });
  });

  describe("embedded documents", () => {
    test("a reference in a node of an embedded document finds what its container has", async () => {
      const { session, requests } = site({
        "/bundle": { main: { x: { $ref: "/x" } }, embedded: { "https://a.test/x": { y: { $ref: "/y" } }, "https://a.test/y": "the bundle's" } },
        "/y": "the real one"
      });
      const bundle = await browse(session, "https://a.test/bundle");
      const x = await jrefStep(session, "x", bundle);
      expect(x.node.location).to.equal("https://a.test/x#");
      expect(x.document, "its document is the container").to.equal(bundle.document);
      expect(toJson((await jrefStep(session, "y", x)).node)).to.equal(`"the bundle's"`);
      expect(requests).to.eql(["/bundle"]);
    });

    test("when two documents contain a document with the same URL, each one's nodes find their own", async () => {
      const { session, requests } = site({
        "/one": { main: { $ref: "/x" }, embedded: { "https://a.test/x": { y: { $ref: "/y" } }, "https://a.test/y": "one's" } },
        "/two": { main: { $ref: "/x" }, embedded: { "https://a.test/x": { y: { $ref: "/y" } }, "https://a.test/y": "two's" } }
      });
      const one = await browse(session, "https://a.test/one");
      const two = await browse(session, "https://a.test/two");
      expect(toJson((await jrefStep(session, "y", two)).node)).to.equal(`"two's"`);
      expect(toJson((await jrefStep(session, "y", one)).node)).to.equal(`"one's"`);
      expect(requests).to.eql(["/one", "/two"]);
    });

    test("what an embedded document's node refers to that isn't contained is caused by its container", async () => {
      const { session } = site({
        "/bundle": { main: { $ref: "/x" }, embedded: { "https://a.test/x": { other: { $ref: "/other" } } } },
        "/other": 1
      });
      const trace = new Trace(session);
      await jrefStep(session, "other", await browse(session, "https://a.test/bundle"));
      expect(trace.tree().map(({ record, depth }) => `${depth} ${new URL(record.url).pathname}`)).to.eql(["0 /bundle", "1 /other"]);
    });
  });

  describe("iterating", () => {
    test("jrefArrayIter follows the items that are references", async () => {
      const { session } = site({ "/a": [1, { $ref: "/b" }, { $ref: "#/0" }], "/b": 2 });
      const items = [];
      for await (const item of jrefArrayIter(session, await browse(session, "https://a.test/a"))) {
        items.push(toJson(item.node));
      }
      expect(items).to.eql(["1", "2", "1"]);
    });

    test("jrefObjectValues and jrefObjectEntries follow the values that are references", async () => {
      const { session } = site({ "/a": { a: 1, b: { $ref: "/b" } }, "/b": 2 });
      const subject = await browse(session, "https://a.test/a");
      const values = [];
      for await (const value of jrefObjectValues(session, subject)) {
        values.push(toJson(value.node));
      }
      expect(values).to.eql(["1", "2"]);

      const entries = [];
      for await (const [key, value] of jrefObjectEntries(session, subject)) {
        entries.push([key, toJson(value.node)]);
      }
      expect(entries).to.eql([["a", "1"], ["b", "2"]]);
    });

    test("a member is followed when the iterator reaches it, so stopping early retrieves less", async () => {
      const { session, requests } = site({ "/a": [{ $ref: "/b" }, { $ref: "/c" }], "/b": 1, "/c": 2 });
      for await (const item of jrefArrayIter(session, await browse(session, "https://a.test/a"))) {
        expect(toJson(item.node)).to.equal(`1`);
        break;
      }
      expect(requests).to.eql(["/a", "/b"]);
    });

    test("with reference: \"manual\", members are as they're written, in the same document", async () => {
      const { session, requests } = site({ "/a": { a: 1, b: { $ref: "/b" } }, "/b": [{ $ref: "/a" }] });
      const subject = await browse(session, "https://a.test/a");
      const entries = [];
      for await (const [key, value] of jrefObjectEntries(session, subject, { reference: "manual" })) {
        expect(value.document).to.equal(subject.document);
        entries.push([key, value.node.type]);
      }
      expect(entries).to.eql([["a", "json"], ["b", "jref-reference"]]);

      const values = [];
      for await (const value of jrefObjectValues(session, subject, { reference: "manual" })) {
        values.push(value.node.type);
      }
      expect(values).to.eql(["json", "jref-reference"]);
      expect(requests).to.eql(["/a"]);

      const items = [];
      for await (const item of jrefArrayIter(session, await browse(session, "https://a.test/b"), { reference: "manual" })) {
        items.push(item.node.type);
      }
      expect(items).to.eql(["jref-reference"]);
      expect(requests).to.eql(["/a", "/b"]);
    });

    test("an iterator of the wrong kind of node has nothing", async () => {
      const { session } = site({ "/a": { a: [1] } });
      const subject = await browse(session, "https://a.test/a");
      expect(await jrefArrayIter(session, subject).next()).to.eql({ value: undefined, done: true });
      const a = await jrefStep(session, "a", subject);
      expect(await jrefObjectValues(session, a).next()).to.eql({ value: undefined, done: true });
      expect(await jrefObjectEntries(session, a).next()).to.eql({ value: undefined, done: true });
    });

    test("once it's done, it stays done, and return() ends it", async () => {
      const { session, requests } = site({ "/a": [1, { $ref: "/b" }], "/b": 2 });
      const subject = await browse(session, "https://a.test/a");
      const items = jrefArrayIter(session, subject);
      const first = await items.next();
      expect(first.done === true ? undefined : toJson(first.value.node)).to.equal(`1`);
      expect(await items.return?.()).to.eql({ value: undefined, done: true });
      expect(await items.next()).to.eql({ value: undefined, done: true });
      expect(requests, "what it didn't reach isn't retrieved").to.eql(["/a"]);

      const all = jrefArrayIter(session, subject);
      await all.next();
      await all.next();
      expect(await all.next()).to.eql({ value: undefined, done: true });
      expect(await all.next()).to.eql({ value: undefined, done: true });
    });

    test("calls to next() that overlap get the members in order", async () => {
      const { session } = site({ "/a": [{ $ref: "/b" }, 1, { $ref: "/c" }], "/b": "b", "/c": "c" });
      const items = jrefArrayIter(session, await browse(session, "https://a.test/a"));
      const results = await Promise.all([items.next(), items.next(), items.next(), items.next()]);
      expect(results.map(({ value, done }) => done ? "done" : toJson(value.node))).to.eql([`"b"`, `1`, `"c"`, "done"]);
    });

    test("a reference that can't be followed rejects, and the iterator is done", async () => {
      const { session } = site({ "/a": [{ $ref: "/missing" }, 1] });
      const items = jrefArrayIter(session, await browse(session, "https://a.test/a"));
      await expect(items.next()).rejects.toThrow(coded("ERR_HTTP_STATUS", "https://a.test/missing"));
      expect(await items.next()).to.eql({ value: undefined, done: true });
    });

    test("it's an async iterator, with what an engine gives one", async () => {
      const { session } = site({ "/a": [1, 2] });
      const items = jrefArrayIter(session, await browse(session, "https://a.test/a"));
      expect(items[Symbol.asyncIterator]()).to.equal(items);
      await items[Symbol.asyncDispose]();
      expect(await items.next()).to.eql({ value: undefined, done: true });
    });

    test("jrefObjectKeys and jrefObjectHas read property names, without following the members", async () => {
      const { session, requests } = site({ "/a": { a: 1, b: { $ref: "/b" } } });
      const subject = await browse(session, "https://a.test/a");
      expect(await Array.fromAsync(jrefObjectKeys(session, subject))).to.eql(["a", "b"]);
      expect(await jrefObjectHas(session, "b", subject)).to.equal(true);
      expect(await jrefObjectHas(session, "c", subject)).to.equal(false);
      expect(requests).to.eql(["/a"]);
    });
  });

  describe("starting at a reference", () => {
    const pages = {
      "/a": { b: { $ref: "/b" }, c: { $ref: "/c" }, d: { $ref: "/d" } },
      "/b": { name: "b", items: [1, 2] },
      "/c": [1, 2],
      "/d": "d"
    };

    /** @param {string} key */
    const referenceAt = async (key) => {
      const { session, requests } = site(pages);
      const reference = await browse(session, `https://a.test/a#/${key}`, { reference: "manual" });
      return { session, reference, requests };
    };

    test("jrefStep steps into what the reference leads to", async () => {
      const { session, reference } = await referenceAt("b");
      const name = await jrefStep(session, "name", reference);
      expect(toJson(name.node)).to.equal(`"b"`);
      expect(name.node.location).to.equal("https://a.test/b#/name");
    });

    test("the iterators iterate what the reference leads to, and follow it when they're first read", async () => {
      const { session, reference, requests } = await referenceAt("c");
      const items = jrefArrayIter(session, reference);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(requests, "it isn't followed until it's read").to.eql(["/a"]);
      expect((await Array.fromAsync(items)).map(({ node }) => toJson(node))).to.eql([`1`, `2`]);
      expect(requests).to.eql(["/a", "/c"]);

      const b = await referenceAt("b");
      expect((await Array.fromAsync(jrefObjectValues(b.session, b.reference))).map(({ node }) => toJson(node))).to.eql([`"b"`, `[1,2]`]);
      expect((await Array.fromAsync(jrefObjectEntries(b.session, b.reference))).map(([key]) => key)).to.eql(["name", "items"]);
    });

    test("jrefObjectKeys and jrefObjectHas read the object the reference leads to", async () => {
      const { session, reference } = await referenceAt("b");
      expect(await Array.fromAsync(jrefObjectKeys(session, reference))).to.eql(["name", "items"]);
      expect(await jrefObjectHas(session, "name", reference)).to.equal(true);
      expect(await jrefObjectHas(session, "$ref", reference)).to.equal(false);
    });

    test("jrefValue is the value the reference leads to", async () => {
      const { session, reference } = await referenceAt("d");
      expect(await jrefValue(session, reference)).to.equal("d");
    });

    test("jrefJsonType is the type of the value the reference leads to", async () => {
      const { session, reference } = await referenceAt("c");
      expect(await jrefJsonType(session, reference)).to.equal("array");
    });

    test("with reference: \"manual\", the reference is a scalar that isn't JSON", async () => {
      const { session, reference, requests } = await referenceAt("b");
      const manual = /** @type const */ ({ reference: "manual" });
      await expect(jrefStep(session, "$ref", reference, manual)).rejects.toThrow(coded("ERR_POINTER_NOT_INDEXABLE", "https://a.test/a#/b/$ref"));
      expect(await Array.fromAsync(jrefObjectKeys(session, reference, manual))).to.eql([]);
      expect(await jrefObjectHas(session, "$ref", reference, manual)).to.equal(false);
      expect(await Array.fromAsync(jrefObjectEntries(session, reference, manual))).to.eql([]);
      await expect(jrefValue(session, reference, manual)).rejects.toThrow(coded("ERR_NOT_JSON", "https://a.test/a#/b"));
      await expect(jrefValue(session, reference, manual)).rejects.toThrow("Can't get the value of a reference at https://a.test/a#/b. Follow it with jrefFollow, or get its URL with jrefHref.");
      await expect(jrefJsonType(session, reference, manual)).rejects.toThrow(coded("ERR_NOT_JSON", "https://a.test/a#/b"));
      expect(toJson(reference.node), "it's written as its object").to.equal(`{"$ref":"/b"}`);
      expect(requests).to.eql(["/a"]);
    });

    test("with reference: \"manual\", a reference with a jsonType of undefined still isn't JSON", async () => {
      const { session, reference } = await referenceAt("b");
      Object.assign(reference.node, { jsonType: undefined });
      const manual = /** @type const */ ({ reference: "manual" });
      await expect(jrefJsonType(session, reference, manual)).rejects.toThrow(coded("ERR_NOT_JSON", "https://a.test/a#/b"));
    });

    test("a reference that can't be followed rejects", async () => {
      const { session } = site({ "/a": { b: { $ref: "/missing" } } });
      const reference = await browse(session, "https://a.test/a#/b", { reference: "manual" });
      await expect(jrefValue(session, reference)).rejects.toThrow(coded("ERR_HTTP_STATUS", "https://a.test/missing"));
      const keys = jrefObjectKeys(session, reference);
      await expect(keys.next()).rejects.toThrow(coded("ERR_HTTP_STATUS", "https://a.test/missing"));
      expect(await keys.next()).to.eql({ value: undefined, done: true });
    });
  });

  describe("jrefFollow", () => {
    test("is what a reference leads to, followed until it isn't a reference", async () => {
      const { session, requests } = site({ "/a": { b: { $ref: "/b" } }, "/b": { $ref: "/c" }, "/c": 42 });
      const reference = await browse(session, "https://a.test/a#/b", { reference: "manual" });
      const followed = await jrefFollow(session, reference);
      expect(toJson(followed.node)).to.equal(`42`);
      expect(followed.document).to.equal((await browse(session, "https://a.test/c")).document);
      expect(requests).to.eql(["/a", "/b", "/c"]);
    });

    test("is the target itself if it isn't a reference", async () => {
      const { session } = site({ "/a": { b: 1 } });
      const subject = await browse(session, "https://a.test/a");
      expect(await jrefFollow(session, subject)).to.equal(subject);
    });

    test("a reference that can't be followed rejects", async () => {
      const { session } = site({ "/a": { b: { $ref: "/missing" } } });
      const reference = await browse(session, "https://a.test/a#/b", { reference: "manual" });
      await expect(jrefFollow(session, reference)).rejects.toThrow(coded("ERR_HTTP_STATUS", "https://a.test/missing"));
    });

    test("a document with nothing in it has nothing to follow", async () => {
      const { session } = site({});
      const empty = unified()
        .use(jrefParse, { url: "https://a.test/mine", accept: "failure" })
        .parse(``);
      await expect(jrefFollow(session, empty)).rejects.toThrow(coded("ERR_POINTER_NOT_FOUND", "https://a.test/mine#"));
    });
  });

  describe("jrefIsReference, jrefHref, and jrefLocation", () => {
    test("jrefIsReference is whether the target is a reference, as it's written", async () => {
      const { session, requests } = site({ "/a": { b: { $ref: "/b" }, d: 1 }, "/b": 2 });
      expect(jrefIsReference(await browse(session, "https://a.test/a#/b", { reference: "manual" }))).to.equal(true);
      expect(jrefIsReference(await browse(session, "https://a.test/a#/d"))).to.equal(false);
      expect(requests).to.eql(["/a"]);
      expect(jrefIsReference(await browse(session, "https://a.test/a#/b")), "a followed target never is").to.equal(false);
    });

    test("jrefHref is the resolved URL of a reference, without following it", async () => {
      const { session, requests } = site({ "/a": { b: { $ref: "/b#/c" } } });
      const reference = await browse(session, "https://a.test/a#/b", { reference: "manual" });
      if (!jrefIsReference(reference)) {
        throw Error("Expected a reference");
      }
      expect(jrefHref(reference)).to.equal("https://a.test/b#/c");
      expect(requests).to.eql(["/a"]);
    });

    test("jrefHref throws for a target that isn't a reference", async () => {
      const { session } = site({ "/a": { d: 1 } });
      const d = await browse(session, "https://a.test/a#/d");
      expect(() => jrefHref(/** @type any */ (d))).to.throw(TypeError, "Only a reference has an href, not the value at https://a.test/a#/d");
    });

    test("jrefLocation is where the value is, and where a reference is, not where it leads", async () => {
      const { session } = site({ "/a": { b: { $ref: "/b" }, d: 1 }, "/b": 2 });
      expect(jrefLocation(await browse(session, "https://a.test/a#/d"))).to.equal("https://a.test/a#/d");
      const reference = await browse(session, "https://a.test/a#/b", { reference: "manual" });
      expect(jrefLocation(reference)).to.equal("https://a.test/a#/b");
      expect(jrefLocation(await browse(session, "https://a.test/a#/b"))).to.equal("https://a.test/b#");
    });

    test("jrefLocation takes a document for its root", () => {
      const tree = unified()
        .use(jrefParse, { url: "https://a.test/mine" })
        .parse(`{ "$ref": "other" }`);
      expect(jrefLocation(tree)).to.equal("https://a.test/mine#");
    });
  });

  describe("jrefJsonType", () => {
    test("is the kind of JSON value", async () => {
      const { session } = site({ "/a": [{}, [], "a", 1, true, null] });
      const types = [];
      for await (const item of jrefArrayIter(session, await browse(session, "https://a.test/a"))) {
        types.push(await jrefJsonType(session, item));
      }
      expect(types).to.eql(["object", "array", "string", "number", "boolean", "null"]);
    });

    test("doesn't follow the members", async () => {
      const { session, requests } = site({ "/a": { b: { $ref: "/b" } }, "/b": 1 });
      expect(await jrefJsonType(session, await browse(session, "https://a.test/a"))).to.equal("object");
      expect(requests).to.eql(["/a"]);
    });
  });

  describe("jrefValue", () => {
    test("is the value of a string, number, boolean, or null", async () => {
      const { session } = site({ "/a": ["a", 1, true, null] });
      const values = [];
      for await (const item of jrefArrayIter(session, await browse(session, "https://a.test/a"))) {
        values.push(await jrefValue(session, item));
      }
      expect(values).to.eql(["a", 1, true, null]);
    });

    test("throws for an object or an array, which could have references", async () => {
      const { session } = site({ "/a": { b: [] } });
      const subject = await browse(session, "https://a.test/a");
      await expect(jrefValue(session, subject)).rejects.toThrow("Can't get the value of an object at https://a.test/a#. Step into it instead.");
      await expect(jrefValue(session, subject)).rejects.toThrow(coded("ERR_STRUCTURED_VALUE", "https://a.test/a#"));
      const b = await jrefStep(session, "b", subject);
      await expect(jrefValue(session, b)).rejects.toThrow(coded("ERR_STRUCTURED_VALUE", "https://a.test/a#/b"));
    });
  });

  describe("walking the tree as it's written", () => {
    test("jrefVisit with reference: \"manual\" visits references without following them", async () => {
      const { session, requests } = site({ "/a": { a: 1, b: { $ref: "/b" } }, "/b": 2 });
      const subject = await browse(session, "https://a.test/a");
      /** @type string[] */
      const visited = [];
      await jrefVisit(session, subject, (target, key) => {
        expect(target.document).to.equal(subject.document);
        visited.push(`${key} ${target.node.type}`);
      }, { reference: "manual" });
      expect(visited.slice(0, 3)).to.eql(["undefined json", "a json", "b jref-reference"]);
      expect(requests).to.eql(["/a"]);
    });

    test("a walk that starts at a reference doesn't follow it", async () => {
      const { session, requests } = site({ "/a": { $ref: "/b" }, "/b": 2 });
      const start = await browse(session, "https://a.test/a", { reference: "manual" });
      /** @type unknown[] */
      const visited = [];
      await jrefVisit(session, start, (target, key) => {
        if (key === undefined) {
          visited.push(target.node);
        }
      }, { reference: "manual" });
      expect(visited).to.eql([start.node]);
      expect(requests).to.eql(["/a"]);
    });

    test("jrefFind and jrefFindAll find references by type", async () => {
      const { session, requests } = site({ "/a": { a: { $ref: "/b" }, b: [{ $ref: "/c" }] } });
      const subject = await browse(session, "https://a.test/a");
      const first = await jrefFind(session, subject, "jref-reference", { reference: "manual" });
      expect(first?.node).to.include({ href: "https://a.test/b" });
      const all = await jrefFindAll(session, subject, "jref-reference", { reference: "manual" });
      expect(all.map(({ node }) => node.href)).to.eql(["https://a.test/b", "https://a.test/c"]);
      expect(all.every(({ document }) => document === subject.document)).to.equal(true);
      expect(requests).to.eql(["/a"]);
    });

    test("jrefSelect and jrefSelectAll select references", async () => {
      const { session, requests } = site({ "/a": { a: { $ref: "/b" }, b: [{ $ref: "/c" }] } });
      const subject = await browse(session, "https://a.test/a");
      const a = await jrefSelect(session, "> [key=a]", subject, { reference: "manual" });
      expect(a?.node).to.include({ type: "jref-reference", href: "https://a.test/b" });
      const all = await jrefSelectAll(session, "[type=jref-reference]", subject, { reference: "manual" });
      expect(all.map(({ node }) => node.location)).to.eql(["https://a.test/a#/a", "https://a.test/a#/b/0"]);
      expect(requests).to.eql(["/a"]);
    });

    test("without it, a reference is never reached, so looking only for one is a TypeError before anything is retrieved", async () => {
      const { session, requests } = site({ "/a": { a: { $ref: "/b" } }, "/b": 2 });
      const subject = await browse(session, "https://a.test/a");
      const start = await browse(session, "https://a.test/a#/a", { reference: "manual" });
      const message = `A walk that follows references never reaches one, so a test that only passes a reference can't match anything. To find references, pass reference: "manual".`;

      await expect(jrefFindAll(session, subject, "jref-reference")).rejects.toThrow(TypeError);
      await expect(jrefFindAll(session, subject, "jref-reference")).rejects.toThrow(message);
      await expect(jrefFind(session, start, { type: "jref-reference" })).rejects.toThrow(TypeError);
      await expect(jrefVisit(session, subject, ["jref-reference", { type: "jref-reference", href: "https://a.test/b" }], () => {})).rejects.toThrow(TypeError);
      await expect(jrefSelectAll(session, "[type=jref-reference]", subject)).rejects.toThrow(`A walk that follows references never reaches one, so '[type=jref-reference]' can't match anything. To find references, pass reference: "manual".`);
      await expect(jrefSelect(session, ":scope[type=jref-reference] > [key=$ref]", start)).rejects.toThrow(TypeError);
      await expect(jrefSelect(session, "jref-reference, > [key=a] jref-reference", subject)).rejects.toThrow(TypeError);
      expect(requests).to.eql(["/a"]);
    });

    test("a test or a selector that can also match something else isn't an error", async () => {
      const { session } = site({ "/a": { a: { $ref: "/b" } }, "/b": 2 });
      const subject = await browse(session, "https://a.test/a");

      expect(await jrefFindAll(session, subject, ["jref-reference", "json"])).to.have.length(2);
      expect(await jrefFindAll(session, subject, (target) => /** @type {{ type: string }} */ (target.node).type === "jref-reference")).to.eql([]);
      expect(await jrefSelectAll(session, "[type=jref-reference], > [key=a]", subject)).to.have.length(1);
    });
  });
});

/** @type (value: Json, url: string) => JrefNode */
const jrefNode = (value, url) => /** @type JrefNode */ (fromJref(JSON.stringify(value), url).document.children[0]);

/**
 * A made-up format with embedded documents: JSON with a `main` JRef value
 * and the JRef values it contains by URL
 *
 * @type MediaTypePlugin<DocumentNode<JrefNode>>
 */
const bundleMediaType = {
  mediaType: "application/x-bundle",
  extensions: [],
  parse: async (response) => {
    const { main, embedded } = /** @type {{ main: Json, embedded: Record<string, Json> }} */ (JSON.parse(await response.text()));
    /** @type (value: Json, url: string) => DocumentNode<JrefNode> */
    const document = (value, url) => ({ type: "bundle-document", children: [jrefNode(value, url)], url, anchors: {} });
    return {
      ...document(main, response.url),
      embedded: Object.fromEntries(Object.entries(embedded).map(([url, value]) => [url, document(value, url)]))
    };
  }
};

/**
 * A session on a pretend site at `https://a.test`, which answers each path
 * with a JRef document, or a bundle for a path that has "bundle", "one", or
 * "two" in it, and keeps the paths that were requested
 *
 * @type (pages: Record<string, Json>, config?: Omit<HyperjumpConfig, "mediaTypes">) => { session: Hyperjump<{ mediaTypes: (typeof defaultMediaTypes[number] | typeof bundleMediaType)[] }>, requests: string[] }
 */
const site = (pages, config = {}) => {
  /** @type string[] */
  const requests = [];
  const stack = fetcher((request) => {
    const path = new URL(request.url).pathname;
    requests.push(path);
    if (!(path in pages)) {
      return new Response(null, { status: 404 });
    }
    const isBundle = /bundle|one|two/.test(path);
    return new Response(JSON.stringify(pages[path]), { headers: { "content-type": isBundle ? "application/x-bundle" : "application/reference+json" } });
  });
  return {
    session: new Hyperjump({ stack, allowRetrieval: ["https://a.test/"], ...config, mediaTypes: [...defaultMediaTypes, bundleMediaType] }),
    requests
  };
};
