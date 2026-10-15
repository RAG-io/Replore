# Replore — Build Progress & Implementation Status

## Overview
- **Project:** Replore — Code Intelligence for Builders
- **Tagline:** Understand any repository. Find meaningful contributions.
- **Reference UI:** `docs/design/ui-reference.png` (`ui.png`)
- **Icon / Brand Asset:** `public/favicon.png` (`favicon.png`)

---

## Completed Phases & Features

### 1. Design System & Theme Foundation (`src/app/globals.css`)
- [x] Modern dark-first design system with curated cyan/blue brand palette (`#00b4d8`, `#48cae4`, `#0077b6`).
- [x] Surface elevation tokens (`--color-bg-base`, `--color-bg-surface`, `--color-bg-card`, `--color-bg-sidebar`).
- [x] Typography tokens configured with **Inter** and **JetBrains Mono** via `next/font`.
- [x] Smooth glow shadows, micro-animation keyframes (`fade-in`, `fade-in-up`, `pulse-glow`), and custom sleek scrollbars.
- [x] Light theme overrides via `[data-theme="light"]`.

### 2. Brand Identity & Visuals
- [x] Custom brand logo component (`src/components/brand/Logo.tsx`) incorporating the git-commit tree `R` logo from `favicon.png`.
- [x] Hero interactive canvas git-graph (`src/components/brand/HeroGraph.tsx`) with animated bezier curves, pulse nodes, and branch labels (`main`, `feature/auth`, `refactor/api`).
- [x] Faithful interactive mock card (`src/components/landing/DemoPreview.tsx`) reproducing the exact `facebook/react` window preview with tabs, stat cards, code structure, and glowing branch graph from `ui.png`.

### 3. Marketing & Pricing Pages
- [x] **Landing Page (`/`):**
  - Navigation header with glassmorphism effect and auth links.
  - Hero section with gradient typography: *"Understand any repository. Find meaningful contributions."*
  - CTA buttons: *"Get started with GitHub"* and *"Watch demo"*.
  - 4 core feature cards: *Find issues*, *Understand code*, *Explore architecture*, *Contribute faster*.
  - Live demo preview of `facebook/react` dashboard.
  - Comprehensive footer with resource links and legal terms.
- [x] **Pricing Page (`/pricing`):**
  - $0 Free forever vs $0 Signed in with GitHub limits from `limits.ts` (2 vs 10 repos, 10 vs 60 questions, 5 vs 20 guides, deep mode).

### 4. App Shell & Navigation (`src/components/app-shell/`)
- [x] **Collapsible Sidebar (`AppSidebar.tsx`):**
  - Logo and `<|` collapse toggle button matching `ui.png`.
  - Main navigation items (`Home`, `Chat`, `Repositories`, `Issues`, `Analysis`, `Codebase`, `Pull Requests`, `Settings`).
  - Recent chats section with GitHub commit and chat bubble icons (`Analyze React repository`, `Memory leak in event listener`, `Explain useEffect cleanup`, etc.).
  - User profile badge with avatar `R`, name `rag`, email `rag@example.com`, and options menu `⋮`.
- [x] **App Top Bar (`AppTopBar.tsx`):**
  - Repository breadcrumb (`facebook / react ↗`) and branch selector dropdown (`main ˅`) grouped on the left matching `ui.png`.
  - GitHub button with official GitHub icon on the right.

### 5. Core Chat with Codebase (`/app/chat`)
- [x] Header: *"Chat with your codebase — Ask questions, analyze issues, explore architecture, and get guidance for contributions."*
- [x] Interactive suggestion chips in 2x3 grid:
  - `Summarize this repository`
  - `Find potential bugs`
  - `Explain this file`
  - `Show architecture overview`
  - `Find good first issues`
  - `How can I contribute?`
- [x] Rich assistant message cards:
  - App avatar with `favicon.png` icon.
  - Structured card containing:
    - Repository Overview header & description.
    - Stats bar (Language, Stars 229k, Forks 45.7k, Default branch main).
    - Key Areas folder modules (`packages/`, `apps/`, `scripts/`, `fixtures/`).
    - Potential Areas to Explore with clean bullets.
    - Action bar: Copy, Share, Thumbs up, Thumbs down, More options, Timestamp.
- [x] User message bubbles with avatar and timestamp.
- [x] Interactive Composer enclosure:
  - Input field with placeholder and enter-to-send support.
  - Bottom controls: `(+)` attachment menu, `Codebase` toggle, `Web` toggle, `Files` toggle.
  - Glowing circular send button.

### 6. Issues Browser & Contribution Guidance (`/app/issues`)
- [x] GitHub issues browser for `facebook/react` with search and label filters (`Good First Issue`, `Bug`, `Help Wanted`).
- [x] Issue cards with difficulty ratings (`Beginner`, `Intermediate`, `Advanced`) and claim status signals (`Unclaimed`, `Discussing`).
- [x] Interactive AI Explanation drawer:
  - Beginner-friendly plain English summary.
  - Why this issue matters.
  - Likely affected files with codebase links.
  - Step-by-step investigation guide.
  - **Contribution Plan**: reproduction command, fix concept snippet, verification test commands, and recommended PR title.

### 7. Analysis & Architecture Graph (`/app/analysis`)
- [x] Language distribution progress bar (TypeScript 78.4%, JavaScript 16.2%, CSS 2.8%, Other 2.6%).
- [x] Top-level directory module breakdown (`packages/react`, `packages/react-reconciler`, etc.).
- [x] Complexity & churn hotspots with risk guidance.
- [x] Directory-level architecture import graph rendered via native SVG and CSS (acyclic layers: `react` → `reconciler` / `scheduler` → `react-dom` → `shared`).
- [x] Potential issues tab with AST pattern detectors and OSV.dev dependency advisories status.

### 8. Codebase Explorer (`/app/codebase`)
- [x] Expandable / collapsible multi-tier file tree browser.
- [x] Source code viewer with line numbers gutter and syntax highlighting.
- [x] Symbol outline and repo map panel with functions and classes.
- [x] AI "Explain this file" toggle with architectural context and citations.

### 9. Pull Requests Viewer (`/app/pull-requests`)
- [x] Open and merged PR lists with git branch tags and diff stats (`+adds -dels`).
- [x] "Learn from Merged PRs" drawer detailing plain English summary, architectural changes, changed files breakdown, and lessons for open-source beginners.

### 10. Repositories Manager (`/app/repositories`)
- [x] Input bar to analyze ANY public GitHub repository (`owner/repo` or full URL).
- [x] Daily repository slot quota tracker (1/10 repos opened).
- [x] Grid of popular repositories (`facebook/react`, `vercel/next.js`, `microsoft/vscode`, `tailwindlabs/tailwindcss`) with quick navigation links.

### 11. Settings & Quota Monitoring (`/app/settings`)
- [x] Appearance theme switcher.
- [x] GitHub account management & sign-in status.
- [x] Live quota meters displaying usage against limits from `src/core/config/limits.ts`.
- [x] Data privacy controls (delete account data).

---

## Verification & Quality Status
- **Next.js 16.4.1 (Turbopack):** Production build passes cleanly (`pnpm run build` exits 0, 13/13 static pages generated).
- **TypeScript:** Strict mode enabled with `noUncheckedIndexedAccess`, 0 type errors.
- **ESLint:** All flat rules and React 19 compiler purity checks pass with 0 errors and 0 warnings.
