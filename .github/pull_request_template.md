<!--
Read .github/CONTRIBUTING.md before opening a PR. Keep each PR focused on one problem.
- PR body & discussion: English or 简体中文 welcome.
- PR title & git commits: Standard English Conventional Commits, e.g. "feat(network): add logical topology view".
-->

## Problem

<!-- Explain the user problem or bug in 1–2 sentences (English or 简体中文). -->

## Change

<!-- Summarize what changed and why. -->

## First-Principles Check

<!-- Required for new pages or structural UI changes; remove for trivial bug fixes. -->

- **What was wrong with the original (`landscape-webui`)?**
- **What is the user's real 90% goal here?**
- **Why this layout, and what better alternative did we consider?**

## Surfaces

<!-- Mark each surface checked or note why it was unaffected. -->

- Desktop (`1920x920`, `1366x650`, 2K):
- Mobile (`390px`):
- Light & Dark themes (and custom palette tokens):
- `zh-CN` & `en-US` copy:
- Guide index (`GuideHoverCard` / `src/lib/guide/registry.ts`):

## Verification

- [ ] `pnpm check` passed (`typecheck`, `lint`, `check:i18n`, `knip`)
- [ ] `pnpm build && pnpm check:prod-guard` passed
- [ ] `pnpm build:demo && pnpm check:ui` passed (required for UI / routing changes)

<!-- Upload before/after screenshots directly to GitHub (never commit temporary PR screenshots). -->

## Agent & Review Provenance

<!-- Required when an AI agent authored or reviewed this PR; omit for purely human PRs. -->

- **Author / Implementation**: `<Harness / Agent> · <Model> (<Thinking / Reasoning Effort>)`
- **Review Rounds**: `0 (self-checked)` / `1` / `2`
- **Reviewer(s)**: `<Harness / Agent> · <Model> (<Thinking / Reasoning Effort>)` · Key findings resolved:
- **Verification Proof**: <!-- Commands run, routes/viewports visually inspected, screenshots attached -->
