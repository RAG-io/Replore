import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["web-tree-sitter", "tree-sitter-wasms"],
  devIndicators: false,
  /**
   * WASM output tracing.
   *
   * web-tree-sitter and tree-sitter-wasms resolve their grammar files through
   * dynamic fs.readFileSync/fs.existsSync paths, which file tracing cannot follow
   * statically. These globs include the grammar binaries in every route that
   * parses source files, covering both hoisted and pnpm symlinked locations.
   *
   * After `pnpm build`, verify with:
   *   cat .next/server/app/api/repos/\[owner\]/\[repo\]/open/route.js.nft.json | jq '.files|map(select(test("wasm")))'
   */
  outputFileTracingIncludes: {
    // Routes that call the indexer / parser
    // Use a route glob rather than literal dynamic-segment brackets; Next
    // matches these keys with picomatch against normalized app routes.
    "/api/repos/*": [
      "./node_modules/web-tree-sitter/**/*.wasm",
      "./node_modules/tree-sitter-wasms/out/*.wasm",
      "./node_modules/.pnpm/**/tree-sitter-wasms/out/*.wasm",
      "./node_modules/.pnpm/**/web-tree-sitter/**/*.wasm",
    ],
    "/api/chat": [
      "./node_modules/web-tree-sitter/**/*.wasm",
      "./node_modules/tree-sitter-wasms/out/*.wasm",
      "./node_modules/.pnpm/**/tree-sitter-wasms/out/*.wasm",
      "./node_modules/.pnpm/**/web-tree-sitter/**/*.wasm",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    return [
      {
        source: "/app/settings",
        destination: "/settings",
        permanent: false,
      },
      {
        source: "/app/chat",
        destination: "/app",
        permanent: false,
      },
      {
        source: "/app/explore",
        destination: "/app",
        permanent: false,
      },
      {
        source: "/app/analysis",
        destination: "/app",
        permanent: false,
      },
      {
        source: "/app/codebase",
        destination: "/app",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
