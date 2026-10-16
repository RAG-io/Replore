import MiniSearch from "minisearch";
import type { ParsedFileResult } from "./parser";

export interface SearchDoc {
  id: string;
  path: string;
  symbols: string;
}

export function buildMiniSearchIndex(files: ParsedFileResult[]): MiniSearch<SearchDoc> {
  const miniSearch = new MiniSearch<SearchDoc>({
    fields: ["path", "symbols"],
    storeFields: ["path"],
    searchOptions: {
      prefix: true,
      fuzzy: 0.2,
      boost: { path: 2 },
    },
  });

  const docs: SearchDoc[] = files.map((file, idx) => ({
    id: `${idx}_${file.path}`,
    path: file.path,
    symbols: file.symbols.map((s) => s.name).join(" "),
  }));

  miniSearch.addAll(docs);
  return miniSearch;
}

export function searchLexical(index: MiniSearch<SearchDoc>, query: string, limit = 100): string[] {
  const results = index.search(query);
  return results.slice(0, limit).map((r) => r.path);
}
