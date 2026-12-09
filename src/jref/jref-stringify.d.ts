import type { Plugin } from "unified";
import type { JrefDocumentNode } from "./jref-ast.d.ts";
import type { ToJsonOptions } from "../json/jsonast-util.js";

/** The options of {@link toJson} */
export type JrefStringifyOptions = ToJsonOptions;

/**
 * Stringifies a JRef AST to JRef. A name that's one or more `$` and `ref` in
 * an object that isn't a reference is escaped with another `$`, so a
 * property named `$ref` is written `$$ref`. A reference is written as the
 * object it's written as, with its names as they are.
 */
export const jrefStringify: Plugin<[JrefStringifyOptions?], JrefDocumentNode, string>;
