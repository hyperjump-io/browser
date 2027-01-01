import { describe, test, expect, vi } from "vitest";
import { compose, fetcher } from "../layers.js";
import { defaultTransport } from "../transports/scheme-transport.js";
import { responseMeta } from "../response-meta.js";
import { HttpCache, httpCache } from "./http-cache.js";
import { HttpCache as BrowserHttpCache, httpCache as browserHttpCache } from "./http-cache.browser.js";
import { MemoryCacheStore } from "./memory-cache-store.js";
import { settle, startServer } from "../test-helpers/server.js";
import { testHyperjump } from "../test-helpers/hyperjump.js";

/**
 * @import { IncomingMessage, ServerResponse } from "node:http"
 * @import { CacheStore, HttpCacheOptions } from "./http-cache.d.ts"
 * @import { HyperjumpFetchInit } from "../hyperjump.d.ts"
 */

/** @type Record<string, (request: IncomingMessage, response: ServerResponse) => void> */
const routes = {
  "/max-age": (_request, response) => {
    response.setHeader("cache-control", "max-age=60");
    response.end("cached for a minute");
  },
  "/quoted-extension": (_request, response) => {
    response.setHeader("cache-control", "max-age=60, extension=\"a,no-store,b\"");
    response.end("cacheable response");
  },
  "/no-store": (_request, response) => {
    response.setHeader("cache-control", "no-store");
    response.end("never cached");
  },
  "/etag": (request, response) => {
    response.setHeader("etag", "\"v1\"");
    response.setHeader("cache-control", "max-age=10");
    if (request.headers["if-none-match"] === "\"v1\"") {
      response.setHeader("x-revalidated", "yes");
      response.statusCode = 304;
      response.end();
      return;
    }
    response.end("etag body");
  },
  "/aged": (request, response) => {
    response.setHeader("etag", "\"aged\"");
    response.setHeader("cache-control", "max-age=3600");
    if (request.headers["if-none-match"] === "\"aged\"") {
      response.statusCode = 304;
      response.end();
      return;
    }
    // From a cache in front of the origin, like a CDN's
    response.setHeader("age", "3000");
    response.end("aged body");
  },
  "/no-cache": (request, response) => {
    response.setHeader("etag", "\"nc\"");
    response.setHeader("cache-control", "no-cache");
    if (request.headers["if-none-match"] === "\"nc\"") {
      response.statusCode = 304;
      response.end();
      return;
    }
    response.end("always revalidated");
  },
  "/vary": (request, response) => {
    response.setHeader("cache-control", "max-age=60");
    response.setHeader("vary", "accept-language");
    response.end(`lang=${request.headers["accept-language"]}`);
  },
  "/heuristic": (_request, response) => {
    // Last modified 1000s ago, so fresh for 100s
    response.setHeader("last-modified", new Date(Date.now() - 1_000_000).toUTCString());
    response.end("heuristic");
  },
  "/swr": (_request, response) => {
    response.setHeader("cache-control", "max-age=1, stale-while-revalidate=60");
    response.end(`swr ${Math.random()}`);
  },
  "/s-maxage": (_request, response) => {
    response.setHeader("cache-control", "max-age=600, s-maxage=10");
    response.end(`s-maxage ${Math.random()}`);
  },
  "/s-maxage-swr": (_request, response) => {
    response.setHeader("cache-control", "s-maxage=1, stale-while-revalidate=60");
    response.end(`s-maxage-swr ${Math.random()}`);
  },
  "/item": (request, response) => {
    response.setHeader("cache-control", "max-age=60");
    response.end(request.method === "POST" ? "updated" : "item");
  },
  "/moved": (_request, response) => response.writeHead(301, { location: "/target" }).end(),
  "/moved-308": (_request, response) => response.writeHead(308, { location: "/target" }).end(),
  "/temporary": (_request, response) => response.writeHead(302, { location: "/target" }).end(),
  "/moved-max-age-0": (_request, response) => response.writeHead(301, { "location": "/target", "cache-control": "max-age=0" }).end(),
  "/moved-old": (_request, response) => {
    // Last modified ~115 days ago, so ~11.5 days fresh by Last-Modified
    response.writeHead(301, { "location": "/target", "last-modified": new Date(Date.now() - 10_000_000_000).toUTCString() }).end();
  },
  "/missing": (_request, response) => response.writeHead(404).end("not here"),
  "/target": (_request, response) => response.end("target"),
  "/ranged": (request, response) => {
    response.setHeader("cache-control", "max-age=60");
    if (request.headers.range === "bytes=0-1") {
      response.writeHead(206, { "content-range": "bytes 0-1/4" }).end("01");
    } else {
      response.end("0123");
    }
  },
  "/hop-by-hop": (_request, response) => {
    response.setHeader("connection", "keep-alive, x-private-hop");
    response.setHeader("x-private-hop", "1");
    response.setHeader("x-kept", "1");
    response.setHeader("cache-control", "max-age=60");
    response.end("body");
  }
};

/** @param {Omit<HttpCacheOptions, "now"> & { manual?: boolean }} [options] */
const setup = async (options = {}) => {
  let now = Date.now();
  // The server's Date follows the same fake clock, as if both agreed on the time
  const server = await startServer((request, response) => {
    response.setHeader("date", new Date(now).toUTCString());
    routes[new URL(/** @type string */ (request.url), "http://localhost").pathname](request, response);
  });
  const store = options.store ?? new MemoryCacheStore();
  const cache = new HttpCache(defaultTransport(), { ...options, store, now: () => now });
  const session = testHyperjump(cache, { allow: [server.url] });

  /** @type (path: string, init?: HyperjumpFetchInit) => Promise<{ response: Response, body: string, cache: string | undefined }> */
  const get = async (path, init) => {
    const response = await session.fetch(`${server.url}${path}`, { redirect: options.manual ? "manual" : "follow", ...init });
    const body = await response.text();
    await settle();
    return { response, body, cache: responseMeta(response).cache };
  };
  const advance = (/** @type number */ seconds) => {
    now += seconds * 1000;
  };
  const hits = (/** @type string */ path) => server.hits.get(path) ?? 0;
  return { server, store, cache, session, get, advance, hits };
};

describe("the HTTP cache", () => {
  test("serves fresh responses from the cache", async () => {
    const { server, get, advance, hits } = await setup();
    try {
      expect((await get("/max-age")).cache).to.equal("miss");
      advance(30);
      const second = await get("/max-age");
      expect(second.cache).to.equal("hit");
      expect(second.body).to.equal("cached for a minute");
      expect(second.response.url).to.equal(`${server.url}/max-age`);
      expect(Number(second.response.headers.get("age"))).to.be.greaterThanOrEqual(30);
      expect(hits("/max-age")).to.equal(1);

      advance(31);
      expect((await get("/max-age")).cache, "stale without a validator, so fetched again").to.equal("miss");
      expect(hits("/max-age")).to.equal(2);
    } finally {
      await server.close();
    }
  });

  test("doesn't treat a quoted extension value as a directive", async () => {
    const { server, get, hits } = await setup();
    try {
      expect((await get("/quoted-extension")).cache).to.equal("miss");
      expect((await get("/quoted-extension")).cache).to.equal("hit");
      expect(hits("/quoted-extension")).to.equal(1);
    } finally {
      await server.close();
    }
  });

  test("doesn't store no-store responses", async () => {
    const { server, get, hits } = await setup();
    try {
      await get("/no-store");
      await get("/no-store");
      expect(hits("/no-store")).to.equal(2);
    } finally {
      await server.close();
    }
  });

  test("revalidates a stale response with its ETag, and merges the 304's headers", async () => {
    const { server, get, advance, hits } = await setup();
    try {
      await get("/etag");
      advance(11);
      const revalidated = await get("/etag");
      expect(revalidated.cache).to.equal("revalidated");
      expect(revalidated.response.status).to.equal(200);
      expect(revalidated.body).to.equal("etag body");
      expect(revalidated.response.headers.get("x-revalidated")).to.equal("yes");
      expect(server.requests.at(-1)?.headers["if-none-match"]).to.equal("\"v1\"");

      advance(5);
      expect((await get("/etag")).cache, "fresh again after revalidating").to.equal("hit");
      expect(hits("/etag")).to.equal(2);
    } finally {
      await server.close();
    }
  });

  test("a 304 without an Age is as old as it is, not as old as what it validated", async () => {
    const { server, get, advance, hits } = await setup();
    try {
      await get("/aged");
      advance(601);
      expect((await get("/aged")).cache, "3000 seconds old, and 601 more, is stale").to.equal("revalidated");

      advance(601);
      const again = await get("/aged");
      expect(again.cache, "fresh for an hour from the 304").to.equal("hit");
      expect(Number(again.response.headers.get("age"))).to.be.lessThan(700);
      expect(hits("/aged")).to.equal(2);
    } finally {
      await server.close();
    }
  });

  test("revalidates no-cache responses every time", async () => {
    const { server, get, hits } = await setup();
    try {
      await get("/no-cache");
      const again = await get("/no-cache");
      expect(again.cache).to.equal("revalidated");
      expect(again.body).to.equal("always revalidated");
      expect(hits("/no-cache")).to.equal(2);
    } finally {
      await server.close();
    }
  });

  test("only-if-cached never sends, even when the request says no-store", async () => {
    const { server, get, hits } = await setup();
    try {
      const noStore = { cache: /** @type RequestCache */ ("only-if-cached"), headers: { "cache-control": "no-store" } };
      await expect(get("/max-age", noStore)).rejects.toMatchObject({ cause: { code: "ERR_CACHE_MISS" } });
      expect(hits("/max-age")).to.equal(0);

      await get("/max-age");
      expect((await get("/max-age", noStore)).cache).to.equal("hit");
      expect(hits("/max-age")).to.equal(1);
    } finally {
      await server.close();
    }
  });

  test("has the cache modes of Request.cache", async () => {
    const { server, get, advance, hits } = await setup();
    try {
      await expect(get("/max-age", { cache: "only-if-cached" })).rejects.toMatchObject({ cause: { code: "ERR_CACHE_MISS" } });
      await get("/max-age");

      expect((await get("/max-age", { cache: "no-store" })).cache).to.equal("bypass");
      expect(hits("/max-age")).to.equal(2);

      expect((await get("/max-age", { cache: "reload" })).cache).to.equal("miss");
      expect(hits("/max-age")).to.equal(3);

      advance(3600);
      expect((await get("/max-age", { cache: "force-cache" })).cache).to.equal("hit");
      expect((await get("/max-age", { cache: "only-if-cached" })).cache).to.equal("hit");
      expect(hits("/max-age")).to.equal(3);

      await get("/etag");
      await get("/etag", { cache: "no-cache" });
      expect(server.requests.at(-1)?.headers["if-none-match"]).to.equal("\"v1\"");
    } finally {
      await server.close();
    }
  });

  test("a request that's already conditional bypasses the cache", async () => {
    const { server, get } = await setup();
    try {
      await get("/max-age");
      expect((await get("/max-age", { headers: { "if-none-match": "\"x\"" } })).cache).to.equal("bypass");
    } finally {
      await server.close();
    }
  });

  test("a range bypasses the cache, and a 206 isn't stored", async () => {
    const { server, get, hits } = await setup();
    try {
      const range = { headers: { range: "bytes=0-1" } };
      const part = await get("/ranged", range);
      expect([part.response.status, part.body, part.cache]).to.eql([206, "01", "bypass"]);
      expect((await get("/ranged")).cache, "the part wasn't stored").to.equal("miss");
      expect((await get("/ranged", range)).cache, "a whole copy doesn't answer a range").to.equal("bypass");
      expect(hits("/ranged")).to.equal(3);

      const offline = await get("/ranged", { ...range, cache: "only-if-cached" });
      expect([offline.response.status, offline.body, offline.cache], "the whole copy, because nothing can be sent").to.eql([200, "0123", "hit"]);
    } finally {
      await server.close();
    }
  });

  test("keeps a variant for each Vary", async () => {
    const { server, get, hits } = await setup();
    try {
      expect((await get("/vary", { headers: { "accept-language": "en" } })).body).to.equal("lang=en");
      expect((await get("/vary", { headers: { "accept-language": "fr" } })).body).to.equal("lang=fr");
      const english = await get("/vary", { headers: { "accept-language": "en" } });
      expect(english.body).to.equal("lang=en");
      expect(english.cache).to.equal("hit");
      expect(hits("/vary")).to.equal(2);
    } finally {
      await server.close();
    }
  });

  test("serves stale while it revalidates in the background, at low priority", async () => {
    const { server, get, advance, hits } = await setup();
    try {
      const first = await get("/swr");
      advance(5);
      const stale = await get("/swr");
      expect(stale.cache).to.equal("stale");
      expect(stale.body).to.equal(first.body);
      await settle();
      expect(hits("/swr"), "refreshed in the background").to.equal(2);
      const refreshed = await get("/swr");
      expect(refreshed.cache).to.equal("hit");
      expect(refreshed.body).not.to.equal(first.body);
    } finally {
      await server.close();
    }
  });

  test("a refresh in the background is a request of its own, which the stale response caused", async () => {
    const { server, session, get, advance } = await setup();
    try {
      await get("/swr");
      advance(5);
      /** @type import("../fetch-record.d.ts").TraceEvent[] */
      const events = [];
      session.observe((event) => {
        events.push(event);
      });

      await get("/swr");

      const [stale, refresh] = events.filter(({ type }) => type === "start").map(({ record }) => record);
      await vi.waitFor(() => {
        expect(refresh.endTime).not.to.equal(undefined);
      });

      expect(stale.cache).to.equal("stale");
      expect(stale.marks.map(({ name }) => name)).to.eql(["cache:background-revalidate"]);
      const ended = events.findIndex(({ type, record }) => type === "end" && record === stale);
      expect(events.slice(ended + 1).filter(({ record }) => record === stale), "nothing happens to it after it ends").to.eql([]);

      expect(refresh.initiator).to.equal(stale);
      expect(refresh.priority).to.equal("low");
      expect(refresh.marks.map(({ name }) => name)).to.include("network:start");
    } finally {
      await server.close();
    }
  });

  test("a stale response that's served again while it's refreshed isn't refreshed again", async () => {
    let now = 0;
    let requests = 0;
    /** @type () => void */
    let release = () => {};
    const released = new Promise((resolve) => {
      release = () => resolve(undefined);
    });
    const cache = new HttpCache(fetcher(async () => {
      if (requests++ > 0) {
        // The refresh waits until the test lets it answer
        await released;
      }
      return new Response(`v${requests}`, { headers: { "cache-control": "max-age=1, stale-while-revalidate=60" } });
    }), { now: () => now });
    const session = testHyperjump(cache, { allow: ["https://a.test/"] });
    await (await session.fetch("https://a.test/")).text();
    await settle();

    now += 5000;
    for (let hit = 0; hit < 5; hit++) {
      const stale = await session.fetch("https://a.test/");
      expect(responseMeta(stale).cache).to.equal("stale");
      await stale.text();
    }
    expect(requests, "one refresh for all of them").to.equal(2);

    release();
    await settle();
    const refreshed = await session.fetch("https://a.test/");
    expect(await refreshed.text()).to.equal("v2");
    expect(responseMeta(refreshed).cache).to.equal("hit");

    now += 5000;
    await (await session.fetch("https://a.test/")).text();
    await settle();
    expect(requests, "stale again, it's refreshed again").to.equal(3);
  });

  test("in a shared cache, s-maxage is the lifetime, and a response past it isn't served stale", async () => {
    const { server, get, advance } = await setup({ shared: true });
    try {
      const first = await get("/s-maxage");
      advance(5);
      expect((await get("/s-maxage")).cache).to.equal("hit");

      advance(15);
      const maxStale = await get("/s-maxage", { headers: { "cache-control": "max-stale" } });
      expect(maxStale.cache, "max-stale").not.to.equal("stale");
      expect(maxStale.body).not.to.equal(first.body);

      await get("/s-maxage-swr");
      advance(5);
      expect((await get("/s-maxage-swr")).cache, "stale-while-revalidate").not.to.equal("stale");
    } finally {
      await server.close();
    }
  });

  test("in a private cache, s-maxage doesn't apply", async () => {
    const { server, get, advance } = await setup();
    try {
      await get("/s-maxage");
      advance(20);
      expect((await get("/s-maxage")).cache, "fresh by max-age").to.equal("hit");

      await get("/s-maxage-swr");
      advance(5);
      expect((await get("/s-maxage-swr")).cache, "stale-while-revalidate").to.equal("stale");
    } finally {
      await server.close();
    }
  });

  test("doesn't serve stale while it revalidates for a request with max-age or min-fresh", async () => {
    const { server, get, advance, hits } = await setup();
    try {
      const first = await get("/swr");

      // Fresh, but too old for the request
      const tooOld = await get("/swr", { headers: { "cache-control": "max-age=0" } });
      expect(tooOld.cache).not.to.equal("stale");
      expect(tooOld.body).not.to.equal(first.body);

      // Fresh, but not for long enough
      const notFreshEnough = await get("/swr", { headers: { "cache-control": "min-fresh=10" } });
      expect(notFreshEnough.cache).not.to.equal("stale");

      // Stale, but within the request's max-age
      advance(5);
      const stale = await get("/swr", { headers: { "cache-control": "max-age=10" } });
      expect(stale.cache).not.to.equal("stale");
      expect(hits("/swr"), "each was fetched before it was answered").to.equal(4);
    } finally {
      await server.close();
    }
  });

  test("follows max-age=0 and max-stale in the request", async () => {
    const { server, get, advance } = await setup();
    try {
      await get("/max-age");
      expect((await get("/max-age", { headers: { "cache-control": "max-age=0" } })).cache).to.equal("miss");
      advance(70);
      expect((await get("/max-age", { headers: { "cache-control": "max-stale=30" } })).cache).to.equal("stale");
    } finally {
      await server.close();
    }
  });

  test("a successful POST makes its URL's response stale", async () => {
    const { server, get } = await setup();
    try {
      await get("/item");
      expect((await get("/item")).cache).to.equal("hit");
      await get("/item", { method: "POST", body: "x" });
      expect((await get("/item")).cache).to.equal("miss");
    } finally {
      await server.close();
    }
  });

  test("any method that isn't safe makes its URL's response stale, even one whose safety isn't known", async () => {
    const cache = new HttpCache(fetcher((request) => new Response(request.method, { headers: { "cache-control": "max-age=60" } })));
    const session = testHyperjump(cache);
    const url = "https://a.test/item";
    /** @type (method?: string) => Promise<string | undefined> */
    const fetched = async (method) => {
      const response = await session.fetch(url, method ? { method } : {});
      await response.text();
      await settle();
      return responseMeta(response).cache;
    };

    await fetched();
    for (const method of ["OPTIONS", "PROPPATCH", "patch", "LINK"]) {
      expect(await fetched(), `before ${method}`).to.equal("hit");
      await fetched(method);
      expect(await fetched(), `after ${method}`).to.equal(method === "OPTIONS" ? "hit" : "miss");
    }
  });

  test("a successful request whose Location isn't a URL still succeeds, and invalidates its own URL", async () => {
    const cache = new HttpCache(fetcher((request) => request.method === "POST"
      ? new Response("created", { status: 201, headers: { "location": "http://[bad", "content-location": "http://[bad" } })
      : new Response("item", { headers: { "cache-control": "max-age=60" } })));
    const session = testHyperjump(cache);
    const get = async () => {
      const response = await session.fetch("https://a.test/item");
      await response.text();
      await settle();
      return responseMeta(response).cache;
    };

    await get();
    expect(await get()).to.equal("hit");
    const posted = await session.fetch("https://a.test/item", { method: "POST", body: "x" });
    expect(posted.status).to.equal(201);
    expect(await get()).to.equal("miss");
  });

  test("a response that's on its way when its URL is invalidated isn't stored", async () => {
    let state = "old";
    /** @type (() => void)[] */
    const finish = [];
    const cache = new HttpCache(fetcher((request) => {
      if (request.method === "PUT") {
        state = "new";
        return new Response(null, { status: 204 });
      }
      const body = state;
      return new Response(new ReadableStream({
        start: (controller) => {
          controller.enqueue(new TextEncoder().encode(body));
          finish.push(() => controller.close());
        }
      }), { headers: { "cache-control": "max-age=600" } });
    }));
    const session = testHyperjump(cache);
    const url = "https://a.test/item";

    const before = await session.fetch(url);
    await (await session.fetch(url, { method: "PUT", body: "x" })).text();
    finish.shift()?.();
    expect(await before.text()).to.equal("old");
    await settle();

    const after = await session.fetch(url);
    finish.shift()?.();
    expect(await after.text()).to.equal("new");
    expect(responseMeta(after).cache).to.equal("miss");
  });

  test("purge removes a URL", async () => {
    const { server, cache, get } = await setup();
    try {
      await get("/max-age");
      await cache.purge(`${server.url}/max-age`);
      expect((await get("/max-age")).cache).to.equal("miss");
    } finally {
      await server.close();
    }
  });

  test("sessions on the same stack share it, like tabs", async () => {
    const { server, session, get, hits } = await setup();
    try {
      await get("/max-age");
      const tab = testHyperjump(session.stack, { allow: [server.url] });
      expect(responseMeta(await tab.fetch(`${server.url}/max-age`)).cache).to.equal("hit");
      expect(hits("/max-age")).to.equal(1);
    } finally {
      await server.close();
    }
  });

  test("doesn't store hop-by-hop headers", async () => {
    const { server, store, get } = await setup();
    try {
      await get("/hop-by-hop");
      const [entry] = await store.match(`${server.url}/hop-by-hop`);
      const stored = new Headers(entry.headers);
      for (const name of ["connection", "keep-alive", "transfer-encoding", "x-private-hop"]) {
        expect(stored.has(name), `${name} isn't stored`).to.equal(false);
      }
      expect(stored.get("x-kept")).to.equal("1");
      expect(stored.get("content-length")).to.equal("4");
    } finally {
      await server.close();
    }
  });

  test("only http: and https: URLs are cached", async () => {
    const cache = new HttpCache(fetcher((request) => new Response(request.url, { headers: { "cache-control": "max-age=60" } })));
    const session = testHyperjump(cache, { allow: ["file:///project/", "urn:example:a"] });
    const urls = ["file:///project/a.json", "urn:example:a", "data:text/plain,hi"];
    for (const url of [...urls, ...urls]) {
      const response = await session.fetch(url);
      await response.text();
      await settle();
      expect(responseMeta(response).cache, url).to.equal("bypass");
    }
    expect(await cache.store.match("file:///project/a.json"), "nothing was stored").to.eql([]);
  });

  describe("the request headers that are stored", () => {
    test("are only the ones its Vary names, so credentials aren't kept with it", async () => {
      const cache = new HttpCache(fetcher((request) => new Response("hi", {
        headers: { "cache-control": "max-age=60", ...request.url.endsWith("/varies") ? { vary: "Accept-Language" } : {} }
      })));
      const session = testHyperjump(cache, { allow: ["https://a.test/"], headers: { "https://a.test/": { authorization: "Bearer secret" } } });
      const init = { headers: { "cookie": "session=secret", "accept-language": "en" } };

      for (const url of ["https://a.test/varies", "https://a.test/plain"]) {
        await (await session.fetch(url, init)).text();
      }
      await settle();

      const [varies] = await cache.store.match("https://a.test/varies");
      expect(varies.requestHeaders).to.eql([["accept-language", "en"]]);
      const [plain] = await cache.store.match("https://a.test/plain");
      expect(plain.requestHeaders).to.eql([]);
    });

    test("are the ones a 304's Vary names, from the request that revalidated it", async () => {
      let requests = 0;
      const cache = new HttpCache(fetcher((request) => requests++ === 0
        ? new Response("hi", { headers: { "cache-control": "no-cache", "etag": "\"1\"", "vary": "Accept" } })
        : new Response(null, { status: request.headers.has("if-none-match") ? 304 : 200, headers: { etag: "\"1\"", vary: "Accept, Accept-Language" } })));
      const session = testHyperjump(cache, { allow: ["https://a.test/"] });
      const init = { headers: { "accept": "text/plain", "accept-language": "en", "authorization": "Bearer secret" } };

      await (await session.fetch("https://a.test/", init)).text();
      await settle();
      const revalidated = await session.fetch("https://a.test/", init);
      await revalidated.text();
      await settle();

      expect(responseMeta(revalidated).cache).to.equal("revalidated");
      const [stored] = await cache.store.match("https://a.test/");
      expect(stored.requestHeaders).to.eql([["accept", "text/plain"], ["accept-language", "en"]]);
    });
  });

  describe("maxBodySize", () => {
    /**
     * A cacheable response without a `Content-Length`, whose body is 100
     * chunks of 1024 bytes, read only as they're pulled
     *
     * @type () => { stack: ReturnType<typeof fetcher>, pulled: () => number, cancelled: () => boolean }
     */
    const streamed = () => {
      let pulled = 0;
      let cancelled = false;
      const stack = fetcher(() => new Response(new ReadableStream({
        type: "bytes",
        pull: (controller) => {
          pulled++;
          controller.enqueue(new Uint8Array(1024));
          if (pulled === 100) {
            controller.close();
          }
        },
        cancel: () => {
          cancelled = true;
        }
      }), { headers: { "cache-control": "max-age=60" } }));
      return { stack, pulled: () => pulled, cancelled: () => cancelled };
    };

    test("a body bigger than maxBodySize isn't stored, and it's read only until it's bigger, without a Content-Length", async () => {
      const { stack, pulled, cancelled } = streamed();
      const cache = new HttpCache(stack, { maxBodySize: 4096 });
      const session = testHyperjump(cache, { allow: ["https://a.test/"] });

      // Like a response a caller doesn't use, so only the stored copy reads it
      const response = await session.fetch("https://a.test/big");
      await response.body?.cancel();
      await settle();

      expect(pulled()).to.be.lessThan(10);
      expect(cancelled()).to.equal(true);
      expect(await cache.store.match("https://a.test/big"), "nothing was stored").to.eql([]);
    });

    test("it's 16 MB by default", async () => {
      const megabyte = 1024 * 1024;
      const cache = new HttpCache(fetcher((request) => new Response(new Uint8Array(request.url.endsWith("/big") ? 16 * megabyte + 1 : 16 * megabyte), {
        headers: { "cache-control": "max-age=60" }
      })));
      const session = testHyperjump(cache, { allow: ["https://a.test/"] });

      for (const url of ["https://a.test/big", "https://a.test/limit"]) {
        await (await session.fetch(url)).arrayBuffer();
      }
      await settle();

      expect(await cache.store.match("https://a.test/big"), "one byte too big").to.eql([]);
      expect((await cache.store.match("https://a.test/limit")).length).to.equal(1);
    });

    test("a body within maxBodySize is stored, without a Content-Length", async () => {
      const { stack } = streamed();
      const cache = new HttpCache(stack, { maxBodySize: 200 * 1024 });
      const session = testHyperjump(cache, { allow: ["https://a.test/"] });

      await (await session.fetch("https://a.test/big")).arrayBuffer();
      await settle();

      const [stored] = await cache.store.match("https://a.test/big");
      expect(stored.body.byteLength).to.equal(100 * 1024);
    });
  });

  test("in a browser, it throws", () => {
    expect(() => browserHttpCache()).to.throw(/isn't supported in a browser/);
    expect(() => new BrowserHttpCache(defaultTransport())).to.throw(/isn't supported in a browser/);
  });

  test("a store that fails never fails a request", async () => {
    /** @type string[] */
    const errors = [];
    /** @type CacheStore */
    const broken = {
      match: () => Promise.reject(Error("disk on fire")),
      put: () => Promise.reject(Error("disk full")),
      delete: () => Promise.reject(Error("read-only"))
    };
    const { server, cache, get } = await setup({
      store: broken,
      onStoreError: (error, operation) => errors.push(`${operation}: ${/** @type Error */ (error).message}`)
    });
    try {
      expect((await get("/max-age")).body).to.equal("cached for a minute");
      await get("/item", { method: "POST", body: "b" });
      await cache.purge(`${server.url}/item`);
      expect(errors).to.eql(["match: disk on fire", "put: disk full", "delete: read-only", "delete: read-only"]);
    } finally {
      await server.close();
    }
  });

  describe("heuristic lifetimes", () => {
    test("come from Last-Modified", async () => {
      const { server, get, advance } = await setup();
      try {
        await get("/heuristic");
        advance(50);
        expect((await get("/heuristic")).cache).to.equal("hit");
        advance(60);
        expect((await get("/heuristic")).cache).to.equal("miss");
      } finally {
        await server.close();
      }
    });

    test("are a day for permanent redirects", async () => {
      const { server, get, advance, hits } = await setup({ manual: true });
      try {
        for (const path of ["/moved", "/moved-308"]) {
          await get(path);
          advance(60 * 60);
          expect((await get(path)).cache).to.equal("hit");
          expect(hits(path)).to.equal(1);
        }
        advance(24 * 60 * 60);
        await get("/moved");
        expect(hits("/moved"), "fetched again after a day").to.equal(2);
      } finally {
        await server.close();
      }
    });

    test("aren't given to temporary redirects, which aren't stored", async () => {
      const { server, get, hits } = await setup({ manual: true });
      try {
        await get("/temporary");
        await get("/temporary");
        expect(hits("/temporary")).to.equal(2);
      } finally {
        await server.close();
      }
    });

    test("don't replace a lifetime the response says", async () => {
      const { server, get, hits } = await setup({ manual: true });
      try {
        await get("/moved-max-age-0");
        await get("/moved-max-age-0");
        expect(hits("/moved-max-age-0")).to.equal(2);
      } finally {
        await server.close();
      }
    });

    test("for a permanent redirect win over Last-Modified, and can be turned off", async () => {
      {
        const { server, get, advance, hits } = await setup({ manual: true });
        try {
          await get("/moved-old");
          advance(2 * 24 * 60 * 60);
          await get("/moved-old");
          expect(hits("/moved-old")).to.equal(2);
        } finally {
          await server.close();
        }
      }
      {
        const { server, get, advance, hits } = await setup({ manual: true, permanentRedirectLifetime: 0 });
        try {
          await get("/moved");
          await get("/moved");
          expect(hits("/moved"), "no lifetime without Last-Modified").to.equal(2);
          await get("/moved-old");
          advance(2 * 24 * 60 * 60);
          await get("/moved-old");
          expect(hits("/moved-old"), "back to Last-Modified").to.equal(1);
        } finally {
          await server.close();
        }
      }
    });

    test("can be the application's, asked first", async () => {
      const { server, get, advance, hits } = await setup({
        manual: true,
        heuristic: ({ status, url }) => status === 404 ? 60 : url.endsWith("/moved") ? 10 : undefined
      });
      try {
        await get("/missing");
        advance(30);
        const second = await get("/missing");
        expect(second.cache).to.equal("hit");
        expect(second.body).to.equal("not here");
        expect(hits("/missing")).to.equal(1);

        await get("/moved");
        advance(20);
        await get("/moved");
        expect(hits("/moved"), "10s instead of a day").to.equal(2);
      } finally {
        await server.close();
      }
    });
  });

  test("can be composed into a stack", async () => {
    const server = await startServer((request, response) => routes["/max-age"](request, response));
    try {
      const session = testHyperjump(compose(httpCache())(defaultTransport()), { allow: [server.url] });
      await (await session.fetch(`${server.url}/a`)).text();
      await settle();
      expect(responseMeta(await session.fetch(`${server.url}/a`)).cache).to.equal("hit");
    } finally {
      await server.close();
    }
  });
});
