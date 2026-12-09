import { stringifyJson } from "../json/json-stringify.js";
import { propertiesToWrite } from "./jref-names.js";

/**
 * @import { JrefDocumentNode } from "./jref-ast.js"
 * @import * as API from "./jref-stringify.d.ts"
 */

/** @type typeof API.jrefStringify */
export function jrefStringify(options) {
  this.compiler = (tree) => {
    const jrefDocument = /** @type JrefDocumentNode */ (tree);
    return stringifyJson(jrefDocument.children[0], options, propertiesToWrite) + "\n";
  };
}
