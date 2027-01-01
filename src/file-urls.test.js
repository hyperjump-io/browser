import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chdir, cwd } from "node:process";
import { pathToFileURL } from "node:url";
import { describe, test, beforeEach, afterEach, expect } from "vitest";
import { relativeFileUrl } from "./file-urls.js";

const workingDirectory = pathToFileURL(cwd()).href;

describe("relativeFileUrl", () => {
  test("a file in the working directory", () => {
    expect(relativeFileUrl(`${workingDirectory}/data/a.json`)).to.equal("data/a.json");
    expect(relativeFileUrl(`${workingDirectory}/data/a.json#/b`)).to.equal("data/a.json#/b");
  });

  test("a file outside the working directory", () => {
    expect(relativeFileUrl(new URL(`${workingDirectory}/../other/a.json`).href)).to.equal("../other/a.json");
  });

  test("the working directory", () => {
    expect(relativeFileUrl(`${workingDirectory}/`)).to.equal("./");
  });

  test("a file on another host is as it is", () => {
    expect(relativeFileUrl("file://example.com/a.json")).to.equal("file://example.com/a.json");
  });

  test("something that isn't a file URL is as it is", () => {
    expect(relativeFileUrl("https://example.com/a#/b")).to.equal("https://example.com/a#/b");
  });

  describe("a working directory with characters a URL can have either way", () => {
    const original = cwd();
    /** @type string */
    let parent;
    /** @type string */
    let directory;

    beforeEach(async () => {
      parent = await realpath(await mkdtemp(join(tmpdir(), "file-urls-")));
      directory = join(parent, "my~folder [1]");
      await mkdir(directory);
      chdir(directory);
    });

    afterEach(async () => {
      chdir(original);
      await rm(parent, { recursive: true });
    });

    test("encoded, as Node.js does", () => {
      expect(relativeFileUrl(pathToFileURL(join(directory, "a.json")).href)).to.equal("a.json");
      expect(relativeFileUrl(pathToFileURL(join(parent, "a.json")).href)).to.equal("../a.json");
    });

    test("not encoded, as the URL parser leaves them", () => {
      const url = new URL("my~folder [1]/a.json", `${pathToFileURL(parent).href}/`).href;
      expect(url).to.contain("my~folder%20[1]");
      expect(relativeFileUrl(url)).to.equal("a.json");
    });

    test("another folder that isn't percent-encoded", () => {
      expect(relativeFileUrl(`${pathToFileURL(parent).href}/100%/a.json`)).to.equal("../100%/a.json");
    });
  });
});
