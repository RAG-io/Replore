/**
 * GitHub linguist colours for language dots and overview bars.
 * Unknown languages fall back to a deterministic hue derived from the name.
 */
export const LANGUAGE_COLORS: Record<string, string> = {
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  Python: "#3572A5",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Rust: "#dea584",
  Go: "#00ADD8",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Java: "#b07219",
  PHP: "#4F5D95",
  Ruby: "#701516",
  Swift: "#F05138",
  Kotlin: "#A97BFF",
  Dart: "#00B4AB",
  Shell: "#89e051",
  Bash: "#89e051",
  PowerShell: "#012456",
  Markdown: "#083fa1",
  MDX: "#fcb32c",
  JSON: "#292929",
  YAML: "#cb171e",
  TOML: "#9c4221",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Lua: "#000080",
  GraphQL: "#e10098",
  Dockerfile: "#384d54",
  SCSS: "#c6538c",
  Sass: "#a53b70",
  Less: "#1d365d",
  SQL: "#e38c00",
  Makefile: "#427819",
  Zig: "#ec915c",
  Scala: "#c22d40",
  Elixir: "#6e4a7e",
  Erlang: "#B83998",
  Haskell: "#5e5086",
  Clojure: "#db5855",
  R: "#198CE7",
  Julia: "#a270ba",
  Perl: "#0298c3",
  Objective_C: "#438eff",
  "Objective-C": "#438eff",
  Assembly: "#6E4C13",
  Nix: "#7e7eff",
  HCL: "#844FBA",
  Terraform: "#844FBA",
  Groovy: "#4298b8",
  Solidity: "#AA6746",
  Astro: "#ff5a03",
  Jupyter_Notebook: "#DA5B0B",
  "Jupyter Notebook": "#DA5B0B",
};

export function languageColor(language: string): string {
  const known = LANGUAGE_COLORS[language];
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < language.length; i++) {
    hash = language.charCodeAt(i) + ((hash << 5) - hash);
  }
  return `hsl(${Math.abs(hash % 360)}, 65%, 55%)`;
}
