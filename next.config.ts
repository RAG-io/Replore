import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["web-tree-sitter", "tree-sitter-wasms"],
  devIndicators: false,
  /**
   * WASM output tracing (Phase 4, spec §15.2).
   *
   * web-tree-sitter and tree-sitter-wasms use dynamic fs.readFileSync/fs.existsSync
   * paths that Next's file-tracing heuristic cannot follow statically.  We tell it
   * explicitly which files to include in the serverless bundle so that every route
   * that calls parseSourceFile() (open, digest, …) finds the .wasm files at runtime.
   *
   * The glob matches pnpm's hoisted AND non-hoisted (sylink-resolved) locations.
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
