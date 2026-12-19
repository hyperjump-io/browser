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

/** @type (value: string) => string[] */
const splitDirectives = (value) => {
  /** @type string[] */
  const parts = [];
  let start = 0;
  let quoted = false;

  for (let index = 0; index < value.length; index++) {
    const char = value[index];

    if (quoted && char === "\\") {
      index++;
    } else if (char === "\"") {
      quoted = !quoted;
    } else if (!quoted && char === ",") {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(value.slice(start));
  return parts;
};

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
