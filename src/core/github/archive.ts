import zlib from "node:zlib";
import tar from "tar-stream";
import { env } from "../config/env";
import { shouldIgnorePath } from "../indexer/filters";
import { isMetaFile } from "../indexer/meta-files";

export interface StreamedFileEntry {
  path: string;
  size: number;
  content: string;
  isMeta: boolean;
}

export async function streamRepoTarball(
  owner: string,
  repo: string,
  commitSha: string,
  token?: string,
  onFile?: (file: StreamedFileEntry) => Promise<void> | void,
  plannedPaths?: Set<string>,
  options?: { maxFileBytes?: number }
): Promise<{ totalFiles: number; totalBytes: number }> {
  const authToken = token || env.GITHUB_SERVER_PAT;

  // 1. Fetch tarball endpoint with manual redirect
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/tarball/${commitSha}`;
  const initHeaders: Record<string, string> = {
    "User-Agent": "Replore/1.0",
    Accept: "application/vnd.github.v3+json",
  };
  if (authToken) {
    initHeaders["Authorization"] = `Bearer ${authToken}`;
  }

  const res = await fetch(apiUrl, {
    method: "GET",
    headers: initHeaders,
    redirect: "manual",
  });

  if (res.status === 403) {
    throw new Error(
      "GITHUB_RATE_LIMITED: GitHub is busy right now — try again later or add your own token in Settings."
    );
  }

  let downloadUrl = apiUrl;
  let currentHeaders: Record<string, string> | undefined = initHeaders;
  let currentRes = res;
  let redirectCount = 0;

  while (
    (currentRes.status === 301 ||
      currentRes.status === 302 ||
      currentRes.status === 307 ||
      currentRes.status === 308) &&
    redirectCount < 5
  ) {
    redirectCount++;
    const loc = currentRes.headers.get("location");
    if (!loc) {
      throw new Error("ARCHIVE_FAILED: Missing redirect Location header from GitHub API");
    }

    const parsedLoc = new URL(loc);
    // Security check: validate host is trusted GitHub host (SSRF prevention)
    if (
      !parsedLoc.hostname.endsWith(".github.com") &&
      parsedLoc.hostname !== "github.com"
    ) {
      throw new Error(`SECURITY_ERROR: Untrusted redirect host: ${parsedLoc.hostname}`);
    }

    downloadUrl = loc;
    // When redirected to codeload, strip Authorization header as per GitHub specification
    if (parsedLoc.hostname === "codeload.github.com") {
      currentHeaders = undefined;
    }

    currentRes = await fetch(downloadUrl, {
      method: "GET",
      headers: currentHeaders,
      redirect: "manual",
    });
  }

  const codeloadRes = currentRes;
  if (!codeloadRes.ok || !codeloadRes.body) {
    throw new Error(`ARCHIVE_FAILED: Failed to download archive from GitHub (HTTP ${codeloadRes.status})`);
  }

  // Check Content-Length against compressed cap
  const contentLength = codeloadRes.headers.get("content-length");
  const maxArchiveBytes = env.MAX_ARCHIVE_MB * 1024 * 1024;
  if (contentLength && parseInt(contentLength, 10) > maxArchiveBytes) {
    throw new Error(`ARCHIVE_TOO_LARGE: Content-Length (${contentLength}) exceeds MAX_ARCHIVE_MB=${env.MAX_ARCHIVE_MB}`);
  }

  return new Promise((resolve, reject) => {
    const extract = tar.extract();
    const gunzip = zlib.createGunzip();

    let totalEntries = 0;
    let totalBytes = 0;
    let compressedBytes = 0;
    const maxEntries = env.MAX_TAR_ENTRIES;
    const maxBytes = env.MAX_UNCOMPRESSED_MB * 1024 * 1024;
    const maxFileBytes = options?.maxFileBytes ?? env.MAX_FILE_KB * 1024;

    extract.on("entry", async (header, stream, next) => {
      // A fatal cap error destroys the extractor while entries are mid-stream,
      // which can also emit an error on the entry stream. The extractor's own
      // error handler rejects the promise, so keep the per-entry error from
      // becoming an unhandled exception.
      stream.on("error", () => {});

      totalEntries++;
      if (totalEntries > maxEntries) {
        stream.resume();
        extract.destroy(new Error(`ARCHIVE_TOO_LARGE: Exceeded max tar entries (${maxEntries})`));
        return;
      }

      // Count every tar body, including ignored and oversized entries. Otherwise
      // a large ignored binary could bypass the uncompressed archive cap.
      stream.on("data", (chunk: unknown) => {
        totalBytes += Buffer.byteLength(chunk as Uint8Array);
        if (totalBytes > maxBytes) {
          extract.destroy(new Error(`ARCHIVE_TOO_LARGE: Exceeded max uncompressed bytes (${maxBytes})`));
        }
      });

      // Strip top-level directory (e.g. "facebook-react-abc123/")
      const rawPath = header.name;
      const slashIdx = rawPath.indexOf("/");
      if (slashIdx === -1 || header.type !== "file") {
        stream.resume();
        next();
        return;
      }

      const filePath = rawPath.slice(slashIdx + 1);

      // Zip-slip protection: reject paths containing ".." or starting with "/"
      if (filePath.includes("..") || filePath.startsWith("/")) {
        stream.resume();
        next();
        return;
      }

      // Plan-first extraction: if planned paths set provided, only extract planned files
      if (plannedPaths && !plannedPaths.has(filePath)) {
        stream.resume();
        next();
        return;
      }

      // Check filters
      if (shouldIgnorePath(filePath) || header.size > maxFileBytes) {
        stream.resume();
        next();
        return;
      }

      const isMeta = isMetaFile(filePath);
      const chunks: Buffer[] = [];

      stream.on("data", (chunk: unknown) => {
        const buf = Buffer.from(chunk as Uint8Array);
        chunks.push(buf);
      });

      stream.on("end", async () => {
        const buffer = Buffer.concat(chunks);
        // UTF-8 check (skip binary with NUL bytes)
        if (!buffer.includes(0)) {
          const content = buffer.toString("utf-8");
          if (onFile) {
            try {
              await onFile({
                path: filePath,
                size: header.size,
                content,
                isMeta,
              });
            } catch {
              // ignore single file callback error
            }
          }
        }
        next();
      });

      stream.on("error", (err) => {
        next(err);
      });
    });

    extract.on("finish", () => {
      resolve({ totalFiles: totalEntries, totalBytes });
    });

    extract.on("error", (err) => {
      reject(err);
    });

    gunzip.on("error", (err) => {
      reject(err);
    });

    // Stream Web ReadableStream to Node Writable via Reader
    const reader = codeloadRes.body!.getReader();
    async function pump() {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            gunzip.end();
            break;
          }
          if (value) {
            compressedBytes += value.length;
            if (compressedBytes > maxArchiveBytes) {
              const err = new Error(
                `ARCHIVE_TOO_LARGE: Compressed archive exceeded cap (${maxArchiveBytes} bytes)`
              );
              try { await reader.cancel(); } catch { /* ignore */ }
              gunzip.destroy(err);
              extract.destroy(err);
              return;
            }
            gunzip.write(Buffer.from(value));
          }
        }
      } catch (err) {
        gunzip.destroy(err as Error);
      }
    }

    gunzip.pipe(extract);
    pump();
  });
}
