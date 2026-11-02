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
