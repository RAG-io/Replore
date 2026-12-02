import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import tar from "tar-stream";

const envMock = vi.hoisted(() => ({
  GITHUB_SERVER_PAT: "server-token",
  MAX_ARCHIVE_MB: 1,
  MAX_UNCOMPRESSED_MB: 8,
  MAX_TAR_ENTRIES: 100,
  MAX_FILE_KB: 4,
}));

vi.mock("../src/core/config/env", () => ({ env: envMock }));

import { streamRepoTarball, type StreamedFileEntry } from "../src/core/github/archive";

interface ArchiveEntry {
  name: string;
  content: string | Buffer;
}

function buildArchive(entries: ArchiveEntry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pack = tar.pack();
    const chunks: Buffer[] = [];
    pack.on("data", (chunk: unknown) => {
      chunks.push(chunk as Buffer);
    });
    pack.on("error", reject);
    pack.on("end", () => resolve(zlib.gzipSync(Buffer.concat(chunks))));
    for (const entry of entries) pack.entry({ name: entry.name }, entry.content);
    pack.finalize();
  });
}

function serveArchive(archive: Buffer) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://api.github.com/repos/")) {
      return new Response(null, {
        status: 302,
        headers: { location: "https://codeload.github.com/acme/project/tar.gz/abc123" },
      });
    }
    return new Response(Readable.toWeb(Readable.from(archive)) as unknown as ReadableStream, {
      status: 200,
      headers: { "content-length": String(archive.length) },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  envMock.MAX_ARCHIVE_MB = 1;
  envMock.MAX_UNCOMPRESSED_MB = 8;
  envMock.MAX_TAR_ENTRIES = 100;
  envMock.MAX_FILE_KB = 4;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("repository archive extraction", () => {
  it("skips zip-slip paths, absolute paths, ignored directories, binaries and oversized files", async () => {
    const archive = await buildArchive([
      { name: "acme-project-abc/src/good.ts", content: "export const answer = 42;\n" },
      { name: "acme-project-abc/../evil.ts", content: "export const escaped = true;\n" },
      { name: "acme-project-abc//abs/evil.ts", content: "export const absolute = true;\n" },
      { name: "acme-project-abc/node_modules/pkg/index.js", content: "module.exports = 1;\n" },
      { name: "acme-project-abc/src/binary.dat", content: Buffer.from([0, 1, 2, 3]) },
      { name: "acme-project-abc/src/big.ts", content: "x".repeat(5 * 1024) },
    ]);
    serveArchive(archive);

    const files: StreamedFileEntry[] = [];
    const result = await streamRepoTarball("acme", "project", "abc123", undefined, (file) => {
      files.push(file);
    });

    expect(files.map((file) => file.path)).toEqual(["src/good.ts"]);
    expect(files[0]!.content).toContain("answer = 42");
    expect(result.totalFiles).toBe(6);
  });

  it("extracts only planned paths when a plan is supplied", async () => {
    const archive = await buildArchive([
      { name: "acme-project-abc/src/keep.ts", content: "export const keep = 1;\n" },
      { name: "acme-project-abc/src/drop.ts", content: "export const drop = 1;\n" },
    ]);
    serveArchive(archive);

    const files: StreamedFileEntry[] = [];
    await streamRepoTarball(
      "acme",
      "project",
      "abc123",
      undefined,
      (file) => {
        files.push(file);
      },
      new Set(["src/keep.ts"])
    );

    expect(files.map((file) => file.path)).toEqual(["src/keep.ts"]);
  });

  it("aborts when the archive exceeds the entry cap", async () => {
    envMock.MAX_TAR_ENTRIES = 2;
    const archive = await buildArchive([
      { name: "acme-project-abc/a.ts", content: "a" },
      { name: "acme-project-abc/b.ts", content: "b" },
      { name: "acme-project-abc/c.ts", content: "c" },
    ]);
    serveArchive(archive);

    await expect(streamRepoTarball("acme", "project", "abc123")).rejects.toThrow(
      /Exceeded max tar entries/
    );
  });

  it("aborts when uncompressed bytes exceed the cap, even for skipped entries", async () => {
    envMock.MAX_UNCOMPRESSED_MB = 1;
    envMock.MAX_FILE_KB = 10_000;
    const archive = await buildArchive([
      { name: "acme-project-abc/blob-one.bin", content: Buffer.alloc(700 * 1024) },
      { name: "acme-project-abc/blob-two.bin", content: Buffer.alloc(700 * 1024) },
    ]);
    serveArchive(archive);

    await expect(streamRepoTarball("acme", "project", "abc123")).rejects.toThrow(
      /Exceeded max uncompressed bytes/
    );
  });

  it("rejects a compressed archive whose Content-Length exceeds the cap", async () => {
    envMock.MAX_ARCHIVE_MB = 0.00001;
    const archive = await buildArchive([{ name: "acme-project-abc/a.ts", content: "a" }]);
    serveArchive(archive);

    await expect(streamRepoTarball("acme", "project", "abc123")).rejects.toThrow(
      /ARCHIVE_TOO_LARGE/
    );
  });

  it("refuses a redirect away from GitHub", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://evil.example/archive.tgz" },
          })
      )
    );

    await expect(streamRepoTarball("acme", "project", "abc123")).rejects.toThrow(
      /Untrusted redirect host/
    );
  });
});
