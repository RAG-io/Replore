# Replore Design System

## 1. Direction

Replore is a dense instrument for reading unfamiliar repositories, not a marketing site that happens to contain code. The visual language follows the work:

- **Warm graphite, not blue-black.** Surfaces are near-black with a brown-grey cast (`#0b0b0a` → `#161613`). Text is bone (`#f3f0e8`), never pure white.
- **One accent.** Oxide orange (`#ff6a3d`) marks actions, active navigation and focus. It is not used for decoration, and it is the only saturated colour on an app screen.
- **Small radii, single borders.** 4–14 px corners. Every surface is separated by a 1 px border drawn once; panels do not stack borders inside borders.
- **Two elevations.** `--shadow-1` for cards and controls, `--shadow-2` for popovers and the landing product frame. There is no third level.
- **Type does the hierarchy.** Inter for UI, JetBrains Mono for paths, counts, line ranges and keyboard hints. No decorative display face, no gradient text.
- **Calm product screens, asymmetric marketing.** App pages are quiet and dense. The landing page is the only place with a glow and a grid backdrop.

---

## 2. Tokens (`src/app/globals.css`)

### Surfaces

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0b0b0a` | Page background |
| `--bg-elevated` | `#121210` | Top bar, controls, raised rows |
| `--bg-card` | `#161613` | Panels and cards |
| `--bg-inset` | `#0e0e0c` | Sidebar, table heads, input wells |
| `--bg-input` | `#0d0d0b` | Text fields, checkboxes |
| `--bg-hover` | `rgba(243,240,232,.045)` | Hover wash |
| `--bg-active` | `rgba(243,240,232,.075)` | Selected / pressed wash |

### Borders

| Token | Value |
| --- | --- |
| `--border` | `rgba(243,240,232,.10)` |
| `--border-strong` | `rgba(243,240,232,.20)` |
| `--border-faint` | `rgba(243,240,232,.055)` |

### Type and accent

| Token | Value | Use |
| --- | --- | --- |
| `--text` | `#f3f0e8` | Primary copy |
| `--text-muted` | `#aaa69b` | Supporting copy, table cells |
| `--text-subtle` | `#87837a` | Metadata, labels, placeholders |
| `--primary` | `#ff6a3d` | Accent, CTA, active marker |
| `--primary-hover` | `#ff8a63` | Accent hover |
| `--primary-soft` | `rgba(255,106,61,.13)` | Focus halo, selected tint |
| `--primary-ink` | `#1b0c06` | Text/icons on accent |
| `--ring` | `rgba(255,138,99,.72)` | Focus outline |
| `--cta-bg` / `--cta-text` | `#f3f0e8` / `#121210` | Reserved light CTA |
| `--success` | `#7ddba3` |
| `--warning` | `#f0c15a` |
| `--danger` | `#ff7a72` |

### Radii, elevation, layout

| Token | Value |
| --- | --- |
| `--radius-xs` | `4px` |
| `--radius-sm` | `8px` |
| `--radius-md` | `10px` |
| `--radius-card` | `14px` |
| `--radius-pill` | `999px` |
| `--shadow-1` | inset hairline + `0 1px 2px rgba(0,0,0,.45)` |
| `--shadow-2` | inset hairline + `0 18px 48px rgba(0,0,0,.55)` |
| `--sidebar-expanded` | `240px` |
| `--sidebar-collapsed` | `64px` |
| `--shell-topbar` | `56px` |
| `--shell-bottomnav` | `64px` (plus safe-area inset) |

`color-scheme: dark` is set on `:root`, so native controls and scrollbars render dark.

---

## 3. Measured Contrast

WCAG 2.1 relative luminance, measured against each surface actually used. AA needs 4.5:1 for body text and 3:1 for large text and UI boundaries.

| Surface | `--text` | `--text-muted` | `--text-subtle` | `--primary` | `--primary-hover` |
| --- | --- | --- | --- | --- | --- |
| `--bg` `#0b0b0a` | 17.29 | 8.10 | 5.21 | 6.92 | 8.50 |
| `--bg-elevated` `#121210` | 16.47 | 7.71 | 4.96 | 6.59 | 8.10 |
| `--bg-card` `#161613` | 15.92 | 7.46 | 4.80 | 6.37 | 7.83 |
| `--bg-inset` `#0e0e0c` | 16.97 | 7.95 | 5.11 | 6.79 | 8.34 |
| `--bg-input` `#0d0d0b` | 17.08 | 8.00 | 5.15 | 6.84 | 8.40 |

Additional pairs:

- `--primary-ink` on `--primary`: **6.70:1** (AA).
- `--text` on `--cta-bg`: **16.47:1** (AAA).
- Status text on `--bg-card`: success **10.82**, warning **10.78**, danger **7.15**.

10 px labels and 11 px metadata use `--text-subtle`, never a darker grey. The lightest surface (card) is the binding case at 4.80.

---

## 4. Type Scale

Fonts are loaded with `next/font/google`: Inter (`--font-inter`) and JetBrains Mono (`--font-jetbrains-mono`), `display: swap`.

| Role | Size | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| Landing display | `clamp(2.5rem, 6vw, 4.4rem)` | 600 | -0.045em | Hero H1 |
| Section display | `clamp(1.8rem, 3.2vw, 2.4rem)` | 600 | -0.04em | Landing section headings |
| Page title | `clamp(1.5rem, 2.3vw, 2rem)` | 600 | -0.028em | Repo and utility page H1 |
| Section title | `13px` | 600 | -0.005em | Panel headings |
| Body | `14px` / 1.55 | 400 | 0 | Default UI copy |
| Body small | `13px` / 1.6 | 400 | 0 | Panel descriptions |
| Meta | `11px` / 1.5 | 400–500 | 0 | Secondary rows, hints |
| Micro label | `10px` | 600 | 0.08–0.10em, uppercase | `label` / eyebrow |
| Stat value | `1.35rem` | 580 | -0.03em, tabular | Counters |
| Mono | `10–12px` | 400–600 | 0 | Paths, SHAs, line ranges, `kbd` |

Numbers that can change (counts, quotas, dates) use `.tnum`. Mono is never used for prose.

---

## 5. Spacing and Layout

- **Base unit:** 4 px. Working steps: 4, 6, 8, 10, 12, 14, 16, 20, 24, 32, 40, 48, 64, 80.
- **Page gutters:** `20px` mobile, `32px` from `sm`.
- **Landing / hub width:** `1240px`; header and footer constrain to `1120px`.
- **Repo content:** full width inside the shell; chat column ~`880px`.
- **Utility pages:** `1080px` (settings), `820px` (privacy), `1120px` (about).
- **Sidebar:** `240px` expanded, `64px` collapsed. Content padding-left transitions with the same 180 ms curve, so the page reflows instead of being overlapped.
- **Top bar:** 56 px, sticky, `backdrop-filter: blur(10px)` over an 88 % page-tint.
- **Mobile:** no sidebar below `1024px`; a fixed bottom tab bar (64 px + `env(safe-area-inset-bottom)`) carries five destinations. The drawer is `min(84vw, 320px)`.

At 360 px every surface is tested for `scrollWidth === clientWidth`.

---

## 6. Component Inventory

| Component | Class / file | Notes |
| --- | --- | --- |
| App shell | `.shell-sidebar`, `.shell-main`, `.shell-topbar`, `RepoShell.tsx` | Server-rendered collapse preference from cookie; localStorage mirrors it |
| Sidebar nav | `.nav-link` | 36 px rows, 2 px oxide marker, `aria-current="page"`, disabled rows keep a tooltip reason |
| Mobile drawer | `RepoShell.tsx`, `use-focus-trap.ts` | Focus trap, Esc, backdrop, focus restore, closes on route change |
| Bottom tabs | `.shell-bottomnav` | Five destinations, safe-area padding |
| Command trigger | `.kbd` | Visual text comes from `::after`; the accessible name lives on the button |
| Quota / history popovers | `RepoPanels.tsx` | Dismiss on outside click and Esc |
| Panel | `.panel`, `.panel-head` | Card surface, single border, hairline header |
| Quiet panel | `.panel-quiet` | Inset well for empty and inline states |
| Primary button | `.btn-cta` | Oxide fill, dark ink, inner top light |
| Secondary button | `.btn-secondary-pill` | Elevated surface, 1 px border (kept name for compatibility) |
| Ghost button | `.btn-ghost-pill` | Transparent until hover |
| Input | `.field` | Inset well, accent border + soft halo on focus |
| Table | `.data-table` | Inset head, hover row, no vertical rules |
| Skeleton | `.skeleton` | 1.4 s shimmer |
| Popover animation | `.animate-rise`, `.animate-fade-in` | 180 ms / 150 ms |
| Drawer animation | `.animate-drawer-in` | 180 ms |
| Landing glow | `.hero-glow` | The only glow in the product; landing only |
| Product frame | `.product-card` | `--shadow-2`, 1 px strong border |
| Skip link | `.skip-link` | Appears on first Tab |
| Focus | `:focus-visible` | 2 px `--ring`, 2 px offset |

---

## 7. Motion

- 120–180 ms, `cubic-bezier(.2,.7,.3,1)` for movement, `ease` for colour.
- Animations are limited to drawer entry, popover rise, fade-in and skeleton shimmer.
- `@media (prefers-reduced-motion: reduce)` drops every duration to `0.01ms`, disables shimmer looping and sets `scroll-behavior: auto`.
- Nothing depends on animation to become visible or usable.

---

## 8. Anti-Slop Rules

1. No gradient text, neon outlines, floating blobs, glassmorphism stacks or 3D mockups.
2. No icon-in-a-circle bullet grids on app screens. Lists are hairline rows with real labels.
3. One accent, one glow, and the glow only on the landing page.
4. No emoji, no stock illustrations, no generic “supercharge your workflow” copy. Every string names a repository, a file, a limit or a measured behaviour.
5. Marketing screens may be asymmetric; app screens stay dense, aligned and calm. No centred hero inside the repo shell.
6. Sample product UI is labelled **Sample data** in both previews.
7. Every interactive element designs its states: default, hover, focus-visible, active/pressed, disabled, busy and error. Disabled controls keep a one-line reason in `title` and `aria-label`.
8. Skeletons match the final block's dimensions so loading does not shift layout.
9. Borders are 1 px and drawn once. Elevation stops at two levels.
10. Generic shadcn defaults are not used raw: radii, colours, shadows, control heights and focus treatment are all overridden by the tokens above.

---

## 9. Accessibility Contract

- Landmarks: `aside` labelled “Repository navigation”, `nav` labelled per region, one `main`, skip link to `#repo-content`.
- Icon-only controls have explicit `aria-label`; every visible label is contained in its accessible name.
- Drawer: focus moves inside on open, Tab stays trapped, Esc closes, focus returns to the menu button, and the route change unmounts it.
- Collapsed rail controls keep labels through `aria-label` and `title`; nothing is hover-only.
- Disabled tabs use `aria-disabled`, remain in the tab order only as inert rows, and explain why in the tooltip.
- 10–11 px metadata is never lighter than `--text-subtle`, which measures ≥ 4.80:1 on every surface.
- Lighthouse accessibility, best practices and SEO are 100 on the landing page and the repository Overview.

---

## 10. Responsive Contract

| Width | Behaviour |
| --- | --- |
| ≥ 1024 px | Persistent sidebar; collapse to 64 px rail; content width recalculates |
| 640–1023 px | No sidebar; compact top bar; drawer for secondary items; bottom tabs visible |
| < 640 px | Search collapses to an icon, repo name truncates, page action stays reachable |
| 360 px | No horizontal scroll anywhere; test with `scrollWidth === clientWidth` |

The landing header, utility pages and `/app` hub keep a simple top navigation rather than the repository sidebar. `/settings` keeps the same frame but no repository-only controls.

---

## 11. Brand and Provenance

- The mark is one oxide `R` (`--primary`) on a graphite tile (`--bg-elevated`). It is drawn inline from token-backed SVG so it reads at 16 px, with static exports for browser and device icons.
- The wordmark uses the heading face (`Inter`) with tight tracking. The social image is 1200×630 and uses only tokens from the palette.
- Provenance badges appear on overview sections, chat answers and deterministic chips, files, digest, and both diagram views. Labels: Deterministic (computed from the repository), AI-assisted (code supplies the structure, model supplies names), AI-generated (model-written). Tooltips carry the full explanation; the `/about` page repeats the three definitions.

## 12. Diagram and Digest Presentation

- Diagram canvases fit their content bounds with padding. Node cards show name, kind chip and up to two file names; group boxes carry labels; solid lines are import-backed and dashed lines are proposed. Edge labels appear on hover and in list view. The "How it works" panel shows the model paragraph and deterministic entry points as file links.
- The counts line states how many connections are backed by imports. The legend uses one colour per kind; tooling nodes are muted and are never assigned a service kind.
- Digest exclusion and dedupe rules run before scoring. Root dotfiles/config, scratch scripts, locales/i18n, legacy version directories and wiki/docs are omitted unless named by an option. Only one README and at most one other markdown survive. Files larger than 8% of the token budget are outlined instead of emitted whole.

## 13. Digest tree and selection details

- Hidden directories render as a single `name/ (N entries hidden)` line. Walking stops at the hidden directory so no descendant file is re-parented to a visible ancestor.
- Expansion order uses source-file count, graph-node membership and import in-degree. At least two levels below the main source root are expanded within the line budget; tooling directories (bench, treeshake, tsc, resolution, integration, docs) remain one-line summaries. Locale directories are summarized in the tree while their files stay out of the file list.
- Root config/scratch files and package build configs are excluded by default. Near-identical READMEs dedupe and at most one other markdown file survives. Central modules derived from import in-degree receive a boost; oversized ones become a preview capped at 8% of the budget.
- Outline lines show `export <kind> <name> (lines a–b) <first source line>`; the signature is trimmed to 100 characters and the overall outline stays within the existing cap.

## 14. Diagram evidence and digest selection

- System design begins from a deterministic skeleton: graph nodes (or file-level nodes for flat repositories) and their import-backed cross-node edges. All skeleton edges are solid; only model-proposed extras are dashed. Tooling/test/docs/example nodes merge into one muted "Tooling and tests" component, hidden until "Show tooling" is checked.
- README input is a real excerpt cut near 3,000 characters at a paragraph or code-fence boundary and marked "... truncated". Large graphs use at most 14 components and 24 edges.
- Node labels in the dependency graph have an opaque background so edges never cross the text.
- Digest full-text inclusion requires in-degree of at least three or an entry point; all other files are outline-only. Outlines include declaration signatures, skip incomplete trailing lines, and use source-derived outlines for files without parsed symbols. Type-only modules are penalized and the central tag is limited to high-evidence files.

## 15. Diagram readability and digest budget policy

- System design cards carry a role line instead of raw paths; paths live in the side panel. Isolated components are hidden until "Show isolated". Verified counts are derived from rendered edges, and edge curves detour around group boxes they do not belong to.
- Dependency graphs use the same DFS-based layered ranking as system design by default, with a force toggle. Labels drop the shared prefix but keep one directory level, and a secondary toggle hides locales, legacy and tooling nodes. Arrow markers use user-space units so they no longer scale into wedges.
- Digest files under roughly 400 tokens are always full text. Larger files are read whole when they fit the per-file cap, otherwise represented by a top-level outline; a file that fits neither is omitted. No non-README file is ever cut mid-content. Demoted tooling directories are removed from the file list and tree, up to three design documents are admitted with a 4,000-token cap, and the README cap scales to 8,000 characters with a cut before a code-block lead-in.
- Budget-mode files are ranked by package strength (the sum of member scores) before per-file density, so a package is read as a block rather than interleaved with unrelated directories. Large manifests become short `// package summary` blocks with name, version, description and entry point. A leading copyright/SPDX comment is stripped from source files; license text in the body is untouched.

## 16. Curated directory and diagram legibility

- The directory page offers a paste box and eight fixed curated repositories with Ready badges. `/api/curated` reads only the persisted index; a repository is Ready when its latest stored index version matches the current `INDEX_VERSION`. Opening a curated repo is free only when a ready row exists at the resolved head commit.
- Dependency diagrams default to the 20 largest and most connected modules and the 40 heaviest edges, with per-node edge coverage. Layered routing uses barycenter sweeps, virtual nodes below real nodes, gap lanes and modulo-five back-edge lanes; labels are opaque and the viewBox includes every circle and label.
- System diagrams wrap ranks at five cards, use 220×100 cards with two-line roles, and hide edge labels when no free placement exists. The canvas renders at a minimum 0.7 scale with horizontal scrolling and starts on the highest in-degree node. Each distinct edge label is drawn once at its midpoint; duplicates and collisions are hidden. Model output is only reused when its component ids still match the current skeleton.
- A miss returns a structure-only view that is not persisted: the badge reads Deterministic, the notice says the AI summary is unavailable, and Retry generates a shared design for one AI unit. Skeleton ids are shown as short humanized names with the full path in the tooltip.

## 17. Shared filters and digest parity

- Module and system views use one support-path list, so playground, locale, legacy and tooling directories are classified the same way. Module labels drop the full common prefix and keep the full id in the tooltip; `(other)` is hidden unless selected or the top-degree module, with an explicit "Showing N of M modules, K of E edges" line.
- Edge routing keeps label pills clear by placing each label in free space beside its node; the SVG viewBox preserves 16 px of padding on every side.
- Full mode and token-budget mode use the same default exclusions: dot paths, duplicate licenses, boilerplate and placeholder READMEs. Design documents remain eligible and visible in the tree in both modes. Tree sizes come from the index, included files are never collapsed into a summary line, and the tree cap is 8% of the token budget.
- Large manifests become short metadata summaries in both modes. A stored index row must carry a resolved commit SHA; aliases are rejected before any row is written or selected.
