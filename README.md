# Replore — Code Intelligence for Builders

> Understand any repository. Explore its structure, languages and architecture — and ask questions you can verify.

Replore is a free-tier-first web application designed to help developers—especially beginners who have never contributed to open source—chat with any public GitHub repository, browse and understand its existing issues with AI guidance, and follow step-by-step contribution plans.

---

## Features

- **Chat with Repository:** Ask questions, analyze issues, explore architecture, and get guidance with verifiable code citations.
- **Issues Understanding:** Filter and browse real GitHub issues with AI-powered beginner explanations, difficulty ratings, and claim status signals.
- **Contribution Playbooks & Plans:** Step-by-step reproduction, fix snippets, test commands, and PR drafts for any issue.
- **Codebase Explorer:** File tree browser, syntax-highlighted code viewer, symbol outlines, and "Explain this file".
- **Repository Analysis:** Deterministic language distribution, monorepo code structure, hotspots, native SVG architecture import graph, and OSV.dev security advisories.
- **Pull Requests Viewer:** Open and merged PR viewer with "Learn from Merged PRs" guidance for beginners.

---

## Curated repositories

The directory highlights small, well-known projects that index quickly:

- `colinhacks/zod`
- `psf/requests`
- `tailwindlabs/tailwindcss`
- `sindresorhus/ky`
- `expressjs/express`
- `pallets/flask`
- `pmndrs/zustand`
- `honojs/hono`

A curated repository with a ready index at its current head commit opens without consuming a daily repository slot. Any other public repository can still be pasted into the input.

---

## Tech Stack

- **Framework:** Next.js (App Router), React 19
- **Styling:** Vanilla CSS design system tokens + Tailwind CSS v4
- **Typography:** Inter (UI) + JetBrains Mono (code, paths, badges)
- **Icons & Graphics:** Hand-crafted SVG icons + Canvas git-network visualizer
- **Package Manager:** pnpm

---

## Getting Started

```bash
# Install dependencies
pnpm install

# Start development server
pnpm dev

# Build for production
pnpm build

# Run linter
pnpm lint
```

Open [http://localhost:3000](http://localhost:3000) with your browser to experience the application.
