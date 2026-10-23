import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["web-tree-sitter", "tree-sitter-wasms"],
  devIndicators: false,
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
        source: "/app/codebase",
        destination: "/app/explore",
        permanent: false,
      },
      {
        source: "/app/analysis",
        destination: "/app/explore",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
