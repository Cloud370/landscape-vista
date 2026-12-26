# Landscape Vista — Agent & Maintainer Guide

Landscape Vista is a standalone, pure-SPA frontend for [Landscape Router](https://github.com/ThisSeanZhang/landscape). It builds to a static `dist/web/` bundle dropped straight into Landscape's `web_root` with zero SSR.

## Design North Stars

1. **Elegance across every layer**: Elegance is a first-class requirement — in visual craft (small-radius neutral geometry `4px / 6px / 8px / 10px`, three-layer semantic tokens `--palette-*` → `--vista-*` → Tailwind utilities, quiet flat micro-icons, frosted-glass overlays), in interaction flow (zero clutter, zero surprises), and in code architecture (small focused modules, clean boundaries, zero boilerplate).
2. **Honest multi-dimensional telemetry**: Never invent a single "All Healthy" badge without probe evidence. Surface objective per-link facts and explicitly distinguish `online / degraded / offline / running / unknown / unconfigured / stale`.
3. **Desktop workbench + native mobile parity**: Full-viewport desktop shell with docked router vitals and a right live inspection rail (`xl+`), paired cleanly with a 5-tab mobile bottom bar and bottom-sheet drawers on `390px` phones.
4. **Understandable on the surface, 100% capable underneath**: Plain-spoken, concise UI copy backed by indexable `GuideHoverCard` popovers, preserving every advanced Landscape feature through progressive disclosure.

## Product Interaction Rules

- **In-place operational continuity.** Open related details, editors, and reference targets in the current workspace. Preserve search, filters, scroll, and selection, and offer a return to the originating rule or control. Navigate when the operator explicitly chooses a destination page.
- **Primary visuals visible by default.** Show useful charts and timelines as soon as data is available. Offer a clear collapse control.
- **Human-readable abstraction.** Lead with a plain-language state, a meaningful count, or a quiet trend. Put exact readings in tooltips, diagnostics in the details view, and definitions in `GuideHoverCard`. Keep repeated rows free of explanatory paragraphs.
- **Strict column alignment.** Share column tracks between headers and rows. Reserve space for copy, edit, and status controls so hover, focus, and selection leave baselines and widths stable.
- **Persistent tools and first-class iPhone ergonomics.** Mount tools such as the terminal in AppShell, connect on open, and keep active sessions mounted across routes and collapse. Fit mobile drawers to the visual viewport with the keyboard open. Use inputs of at least 16px, disable autocapitalization and autocorrection for technical entry, and provide touch-accessible keys and actions.

## First-Principles Gate

Before building a new page or structural redesign, answer three questions in the issue or PR:

1. **What is wrong with the original (`landscape-webui`)?**
2. **What is the user's real 90% goal here?**
3. **Why this layout, and what better alternative did we consider?**

If an ideal flow needs a new backend endpoint, ship a clean fallback on existing `@landscape-router/types` endpoints plus Mock data today, and open an [Upstream API Proposal](.github/ISSUE_TEMPLATE/upstream_api_proposal.yml).

## Pragmatic Upstream Boundary

Landscape Router is an actively evolving, co-developed upstream — neither an immutable black box nor something to rewrite for every frontend preference. Weigh cost and cleanliness on both sides:

- **Lightweight adaptation** (field normalization, nullable readings, composing a few existing endpoints): handle cleanly inside `src/lib/api/` without troubling upstream.
- **Clear backend bugs or broken contracts** (wrong status codes, missing headers or validation, protocol flaws): do not stack brittle frontend workarounds. Fix the root cause upstream; if a bug currently blocks a core user flow, isolate only a minimal temporary shim inside `src/lib/api/` marked `// TODO(upstream): <reason or PR>` and never let it leak into `src/lib/domain/` or UI components.
- **Invasive upstream changes**: when changing an upstream architectural choice would be disproportionately disruptive, respect Landscape's model and craft the cleanest UX around reality.

## Ways to Hurt Yourself

1. **Leaking private captures or router credentials**: Never commit `.env.mock.local`, private router snapshots, real WAN/LAN IPs, domains, or tokens. Private capture replay (`VISTA_CAPTURE_FILE`) is loopback-only in `pnpm dev:mock` and must never enter `src/mocks/`, `dist/web/`, or `dist/demo/`.
2. **Leaking MSW or dev code into production `dist/web/`**: Keep all mock/dev imports gated behind `__VISTA_MOCK__` and always verify with `pnpm build && pnpm check:prod-guard`.
3. **Bypassing semantic tokens**: Never write raw hex colors, arbitrary shadows, or Tailwind built-in color scales (`slate-*`, `blue-*`, `zinc-*`, etc.) in `src/features/` or `src/components/`. Every color flows through semantic tokens in [src/index.css](src/index.css).
4. **Leaking backend internals into user copy**: Never render raw capability flags (`gateway`, `mem_track`, `metric_persistent`, `container`) or internal enum names in navigation tabs, badges, or main text (`vista/no-raw-capability-render`). Keep them inside `⌘K` search keywords only.
5. **Breaking `/api/docs` on router deploy**: Replacing `web_root` with `dist/web/` must always preserve Landscape's `/scalar/*` assets.
6. **Killing unrelated processes**: Never run broad `pkill -f` or `killall` patterns. Stop only PIDs you spawned.

## Hit Every Surface

Before calling any user-visible change done, verify every affected surface:

- **Viewports**: Desktop (`1024x768`, `1366x650`, `1920x920`, and 2K `2560x1440`) and Mobile (`390x844` with bottom 5-tab bar and bottom-sheet drawers).
- **Themes & Appearance**: Light and Dark modes, preset palettes, and custom color/contrast/glass overrides.
- **Languages & Voice**: Exact key parity and crisp, concise dual-tone copy across `zh-CN` and `en-US` (`pnpm check:i18n`, see [docs/i18n.md](docs/i18n.md)).
- **Scenarios**: All 4 mock scenarios (`onboarding`, `home`, `power`, `incident`).
- **Visual & Form Consistency**: Inspect rendered screenshots (desktop, mobile, open modals, and `GuideHoverCard` popovers) alongside code diffs. Keep peer KPI numerals on one type scale and baseline per strip, top-align multi-column `FormField` grids, use `SelectMenu variant="field"` (`searchable` when `> 8` options) beside `Input`, and use `role="switch"` for boolean rule toggles.
- **Operational Scale Ergonomics**: Design interactive workbenches from first principles for real router scale (50+ devices, 30+ rules, 100+ ports): use dense hairline-divided ledger rows (`48–60px`, aligned vertical columns, zero hollow multi-column card craters or wide empty arrow deserts), `/` search focus, searchable pickers, in-place chip edits, capped target strips (`+N more`), and chrome-minimal docked tools (side icon rail, never stacked title/warning banners).
- **Guide Index**: Any new router concept or chart metric registers a stable topic in [src/lib/guide/registry.ts](src/lib/guide/registry.ts) with structured localized copy (`description` 1-line lead, optional `\n`-separated `detail` points, and `tip`) and a `GuideHoverCard` trigger searchable from `⌘K`.
- **Route Registry & Living Docs**: Every primary section and sub-route (3–5 max per section) is declared once in [src/router/routes.ts](src/router/routes.ts) and kept in sync with [docs/architecture.md](docs/architecture.md) (`pnpm check:docs`), [docs/web-ui.md](docs/web-ui.md) (for new shared primitives / benchmark pages), and the READMEs when milestones land.
- **Automated Checks**: Run `pnpm check`, `pnpm build && pnpm check:prod-guard`, and `pnpm build:demo && pnpm check:ui`.

## Architecture Boundaries & Reading Map

```text
@landscape-router/types  (locked OpenAPI SDK)
          -> src/lib/api/      (Axios { data } unwrap, auth/session, WS factory)
          -> src/lib/domain/   (pure models, WAN aggregation, honest states, trace logic)
          -> src/features/     (TanStack Query hooks, mutations, page & card modules)
          -> src/components/   (ui/ primitives, icons/ flat SVGs, layout/ shell)
```

Read the matching doc before editing an area:

| Area | Read first |
| :--- | :--- |
| 5+1 architecture, 100% Landscape mapping & invariants | [docs/architecture.md](docs/architecture.md) |
| Semantic tokens, appearance engine, `GuideHoverCard`, UI primitives & nav | [docs/web-ui.md](docs/web-ui.md) |
| Shared domain vocabulary (Landscape internals → human copy) | [docs/glossary.md](docs/glossary.md) |
| Bilingual copy (`zh-CN` / `en-US`) & dual-tone writing rules | [docs/i18n.md](docs/i18n.md) |

## Commands

- `pnpm dev:mock` — Offline mock workbench (MSW 4 scenarios + optional loopback capture replay).
- `pnpm dev` — Live router proxy forwarding `/api` and `/scalar` to `https://${VITE_PROXY_ADDRESS:-localhost}:${VITE_PROXY_PORT:-6443}`.
- `pnpm check` — `typecheck`, `lint` (all 8 `vista/*` rules), `check:i18n`, `check:docs`, `test`, and `knip`.
- `pnpm build && pnpm check:prod-guard` — Production static bundle (`dist/web/`) + mock/dev leak guard.
- `pnpm build:demo && pnpm check:ui` — Standalone demo bundle (`dist/demo/`) + automated Playwright layout invariant checks across all routes, viewports, and locales.

## PRs, Commits & AI Provenance

- **Language**: PR descriptions and issue discussions may be written in **English or 简体中文** (contributor's choice).
- **Commits & PR titles**: Always use standard English **Conventional Commits** (`feat(scope): ...`, `fix(scope): ...`, `refactor(ui): ...`, `docs: ...`).
- **Agent & Review Provenance**: Any AI-authored or AI-reviewed PR must include the compact two-line **Agent & Review Provenance** block at the bottom of the PR body (`Author` and `Review` with `<Harness / Agent> · <Model> (<Effort>)`, review rounds, and key findings resolved). AI-assisted issues include the optional **AI Attribution** footer.
- **Green CI before merge**: Never merge a PR until GitHub Actions `CI/verify` reports `success`; local checks complement CI and do not replace it.
- **Never commit without explicit sign-off** when the maintainer asks to review first.

## Living Documentation & Code Taste

- **No numbered RFCs or scratch files**: Never commit `01-*.md`, agent plans, research dumps, or PR-only screenshots (curated README showcase `.webp`/`.svg` assets live exclusively in `.github/readme/`). Keep documentation clear, direct, and human-readable; rewrite affected sections in place instead of appending history.
- **Extract shared primitives first**: When introducing a cross-page control pattern (inputs, confirmation dialogs, notifications), define a clean `data-slot` primitive in `src/components/ui/` instead of hand-styling one-offs inside feature pages.
- **Pragmatic code restraint**: Keep modules focused, small, and easy to read. Do not bloat a lightweight module into a heavy state machine for vanishingly rare theoretical edge cases.
- **Primitives own their styling & overflow safety**: `vista/no-ui-primitive-restyle` blocks overriding colors, padding, height, radius, or borders on `src/components/ui/` exports. Shared primitives in `src/components/ui/` own their wrapping and overflow boundaries so call sites cannot accidentally crush controls (see [docs/web-ui.md](docs/web-ui.md)).
- **Strict layer isolation**: `vista/no-raw-api-in-features` keeps raw SDK, Axios, `fetch`, and `WebSocket` inside `src/lib/api/`.
- **Zero bare copy & zero AI slop**: `vista/no-untranslated-jsx-text`, `vista/no-em-dash-copy`, `vista/no-sparkles-icon`, `vista/no-native-title-tooltip`, `vista/no-raw-design-values`, and `vista/no-raw-capability-render` are enforced as lint errors.
