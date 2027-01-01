/**
 * @import * as API from "./cache-control.d.ts"
 */

/** @type typeof API.parseCacheControl */
export const parseCacheControl = (value) => {
  /** @type Map<string, string> */
  const directives = new Map();
  for (const part of splitDirectives(value ?? "")) {
    const [rawName, ...rest] = part.split("=");
    const name = rawName.trim().toLowerCase();
    if (name && !directives.has(name)) {
      const argument = rest.join("=").trim();
      const quoted = /^"((?:[^"\\]|\\.)*)"$/.exec(argument);
      directives.set(name, quoted ? quoted[1].replace(/\\(.)/g, "$1") : argument);
    }
  }
  return directives;
};

// A comma in a quoted value doesn't end the directive. A `"` that doesn't
// start a complete quoted value is an ordinary character, so a malformed value
// can't hide the directives after it, like `no-store`.
const directivePattern = /[^,="]*=\s*"(?:[^"\\]|\\.)*"\s*(?=,|$)|[^,]+/g;

/** @type (value: string) => string[] */
const splitDirectives = (value) => value.match(directivePattern) ?? [];

/** @type typeof API.varyMatches */
export const varyMatches = (entry, requestHeaders) => {
  const vary = entry.headers.find(([name]) => name.toLowerCase() === "vary")?.[1];
  if (!vary) {
    return true;
  }
  const stored = new Headers(entry.requestHeaders);
  return vary.split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
    .every((name) => name !== "*" && stored.get(name) === requestHeaders.get(name));
};
