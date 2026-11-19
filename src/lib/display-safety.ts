const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "svg",
  "avif",
  "bmp",
  "tiff",
  "ai",
  "psd",
  "eps",
  "sketch",
  "fig",
  "xcf",
  "mp4",
  "webm",
  "mov",
  "avi",
  "mp3",
  "wav",
  "ogg",
  "flac",
  "pdf",
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "wasm",
  "bin",
  "exe",
  "dll",
  "so",
  "dylib",
  "class",
  "jar",
  "o",
  "a",
  "lib",
  "ttf",
  "otf",
  "woff",
  "woff2",
  "eot",
]);

/** Binary files are never rendered as code, even when they contain text. */
export function isBinaryFilePath(path: string): boolean {
  const fileName = path.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
  if (!fileName.includes(".")) return false;
  const extension = fileName.split(".").pop() ?? "";
  return BINARY_EXTENSIONS.has(extension);
}

/** A NUL byte is the practical signal that a file is not safe to display. */
export function looksBinaryContent(content: string): boolean {
  return content.includes("\u0000");
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
