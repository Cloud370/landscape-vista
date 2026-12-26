<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/readme/logo-light.svg" />
  <img src="./.github/readme/logo-light.svg" width="64" height="64" alt="Landscape Vista logo" />
</picture>

<h1>Landscape Vista</h1>

<p><strong>An elegant, clear web console for <a href="https://github.com/ThisSeanZhang/landscape">Landscape Router</a>.</strong><br />Effortless for everyday home use, engineered cleanly to carry 100% of Landscape's power underneath.</p>

<p>
  <strong>English</strong> ·
  <a href="./docs/README.zh-CN.md">简体中文</a>
</p>

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-1d1d22?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/React-19-2454cf?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-108f89?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3474e2?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/i18n-EN_%7C_%E4%B8%AD%E6%96%87-63636d?style=flat-square" alt="Bilingual EN and zh-CN" />
</p>

<p>
  <a href="#highlights">Highlights</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#build--deployment-target">Build &amp; Deploy</a> ·
  <a href="#information-architecture">Architecture</a> ·
  <a href="https://github.com/Cloud370/landscape-vista/milestones">Roadmap</a> ·
  <a href="./.github/CONTRIBUTING.md">Contributing</a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/hero-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/readme/hero-light.webp" />
  <img src="./.github/readme/hero-light.webp" width="100%" alt="Landscape Vista desktop workbench and mobile view" />
</picture>

<sub>Automatically adapts to your GitHub light or dark theme. Captured directly from the offline demo build.</sub>

</div>

---

> [!NOTE]
> **Active Release Candidate (19/19 routes shipped)**: All 5+1 sections and 19 application routes are now implemented and wired to Landscape Router `0.29.x` (`>= 0.29.0`) APIs. Try the full workbench offline with `pnpm dev:mock`, or connect read-only/live via `pnpm dev`. Before replacing a production router's `web_root`, back up your existing `web_root` and keep `/scalar/*` intact.

## Highlights

Most router panels either hide everything behind toy dashboards or dump raw kernel tables on screen. Landscape Vista is designed from first principles around how people actually check and tune their home network:

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Honest telemetry &amp; traffic attribution</strong><br />
      Real-time throughput synced with link latency, Watershed Sankey attribution from devices to Smart Routes and exits, adaptive 1–64 core CPU views, LAN port distribution, and DNS breakdowns. Never fabricates an "All Healthy" badge without probe evidence.
    </td>
    <td width="50%" valign="top">
      <strong>Built to be understood (76 guided topics)</strong><br />
      Unified dotted-underline <code>GuideHoverCard</code> popovers explain Landscape's real eBPF and routing internals across all 19 routes, searchable via <code>⌘K</code> with shareable <code>?guide=&lt;topic&gt;</code> spotlight links.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>In-place operational flow &amp; global terminal</strong><br />
      Named Smart Route cards with frosted-glass editing panels, read-only Verdict Probe &amp; priority ruler, and a persistent split-pane Router Terminal that stays connected across routes and adapts cleanly to iPhone keyboards.
    </td>
    <td width="50%" valign="top">
      <strong>Three-layer semantic themes + mobile parity</strong><br />
      Six built-in light and dark palettes plus live custom overrides for 11 semantic color roles, contrast, and frosted-glass opacity, paired with a 5-tab mobile bar and bottom-sheet drawers on <code>390px</code> screens.
    </td>
  </tr>
</table>

### Closer Look

<table>
  <tr>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/traffic-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./.github/readme/traffic-light.webp" />
        <img src="./.github/readme/traffic-light.webp" width="100%" alt="Traffic attribution Watershed Sankey from devices through Smart Routes to exits" />
      </picture>
      <br />
      <sub><strong>Traffic Attribution (<code>/insights/traffic</code>)</strong> · Watershed Sankey tracing devices → Smart Routes → exits</sub>
    </td>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/flows-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./.github/readme/flows-light.webp" />
        <img src="./.github/readme/flows-light.webp" width="100%" alt="Smart Routes cards with frosted Verdict Probe and priority arbiter ruler" />
      </picture>
      <br />
      <sub><strong>Smart Routes &amp; Verdict Ruler (<code>/network/flows</code>)</strong> · Named route cards, redirects &amp; live priority arbitration</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/topology-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./.github/readme/topology-light.webp" />
        <img src="./.github/readme/topology-light.webp" width="100%" alt="Interactive logical topology across LAN ports, bridges, VLANs and WAN links" />
      </picture>
      <br />
      <sub><strong>Interfaces &amp; Logical Topology (<code>/network/topology</code>)</strong> · Interactive WAN, VLAN, Bridge &amp; LAN graph with lockout guard</sub>
    </td>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/terminal-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./.github/readme/terminal-light.webp" />
        <img src="./.github/readme/terminal-light.webp" width="100%" alt="Persistent split-pane Router Terminal docked beneath aligned Devices ledger" />
      </picture>
      <br />
      <sub><strong>Global Split Terminal &amp; Devices (<code>/devices</code>)</strong> · Persistent host shell across routes + 12-bar device activity sparklines</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/system-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./.github/readme/system-light.webp" />
        <img src="./.github/readme/system-light.webp" width="100%" alt="System General settings with NTP clock offset precision dial" />
      </picture>
      <br />
      <sub><strong>Precision System Controls (<code>/system/general</code>)</strong> · NTP clock offset dial, retention ruler &amp; global services</sub>
    </td>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/appearance-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./.github/readme/appearance-light.webp" />
        <img src="./.github/readme/appearance-light.webp" width="100%" alt="Custom semantic theme studio and frosted glass panel" />
      </picture>
      <br />
      <sub><strong>Custom Theme Studio</strong> · 6 curated palettes, 11 semantic color roles, contrast &amp; glass opacity</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>Preview indexable dotted-underline guide cards (deep-link spotlight)</strong></summary>
<br />
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./.github/readme/guide-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="./.github/readme/guide-light.webp" />
    <img src="./.github/readme/guide-light.webp" width="88%" alt="Deep-linked GuideHoverCard explaining WAN eBPF throughput accounting" />
  </picture>
  <br />
  <sub>Opening <code>#/?guide=traffic</code> scrolls directly to the metric, spotlights it, and opens a structured guide card explaining Landscape's underlying eBPF behavior with a one-click copy link.</sub>
</p>
</details>

---

## Quick Start

Requires **Node.js 22.13+** (or **24 LTS**) and **pnpm**.

```bash
pnpm install
```

### Try it offline (4 built-in mock scenarios)

Explore `onboarding` (2-core ARM), `home` (4-core), `power` (16-core dual-WAN), and `incident` (8-core with a 94% hotspot) with no router required:

```bash
pnpm dev:mock
```

### Live router proxy (for API adapter development)

```bash
cat <<'EOF' > .env.local
VITE_PROXY_ADDRESS=192.168.1.1
VITE_PROXY_PORT=6443
EOF
pnpm dev
```

Vite serves locally on `127.0.0.1:5173` and proxies `/api` (HTTP + WebSocket) and `/scalar` to your router. Live router API wiring is tracked in [GitHub Milestones](https://github.com/Cloud370/landscape-vista/milestones).

---

## Build & Deployment Target

Landscape Vista compiles to a pure static SPA with zero SSR and zero mock/dev leakage:

```bash
pnpm build
pnpm check:prod-guard
```

All 19 application routes across Overview, Devices, Network, Services, Insights, and System are wired to **Landscape Router `0.29.x` (`>= 0.29.0`)** APIs. The deployment target for `dist/web/` is the router’s `web_root` directory. Older routers receive a non-blocking upgrade prompt.

> [!IMPORTANT]
> When deploying `dist/web/` into Landscape's `web_root`, always keep the existing `/scalar/*` files intact. Removing `/scalar/*` will cause `/api/docs` to render blank.

To build a standalone offline demo into `dist/demo/` (works at root or sub-paths like GitHub Pages):

```bash
pnpm build:demo
```

---

## Information Architecture

Vista reorganizes Landscape's 28+ backend modules into a **5+1 Information Architecture** so beginners only see five familiar areas while power users retain 100% access to topology, Flow rules, containers, and live metrics.

```mermaid
flowchart LR
  API["Landscape OpenAPI SDK\n(@landscape-router/types)"] --> Adapter["src/lib/api\nunwrap · auth · WS"]
  Adapter --> Domain["src/lib/domain\npure models · trace · telemetry"]
  Domain --> UI["src/features & src/components\n5+1 IA · UI primitives · GuideHoverCard"]
  Theme["src/lib/theme\n3-layer semantic tokens"] --> UI
```

| Section | Route | Scope |
| :--- | :--- | :--- |
| **Overview** | `/` | WAN links, synced traffic & latency, adaptive 1–64 core hardware, LAN ports, route shares, DNS breakdown, live dock & domain trace |
| **Devices** | `/devices` | Unified LAN discovery, ARP presence, MAC binding, DHCP leases, and per-device traffic |
| **Network** | `/network/*` | Interactive logical/physical topology & NIC tuning, Smart Routes (Flow + Shaper), DNS, Region/Geo lists, Firewall & NAT |
| **Services** | `/services/*` | Docker & native containers (with Web PTY), Domains/DDNS/Certs, HTTPS Reverse Proxy Gateway |
| **Observe** | `/insights/*` | Traffic attribution (live & historical Watershed), live & historical connections, DNS query logs, memory self-monitor, instant Domain Route Trace |
| **System** | `/system/*` | General settings, full Appearance studio, Security & access, Backup & restore, About |

See [docs/architecture.md](./docs/architecture.md) for the complete 100% page-by-page mapping and engineering invariants, and track active delivery milestones in [GitHub Milestones](https://github.com/Cloud370/landscape-vista/milestones).

---

## Verification & Quality Gates

Every change is verified across static rules, production isolation, and real headless browser layout invariants:

```bash
pnpm test           # Domain, API adapter, live overview, traffic attribution & WS unit tests
pnpm check          # TypeScript + ESLint (8 custom vista/* rules) + i18n & docs sync + unit tests + Knip
pnpm build && pnpm check:prod-guard
pnpm build:demo && pnpm check:ui   # all 19 routes + login × 5 viewports (390/1024/1366/1920/2560) × EN/zh-CN
```

---

## Contributing

Contributions from both humans and AI-assisted workflows are welcome. PR descriptions and issue discussions can be written in **English or 简体中文**; git commits follow **Conventional Commits** in English.

Read [CONTRIBUTING.md](./.github/CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md) before opening a pull request.

## License

Released under the [MIT License](./LICENSE).
