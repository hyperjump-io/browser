import { describe, test, expect } from "vitest";
import { fromJref } from "./jref-util.js";
import { fromJson, jsonObjectKeys, jsonPointerGet, jsonStep, jsonValue, toJson } from "../json/jsonast-util.js";
import { coded } from "../test-helpers/errors.js";

/**
 * @import { JrefErrorNode, JrefInvalidReferenceNode, JrefNode, JrefReference } from "./jref-ast.d.ts"
 */

describe("JRef", () => {
  const testContext = "https://test.hyperjump.com/";

  describe("parse", () => {
    describe("scalars", () => {
      test("null", () => {
        const subject = fromJref(`null`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "null",
          value: null,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 5, offset: 4 }
          }
        });
      });

      test("true", () => {
        const subject = fromJref(`true`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "boolean",
          value: true,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 5, offset: 4 }
          }
        });
      });

      test("false", () => {
        const subject = fromJref(`false`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "boolean",
          value: false,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 6, offset: 5 }
          }
        });
      });

      test("integers", () => {
        const subject = fromJref(`1`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "number",
          value: 1,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 2, offset: 1 }
          }
        });
      });

      test("real numbers", () => {
        const subject = fromJref(`1.34`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "number",
          value: 1.34,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 5, offset: 4 }
          }
        });
      });

      test("negative numbers", () => {
        const subject = fromJref(`-1.34`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "number",
          value: -1.34,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 6, offset: 5 }
          }
        });
      });

      test("exponential numbers", () => {
        const subject = fromJref(`-1e34`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "number",
          value: -1e34,
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 6, offset: 5 }
          }
        });
      });

      test("reference", () => {
        const subject = fromJref(`{ "$ref": "./foo" }`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "jref-reference",
          href: "https://test.hyperjump.com/foo",
          children: [
            {
              type: "json",
              jsonType: "object",
              children: [
                {
                  type: "json-property",
                  children: [
                    {
                      type: "json-property-name",
                      jsonType: "string",
                      value: "$ref",
                      position: {
                        start: { line: 1, column: 3, offset: 2 },
                        end: { line: 1, column: 9, offset: 8 }
                      }
                    },
                    {
                      type: "json",
                      jsonType: "string",
                      value: "./foo",
                      location: `${testContext}#/$ref`,
                      position: {
                        start: { line: 1, column: 11, offset: 10 },
                        end: { line: 1, column: 18, offset: 17 }
                      }
                    }
                  ],
                  position: {
                    start: { line: 1, column: 3, offset: 2 },
                    end: { line: 1, column: 18, offset: 17 }
                  }
                }
              ],
              location: `${testContext}#`,
              position: {
                start: { line: 1, column: 1, offset: 0 },
                end: { line: 1, column: 20, offset: 19 }
              }
            }
          ],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 20, offset: 19 }
          }
        });
      });
    });

    describe("array", () => {
      test("empty", () => {
        const subject = fromJref(`[]`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "array",
          children: [],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 3, offset: 2 }
          }
        });
      });

      test("non-empty", () => {
        const subject = fromJref(`[
  "foo"
]`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "array",
          children: [
            {
              type: "json",
              jsonType: "string",
              value: "foo",
              location: `${testContext}#/0`,
              position: {
                start: { line: 2, column: 3, offset: 4 },
                end: { line: 2, column: 8, offset: 9 }
              }
            }
          ],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 3, column: 2, offset: 11 }
          }
        });
      });

      test("reference", () => {
        const subject = fromJref(`[
  { "$ref": "./foo" }
]`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "array",
          children: [
            {
              type: "jref-reference",
              href: "https://test.hyperjump.com/foo",
              children: [
                {
                  type: "json",
                  jsonType: "object",
                  children: [
                    {
                      type: "json-property",
                      children: [
                        {
                          type: "json-property-name",
                          jsonType: "string",
                          value: "$ref",
                          position: {
                            start: { line: 2, column: 5, offset: 6 },
                            end: { line: 2, column: 11, offset: 12 }
                          }
                        },
                        {
                          type: "json",
                          jsonType: "string",
                          value: "./foo",
                          location: `${testContext}#/0/$ref`,
                          position: {
                            start: { line: 2, column: 13, offset: 14 },
                            end: { line: 2, column: 20, offset: 21 }
                          }
                        }
                      ],
                      position: {
                        start: { line: 2, column: 5, offset: 6 },
                        end: { line: 2, column: 20, offset: 21 }
                      }
                    }
                  ],
                  location: `${testContext}#/0`,
                  position: {
                    start: { line: 2, column: 3, offset: 4 },
                    end: { line: 2, column: 22, offset: 23 }
                  }
                }
              ],
              location: `${testContext}#/0`,
              position: {
                start: { line: 2, column: 3, offset: 4 },
                end: { line: 2, column: 22, offset: 23 }
              }
            }
          ],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 3, column: 2, offset: 25 }
          }
        });
      });
    });

    describe("object", () => {
      test("empty", () => {
        const subject = fromJref(`{}`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "object",
          children: [],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 1, column: 3, offset: 2 }
          }
        });
      });

      test("non-empty", () => {
        const subject = fromJref(`{
  "foo": 42
}`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "object",
          children: [
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "foo",
                  position: {
                    start: { line: 2, column: 3, offset: 4 },
                    end: { line: 2, column: 8, offset: 9 }
                  }
                },
                {
                  type: "json",
                  jsonType: "number",
                  value: 42,
                  location: `${testContext}#/foo`,
                  position: {
                    start: { line: 2, column: 10, offset: 11 },
                    end: { line: 2, column: 12, offset: 13 }
                  }
                }
              ],
              position: {
                start: { line: 2, column: 3, offset: 4 },
                end: { line: 2, column: 12, offset: 13 }
              }
            }
          ],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 3, column: 2, offset: 15 }
          }
        });
      });

      test("reference", () => {
        const subject = fromJref(`{
  "foo": { "$ref": "./foo" }
}`, testContext).document.children[0];
        expect(subject).to.eql({
          type: "json",
          jsonType: "object",
          children: [
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "foo",
                  position: {
                    start: { line: 2, column: 3, offset: 4 },
                    end: { line: 2, column: 8, offset: 9 }
                  }
                },
                {
                  type: "jref-reference",
                  href: "https://test.hyperjump.com/foo",
                  children: [
                    {
                      type: "json",
                      jsonType: "object",
                      children: [
                        {
                          type: "json-property",
                          children: [
                            {
                              type: "json-property-name",
                              jsonType: "string",
                              value: "$ref",
                              position: {
                                start: { line: 2, column: 12, offset: 13 },
                                end: { line: 2, column: 18, offset: 19 }
                              }
                            },
                            {
                              type: "json",
                              jsonType: "string",
                              value: "./foo",
                              location: `${testContext}#/foo/$ref`,
                              position: {
                                start: { line: 2, column: 20, offset: 21 },
                                end: { line: 2, column: 27, offset: 28 }
                              }
                            }
                          ],
                          position: {
                            start: { line: 2, column: 12, offset: 13 },
                            end: { line: 2, column: 27, offset: 28 }
                          }
                        }
                      ],
                      location: `${testContext}#/foo`,
                      position: {
                        start: { line: 2, column: 10, offset: 11 },
                        end: { line: 2, column: 29, offset: 30 }
                      }
                    }
                  ],
                  location: `${testContext}#/foo`,
                  position: {
                    start: { line: 2, column: 10, offset: 11 },
                    end: { line: 2, column: 29, offset: 30 }
                  }
                }
              ],
              position: {
                start: { line: 2, column: 3, offset: 4 },
                end: { line: 2, column: 29, offset: 30 }
              }
            }
          ],
          location: `${testContext}#`,
          position: {
            start: { line: 1, column: 1, offset: 0 },
            end: { line: 3, column: 2, offset: 32 }
          }
        });
      });

      test("reference in the other properties of a reference", () => {
        const subject = /** @type JrefReference */ (fromJref(`{ "$ref": "./foo", "bar": { "$ref": "./bar" } }`, testContext).document.children[0]);
        expect(subject).to.include({ type: "jref-reference", href: "https://test.hyperjump.com/foo" });
        expect(jsonStep("bar", subject.children[0])).to.include({ type: "jref-reference", href: "https://test.hyperjump.com/bar" });
      });

      test("a reference isn't JSON, so it has no members, and it's written as its object", () => {
        const subject = /** @type JrefReference */ (fromJref(`{ "$ref": "./foo" }`, testContext).document.children[0]);
        expect(subject).not.to.have.property("jsonType");
        expect([...jsonObjectKeys(subject)]).to.eql([]);
        expect(() => jsonStep("$ref", subject)).toThrow(coded("ERR_POINTER_NOT_INDEXABLE", `${testContext}#/$ref`));
        expect(jsonValue(subject)).to.eql({ $ref: "./foo" });
        expect(toJson(subject)).to.equal(`{"$ref":"./foo"}`);
      });

      test("a reference with a jsonType of undefined is still written as its object", () => {
        const reference = /** @type JrefReference */ (fromJref(`{ "$ref": "./foo" }`, testContext).document.children[0]);
        const subject = { ...reference, jsonType: undefined };
        expect(jsonValue(subject)).to.eql({ $ref: "./foo" });
        expect(toJson(subject)).to.equal(`{"$ref":"./foo"}`);
      });

      test("a JSON Pointer can't go into a reference, which is a scalar", () => {
        const subject = /** @type JrefNode */ (fromJref(`{ "a": { "$ref": "./foo" } }`, testContext).document.children[0]);
        expect(jsonPointerGet("/a", subject)).to.include({ type: "jref-reference", href: "https://test.hyperjump.com/foo" });
        expect(() => jsonPointerGet("/a/$ref", subject)).toThrow(coded("ERR_POINTER_NOT_INDEXABLE", `${testContext}#/a/$ref`));
      });

      test("$ref that isn't a string", () => {
        const subject = /** @type JrefInvalidReferenceNode */ (fromJref(`{ "$ref": 42 }`, testContext).document.children[0]);
        expect(subject).to.include({ type: "jref-invalid-reference" });
        expect(subject).not.to.have.property("href");
        expect(toJson(subject)).to.equal(`{"$ref":42}`);
      });
    });
  });

  describe("the document", () => {
    test("is the AST as the root of a document, with its URL, comments, and anchors", () => {
      const { document, errors } = fromJref(`{ "a": { "$ref": "#/b" } } // c`, testContext, { allowComments: true });
      expect(document).to.include({ type: "jref-document", status: "success", url: testContext });
      expect(document.anchors).to.eql({});
      expect(document.comments.map(({ value }) => value)).to.eql([" c"]);
      expect(toJson(document.children[0])).to.equal(`{"a":{"$ref":"#/b"}}`);
      expect(errors).to.eql([]);
    });

    test("has any parse status, with the errors next to it", () => {
      const { document, errors } = fromJref(`{ "$ref": "//[" }`, testContext);
      expect(document.status).to.equal("failure");
      expect(errors.map(({ ruleId }) => ruleId)).to.eql(["invalid-reference"]);
    });

    test("a reference that isn't closed has the errors an object that isn't closed has", () => {
      const jref = `[{ "$ref": "x"\n{ "$ref": "y" }]`;
      expect(fromJref(jref, testContext).errors).to.eql(fromJson(jref, testContext).errors);
    });

    test("a document with nothing in it has a missing value as its root", () => {
      const { document } = fromJref(``, testContext);
      expect(document.status).to.equal("failure");
      expect(document.children[0]).to.include({ type: "json-missing" });
    });

    test("its URL is the one its nodes' locations start with", () => {
      const { document } = fromJref(`1`, "HTTPS://Test.Hyperjump.com");
      expect(document.url).to.equal(testContext);
      expect(document.children[0].location).to.equal(`${testContext}#`);
    });
  });

  describe("stringify", () => {
    describe("scalars", () => {
      test("null", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "null",
          value: null,
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.equal(`null`);
      });

      test("boolean", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "boolean",
          value: true,
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.equal(`true`);
      });

      test("number", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "number",
          value: 42,
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.equal(`42`);
      });

      test("reference", () => {
        /** @type JrefNode */
        const node = {
          type: "jref-reference",
          href: "https://test.hyperjump.com/foo",
          children: [
            {
              type: "json",
              jsonType: "object",
              children: [
                {
                  type: "json-property",
                  children: [
                    {
                      type: "json-property-name",
                      jsonType: "string",
                      value: "$ref"
                    },
                    {
                      type: "json",
                      jsonType: "string",
                      value: "./foo",
                      location: `${testContext}#/$ref`
                    }
                  ]
                }
              ],
              location: `${testContext}#`
            }
          ],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.equal(`{"$ref":"./foo"}`);
      });
    });

    describe("array", () => {
      test("empty", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "array",
          children: [],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.eql(`[]`);
      });

      test("non-empty", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "array",
          children: [
            {
              type: "json",
              jsonType: "string",
              value: "foo",
              location: `${testContext}#/0`
            },
            {
              type: "json",
              jsonType: "number",
              value: 42,
              location: `${testContext}#/1`
            }
          ],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.eql(`["foo",42]`);
      });

      test("reference", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "array",
          children: [
            {
              type: "json",
              jsonType: "string",
              value: "foo",
              location: `${testContext}#/0`
            },
            {
              type: "jref-reference",
              href: "https://test.hyperjump.com/foo",
              children: [
                {
                  type: "json",
                  jsonType: "object",
                  children: [
                    {
                      type: "json-property",
                      children: [
                        {
                          type: "json-property-name",
                          jsonType: "string",
                          value: "$ref"
                        },
                        {
                          type: "json",
                          jsonType: "string",
                          value: "./foo",
                          location: `${testContext}#/$ref`
                        }
                      ]
                    }
                  ],
                  location: `${testContext}#/1`
                }
              ],
              location: `${testContext}#/1`
            },
            {
              type: "json",
              jsonType: "number",
              value: 42,
              location: `${testContext}#/2`
            }
          ],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.be.equal(`["foo",{"$ref":"./foo"},42]`);
      });
    });

    describe("object", () => {
      test("empty", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "object",
          children: [],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.eql(`{}`);
      });

      test("non-empty", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "object",
          children: [
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "foo"
                },
                {
                  type: "json",
                  jsonType: "number",
                  value: 42,
                  location: `${testContext}#/foo`
                }
              ]
            }
          ],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.eql(`{"foo":42}`);
      });

      test("reference", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "object",
          children: [
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "foo"
                },
                {
                  type: "json",
                  jsonType: "number",
                  value: 42,
                  location: `${testContext}#/foo`
                }
              ]
            },
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "bar"
                },
                {
                  type: "jref-reference",
                  href: "https://test.hyperjump.com/foo",
                  children: [
                    {
                      type: "json",
                      jsonType: "object",
                      children: [
                        {
                          type: "json-property",
                          children: [
                            {
                              type: "json-property-name",
                              jsonType: "string",
                              value: "$ref"
                            },
                            {
                              type: "json",
                              jsonType: "string",
                              value: "./foo",
                              location: `${testContext}#/$ref`
                            }
                          ]
                        }
                      ],
                      location: `${testContext}#/bar`
                    }
                  ],
                  location: `${testContext}#/bar`
                }
              ]
            }
          ],
          location: `${testContext}#`
        };
        const subject = toJson(node);
        expect(subject).to.equal(`{"foo":42,"bar":{"$ref":"./foo"}}`);
      });
    });

    describe("space", () => {
      test("pretty print", () => {
        /** @type JrefNode */
        const node = {
          type: "json",
          jsonType: "object",
          children: [
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "foo"
                },
                {
                  type: "json",
                  jsonType: "number",
                  value: 42,
                  location: `${testContext}#/foo`
                }
              ]
            },
            {
              type: "json-property",
              children: [
                {
                  type: "json-property-name",
                  jsonType: "string",
                  value: "bar"
                },
                {
                  type: "jref-reference",
                  href: "https://test.hyperjump.com/foo",
                  children: [
                    {
                      type: "json",
                      jsonType: "object",
                      children: [
                        {
                          type: "json-property",
                          children: [
                            {
                              type: "json-property-name",
                              jsonType: "string",
                              value: "$ref"
                            },
                            {
                              type: "json",
                              jsonType: "string",
                              value: "./foo",
                              location: `${testContext}#/$ref`
                            }
                          ]
                        }
                      ],
                      location: `${testContext}#/bar`
                    }
                  ],
                  location: `${testContext}#/bar`
                }
              ]
            }
          ],
          location: `${testContext}#`
        };
        const subject = toJson(node, { space: "  " });
        expect(subject).to.equal(`{
  "foo": 42,
  "bar": {
    "$ref": "./foo"
  }
}`);
      });
    });
  });

  describe("escaped names", () => {
    test("an object with $$ref isn't a reference, and has a property named $ref", () => {
      const { document, errors } = fromJref(`{ "$$ref": "#/bar" }`, testContext);
      const node = document.children[0];

      expect(document.status).to.equal("success");
      expect(errors).to.eql([]);
      expect(node.type).to.equal("json");
      expect(toJson(node)).to.equal(`{"$ref":"#/bar"}`);
    });

    test.each([
      ["$$ref", "$ref"],
      ["$$$ref", "$$ref"],
      ["$$$$ref", "$$$ref"]
    ])("%s is the name %s", (written, name) => {
      const node = /** @type JrefNode */ (fromJref(JSON.stringify({ [written]: 1 }), testContext).document.children[0]);

      expect([...jsonObjectKeys(node)]).to.eql([name]);
    });

    test.each(["$foo", "$$foo", "$refs", "$$refs", "ref", "$ref$"])("%s isn't escaped", (written) => {
      const node = /** @type JrefNode */ (fromJref(JSON.stringify({ a: { [written]: 1 } }), testContext).document.children[0]);

      expect([...jsonObjectKeys(/** @type JrefNode */ (jsonStep("a", node)))]).to.eql([written]);
    });

    test("a name with JSON escapes is unescaped after JSON decodes it", () => {
      const node = /** @type JrefNode */ (fromJref(`{ "\\u0024\\u0024ref": 1 }`, testContext).document.children[0]);

      expect(node.type).to.equal("json");
      expect([...jsonObjectKeys(node)]).to.eql(["$ref"]);
    });

    test("a JSON Pointer uses the unescaped name", () => {
      const node = /** @type JrefNode */ (fromJref(`{ "foo": { "$$ref": "#/bar" } }`, testContext).document.children[0]);
      const value = jsonStep("$ref", /** @type JrefNode */ (jsonStep("foo", node)));

      expect(value).toMatchObject({ value: "#/bar", location: `${testContext}#/foo/$ref` });
    });

    test("everything in an escaped property has a location with the unescaped name, references too", () => {
      const jref = `{ "$$ref": { "$$$ref": [{ "a": { "$ref": "#/b" } }] } }`;
      const node = /** @type JrefNode */ (fromJref(jref, testContext).document.children[0]);
      const inner = /** @type JrefNode */ (jsonStep("$$ref", /** @type JrefNode */ (jsonStep("$ref", node))));
      const item = /** @type JrefNode */ (jsonStep("0", inner));
      const reference = /** @type JrefReference */ (jsonStep("a", item));

      expect(inner.location).to.equal(`${testContext}#/$ref/$$ref`);
      expect(item.location).to.equal(`${testContext}#/$ref/$$ref/0`);
      expect(reference).toMatchObject({ type: "jref-reference", location: `${testContext}#/$ref/$$ref/0/a` });
      expect(reference.children[0].location).to.equal(`${testContext}#/$ref/$$ref/0/a`);
      expect(jsonStep("$ref", reference.children[0])).toMatchObject({ location: `${testContext}#/$ref/$$ref/0/a/$ref` });
    });

    test.each([
      [`{ "$ref": "/a", "$$ref": "/b" }`, ["$ref", "$$ref"]],
      [`{ "$$ref": "/b", "$ref": "/a" }`, ["$$ref", "$ref"]]
    ])("a reference's object keeps its names as they're written, and $$ref is another property, named $ref: %s", (jref, names) => {
      const { document, errors } = fromJref(jref, testContext);
      const node = /** @type JrefReference<JrefErrorNode> */ (document.children[0]);

      expect(document.status).to.equal("failure");
      expect(node).toMatchObject({ type: "jref-reference", href: "https://test.hyperjump.com/a" });
      expect([...jsonObjectKeys(node.children[0])]).to.eql(names);
      expect(jsonStep("$$ref", node.children[0])).toMatchObject({ value: "/b", location: `${testContext}#/$$ref` });
      expect(errors).toMatchObject([{ ruleId: "unknown-reference-property", actual: "$ref" }]);
    });

    test("an object in a reference's other property has its names unescaped", () => {
      const { document } = fromJref(`{ "$ref": "/a", "b": { "$$ref": 1 } }`, testContext);
      const node = /** @type JrefReference<JrefErrorNode> */ (document.children[0]);

      expect([...jsonObjectKeys(/** @type JrefNode */ (jsonStep("b", node.children[0])))]).to.eql(["$ref"]);
    });
  });
});
