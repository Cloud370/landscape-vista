# Contributing to Landscape Vista

Thanks for helping make Landscape Vista clearer, more elegant, and better engineered. This project is maintained by a small team working closely alongside AI coding agents, so sharp scope, honest verification, and clean, readable code matter far more than raw volume.

## Language & Commit Conventions

- **PR descriptions & Issue discussions**: Write in **English or 简体中文** — whichever lets you explain the problem most clearly.
- **Git commit messages & PR titles**: Use standard English **Conventional Commits** (`type(scope): concise summary`), for example:
  - `feat(devices): add unified online device list and detail drawer`
  - `fix(overview): point DNS settings shortcut to /network/dns`
  - `refactor(ui): harden button and card footer overflow contracts`
  - `docs: clarify dual-tone copy guidelines`

## Core Principles

### 1. One problem per pull request

Keep each PR focused on a single bug fix, page slice, or coherent refactor. Avoid bundling unrelated cleanups or drive-by redesigns into the same PR.

### 2. First-Principles Gate (for new pages or major UX changes)

Before writing code for a new page or structural change, answer three questions in the issue or PR:

1. **What is wrong with the original (`landscape-webui`)?**
2. **What is the user's real 90% goal here?**
3. **Why this layout, and what better alternative did we consider?**

If an ideal experience needs a new backend endpoint, ship a clean fallback using existing `@landscape-router/types` APIs plus Mock data today, and file an [Upstream API Proposal](./ISSUE_TEMPLATE/upstream_api_proposal.yml).

### 3. Show real verification evidence

"Tests pass" alone isn't enough. Before opening a PR, run:

```bash
pnpm check
pnpm build && pnpm check:prod-guard
pnpm build:demo && pnpm check:ui
```

- `pnpm check:ui` runs automated Playwright layout checks across all registered routes, three viewports (`390x844`, `1366x650`, `1920x920`), and both locales (`zh-CN`, `en-US`).
- For visual or interaction changes, attach before/after screenshots to your GitHub PR covering Desktop (`1920x920` or 2K), Mobile (`390px`), Light/Dark themes, and both languages.
- Attach PR-only screenshots directly in the GitHub PR description or comments — never commit temporary screenshots, scratch scripts, or private router captures into Git. (Only curated showcase assets for the repository README live in `.github/readme/`.)

### 4. Agent & Review Provenance (AI-assisted work)

If an AI agent wrote, refactored, or reviewed a PR, fill in the **Agent & Review Provenance** section honestly so reviewers can see the rigor behind the change:

- **Author / Implementation**: `<Harness / Agent> · <Model> (<Thinking / Reasoning Effort>)`
- **Review Rounds**: Number of independent review passes (`0 / self-checked` if none)
- **Reviewer(s)**: `<Harness / Agent> · <Model> (<Thinking / Reasoning Effort>)` + key findings resolved
- **Verification Proof**: Commands run, routes/viewports inspected, and screenshots attached

For AI-assisted issues, include the optional **AI Attribution** field at the bottom (`<Harness / Agent> · <Model> (<Effort>)` + how it was reproduced or verified). Purely human PRs and issues can omit these fields.

### 5. Living documentation discipline

- Never commit numbered RFCs, agent plans, or scratch logs (`01-*.md`, `02-*.md`). Decisions live in issues and merged PRs.
- Update [docs/architecture.md](../docs/architecture.md), [docs/web-ui.md](../docs/web-ui.md), [docs/glossary.md](../docs/glossary.md), or [docs/i18n.md](../docs/i18n.md) in place only when a cross-cutting decision, invariant, or shared term changes.

## Local Setup

Requires **Node.js 22.13+** (or **24 LTS**) and **pnpm**.

```bash
pnpm install
pnpm dev:mock   # offline 4-scenario mock workbench
pnpm dev        # live router proxy (set VITE_PROXY_ADDRESS and VITE_PROXY_PORT in .env.local)
```

`pnpm check:ui` automatically reuses your installed Google Chrome, Microsoft Edge, or any cached Playwright Chromium across macOS, Windows, and Linux (only run `pnpm exec playwright install chromium` if no Chromium-based browser is available, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`).

Read [AGENTS.md](../AGENTS.md) before modifying shared primitives, tokens, or routing.
