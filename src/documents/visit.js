import { hasValue, startOf } from "./start.js";
import { limit } from "../limit.js";
import { follow, isManual, maxDepth, maxDepthError, memberEntries, pace, unreachableReferenceError } from "./walk.js";
import { relativeFileUrl } from "../file-urls.js";
import { codedError } from "../json/coded-error.js";

/**
 * @import * as API from "./visit.d.ts"
 * @import { DocumentSession } from "./documents.d.ts"
 * @import { Target } from "./documents.d.ts"
 * @import { DocumentNode } from "../media-types/media-types.d.ts"
 * @import { Pace, Walked, WalkedTarget } from "./walk.js"
 */

/** @type typeof API.CONTINUE */
export const CONTINUE = true;
/** @type typeof API.SKIP */
export const SKIP = "skip";
/** @type typeof API.EXIT */
export const EXIT = false;

// The overloads type the function, and the visitor is the third argument,
// or the fourth after a test, with the options after it, so they're read by
// what they are
// eslint-disable-next-line @stylistic/no-extra-parens
export const jrefVisit = /** @type typeof API.jrefVisit */ (
  /**
   * @param {DocumentSession} session
   * @param {Target | DocumentNode} from
   * @param {API.JrefTest<any> | API.JrefVisitor<any>} testOrVisitor
   * @param {API.JrefVisitor<any> | API.VisitOptions} [visitorOrOptions]
   * @param {API.VisitOptions} [options]
   */
  (session, from, testOrVisitor, visitorOrOptions, options) => visitFrom(session, from, testOrVisitor, visitorOrOptions, options, undefined)
);

/**
 * The default `maxRevisits`: how many times in all a visit can visit a node
 * it's visited before, or more if it's reached many nodes
 */
const MAX_REVISITS = 250_000;

/**
 * How many times a visit can visit nodes again for each node it's reached.
 * Visiting them again more times than there are nodes takes sharing that's
 * nested, which correct documents have too, like a grammar whose
 * definitions refer to each other. The most measured in a real schema is
 * 180, and a document that doubles at each level is past any multiple
 * within a few levels (see `design/components/browsing.md#stopping-a-walk`).
 */
const REVISITS_PER_NODE = 100;

/**
 * `jrefVisit`, with the nodes that have been walked under for a walk that
 * finds (`walked` in `Visit`)
 *
 * @type (session: DocumentSession, from: Target | DocumentNode, testOrVisitor: API.JrefTest<any> | API.JrefVisitor<any>, visitorOrOptions: API.JrefVisitor<any> | API.VisitOptions | undefined, options: API.VisitOptions | undefined, walked: Set<Walked> | undefined) => Promise<void>
 */
const visitFrom = async (session, from, testOrVisitor, visitorOrOptions, options, walked) => {
  const [check, visit, walkOptions] = typeof visitorOrOptions === "function"
    ? [convertTest(/** @type API.JrefTest<any> */ (testOrVisitor)), visitorOrOptions, options]
    : [() => true, /** @type API.JrefVisitor<any> */ (testOrVisitor), /** @type API.VisitOptions | undefined */ (visitorOrOptions)];

  const manual = isManual(walkOptions);
  if (!manual && typeof visitorOrOptions === "function" && onlyReferences(/** @type API.JrefTest<any> */ (testOrVisitor))) {
    throw unreachableReferenceError("a test that only passes a reference");
  }
  const maxRevisits = limit("maxRevisits", walkOptions?.maxRevisits ?? MAX_REVISITS);
  // A walk that finds goes under a node once, and one that doesn't follow
  // references walks a tree, which has each node once
  const revisits = walked || manual || maxRevisits === Infinity
    ? undefined
    : { max: maxRevisits, reached: new Map(), total: 0 };
  const walk = { session, maxDepth: maxDepth(walkOptions), manual, ancestors: new Set(), walked, revisits, check, visitor: visit, signal: walkOptions?.signal, steps: 0 };
  // A walk that's aborted already doesn't retrieve the target it starts at
  walk.signal?.throwIfAborted();
  // A walk that starts at a reference starts at what it leads to, like a
  // walk that reaches one
  const target = startOf(from);
  // A document with nothing in it has nothing to visit
  if (!hasValue(target)) {
    return;
  }
  await visitTarget(walk, await follow(session, target, target.node, manual), undefined, undefined, 0);
};

// eslint-disable-next-line @stylistic/no-extra-parens
export const jrefFind = /** @type typeof API.jrefFind */ (async (
  /** @type DocumentSession */ session,
  /** @type Target | DocumentNode */ target,
  /** @type API.JrefTest<any> */ test,
  /** @type API.WalkOptions | undefined */ options
) => {
  /** @type WalkedTarget | undefined */
  let found;
  await visitFrom(session, target, test, (foundTarget) => {
    found = /** @type WalkedTarget */ (foundTarget);
    return EXIT;
  }, options, new Set());

  return found;
});

// eslint-disable-next-line @stylistic/no-extra-parens
export const jrefFindAll = /** @type typeof API.jrefFindAll */ (async (
  /** @type DocumentSession */ session,
  /** @type Target | DocumentNode */ target,
  /** @type API.JrefTest<any> */ test,
  /** @type API.WalkOptions | undefined */ options
) => {
  // A node reached through more than one reference is found once
  /** @type Map<Walked, WalkedTarget> */
  const found = new Map();
  await visitFrom(session, target, test, (/** @type WalkedTarget */ foundTarget) => {
    if (!found.has(foundTarget.node)) {
      found.set(foundTarget.node, foundTarget);
    }
  }, options, new Set());

  return [...found.values()];
});

/**
 * @typedef {(target: WalkedTarget, key: string | undefined, parent: WalkedTarget | undefined) => boolean} Check
 */

/**
 * What stays the same for every node of a visit. `ancestors` is the nodes
 * being visited, so a reference back to one of them is visited but not
 * descended into. They're the nodes and not their locations, because two
 * documents can say they have the same URL.
 *
 * `walked` is the nodes that everything under has been walked, for a walk
 * that finds. A node that's reached again is tested with its key and
 * parent, but what's under it isn't walked again. It would be tested with
 * the same keys and parents and find what was found, and a document that
 * refers to each level twice from the one above would take twice as long
 * for each level. A visit doesn't have it, because it visits a value each
 * place it is.
 *
 * `revisits` is for a visit that follows references, which can go under a
 * node more than once (see `Revisits`).
 *
 * @typedef {{
 *   session: DocumentSession;
 *   maxDepth: number;
 *   manual: boolean;
 *   ancestors: Set<Walked>;
 *   walked: Set<Walked> | undefined;
 *   revisits: Revisits | undefined;
 *   check: Check;
 *   visitor: API.JrefVisitor<any>;
 * } & Pace} Visit
 */

/**
 * What a visit keeps for `maxRevisits`: every node it's reached, with the
 * references it followed, and whether it's visited each one, and how many
 * times in all it's visited one again. It's one map and not a set of each,
 * because a node is reached when it's visited unless it's a reference, and
 * each lookup is a cost at every node of a followed visit. A value that's
 * used in many places is visited once for each reference to it, and each
 * of those references is reached first, so visiting nodes again many times
 * more than the nodes the visit has reached takes values that are used in
 * values that are used, many times over. A document that refers to each
 * level twice from the one above does that within a few levels.
 *
 * The count is of every visit, not of each node's. A big value that's
 * visited again many times would otherwise be work that grows with the
 * square of a document's size: each time is under the limit for one node,
 * and the value's own nodes make the limit bigger.
 *
 * @typedef {{ max: number; reached: Map<unknown, boolean>; total: number }} Revisits
 */

/**
 * Visit a target, then its node's members in document order, following
 * each one just before it's visited, so a skipped node's references aren't
 * followed. Going under a node at `maxDepth` throws.
 *
 * @type (walk: Visit, target: WalkedTarget, key: string | undefined, parent: WalkedTarget | undefined, depth: number) => Promise<API.VisitAction>
 */
const visitTarget = async (walk, target, key, parent, depth) => {
  const paced = pace(walk);
  if (paced) {
    await paced;
  }
  if (walk.revisits) {
    visitAgain(walk.revisits, target.node);
  }

  // A visitor that isn't async isn't waited for
  const visited = walk.check(target, key, parent) ? walk.visitor(target, key, parent, depth) : CONTINUE;
  const action = visited instanceof Promise ? await visited : visited;
  if (action === EXIT) {
    return EXIT;
  }

  const { node } = target;
  if (action === SKIP || walk.ancestors.has(node) || walk.walked?.has(node)) {
    return CONTINUE;
  }

  const members = memberEntries(node);

  walk.ancestors.add(node);
  try {
    for (const [memberKey, memberNode] of members) {
      // It's checked before a member is followed, so a walk that's too deep
      // doesn't retrieve anything under the limit
      if (depth >= walk.maxDepth) {
        throw maxDepthError(walk.maxDepth, node.location);
      }

      const followed = follow(walk.session, target, memberNode, walk.manual);
      const member = followed instanceof Promise ? await followed : followed;
      // A member that isn't a reference is reached when it's visited
      if (walk.revisits && member.node !== memberNode && !walk.revisits.reached.has(memberNode)) {
        walk.revisits.reached.set(memberNode, false);
      }
      if (await visitTarget(walk, member, memberKey, target, depth + 1) === EXIT) {
        return EXIT;
      }
    }
  } finally {
    walk.ancestors.delete(node);
  }

  walk.walked?.add(node);
  return CONTINUE;
};

/**
 * Count visiting a node, which throws if the visit has visited nodes again
 * `maxRevisits` times in all, and `REVISITS_PER_NODE` times for each node
 * it's reached. It's checked before the node is visited.
 *
 * @type (revisits: Revisits, node: Walked) => void
 */
const visitAgain = (revisits, node) => {
  if (revisits.reached.get(node) !== true) {
    revisits.reached.set(node, true);
    return;
  }

  if (revisits.total >= revisits.max && revisits.total >= REVISITS_PER_NODE * revisits.reached.size) {
    throw codedError(
      `Visiting ${relativeFileUrl(node.location)} after visiting values again ${revisits.total} times, ${REVISITS_PER_NODE} for each of the ${revisits.reached.size} values the visit has reached. A value that's used in values that are used, many times over, makes a visit too big to finish. If that's expected, use a bigger 'maxRevisits', or Infinity.`,
      { code: "ERR_MAX_REVISITS", maxRevisits: revisits.max },
      node.location
    );
  }
  revisits.total++;
};

/**
 * A test as a function, the way `unist-util-is` converts one: `null` or
 * `undefined` passes every node, a string is a `type`, an object is
 * properties that have to be equal, and an array is tests any one of which
 * passes. A string and an object are about the target's node, and a
 * function gets the target. An array's tests can't be arrays, as `unist-util-is`'s types say.
 *
 * @type (test: API.JrefTest<any>) => Check
 */
const convertTest = (test) => {
  if (test === null || test === undefined) {
    return () => true;
  } else if (Array.isArray(test)) {
    const checks = test.map((check) => {
      if (Array.isArray(check) || check === null || check === undefined) {
        throw TypeError("An array's tests have to be strings, objects, or functions");
      }
      return convertCheck(check);
    });
    return (target, key, parent) => checks.some((check) => check(target, key, parent));
  } else {
    return convertCheck(/** @type API.JrefCheck<any> */ (test));
  }
};

/**
 * Whether a test can only pass a reference: a `"jref-reference"` type, an
 * object whose `type` is `"jref-reference"`, or an array of only those. A
 * function could pass anything, so it isn't one.
 *
 * @type (test: API.JrefTest<any>) => boolean
 */
const onlyReferences = (test) => Array.isArray(test)
  ? test.length > 0 && test.every(onlyReferences)
  : test === "jref-reference" || (typeof test === "object" && test !== null && /** @type {{ type?: unknown }} */ (test).type === "jref-reference");

/** @type (check: API.JrefCheck<any>) => Check */
const convertCheck = (check) => {
  if (typeof check === "string") {
    return ({ node }) => node.type === check;
  } else if (typeof check === "function") {
    return (target, key, parent) => Boolean(check(target, key, parent));
  } else if (typeof check === "object" && check !== null) {
    const entries = Object.entries(check);
    return ({ node }) => entries.every(([name, value]) => /** @type Record<string, unknown> */ (node)[name] === value);
  } else {
    throw TypeError("A test has to be null, a string, an object, a function, or an array of tests");
  }
};
