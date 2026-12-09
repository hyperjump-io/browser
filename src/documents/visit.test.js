import { describe, test, expect } from "vitest";
import { visit } from "unist-util-visit";
import { CONTINUE, EXIT, SKIP, jrefFindAll, jrefVisit } from "./visit.js";
import { browse } from "./documents.js";
import { jrefMediaType } from "../media-types/jref-media-type.js";
import { toJson } from "../json/jsonast-util.js";
import { coded } from "../test-helpers/errors.js";
import { jrefSite as site } from "../test-helpers/jref-site.js";

/**
 * @import { FollowedNode, Target } from "./documents.d.ts"
 * @import { JrefMediaTypeDocument } from "../media-types/jref-media-type.d.ts"
 * @import { Json } from "../json/jsonast.d.ts"
 */

describe("jrefVisit", () => {
  test("visits values in document order, following references", async () => {
    const { session, requests } = site({
      "/subject": { a: 1, b: [{ $ref: "/external" }, { $ref: "#/a" }] },
      "/external": { c: true }
    });
    const subject = await browse(session, "https://a.test/subject");

    /** @type [string | undefined, string, string | undefined, number][] */
    const visited = [];
    await jrefVisit(session, subject, ({ node }, key, parent, depth) => {
      visited.push([key, node.location, parent?.node.location, depth]);
    });

    expect(visited).to.eql([
      [undefined, "https://a.test/subject#", undefined, 0],
      ["a", "https://a.test/subject#/a", "https://a.test/subject#", 1],
      ["b", "https://a.test/subject#/b", "https://a.test/subject#", 1],
      ["0", "https://a.test/external#", "https://a.test/subject#/b", 2],
      ["c", "https://a.test/external#/c", "https://a.test/external#", 3],
      ["1", "https://a.test/subject#/a", "https://a.test/subject#/b", 2]
    ]);
    expect(requests).to.eql(["/subject", "/external"]);
  });

  test("doesn't follow the references of a node it skips", async () => {
    const { session, requests } = site({ "/subject": { skipped: { a: { $ref: "/never" } }, b: 2 } });
    const subject = await browse(session, "https://a.test/subject");

    /** @type string[] */
    const visited = [];
    await jrefVisit(session, subject, ({ node }, key) => {
      visited.push(toJson(node));
      return key === "skipped" ? SKIP : CONTINUE;
    });

    expect(visited.slice(1)).to.eql([`{"a":{"$ref":"/never"}}`, `2`]);
    expect(requests).to.eql(["/subject"]);
  });

  test("stops at EXIT", async () => {
    const { session } = site({ "/subject": [1, 2, 3] });
    const subject = await browse(session, "https://a.test/subject");

    /** @type string[] */
    const visited = [];
    await jrefVisit(session, subject, async ({ node }) => {
      visited.push(toJson(node));
      return toJson(node) === "2" ? EXIT : CONTINUE;
    });

    expect(visited).to.eql([`[1,2,3]`, `1`, `2`]);
  });

  test("a visitor limits the depth with SKIP", async () => {
    const { session, requests } = site({
      "/pages/1": { next: { $ref: "2" } },
      "/pages/2": { next: { $ref: "3" } },
      "/pages/3": { next: { $ref: "4" } }
    });
    const subject = await browse(session, "https://a.test/pages/1");

    await jrefVisit(session, subject, (_node, _key, _parent, depth) => depth === 1 ? SKIP : CONTINUE);

    expect(requests).to.eql(["/pages/1", "/pages/2"]);
  });

  test("visits a reference back to an ancestor without descending into it", async () => {
    const { session } = site({ "/subject": { type: "tree", children: { items: { $ref: "#" } } } });
    const subject = await browse(session, "https://a.test/subject");

    /** @type string[] */
    const visited = [];
    await jrefVisit(session, subject, ({ node }) => {
      visited.push(node.location);
    });

    expect(visited).to.eql([
      "https://a.test/subject#",
      "https://a.test/subject#/type",
      "https://a.test/subject#/children",
      "https://a.test/subject#"
    ]);
  });

  test("a node with the same location as one that's being visited, but another node, is descended into", async () => {
    const { session } = site({ "/doc": { b: 1 }, "/other": { $ref: "/doc" } });
    // A tree that says it's the document at /doc, which isn't the one the
    // session retrieves from there for another document's reference
    const mine = await parsed(`{ "a": { "$ref": "/other" } }`, "https://a.test/doc");

    /** @type string[] */
    const visited = [];
    await jrefVisit(session, mine, (target, key) => {
      visited.push(`${key} ${toJson(target.node)}`);
    });

    expect(visited).to.eql([`undefined {"a":{"$ref":"/other"}}`, `a {"b":1}`, `b 1`]);
  });

  test("visits a value reached through two references each time", async () => {
    const { session } = site({ "/subject": { a: { $ref: "#/shared" }, b: { $ref: "#/shared" }, shared: { x: 1 } } });
    const subject = await browse(session, "https://a.test/subject");

    /** @type string[] */
    const visited = [];
    await jrefVisit(session, subject, ({ node }) => {
      visited.push(node.location);
    });

    expect(visited.filter((location) => location === "https://a.test/subject#/shared/x")).to.have.length(3);
  });

  describe("maxDepth", () => {
    /** @type Record<string, Json> */
    const pages = {};
    for (let page = 1; page <= 2000; page++) {
      pages[`/pages/${page}`] = { next: { $ref: `${page + 1}` } };
    }

    test("going under a node at maxDepth is an error with a code and the node's location", async () => {
      const { session } = site({ "/subject": { a: { b: { c: 1 } } } });
      const subject = await browse(session, "https://a.test/subject");

      const visit = jrefVisit(session, subject, () => {}, { maxDepth: 2 });

      await expect(visit).rejects.toThrow(coded("ERR_MAX_DEPTH", "https://a.test/subject#/a/b"));
      await expect(visit).rejects.toMatchObject({ cause: { maxDepth: 2 } });
    });

    test("a reference under a node at maxDepth isn't followed", async () => {
      const { session, requests } = site(pages);
      const subject = await browse(session, "https://a.test/pages/1");

      // A page's `next` is the next page, so each page is a level deeper
      await expect(jrefVisit(session, subject, () => {}, { maxDepth: 1 })).rejects.toThrow(coded("ERR_MAX_DEPTH", "https://a.test/pages/2#"));
      expect(requests).to.eql(["/pages/1", "/pages/2"]);
    });

    test("it isn't an error when nothing would be walked under a node at maxDepth", async () => {
      const { session } = site({ "/subject": { empty: [], scalar: 1, cycle: { $ref: "#" }, skipped: { a: 1 } } });
      const subject = await browse(session, "https://a.test/subject");

      let count = 0;
      await jrefVisit(session, subject, (_node, key) => {
        count++;
        return key === "skipped" ? SKIP : CONTINUE;
      }, { maxDepth: 1 });

      expect(count).to.equal(5);
    });

    test("it's after a test", async () => {
      const { session } = site({ "/subject": { a: { b: 1 } } });
      const subject = await browse(session, "https://a.test/subject");

      await expect(jrefVisit(session, subject, "json", () => {}, { maxDepth: 1 })).rejects.toThrow(coded("ERR_MAX_DEPTH"));
    });

    test("the default is 1000, and Infinity doesn't limit it", async () => {
      const { session } = site(pages);
      const subject = await browse(session, "https://a.test/pages/1");

      await expect(jrefVisit(session, subject, () => {})).rejects.toThrow(coded("ERR_MAX_DEPTH", "https://a.test/pages/1001#"));

      let count = 0;
      const infinite = jrefVisit(session, subject, () => {
        count++;
      }, { maxDepth: Infinity });
      // The last page's `next` is a page that doesn't exist
      await expect(infinite).rejects.toThrow(coded("ERR_HTTP_STATUS", "https://a.test/pages/2001"));
      expect(count).to.equal(2000);
    });

    test.each([[-1], [1.5], [Number.NaN]])("%s is a RangeError", async (maxDepth) => {
      const { session } = site({ "/subject": 1 });
      const subject = await browse(session, "https://a.test/subject");

      await expect(jrefVisit(session, subject, () => {}, { maxDepth })).rejects.toThrow(RangeError);
    });
  });

  describe("maxRevisits", () => {
    /**
     * A document whose levels each refer to the next one twice, so the
     * value at the last level is visited 2^levels times
     *
     * @type (levels: number, last?: Json) => Record<string, Json>
     */
    const doubling = (levels, last = { last: true }) => {
      /** @type Record<string, Json> */
      const document = {};
      for (let level = 0; level < levels; level++) {
        document[`l${level}`] = [{ $ref: `#/l${level + 1}` }, { $ref: `#/l${level + 1}` }];
      }
      document[`l${levels}`] = last;
      return document;
    };

    test("visiting values again too many times is an error with a code and the value's location", async () => {
      const { session } = site({ "/subject": doubling(30) });
      const subject = await browse(session, "https://a.test/subject");

      // The default stops it well before the 2^30 times it would visit the
      // last level, which a depth-first walk visits again first
      const visiting = jrefVisit(session, subject, () => {});

      await expect(visiting).rejects.toThrow(coded("ERR_MAX_REVISITS", "https://a.test/subject#/l30"));
      await expect(visiting).rejects.toMatchObject({ cause: { maxRevisits: 250_000 } });
    });

    test("a value used in more places than maxRevisits isn't an error, because each reference to it is reached first", async () => {
      const { session } = site({
        "/subject": { uses: Array.from({ length: 50 }, () => ({ $ref: "#/shared" })), shared: { value: 1 } }
      });
      const subject = await browse(session, "https://a.test/subject");

      let visits = 0;
      await jrefVisit(session, subject, () => {
        visits++;
      }, { maxRevisits: 10 });

      // The root, the array, the shared value and its member 51 times each
      expect(visits).to.equal(2 + 2 * 51);
    });

    test("nested sharing isn't an error until it's visited values again 100 times for each value it's reached", async () => {
      // `inner` is visited 111 times, after reaching fewer than 50 values
      const { session } = site({
        "/subject": {
          uses: Array.from({ length: 10 }, () => ({ $ref: "#/outer" })),
          outer: Array.from({ length: 10 }, () => ({ $ref: "#/inner" })),
          inner: { value: 1 }
        }
      });
      const subject = await browse(session, "https://a.test/subject");

      let inner = 0;
      await jrefVisit(session, subject, (_target, key) => {
        if (key === "value") {
          inner++;
        }
      }, { maxRevisits: 10 });

      expect(inner).to.equal(10 * 10 + 10 + 1);
    });

    test("a big value that's visited again is counted for each of its values, so the work grows with the document, not its square", async () => {
      // `l10` has 100 values and is visited 2^10 times. That's few times for
      // one value, but its values make 100,000 visits.
      const { session } = site({ "/subject": doubling(10, Array.from({ length: 100 }, () => null)) });
      const subject = await browse(session, "https://a.test/subject");

      let visits = 0;
      const visiting = jrefVisit(session, subject, () => {
        visits++;
      }, { maxRevisits: 10 });

      await expect(visiting).rejects.toMatchObject({ cause: { code: "ERR_MAX_REVISITS" } });
      // The values are the root, 10 levels of 2 references each, and l10's 101
      expect(visits).to.be.lessThan(101 * (1 + 10 * 3 + 101));
    });

    test("it can be smaller", async () => {
      const { session } = site({ "/subject": doubling(14) });
      const subject = await browse(session, "https://a.test/subject");

      await expect(jrefVisit(session, subject, () => {}, { maxRevisits: 10 })).rejects.toThrow(coded("ERR_MAX_REVISITS", "https://a.test/subject#/l14/last"));
    });

    test("Infinity doesn't limit it", async () => {
      const { session } = site({ "/subject": doubling(10) });
      const subject = await browse(session, "https://a.test/subject");

      let visits = 0;
      await jrefVisit(session, subject, () => {
        visits++;
      }, { maxRevisits: Infinity });

      expect(visits).to.be.greaterThan(2 ** 11);
    });

    test("a find goes under a value once, so it isn't limited", async () => {
      const { session } = site({ "/subject": doubling(30) });
      const subject = await browse(session, "https://a.test/subject");

      expect(await jrefFindAll(session, subject, { jsonType: "boolean" })).to.have.length(1);
    });

    test.each([[-1], [1.5], [Number.NaN]])("%s is a RangeError", async (maxRevisits) => {
      const { session } = site({ "/subject": 1 });
      const subject = await browse(session, "https://a.test/subject");

      await expect(jrefVisit(session, subject, () => {}, { maxRevisits })).rejects.toThrow(RangeError);
    });
  });

  describe("signal", () => {
    test("a walk that's aborted already rejects with the reason before it retrieves anything", async () => {
      const { session, requests } = site({ "/subject": { $ref: "/external" }, "/external": 1 });
      const reference = await browse(session, "https://a.test/subject", { reference: "manual" });
      const reason = Error("Stop");

      await expect(jrefVisit(session, reference, () => {}, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
      expect(requests).to.eql(["/subject"]);
    });

    test("an abort stops the walk at the next node", async () => {
      const { session } = site({ "/subject": [1, 2, 3] });
      const subject = await browse(session, "https://a.test/subject");
      const controller = new AbortController();
      const reason = Error("Stop");

      /** @type unknown[] */
      const visited = [];
      const visiting = jrefVisit(session, subject, (target) => {
        visited.push(toJson(target.node));
        if (toJson(target.node) === `1`) {
          controller.abort(reason);
        }
      }, { signal: controller.signal });

      await expect(visiting).rejects.toBe(reason);
      expect(visited).to.eql([`[1,2,3]`, `1`]);
    });

    test("a walk of documents the session has lets a timer abort it", async () => {
      // Each level refers to the next one twice, so it's visited 2^12 times,
      // all of it from the document the session has
      /** @type Record<string, Json> */
      const document = { last: 1 };
      for (let level = 0; level < 12; level++) {
        document[`l${level}`] = [{ $ref: `#/l${level + 1}` }, { $ref: `#/l${level + 1}` }];
      }
      document.l12 = { $ref: "#/last" };
      const { session } = site({ "/subject": document });
      const subject = await browse(session, "https://a.test/subject");
      const controller = new AbortController();
      const reason = Error("Stop");
      setTimeout(() => controller.abort(reason), 0);

      await expect(jrefVisit(session, subject, () => {}, { signal: controller.signal })).rejects.toBe(reason);
    });
  });

  describe("tests", () => {
    const pages = {
      "/subject": { a: 1, b: { $ref: "/external" }, c: [true, "x"] },
      "/external": { d: 2 }
    };

    test("an object test passes nodes with its properties", async () => {
      const { session } = site(pages);
      const subject = await browse(session, "https://a.test/subject");

      /** @type number[] */
      const numbers = [];
      await jrefVisit(session, subject, { jsonType: "number" }, ({ node }) => {
        numbers.push(node.value);
      });

      // 2 is under a reference, which the walk follows to look for numbers
      expect(numbers).to.eql([1, 2]);
    });

    test("an array test passes nodes that pass any of its tests", async () => {
      const { session } = site(pages);
      const subject = await browse(session, "https://a.test/subject");

      /** @type (string | boolean)[] */
      const values = [];
      await jrefVisit(session, subject, [{ jsonType: "string" }, { jsonType: "boolean" }], ({ node }) => {
        values.push(node.value);
      });

      expect(values).to.eql([true, "x"]);
    });

    test("a string test passes nodes of that type", async () => {
      const { session } = site({ "/subject": [1, 2] });
      const subject = await browse(session, "https://a.test/subject");

      let json = 0;
      await jrefVisit(session, subject, "json", () => {
        json++;
      });
      let other = 0;
      await jrefVisit(session, subject, "something-else", () => {
        other++;
      });

      expect([json, other]).to.eql([3, 0]);
    });

    test("a function test gets the key and parent", async () => {
      const { session } = site(pages);
      const subject = await browse(session, "https://a.test/subject");

      /** @type (string | undefined)[] */
      const keys = [];
      await jrefVisit(session, subject, (_target, key, parent) => parent?.node.jsonType === "array" || key === "b", (_node, key) => {
        keys.push(key);
      });

      expect(keys).to.eql(["b", "0", "1"]);
    });

    test("a null or undefined test passes every node, like unist-util-is's", async () => {
      const { session } = site({ "/subject": [1, 2] });
      const subject = await browse(session, "https://a.test/subject");

      let count = 0;
      await jrefVisit(session, subject, null, () => {
        count++;
      });
      await jrefVisit(session, subject, undefined, () => {
        count++;
      });

      expect(count).to.equal(6);
    });

    test("an array of tests with an array in it is a TypeError", async () => {
      const { session } = site({ "/subject": 1 });
      const subject = await browse(session, "https://a.test/subject");

      // @ts-expect-error An array's tests can't be arrays
      await expect(jrefVisit(session, subject, [["json"]], () => {})).rejects.toThrow(TypeError);
    });

    test("a test that isn't a test is a TypeError", async () => {
      const { session } = site({ "/subject": 1 });
      const subject = await browse(session, "https://a.test/subject");

      // @ts-expect-error A number isn't a test
      await expect(jrefVisit(session, subject, 42, () => {})).rejects.toThrow(TypeError);
    });
  });
});

describe("unist utilities", () => {
  test("unist-util-visit finds the references in a document as it's written", async () => {
    const { session, requests } = site({ "/doc": { a: { $ref: "#/b" }, b: [{ $ref: "other#/x" }] } });
    const document = (await browse(session, "https://a.test/doc", { reference: "manual" })).document;

    /** @type string[] */
    const hrefs = [];
    visit(document, "jref-reference", (node) => {
      hrefs.push(node.href);
    });

    expect(hrefs).to.eql(["https://a.test/doc#/b", "https://a.test/other#/x"]);
    expect(requests).to.eql(["/doc"]);
  });
});

/**
 * A JRef document the session didn't retrieve
 *
 * @type (text: string, url: string) => Promise<JrefMediaTypeDocument>
 */
const parsed = (text, url) => jrefMediaType.parse({ text: async () => text, url });
