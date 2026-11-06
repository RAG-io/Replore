/**
 * Replore — Stack detection map (Phase 4, spec 8.2).
 * ≥ 100 curated entries mapping dependency / file-presence names to
 * { label, category, evidence }.
 * Categories: language/runtime | framework | ui | styling | state |
 *   database/orm | testing | build | linting | infra/ci | ai/ml
 */

export type StackCategory =
  | "language/runtime"
  | "framework"
  | "ui"
  | "styling"
  | "state"
  | "database/orm"
  | "testing"
  | "build"
  | "linting"
  | "infra/ci"
  | "ai/ml";

export interface StackEntry {
  label: string;
  category: StackCategory;
}

/** Dependency name → { label, category } */
export const DEPENDENCY_STACK_MAP: Record<string, StackEntry> = {
  // ── Runtimes / Languages ──────────────────────────────────────────────────
  "node": { label: "Node.js", category: "language/runtime" },
  "typescript": { label: "TypeScript", category: "language/runtime" },
  "tsx": { label: "tsx", category: "language/runtime" },
  "ts-node": { label: "ts-node", category: "language/runtime" },
  "bun": { label: "Bun", category: "language/runtime" },
  "deno": { label: "Deno", category: "language/runtime" },

  // ── Web Frameworks ────────────────────────────────────────────────────────
  "next": { label: "Next.js", category: "framework" },
  "nuxt": { label: "Nuxt.js", category: "framework" },
  "remix": { label: "Remix", category: "framework" },
  "@remix-run/react": { label: "Remix", category: "framework" },
  "astro": { label: "Astro", category: "framework" },
  "sveltekit": { label: "SvelteKit", category: "framework" },
  "@sveltejs/kit": { label: "SvelteKit", category: "framework" },
  "gatsby": { label: "Gatsby", category: "framework" },
  "express": { label: "Express", category: "framework" },
  "fastify": { label: "Fastify", category: "framework" },
  "koa": { label: "Koa", category: "framework" },
  "hono": { label: "Hono", category: "framework" },
  "nestjs": { label: "NestJS", category: "framework" },
  "@nestjs/core": { label: "NestJS", category: "framework" },
  "django": { label: "Django", category: "framework" },
  "flask": { label: "Flask", category: "framework" },
  "fastapi": { label: "FastAPI", category: "framework" },
  "starlette": { label: "Starlette", category: "framework" },
  "aiohttp": { label: "aiohttp", category: "framework" },
  "actix-web": { label: "Actix Web", category: "framework" },
  "axum": { label: "Axum", category: "framework" },
  "warp": { label: "Warp", category: "framework" },
  "gin": { label: "Gin", category: "framework" },
  "echo": { label: "Echo", category: "framework" },
  "fiber": { label: "Fiber", category: "framework" },
  "spring-boot": { label: "Spring Boot", category: "framework" },
  "rails": { label: "Rails", category: "framework" },
  "sinatra": { label: "Sinatra", category: "framework" },

  // ── UI Libraries ──────────────────────────────────────────────────────────
  "react": { label: "React", category: "ui" },
  "react-dom": { label: "React DOM", category: "ui" },
  "vue": { label: "Vue.js", category: "ui" },
  "svelte": { label: "Svelte", category: "ui" },
  "solid-js": { label: "Solid.js", category: "ui" },
  "preact": { label: "Preact", category: "ui" },
  "angular": { label: "Angular", category: "ui" },
  "@angular/core": { label: "Angular", category: "ui" },
  "qwik": { label: "Qwik", category: "ui" },
  "@builder.io/qwik": { label: "Qwik", category: "ui" },
  "lit": { label: "Lit", category: "ui" },
  "alpinejs": { label: "Alpine.js", category: "ui" },
  "@radix-ui/react-dialog": { label: "Radix UI", category: "ui" },
  "@headlessui/react": { label: "Headless UI", category: "ui" },
  "shadcn": { label: "shadcn/ui", category: "ui" },
  "lucide-react": { label: "Lucide Icons", category: "ui" },
  "react-icons": { label: "React Icons", category: "ui" },
  "@heroicons/react": { label: "Heroicons", category: "ui" },

  // ── Styling ───────────────────────────────────────────────────────────────
  "tailwindcss": { label: "Tailwind CSS", category: "styling" },
  "postcss": { label: "PostCSS", category: "styling" },
  "sass": { label: "Sass", category: "styling" },
  "styled-components": { label: "Styled Components", category: "styling" },
  "@emotion/react": { label: "Emotion", category: "styling" },
  "stitches": { label: "Stitches", category: "styling" },
  "vanilla-extract": { label: "Vanilla Extract", category: "styling" },
  "@vanilla-extract/css": { label: "Vanilla Extract", category: "styling" },
  "bootstrap": { label: "Bootstrap", category: "styling" },
  "bulma": { label: "Bulma", category: "styling" },
  "unocss": { label: "UnoCSS", category: "styling" },
  "windicss": { label: "Windi CSS", category: "styling" },

  // ── State Management ──────────────────────────────────────────────────────
  "redux": { label: "Redux", category: "state" },
  "@reduxjs/toolkit": { label: "Redux Toolkit", category: "state" },
  "zustand": { label: "Zustand", category: "state" },
  "jotai": { label: "Jotai", category: "state" },
  "recoil": { label: "Recoil", category: "state" },
  "mobx": { label: "MobX", category: "state" },
  "valtio": { label: "Valtio", category: "state" },
  "xstate": { label: "XState", category: "state" },
  "@tanstack/react-query": { label: "TanStack Query", category: "state" },
  "swr": { label: "SWR", category: "state" },
  "pinia": { label: "Pinia", category: "state" },
  "vuex": { label: "Vuex", category: "state" },

  // ── Database / ORM ────────────────────────────────────────────────────────
  "drizzle-orm": { label: "Drizzle ORM", category: "database/orm" },
  "prisma": { label: "Prisma", category: "database/orm" },
  "@prisma/client": { label: "Prisma", category: "database/orm" },
  "typeorm": { label: "TypeORM", category: "database/orm" },
  "sequelize": { label: "Sequelize", category: "database/orm" },
  "mongoose": { label: "Mongoose", category: "database/orm" },
  "knex": { label: "Knex.js", category: "database/orm" },
  "mikro-orm": { label: "MikroORM", category: "database/orm" },
  "@mikro-orm/core": { label: "MikroORM", category: "database/orm" },
  "pg": { label: "PostgreSQL (pg)", category: "database/orm" },
  "mysql2": { label: "MySQL2", category: "database/orm" },
  "better-sqlite3": { label: "SQLite", category: "database/orm" },
  "redis": { label: "Redis (ioredis)", category: "database/orm" },
  "ioredis": { label: "Redis (ioredis)", category: "database/orm" },
  "@upstash/redis": { label: "Upstash Redis", category: "database/orm" },
  "@neondatabase/serverless": { label: "Neon Postgres", category: "database/orm" },
  "sqlalchemy": { label: "SQLAlchemy", category: "database/orm" },
  "peewee": { label: "Peewee", category: "database/orm" },
  "diesel": { label: "Diesel (Rust ORM)", category: "database/orm" },
  "sea-orm": { label: "SeaORM", category: "database/orm" },
  "gorm": { label: "GORM", category: "database/orm" },
  "mongodb": { label: "MongoDB", category: "database/orm" },

  // ── Testing ───────────────────────────────────────────────────────────────
  "vitest": { label: "Vitest", category: "testing" },
  "jest": { label: "Jest", category: "testing" },
  "mocha": { label: "Mocha", category: "testing" },
  "jasmine": { label: "Jasmine", category: "testing" },
  "ava": { label: "AVA", category: "testing" },
  "tap": { label: "node-tap", category: "testing" },
  "playwright": { label: "Playwright", category: "testing" },
  "@playwright/test": { label: "Playwright", category: "testing" },
  "cypress": { label: "Cypress", category: "testing" },
  "puppeteer": { label: "Puppeteer", category: "testing" },
  "storybook": { label: "Storybook", category: "testing" },
  "@storybook/react": { label: "Storybook", category: "testing" },
  "testing-library": { label: "Testing Library", category: "testing" },
  "@testing-library/react": { label: "Testing Library", category: "testing" },
  "msw": { label: "MSW (Mock Service Worker)", category: "testing" },
  "pytest": { label: "pytest", category: "testing" },
  "unittest2": { label: "unittest", category: "testing" },
  "hypothesis": { label: "Hypothesis", category: "testing" },

  // ── Build Tooling ─────────────────────────────────────────────────────────
  "vite": { label: "Vite", category: "build" },
  "webpack": { label: "Webpack", category: "build" },
  "rollup": { label: "Rollup", category: "build" },
  "esbuild": { label: "esbuild", category: "build" },
  "parcel": { label: "Parcel", category: "build" },
  "turbopack": { label: "Turbopack", category: "build" },
  "turborepo": { label: "Turborepo", category: "build" },
  "nx": { label: "Nx", category: "build" },
  "@nx/workspace": { label: "Nx", category: "build" },
  "lerna": { label: "Lerna", category: "build" },
  "tsup": { label: "tsup", category: "build" },
  "pkgroll": { label: "pkgroll", category: "build" },
  "microbundle": { label: "Microbundle", category: "build" },
  "poetry": { label: "Poetry", category: "build" },
  "hatch": { label: "Hatch", category: "build" },
  "maturin": { label: "Maturin", category: "build" },
  "cargo": { label: "Cargo", category: "build" },

  // ── Linting / Formatting ──────────────────────────────────────────────────
  "eslint": { label: "ESLint", category: "linting" },
  "prettier": { label: "Prettier", category: "linting" },
  "biome": { label: "Biome", category: "linting" },
  "oxlint": { label: "Oxlint", category: "linting" },
  "stylelint": { label: "Stylelint", category: "linting" },
  "pylint": { label: "Pylint", category: "linting" },
  "flake8": { label: "flake8", category: "linting" },
  "black": { label: "Black", category: "linting" },
  "mypy": { label: "mypy", category: "linting" },
  "ruff": { label: "Ruff", category: "linting" },
  "clippy": { label: "Clippy", category: "linting" },
  "rustfmt": { label: "rustfmt", category: "linting" },

  // ── Infra / CI ───────────────────────────────────────────────────────────
  "docker": { label: "Docker", category: "infra/ci" },
  "docker-compose": { label: "Docker Compose", category: "infra/ci" },
  "kubernetes": { label: "Kubernetes", category: "infra/ci" },
  "terraform": { label: "Terraform", category: "infra/ci" },
  "pulumi": { label: "Pulumi", category: "infra/ci" },
  "vercel": { label: "Vercel", category: "infra/ci" },
  "netlify": { label: "Netlify", category: "infra/ci" },

  // ── AI / ML ───────────────────────────────────────────────────────────────
  "openai": { label: "OpenAI SDK", category: "ai/ml" },
  "@google/genai": { label: "Google Gemini", category: "ai/ml" },
  "@anthropic-ai/sdk": { label: "Anthropic Claude", category: "ai/ml" },
  "langchain": { label: "LangChain", category: "ai/ml" },
  "llamaindex": { label: "LlamaIndex", category: "ai/ml" },
  "transformers": { label: "Hugging Face Transformers", category: "ai/ml" },
  "torch": { label: "PyTorch", category: "ai/ml" },
  "tensorflow": { label: "TensorFlow", category: "ai/ml" },
  "keras": { label: "Keras", category: "ai/ml" },
  "scikit-learn": { label: "scikit-learn", category: "ai/ml" },
  "numpy": { label: "NumPy", category: "ai/ml" },
  "pandas": { label: "Pandas", category: "ai/ml" },
};

/** File-presence signals → { label, category } */
export const FILE_PRESENCE_MAP: Record<string, StackEntry> = {
  "Dockerfile": { label: "Docker", category: "infra/ci" },
  "docker-compose.yml": { label: "Docker Compose", category: "infra/ci" },
  "docker-compose.yaml": { label: "Docker Compose", category: "infra/ci" },
  ".github/workflows": { label: "GitHub Actions", category: "infra/ci" },
  "Makefile": { label: "Make", category: "build" },
  "justfile": { label: "Just", category: "build" },
  "tsconfig.json": { label: "TypeScript", category: "language/runtime" },
  "jsconfig.json": { label: "JavaScript", category: "language/runtime" },
  "pyproject.toml": { label: "Python", category: "language/runtime" },
  "Cargo.toml": { label: "Rust / Cargo", category: "language/runtime" },
  "go.mod": { label: "Go", category: "language/runtime" },
  "Gemfile": { label: "Ruby / Bundler", category: "language/runtime" },
  "composer.json": { label: "PHP / Composer", category: "language/runtime" },
  "pom.xml": { label: "Java / Maven", category: "build" },
  "build.gradle": { label: "Java / Gradle", category: "build" },
};

