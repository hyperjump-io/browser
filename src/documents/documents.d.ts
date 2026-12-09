import type { FetchRecord } from "../fetch-record.d.ts";
import type { Hyperjump } from "../hyperjump.d.ts";
import type { JrefNode } from "../jref/jref-ast.d.ts";
import type { JsonErrorNode, JsonMissingNode } from "../json/jsonast.d.ts";
import type { WrittenAsJsonNode } from "../json/jsonast-util.d.ts";
import type { JrefMediaTypeDocument } from "../media-types/jref-media-type.d.ts";
import type { JsonMediaTypeDocument } from "../media-types/json-media-type.d.ts";
import type { DocumentNode, MediaTypePlugin } from "../media-types/media-types.d.ts";
import type { Priority, PrioritySignal } from "../priority.d.ts";

// What a session's configuration has for documents. The session doesn't
// know documents, so it's added here to what the session declares.
declare module "../hyperjump.d.ts" {
  interface HyperjumpConfig {
    /**
     * The media types documents can be in, as the plugins that parse them.
     * The default is `defaultMediaTypes`: JRef, then JSON. It's a list like
     * any other, so to add one, write `[...defaultMediaTypes, plugin]`. When
     * two plugins match a response equally, the first one parses it.
     */
    mediaTypes?: readonly MediaTypePlugin[];

    /**
     * How many references `browse` follows in a row to reach a value, each
     * of which can lead to another document, before it's an `Error` whose
     * `cause.code` is `ERR_TOO_MANY_REFERENCES`. It's like `maxRedirects`:
     * a document can't make the session retrieve documents without end. The
     * default is 20, and `Infinity` doesn't limit it. Anything else that
     * isn't a whole number from 0 is a `RangeError` the first time the
     * session browses.
     */
    maxReferences?: number;
  }
}

/** What `browse` needs of a session. A `Hyperjump` is one. */
export type DocumentSession = Pick<Hyperjump, "fetch" | "state" | "contextUrl" | "config">;

/** The documents the default media types make */
type DefaultDocument = JrefMediaTypeDocument | JsonMediaTypeDocument;

/** The documents the plugins in a list make */
type PluginDocument<M> = M extends readonly (infer P)[]
  ? P extends { parse(...args: any[]): Promise<infer D> } ? D : never
  : never;

/**
 * A document of a session: one that a plugin in its `mediaTypes` makes. A
 * reference can lead to a document in any of them, so it's all of them.
 * It's read from the type of the session's configuration:
 *
 * - With `mediaTypes`, it's what those plugins make.
 * - Without `mediaTypes`, like a session created without a configuration,
 *   it's what the defaults make, JRef and JSON.
 * - With `mediaTypes` that might not be there, like a session that's only
 *   known as a `Hyperjump`, it's both, since either could be so.
 *
 * If a plugin doesn't say what its documents are, like one that's only
 * known as a `MediaTypePlugin`, nothing is known about the session's.
 */
export type SessionDocument<S> = S extends { config: infer C }
  ? "mediaTypes" extends keyof C
    ? PluginDocument<C[keyof C & "mediaTypes"]> | (undefined extends C[keyof C & "mediaTypes"] ? DefaultDocument : never)
    : DefaultDocument
  : never;

/** A node of a session's documents (see {@link SessionDocument}) */
export type SessionNode<S> = SessionDocument<S> extends infer D ? D extends { children: readonly (infer N)[] } ? N : never : never;

export type BrowseOptions = {
  /**
   * How urgent the document is, like `fetchpriority` in browsers. The
   * references `browse` follows have it too. A document that's asked for again
   * while it's being retrieved has the most urgent priority of whoever is
   * waiting for it, so a document that's preloaded at `"low"` is fetched
   * sooner once something needs it.
   */
  priority?: Priority | PrioritySignal;

  /**
   * What caused the document to be retrieved: an earlier request's record,
   * or its response, like the document with the reference that's being
   * followed. Only a `file:` document can refer to a `file:` URL.
   */
  initiator?: FetchRecord | Response;

  /**
   * Where the reference that's being followed is: a target whose document
   * it's in, or the document. A document that one contains is found before
   * anything is retrieved, and it's what caused the request, instead of
   * `initiator`, and a relative URL is resolved against its URL. For a
   * target, that's its `document`. A document the session didn't retrieve, like a tree from
   * a unified pipeline, has no record, so the request comes from its URL,
   * and only one that's a `file:` URL can refer to a file.
   */
  referencedFrom?: Target | DocumentNode;

  /**
   * What to do if the node the URL identifies is a reference, like
   * `redirect` for a request. `"follow"`, the default, follows it, and any
   * reference that leads to, until there's a value. `"manual"` doesn't, so
   * the target is the node as it's written and the document at the URL.
   */
  reference?: "follow" | "manual";
};

/**
 * A node that isn't a reference. `browse` follows every reference it reaches
 * unless it's told not to, so the node of the target it returns is one.
 */
export type FollowedNode<T = JrefNode> = Exclude<T, { type: "jref-reference" }>;

/**
 * What a URL identifies: a node and the document it's in. The document is
 * the one that was retrieved, so a node of a document that one contains
 * has its container. A reference only means something in its document,
 * which is what a target has that a node doesn't: a reference in it is
 * followed from there, as `referencedFrom`.
 *
 * `browse` and the `jref*` functions return targets, and they take a
 * document where they take a target, so one isn't made by hand.
 */
export type Target<D = unknown, N = unknown> = {
  document: D;
  node: N;
};

/**
 * What the `jref*` functions start from: a target, or a document, whose
 * root they start from, the way a unist utility takes the tree. A
 * document the session didn't retrieve, like a tree from a unified
 * pipeline, is read like any other: a reference in it finds what the
 * document contains, and a request it causes comes from its URL. The session doesn't
 * keep the document, and it doesn't answer for any URL.
 *
 * A document can have any parse status, like a tree from unified's
 * `parse`, so its root can be a value that couldn't be parsed, or a
 * reference that isn't valid, which isn't JSON. A document with nothing in
 * it has no value, so a walk of it visits nothing. A target's node is a
 * value.
 */
export type Start<N = unknown> = Target<unknown, N> | DocumentNode<N | JsonErrorNode | WrittenAsJsonNode>;

/**
 * The target the `jref*` functions start at, given `T` (see {@link Start}). The root of
 * a document with nothing in it is missing, which isn't a value, so
 * there's no target of it.
 */
export type StartTarget<T> = T extends Target ? T
  : T extends { children: readonly (infer N)[] } ? Target<T, Exclude<N, JsonMissingNode>> : never;

/**
 * A target of a session's documents (see {@link SessionDocument}). If
 * nothing is known about the session's documents, nothing is known about
 * the target's document and node.
 */
export type SessionTarget<S> = unknown extends SessionNode<S> ? Target : Target<SessionDocument<S>, FollowedNode<SessionNode<S>>>;

/**
 * What `browse` returns for its options: a target whose node isn't a
 * reference, unless `reference` is, or could be, `"manual"`
 */
export type BrowseTarget<S, O> = unknown extends SessionNode<S> ? Target
  : O extends { reference: infer R }
    ? "manual" extends R ? Target<SessionDocument<S>, SessionNode<S>> : SessionTarget<S>
    : SessionTarget<S>;

/**
 * Retrieve the document at a URL, parse it with the media type plugin for
 * its response, and return the target the URL identifies: the node its
 * fragment identifies, which is the document's root without one, and the
 * document it's in. The document says what a fragment identifies, with its
 * `anchors`. A
 * relative URL is resolved against the session's context URL, or with
 * `referencedFrom`, against the URL of that document.
 *
 * If the node is a reference, it's followed, and so is any reference that
 * leads to, until there's a value, so the target's document is the one the
 * value is in. With `reference: "manual"`, the target is the one in the
 * document at the URL, as it's written.
 *
 * A session keeps each document it retrieves, by its URL, so asking again
 * gives the same document without fetching it, even while it's still being
 * fetched. To see changes, use a new session.
 *
 * The plugin is the one for the response's `Content-Type`, or for a `file:`
 * response, the one for its URL's extension. The request's `Accept` header
 * lists the session's media types.
 *
 * @throws A `TypeError` if `url` isn't a URL, or is relative where there's
 * no context URL.
 * @throws The network error `session.fetch` rejects with.
 * @throws An `Error` whose `cause.code` is `ERR_HTTP_STATUS`, with the
 * `status`, for a response that isn't a success, or
 * `ERR_UNSUPPORTED_MEDIA_TYPE` for a response no plugin parses. Its `url`
 * is the URL that failed.
 * @throws What the plugin's `parse` rejects with, like a `SyntaxError`
 * whose `cause.code` is `ERR_SYNTAX`.
 * @throws An `Error` whose `cause.code` is `ERR_ANCHOR_NOT_FOUND`, with the
 * `anchor`, if a fragment isn't an anchor of the document or a JSON
 * Pointer. Its `url` is the document's.
 * @throws What `jsonPointerGet` throws if a fragment doesn't identify a
 * value, like an `Error` whose `cause.code` is `ERR_POINTER_NOT_FOUND`.
 * @throws An `Error` whose `cause.code` is `ERR_REFERENCE_CYCLE`, with the
 * `chain` of URLs, if following references leads back to one that was
 * already followed.
 * @throws An `Error` whose `cause.code` is `ERR_TOO_MANY_REFERENCES`, with
 * the `maxReferences` and the `chain` of URLs, if it would follow more than
 * the session's `maxReferences` in a row. Its `url` is the reference it
 * would follow.
 * @throws A `RangeError` if the session's `maxReferences` isn't a whole
 * number that isn't negative, or `Infinity`.
 */
export const browse: <S extends DocumentSession, const O extends BrowseOptions = BrowseOptions>(session: S, url: string | URL, options?: O) => Promise<BrowseTarget<S, O>>;
