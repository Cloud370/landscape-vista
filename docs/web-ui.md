# Web UI design system

## Primitives

Use [shared UI](../src/components/ui/) for controls and data surfaces.
Each primitive owns its height, spacing, typography, borders and overflow.
Callers pick a size or variant and place the component in a parent layout.
Add a shared variant for a recurring treatment.

| Task | Where to start |
| --- | --- |
| Workbench controls | [WorkbenchBar and WorkbenchViewTabs](../src/components/ui/workbench-bar.tsx), [ScopePicker](../src/components/ui/scope-picker.tsx), [WorkbenchPopover](../src/components/ui/workbench-popover.tsx) |
| Forms | [FormField and Input](../src/components/ui/input.tsx), [SelectMenu](../src/components/ui/select-menu.tsx), [SegmentedControl](../src/components/ui/segmented-control.tsx), [Switch](../src/components/ui/switch.tsx) |
| Inventories | [Table slots](../src/components/ui/table.tsx), [LedgerFrame](../src/components/ui/ledger-frame.tsx), [DataView](../src/components/ui/data-view/) |
| Cell content | [IdentityCell, CopyChip, TruncateMiddle and CellOverflow](../src/components/ui/cells/) |
| Details | [ModalDialog and ConfirmDialog](../src/components/ui/dialog.tsx), [ResponsiveDrawer](../src/components/ui/drawer.tsx), [Tooltip](../src/components/ui/tooltip.tsx) |

Keep Tailwind styles in the owning component. [index.css](../src/index.css) owns semantic
theme roles, shared layout variables, browser integration and animation.
Use runtime styles for runtime values and shared controls for palette, contrast and glass.
Keep per-mode overrides when a palette changes. Let people reset one role or the full appearance.
Give charts and ledgers solid surfaces, and use shared glass for overlays with a solid fallback.
Use quiet flat icons so attention stays on the reading or action.

## Operational continuity

Open related details, editors and references in the current workspace. Preserve search,
filters, selection, sort, expansion and scroll, and return focus to the originating control.
Navigate when the operator explicitly chooses a destination. Keep the current context visible during loading.

Lead with a plain-language state, a meaningful count or a quiet trend. Put exact readings
in tooltips, diagnostics in details and definitions in guides. Keep repeated rows concise.
Keep refresh, sync, common creation and cache actions visible on desktop. Use the overflow
menu for rare or destructive actions and confirm disruptive writes. Use a named creation
menu when the operator must choose among multiple kinds of rule.

Pair toolbar `Input size="sm"` with compact pickers and toolbar-sized actions. Use default
inputs and field variants in forms. Bind `/` to search, and use searchable pickers for devices
and long lists. Top-align fields, place errors inline and name icon buttons and switches.
Keep editable mobile text at 16px and disable automatic capitalization and correction for technical input.

Smart Routing cards make it possible to find a channel by device, rule or exit, adjust it
and verify the path in place. Redirects retain the link back to the originating rule.
Security puts rule search and quick filters above the ledger. Operators can scan the same
rules by target device in collapsible groups. See the [router capability mapping](architecture.md).

## Inventories

Build native tables from `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`
and `TableCell`. For container-responsive grids, use the shared header and row styles
from `LedgerFrame`. Both use the [same text roles](../src/components/ui/table.tsx).
Match visible headings to row tracks and reserve action space before hover.
Show names at medium weight, descriptions in muted regular text and technical values
in regular tabular monospace. Use muted text for disabled rules. Cap dense chip lists
and open the complete values in a popover. Keep row buttons accessible on touch and keyboard.

## Guides

Use [GuideHoverCard](../src/components/ui/guide-hover-card.tsx) on unfamiliar labels or metrics.
Wrap left-aligned text titles, card headings, chart titles, column headers, and form/switch labels directly with the dotted underline trigger (`<GuideHoverCard topic="..." facts={...}>Label</GuideHoverCard>`) so the interface stays calm and consistent without `?` icon clutter; never place orphan `?` icons on the right side of toolbars.
Register a stable topic and bilingual keywords in the [guide registry](../src/lib/guide/registry.ts).
The [copy rules](i18n.md) write for operators new to Landscape Router: explain Landscape's underlying mechanisms (eBPF hooks, per-flow DNS, accounting boundaries, and design rationale) rather than repeating what the frontend screen already displays. Open with one plain sentence.
Use optional labeled details to explain how Landscape executes the feature, its scope and linkages, and what to check when behavior surprises you.
End with one concrete troubleshooting step. Reserve analogies for genuinely opaque metrics.

Use metric facts for short readings, tags for sets and paths for directional relationships.
Use the shared guide link builder for command results and docs. The shell scrolls to the
visible trigger, respects reduced motion and removes the guide parameter on dismissal
or when the destination cannot be opened. A guide can select a tab and leaves that tab
selected when dismissed. The host terminal guide opens from the container workbench.
Keep unrelated device IDs and diagnostic input out of copied links.

## Reading router data

- Keep WAN service state, probe availability and sample age independent. Show the physical link and PPPoE interface separately. A failed or disabled probe leaves a gap in the latency plot.
- Group LAN devices by interface and keep unknown interfaces. Read presence and DHCP separately. The active device ranking covers a subset. Show port rates where measured and avoid inferring downstream Wi-Fi clients from the port.
- Treat CPU temperature as nullable and zero swap capacity as disabled. Pair current CPU and RAM with reported core, load and swap readings. Accumulate samples during the signed-in session and leave the plot empty where there is no history.
- Calculate DNS hit rate over effective queries, leaving it unavailable for a zero denominator. Count cache hits, uncached effective queries, filtering, policy blocks and failures against all queries. Use a common scale for P50 and P95 and expose average and P99 on demand.
- Join DNS checks to the reported rule, upstream and route. Keep the query type, TTL, value, cache evidence, routing action and target together. Distinguish a configured WAN, a container exit, an explicit block and missing configuration. Show observed routes independently of DNS verdicts.
- For traffic attribution, use current online device rates and report combined-WAN leaders in the combined view. Read LAN totals from the device directory and explain the scope of route shares. Keep WAN selection and sampling intervals visible where applicable.
- Separate process RSS from tracked live allocations. Rank subsystems by live bytes and use tracked live bytes for their shares. Distinguish unavailable data from a measured zero.

Site-wide colors follow the readings. Use neutral for normal, forwarded and idle states,
green for passed checks and cache hits, amber for filtering and policy warnings,
policy violet for deliberate blocks and red for failures. Mark individual faults and
keep the rest of the time series tied to its measured values.

Replay local captures using their observed rates, times and intervals and label them as
snapshots. Keep private captures and credentials outside the repository and builds. Use
`VISTA_CAPTURE_FILE` with loopback-only `pnpm dev:mock` for a sanitized local replay.

## Shell, terminal and analysis

Keep WAN links at the top of Overview. Put traffic and hardware panes side by side when
space permits, use the remaining height for plots and stack content as the viewport narrows.
Keep the adjustable desktop sidebar and independent live rail, and use a touch-accessible
bottom bar on phones. Preserve sidebar preferences and adapt to the available workspace.
Preserve section tabs during lazy navigation and indicate the pending destination.
Keep compatible router versions quiet. A dismissed compatibility notice remains accessible
from the version label.
Use focused modals for form tasks, drawers for cross-page tools and a docked inspector to
keep the underlying workbench in reach. Mobile drawers follow the visual viewport above the keyboard.

The authenticated shell owns the router terminal so diagnostics can start on any page.
Connect on explicit open. Reopening, resizing, maximizing, splitting or changing route keeps active
sessions and output. Retain edge sizes and offer touch keys without stealing focus.
Mark new background output. Closing a tab, disconnecting or signing out releases the
appropriate sessions. Shell preferences apply to new sessions and reconnects. Demo sessions are read-only.
Keep touch keys and visual viewport tracking on compact-height and coarse-pointer screens.
Smart Routing keeps editor drafts mounted while switching between the docked panel and
the scroll-locked drawer, and while a maximized terminal covers the workbench. The drawer
also takes over when the bottom terminal leaves too little height for a docked editor.

Open useful DNS trends, connection analyses, IP rankings, traffic diagrams and certificate
timelines as soon as data is available. A visible collapse control lets operators focus on the
ledger. Keep source, protocol and destination aligned and give expiry filters and markers
their own space on phones. Place pause and manual refresh together for live feeds.
Pause DNS log polling while inspecting or keyboard-scanning a row and resume when the interaction ends.

## Verification

Run `pnpm check`, `pnpm build && pnpm check:prod-guard` and
`pnpm build:demo && pnpm check:ui`. The [UI suite](../scripts/ui-checks/)
checks toolbar alignment and overflow across routes, viewports and both locales.
Inspect desktop and phone surfaces, dialogs and guides in the affected scenarios and themes.
