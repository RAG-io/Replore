import MiniSearch from "minisearch";
import { githubByokHeaders } from "./byok";

export interface SearchIndexFile {
  path: string;
  size: number;
  lang: string | null;
}

export interface SearchIndexSymbol {
  name: string;
  kind: string;
  fileIndex: number;
  start: number;
  end: number;
  exported: boolean;
}

export interface SearchIndexPayload {
  owner: string;
  repo: string;
  sha: string;
  mode: "full" | "light";
  fileCount: number;
  symbolCount: number;
  truncated: boolean;
  files: SearchIndexFile[];
  symbols: SearchIndexSymbol[];
}

export interface PaletteFileResult {
  kind: "file";
  path: string;
  size: number;
  lang: string | null;
}

export interface PaletteSymbolResult {
  kind: "symbol";
  name: string;
  symbolKind: string;
  path: string;
  start: number;
  end: number;
  exported: boolean;
}

type PaletteDocument =
  | { id: string; type: "file"; path: string; name: string; size: number; lang: string; start: number; end: number }
  | {
      id: string;
      type: "symbol";
      path: string;
      name: string;
      symbolKind: string;
      size: number;
      lang: string;
      start: number;
      end: number;
    };

export interface PaletteIndex {
  mini: MiniSearch<PaletteDocument>;
  files: SearchIndexFile[];
}

export function buildPaletteIndex(payload: SearchIndexPayload): PaletteIndex {
  const mini = new MiniSearch<PaletteDocument>({
    idField: "id",
    fields: ["path", "name", "symbolKind"],
    storeFields: ["type", "path", "name", "symbolKind", "size", "lang", "start", "end"],
    searchOptions: {
      prefix: true,
      fuzzy: 0.2,
      boost: { name: 3, path: 2 },
    },
  });

  const documents: PaletteDocument[] = payload.files.map((file) => ({
    id: `file:${file.path}`,
    type: "file",
    path: file.path,
    name: file.path.split("/").pop() ?? file.path,
    size: file.size,
    lang: file.lang ?? "",
    start: 0,
    end: 0,
  }));

  for (const symbol of payload.symbols) {
    const file = payload.files[symbol.fileIndex];
    if (!file) continue;
    documents.push({
      id: `symbol:${file.path}:${symbol.name}:${symbol.start}:${symbol.kind}`,
      type: "symbol",
      path: file.path,
      name: symbol.name,
      symbolKind: symbol.kind,
      size: 0,
      lang: file.lang ?? "",
      start: symbol.start,
      end: symbol.end,
    });
  }

  mini.addAll(documents);
  return { mini, files: payload.files };
}

const FILE_LIMIT = 8;
const SYMBOL_LIMIT = 8;

export function searchPalette(
  index: PaletteIndex,
  query: string
): { files: PaletteFileResult[]; symbols: PaletteSymbolResult[] } {
  const trimmed = query.trim();
  if (!trimmed) return { files: [], symbols: [] };

  const results = index.mini.search(trimmed, { prefix: true, fuzzy: 0.2 });
  const files: PaletteFileResult[] = [];
  const symbols: PaletteSymbolResult[] = [];

  for (const result of results) {
    const type = result.type as "file" | "symbol" | undefined;
    const path = result.path as string | undefined;
    if (!path) continue;

    if (type === "file" && files.length < FILE_LIMIT) {
      files.push({
        kind: "file",
        path,
        size: Number(result.size ?? 0),
        lang: (result.lang as string) || null,
      });
      continue;
    }

    if (type === "symbol" && symbols.length < SYMBOL_LIMIT) {
      symbols.push({
        kind: "symbol",
        name: String(result.name ?? ""),
        symbolKind: String(result.symbolKind ?? ""),
        path,
        start: Number(result.start ?? 1),
        end: Number(result.end ?? result.start ?? 1),
        exported: false,
      });
    }

    if (files.length >= FILE_LIMIT && symbols.length >= SYMBOL_LIMIT) break;
  }

  return { files, symbols };
}

export async function fetchSearchIndex(
  owner: string,
  repo: string,
  sha?: string | null,
  signal?: AbortSignal
): Promise<SearchIndexPayload> {
  const query = sha ? `?sha=${encodeURIComponent(sha)}` : "";
  const response = await fetch(
    `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/search-index${query}`,
    { signal, headers: githubByokHeaders() }
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null;
    throw new Error(payload?.error?.message ?? "The search index is not available.");
  }
  return (await response.json()) as SearchIndexPayload;
}
