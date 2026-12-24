# Landscape Vista — Agent & Maintainer Guide

Landscape Vista is a standalone, pure-SPA frontend for [Landscape Router](https://github.com/ThisSeanZhang/landscape). It builds to a static `dist/web/` bundle dropped straight into Landscape's `web_root` with zero SSR.

## Design North Stars

1. **Elegance across every layer**: Elegance is a first-class requirement — in visual craft (small-radius neutral geometry `4px / 6px / 8px / 10px`, three-layer semantic tokens `--palette-*` → `--vista-*` → Tailwind utilities, quiet flat micro-icons, frosted-glass overlays), in interaction flow (zero clutter, zero surprises), and in code architecture (small focused modules, clean boundaries, zero boilerplate).
2. **Honest multi-dimensional telemetry**: Never invent a single "All Healthy" badge without probe evidence. Surface objective per-link facts and explicitly distinguish `online / degraded / offline / running / unknown / unconfigured / stale`.
3. **Desktop workbench + native mobile parity**: Full-viewport desktop shell with docked router vitals and a right live inspection rail (`xl+`), paired cleanly with a 5-tab mobile bottom bar and bottom-sheet drawers on `390px` phones.
4. **Understandable on the surface, 100% capable underneath**: Plain-spoken, concise UI copy backed by indexable `GuideHoverCard` popovers, preserving every advanced Landscape feature through progressive disclosure.

## First-Principles Gate

Before building a new page or structural redesign, answer three questions in the issue or PR:

1. **What is wrong with the original (`landscape-webui`)?**
2. **What is the user's real 90% goal here?**
3. **Why this layout, and what better alternative did we consider?**

If an ideal flow needs a new backend endpoint, ship a clean fallback on existing `@landscape-router/types` endpoints plus Mock data today, and open an [Upstream API Proposal](.github/ISSUE_TEMPLATE/upstream_api_proposal.yml).

## Ways to Hurt Yourself

1. **Leaking private captures or router credentials**: Never commit `.env.mock.local`, private router snapshots, real WAN/LAN IPs, domains, or tokens. Private capture replay (`VISTA_CAPTURE_FILE`) is loopback-only in `pnpm dev:mock` and must never enter `src/mocks/`, `dist/web/`, or `dist/demo/`.
2. **Leaking MSW or dev code into production `dist/web/`**: Keep all mock/dev imports gated behind `__VISTA_MOCK__` and always verify with `pnpm build && pnpm check:prod-guard`.
3. **Bypassing semantic tokens**: Never write raw hex colors, arbitrary shadows, or Tailwind built-in color scales (`slate-*`, `blue-*`, `zinc-*`, etc.) in `src/features/` or `src/components/`. Every color flows through semantic tokens in [src/index.css](src/index.css).
4. **Leaking backend internals into user copy**: Never render raw capability flags (`gateway`, `mem_track`, `metric_persistent`, `container`) or internal enum names in navigation tabs, badges, or main text (`vista/no-raw-capability-render`). Keep them inside `⌘K` search keywords only.
5. **Breaking `/api/docs` on router deploy**: Replacing `web_root` with `dist/web/` must always preserve Landscape's `/scalar/*` assets.
6. **Killing unrelated processes**: Never run broad `pkill -f` or `killall` patterns. Stop only PIDs you spawned.

## Hit Every Surface

Before calling any user-visible change done, verify every affected surface:

- **Viewports**: Desktop (`1920x920`, `1366x650`, and 2K `2560x1440`) and Mobile (`390x844` with bottom 5-tab bar and bottom-sheet drawers).
- **Themes & Appearance**: Light and Dark modes, preset palettes, and custom color/contrast/glass overrides.
- **Languages & Voice**: Exact key parity and crisp, concise dual-tone copy across `zh-CN` and `en-US` (`pnpm check:i18n`, see [docs/i18n.md](docs/i18n.md)).
- **Scenarios**: All 4 mock scenarios (`onboarding`, `home`, `power`, `incident`).
- **Guide Index**: Any new router concept or chart metric registers a stable topic in [src/lib/guide/registry.ts](src/lib/guide/registry.ts) with localized `guide.<topic>.*` copy and a `GuideHoverCard` trigger searchable from `⌘K`.
- **Route Registry**: Every primary section and sub-route (3–5 max per section) is declared once in [src/router/routes.ts](src/router/routes.ts).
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
- `pnpm check` — `typecheck`, `lint` (all 8 `vista/*` rules), `check:i18n`, and `knip`.
- `pnpm build && pnpm check:prod-guard` — Production static bundle (`dist/web/`) + mock/dev leak guard.
- `pnpm build:demo && pnpm check:ui` — Standalone demo bundle (`dist/demo/`) + automated Playwright layout invariant checks across all routes, viewports, and locales.

## PRs, Commits & AI Provenance

- **Language**: PR descriptions and issue discussions may be written in **English or 简体中文** (contributor's choice).
- **Commits & PR titles**: Always use standard English **Conventional Commits** (`feat(scope): ...`, `fix(scope): ...`, `refactor(ui): ...`, `docs: ...`).
- **Agent & Review Provenance**: Any AI-authored or AI-reviewed PR must include the **Agent & Review Provenance** block at the bottom of the PR body listing Author (`<Harness / Agent> · <Model> (<Effort>)`), independent review rounds, Reviewer(s) + key findings resolved, and live verification evidence. AI-assisted issues include the optional **AI Attribution** footer.
- **Never commit without explicit sign-off** when the maintainer asks to review first.

## Living Documentation & Code Taste

- **No numbered RFCs or scratch files**: Never commit `01-*.md`, agent plans, research dumps, or PR-only screenshots (curated README showcase `.webp`/`.svg` assets live exclusively in `.github/readme/`). Keep documentation clear, direct, and human-readable; rewrite affected sections in place instead of appending history.
- **Primitives own their styling & overflow safety**: `vista/no-ui-primitive-restyle` blocks overriding colors, padding, height, radius, or borders on `src/components/ui/` exports. Shared primitives (`Button`, `CardHeader/Footer`, `SegmentedControl`, `Badge`, `ResponsiveDrawer`, `Tooltip`) own their wrapping and overflow boundaries so call sites cannot accidentally crush controls.
- **Strict layer isolation**: `vista/no-raw-api-in-features` keeps raw SDK, Axios, `fetch`, and `WebSocket` inside `src/lib/api/`.
- **Zero bare copy & zero AI slop**: `vista/no-untranslated-jsx-text`, `vista/no-em-dash-copy`, `vista/no-sparkles-icon`, `vista/no-native-title-tooltip`, `vista/no-raw-design-values`, and `vista/no-raw-capability-render` are enforced as lint errors.
