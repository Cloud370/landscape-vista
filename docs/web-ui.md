# Web UI Design, Flat-Tech Micro-Icons & Responsive Rules

## Visual baseline

Elegance guides every layer of Vista — crisp proportions, restrained surfaces, clean component boundaries, and effortless readability. The overview should answer three questions at a glance: which link needs attention, who is using bandwidth, and how the router is coping. Compare the same scene across palettes before adding a new color.

### Color roles

[src/index.css](../src/index.css) defines the palette, semantic roles and utility aliases. Only the first layer contains colors. Components use utilities for layout and type, and semantic CSS variables for SVG. To change a theme, override `--palette-*`. To change one role across all themes, edit its `--vista-*` mapping.

| Role | Where it appears |
| --- | --- |
| Canvas, surface, sidebar, subtle surface | Near-white page, white cards, pale navigation and slightly darker control wells or meter tracks. Keep the same surfaces during faults. |
| Primary text (`text-ink`) | Headings, names and measurements. |
| Secondary text (`text-muted`) | Units, addresses, labels and explanatory copy. |
| Tertiary text (`text-hint`) | Axis ticks, timestamps and probe age. |
| Overlay surface (`glass-surface`) | Foreground material for drawers and menus. The separate `glass-veil` softens what sits behind a modal. |
| Accent | Brand, selected controls, links and primary actions. |
| Download and upload | Keep curves, legends and endpoint dots in sync. In device and route bars, length shows share and the two segments show the direction split. |
| CPU, memory, latency, DNS results, TCP and UDP | Follow site-wide semantic color discipline: normal / uncached forwarding / idle uses neutral gray (`--palette-dns-miss`), positive acceleration / probe passed / cache hits uses green (`--palette-cache`), filtering / policy warnings use amber (`--palette-dns-filter`), intentional user-configured policy blocks use policy indigo/violet (`--palette-dns-block`), and **danger red is strictly reserved for genuine failures, lookup errors, or disconnected faults**. |
| Healthy, warning and danger | Use text with a small marker for link states. Reserve warm tones for actual alerts and individual readings. Avoid coloring a whole history from the most recent sample. A failed probe is a missing latency measurement. Show the interruption and leave a gap in the plot. |

Vista uses neutral whites and graphite in the working theme. Keep saturated colors on data and actions. Give permanent charts and device rows solid backgrounds. Use the shared glass surface for menus, sticky controls, tooltips and drawers. Start with 80% opacity over 12px of blur in light mode and 16px in dark mode. Fall back to solid surfaces when blur is unavailable or reduced transparency is requested.

### Appearance and guides

- [Theme engine](../src/lib/theme/index.ts) owns the palette, active mode, contrast, opacity and optional color overrides for each mode. Hydrate before mounting React. Store only validated preferences. Use [AppearancePanel](../src/features/appearance/AppearancePanel.tsx) from any page. The shell accepts an optional scenario control from the demo build. Production ships all theme controls.
- Keep the six palettes available as starting points. Let people edit canvas, sidebar, surface, overlay, border, primary and secondary text, accent and the three data colors. A preset leaves custom colors saved. Reset one role to its inherited color or restore all appearance defaults.
- [GuideHoverCard](../src/components/ui/guide-hover-card.tsx) explains a label on hover, focus or tap. Use its `region` variant for a compact read-only chart. Pass readings from the feature. Keep interactive controls separate.
- **GuideHoverCard copy iron law (not a networking Wiki)**: Never spend Guide copy explaining generic networking concepts (such as "web traffic uses TCP and games use UDP", "DNS turns domains into addresses", or "download is incoming data from the internet"). Every Guide entry must answer three concrete questions: **(1) where Landscape collects this number, its sampling window and exact scope (what is included vs excluded); (2) which Landscape concept it connects to; (3) where to troubleshoot when abnormal**. Only genuinely opaque or counter-intuitive system metrics (Linux load average vs logical core count, process RSS vs tracked live allocations, P50/P95 tail latency) warrant a single plain-spoken analogy. Never describe the UI graphic itself ("each bar represents a core" — if the graphic needs explaining, fix the graphic).
- **Site-wide semantic color discipline**: Keep neutral gray for normal/forwarded/idle states, green for positive acceleration or passed probes, amber for filtering or policy warnings, policy indigo/violet for intentional user-configured blocks, and reserve red strictly for genuine failures, lookup errors, or link faults.
- Register each stable topic in [the guide registry](../src/lib/guide/registry.ts) with a route, category, bilingual keywords and an optional published documentation URL. Translate `guide.<topic>.title`, `description` and `tip` in both locales. Search matches both languages even when the UI uses just one.
- Use `buildGuideLink(topic)` for documentation and command results. Hash routes follow `#/<route>?guide=<topic>`, including `#/?guide=cores` for Overview. Copied links include the current deployment path and omit unrelated parameters, device identifiers and diagnostic input.
- The shell resolves the route and opens the full diagnostic drawer for `rule` and `mark`. The first visible matching `data-guide` trigger scrolls into view when mounted. Wait for scrolling to settle before showing the spotlight and popover. Respect reduced motion. Closing the guide replaces the current history entry, removing only `guide`.
- Domain diagnostics use the same wrapping rows in the quick result, search and full drawer. Preserve the rule filter, upstream, type, TTL, value, cache evidence, Mark action and selected target. Distinguish configured policy from observed traffic. A DNS check alone cannot prove a packet's final path.

### Reading router data

- WAN service state and probe availability are independent. A running session with probes disabled has no latency or loss sample. Use `health_check.enable` and the runtime sections. Show the underlying Ethernet port separately from a PPPoE virtual interface.
- Group the LAN directory by `iface_name`. Use `online` for presence and retain unknown interfaces. Read DHCP status separately. Physical LAN ports cannot identify downstream Wi-Fi clients. Show per-port rates only when measured. The active device ranking is a subset.
- Read `global_cpu_temp` as nullable, convert uptime seconds to days and hours, and treat zero swap capacity as disabled. DNS hit rate uses `cache_hit_count / total_effective_queries` with a missing result for a zero denominator. Plot query composition against all queries, separating cache hits, uncached effective queries (including local responses), filtered queries, blocks and errors. Mark P50 and P95 on the same latency scale and expose the average and P99 on demand.
- Join DNS checks to rule, upstream and Flow data. A configured interface, a container namespace, an explicit empty target list and missing configuration are different outcomes. Use the rule ID returned by the router for live lookups. Offline scenarios supply their own sample policies.

A local replay uses measured rates, observation times and sample intervals. Label the capture as a snapshot. Keep address and name mappings, credentials and raw responses off disk. De-identify before transferring any readings. Never add a home network capture to the public demo or router build. Missing observations stay missing. Map older versions at the data boundary and use the current API model for new work.

To replay a sanitized `OverviewSnapshot` locally, set `VISTA_CAPTURE_FILE` in the ignored `.env.mock.local` to the path of its private JSON file, then run `pnpm dev:mock` and select the snapshot. Keep the capture outside the repository. The mock development server accepts capture requests only over loopback. The standard four scenarios stay available. Neither build reads the capture.

After `pnpm build:demo`, set `VISTA_UI_SCREENSHOTS` to an output directory when running `pnpm check:ui` to save the Chinese desktop views of Security, Backup and Memory and the mobile Backup view. Backup screenshots use the sample downloaded during that run. The demo checks the version marker only. Leave TOML parsing and configuration validation to the router.

### Shape and type
- **Restrained small-radius geometry**: `8px` cards (`--radius-card`), `6px` controls (`--radius-control`), `4px` compact rectangular badges (`--radius-badge`), `10px` drawers (`--radius-drawer`), and flat hairline shadows (`0 1px 2px rgb(0 0 0 / 2.5%)`).
- **2K-readable high-density typography**: Use tabular figures for live values and monospace for addresses, timestamps and interfaces. Use 14px section headings, 13px list items, 12px metadata and 20px KPI numbers. Give current throughput the strongest weight and align smaller units on the value baseline.
- **No fake health verdicts**: Show concrete per-WAN statuses, probe latencies, sparklines, and explicit states (`online`, `degraded`, `offline`, `unknown`, `unconfigured`, `stale`). Never display a green "All healthy" banner without probe evidence.

## Quiet Flat-Tech SVG Micro-Icons (`src/components/icons/`)

- Utility chrome icons (search, chevrons, close, refresh, settings) use crisp `1.5px`-stroke `lucide-react` icons.
- Brand mark (`VistaLogo`), physical device icons (`DeviceArtwork`: TV, laptop, phone, desktop, NAS, console, router, IoT), and link media icons (`LinkArtwork`: fiber, cellular 5G, tunnel/VPN) use ultra-clean `16px–20px` flat linear/duotone SVGs (`1.4px–1.5px` strokes + subtle 10–14% accent fill, zero outer box containers or 3D shading).
- All custom SVGs scale cleanly at 16–24px and adapt harmoniously to Light and Dark themes.

## Full-Viewport Desktop (2K) + Mobile Responsive Parity

- **Desktop workbench chrome (`md+`)**: Full-height sticky sidebar with brand header, `⌘K` search, five routes, diagnostics, a clickable bottom-docked router card that adapts by context (router identity with version, CPU model/cores, uptime and DNS status on `/` so it never duplicates the overview hardware card; live pulse with CPU/memory meters, live throughput and uptime on sub-pages), and an unobtrusive account/sign-out row anchored at the bottom-left edge. Right side carries a `48px` sticky workspace header showing current page title + honest WAN status badge.
- **Desktop overview (`xl+`)** uses the browser’s usable width and height. Pair a flexible canvas (up to `102rem`) with a `22rem–26.25rem` dock. Let container width choose card columns. Size plots against `dvh` with readable limits. Short windows use one-line device rows and tighter spacing. The list and events scroll together above the trace form. Keep font sizes legible at different zoom levels.
- **Overview sizing** keeps WAN links at the top. In a wide canvas, put traffic and hardware performance side by side. Let the plots absorb spare height so the LAN, routing and DNS panels finish together. Stack the hardware readings below traffic when the canvas narrows. Keep a readable minimum plot size and let the page scroll when necessary. Test everyday window sizes such as 1920×920, 1536×730 and 1366×650 alongside larger desktops and phones.
- **Hardware readings** pair current utilization with per-core usage, load averages, RAM and swap sizes when available. Use compact, aligned rows and plot only supplied samples. Landscape’s interval endpoint returns a snapshot. Accumulate live readings within the signed-in session. The demo supplies explicit 15-minute CPU and RAM series for each scenario. Omit the plot if series are unavailable, and never infer a history from one reading.
- **Core usage** omits the redundant single-core reading, labels two to four cores individually and packs larger counts into a fixed-height chart. Expose the busiest cores and reported frequencies on demand. Highlight utilization from 85% without inferring a cause.
- **Traffic controls** use one line selector for multiple WANs. Keep a fixed sampling interval next to the chart title. Show a time switch only when multiple ranges are available.
- **Traffic attribution** uses current, online device rates from the snapshot. Show the leading download and upload contributors only for the combined WAN view. LAN totals come from the directory. Route shares use the active list and the guide explains their scope.
- **Mobile (`< md`)**: Compact `48px` top bar (`VistaLogo` + search trigger + WAN badge), single-column flowing overview + mobile direct links to Connections and DNS Logs, and fixed bottom 5-tab bar with safe-area padding (`env(safe-area-inset-bottom)`).
- **Secondary sub-navigation (`SectionSubNav`)**: Every multi-page section caps its sub-routes at **3–5 items (hard max 5)** and renders a shared top underline bar (`border-b border-hairline`, no gray capsule container or active shadows). Desktop (`sm+`) uses `40px` height with `13px` labels, quiet `14px` icons (`hidden sm:inline-block`), and a `2px` accent bottom line. Mobile (`< sm`, `390px`) uses a `44px` single-line horizontal scroll row with icons hidden, crisp short labels (`mobileLabelKey`), and auto-scrolls `[aria-current="page"]` into view. Never print raw backend capability identifiers on tabs or badges.
- **Mock and demo controls**: Keep preview controls in the workspace header on telemetry pages and omit them on non-telemetry routes such as `/login`. On mobile (`< md`), place account/sign-out at the top of the `AppearancePanel` popover so the top bar stays uncluttered.
- **Form validation & sign-in errors**: Render inline icon + danger text directly beneath the relevant fields rather than heavy red-filled alert boxes, keeping error states restrained and legible.
- **Version compatibility notices**: Stay completely silent on supported `0.29.x` routers. On older (`< 0.29.0`) or newer-series (`0.30.x+`, including pre-releases) routers, show a restrained `34px` desktop (`xl+`) hairline strip (`data-slot="compatibility-banner"`) below `WorkspaceHeader` (wrapping cleanly on mobile) backed by a frosted-glass detail dialog. Once dismissed for a host + version + baseline, fold into a quiet version pill (`data-slot="version-pill"`) beside the desktop sidebar account row and at the top of the mobile `AppearancePanel` popover.
- **Detail drawers**: `ResponsiveDrawer` (`src/components/ui/drawer.tsx`) renders as a crisp `400px` right slide-over panel on desktop (`md+`) and a bottom sheet with drag handle on mobile (`< md`).

## Primitives & Styling Rules

- Shared primitives in `src/components/ui/` own their appearance and expose stable `data-slot` attributes verified by `pnpm check:ui`. Pick `variant` and `size`. Layout classes (`w-*`, `flex-*`, `m*`, `shrink-0`, `self-*`) belong on call sites (`vista/no-ui-primitive-restyle`).
- **Primitive layout & anti-overflow contracts**:
  - `Button` (`data-slot="button"`): Always `shrink-0 whitespace-nowrap [&_svg]:shrink-0` so flex siblings never crush or wrap button labels outside fixed heights.
  - `CardHeader` / `CardFooter` (`data-slot="card-header"` / `"card-footer"`): Support structured `actions` slots (`min-w-0 flex-1` body + `shrink-0 flex flex-wrap items-center gap-2` controls) so narrow containers wrap cleanly without squeezing buttons.
  - `SegmentedControl` (`data-slot="segmented-control"`): Caps at `max-w-full overflow-x-auto` with `shrink-0 whitespace-nowrap` items.
  - `Badge` (`data-slot="badge"`): Strictly `shrink-0 whitespace-nowrap` for short statuses only.
  - `ResponsiveDrawer` (`data-slot="drawer"`): Fixed `shrink-0` header/footer, `min-h-0 flex-1 overflow-y-auto` body, and wrap-safe footer action groups.
  - `Tooltip` (`data-slot="tooltip"`): Viewport-safe `max-w-[min(20rem,calc(100vw-1.5rem))]` with `[overflow-wrap:anywhere]` for long domains.
  - `Input` / `PasswordInput` (`data-slot="input-group"`, `"input"`): Standard `40px` height (`text-base md:text-sm` to avoid mobile Safari zoom), focus ring via semantic `accent`, and focus-preserving password visibility toggle.
  - `FormField` pairs a label with its control by ID. Link invalid fields to the inline `FormError` with `aria-describedby` and the control ID followed by `-error`.
  - `ModalDialog` / `ConfirmDialog` (`data-slot="dialog"`): Radix modal rendered on `glass-surface` over `glass-veil` with wrap-safe footer actions (`compact` width for confirmations, standard width for detail dialogs).
  - `ToastProvider` / `useToast` (`data-slot="toaster"`, `"toast"`): Single replaceable frosted-glass status pill with hover/focus pause and accessible live regions.
  - `IconTile` (`data-slot="icon-tile"`), `MetricValue` / `TrafficPair` (`data-slot="metric-value"`, `"traffic-pair"`), `PageStateCard` (`data-slot="page-state-card"`), `Sparkline` (`data-slot="sparkline"`), and `StatusDot` (`data-slot="status-dot"`): Shared compact telemetry and page-state primitives used across Overview, Traffic, Memory, and System views.
  - **Collection View primitives (`src/components/ui/data-view/`)**: Reusable container-query table & mobile list toolkit backed by pure domain functions in `src/lib/domain/collection/` (`query`, `match`, `facets`, `stable-sort`) and `src/lib/hooks/useCollectionView.ts`.
    - `DataView` (`data-slot="data-view"`): `@container/dataview` shell supporting standalone `card` and divider-embedded `embedded` variants, with header, toolbar, active filters, edge-to-edge content, and footer slots.
    - `DataToolbar` (`data-slot="data-toolbar"`): Desktop inline search + facets row; collapses facets and sort controls into a single `ResponsiveDrawer` bottom sheet on mobile (`< md`).
    - `QuerySearch` (`data-slot="query-search"`): Free-text and `key:value` / quoted-value search with `/` shortcut, layered `Esc` dismiss, and frosted-glass counted autocomplete.
    - `FacetPopover` (`data-slot="facet-popover"`): Multi/single-select top-layer popover with cross-faceted counts and internal search; auto-hides when `<= 1` option exists.
    - `ViewPresets` (`data-slot="view-presets"`): Compact 32px clickable view pills with live counts.
    - `ActiveFilterBar` (`data-slot="active-filter-bar"`): Unified removable chips for search terms, tokens, facets, and diagram/URL context; renders zero height when empty.
    - `LiveLock` (`data-slot="live-lock"`): Live order freeze indicator (`live` / `frozen` / `pending` reorder count) that auto-freezes on table hover, row expand, keyboard focus, or popover open.
    - `DataTable` / `SortHeader` / `RowGroup` (`data-slot="data-table"`, `"sort-header"`, `"row-group"`): Full-bleed subtle banded `<thead>` with hover sort cue and active accent indicator, container-query priority columns (`0..3`), collapsible row groups, expandable sub-rows, and pointer/keyboard-separated `j`/`k`/`↑`/`↓`/`Enter`/`Esc` navigation using an inset `2px` left accent bar on keyboard focus only.
    - `DataList` (`data-slot="data-list"`): Mobile (`< md`) card-row list sharing groups and state with `DataTable` without horizontal squishing.
    - `LoadMoreBar` (`data-slot="load-more-bar"`) & `EmptyResult` (`data-slot="empty-result"`): Incremental pagination bar and empty state distinguishing no data from over-filtered results with one-click recovery hints.
  - **Reusable Cell primitives (`src/components/ui/cells/`)**: `CopyChip` (`data-slot="copy-chip"`, 600ms inline check without toast spam), `TruncateMiddle` (`data-slot="truncate-middle"`), `FlowChip` / `FlowDotCluster` (`data-slot="flow-chip"`, `"flow-dot-cluster"`), `RateStack` (`data-slot="rate-stack"`, distinguishes live 0-bps silent connections from unknown `--`), and `IdentityCell` (`data-slot="identity-cell"`).
- Use `CardHeader` and `CardFooter` for edge-to-edge card sections, `SelectMenu` for single selection with rich option rows, `MeterBar` for normalized single or stacked measurements and `KeyValueRow` inside a definition list for wrapping drawer fields. Domain components supply labels, icons, statuses and meter roles.
- Never write raw hex colors, built-in Tailwind color scales, arbitrary shadows, or static `style={{ ... }}` in feature/UI components (`vista/no-raw-design-values`). Runtime values (chart dimensions, progress bar percentages) are allowed.
- Never use raw `title="..."` attributes on HTML elements (`vista/no-native-title-tooltip`); use `Tooltip`.

## Benchmark Reference Pages

1. **Overview (`src/features/overview/OverviewPage.tsx`)** — Adaptive WAN cards, synchronized traffic and latency plots, hardware details, an interface tree with DHCP state and device counts, Smart Route Distribution and DNS/Egress summary. Keep active devices, recent events and Quick Domain Trace in the right dock while scrolling on desktop. The page coordinates selection, layout and drawer transitions. Each card owns its local filters. The shell owns navigation, command search, guide routing and the sidebar summary.
2. **Router Sign-in (`src/features/auth/LoginPage.tsx`)** — Architectural graticule canvas, floating hairline card, inline field/auth error text without heavy alert boxes, frosted-glass help popover, pre-auth `AppearancePanel`, and bottom-left sidebar / mobile popover `SignOutControl` backed by `ConfirmDialog` and `Toast`.
3. **Devices (planned: `/devices`)** — Search + filter pills + pagination + dense hairline-divided device rows + responsive detail drawer/sheet.
4. **System settings** share the compact About page grid and `SectionSubNav`. Security keeps the signed-in account and sign-out visible above the password form. Backup separates export from restore. Selecting a file validates it, and a confirmation explains what the next router start will do.
5. **Traffic attribution (`/insights/traffic`)** unifies the global window/direction controls, live and historical Watershed flow diagram, and embedded collection-powered device/flow/exit attribution table (`DataView variant="embedded"`, live scope echo badge, `ViewPresets`, tokenized `QuerySearch`, cross-counted Flow/Exit/Source facets, sortable columns, `LiveLock` order freeze, collapsible live silent and historical long-tail groups, bidirectional diagram hover/keyboard focus sync, URL deep-link `?ip=`/`?flow=` support, and inline device/WAN/trace drawers) inside one workbench card.
6. **Memory diagnostics (`/insights/memory`)** pairs the process RSS and tracked live allocations with the router sample time. Rank subsystems by live bytes. Their meters use tracked live bytes as the denominator. Keep an unavailable reading distinct from a measured zero.
