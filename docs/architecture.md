# Architecture & 100% Feature Mapping

Landscape Vista reorganizes Landscape Router's 28+ legacy screens into a **5+1 Information Architecture** designed around user intent: five primary sections in the main navigation (mirrored 1:1 on the mobile bottom 5-tab bar) plus a lightweight **Observe & Diagnostics** group in the desktop sidebar (and `⌘K` palette).

## 5+1 Information Architecture & Original Page Mapping

Every original `landscape-webui` route maps explicitly to a Vista route declared in [src/router/routes.ts](../src/router/routes.ts). Backend feature flags (`capability`) gate UI sections without breaking routers that disable optional modules.

| Vista Section | Route | Original `landscape-webui` Modules Covered | Backend `capability` |
| :--- | :--- | :--- | :--- |
| **Overview** | `/` | `Dashboard` (WAN/LAN telemetry, hardware load, route shares, DNS summary, live dock & inline trace) | — |
| **Devices** | `/devices` | `LAN Devices` (`/network/lan-devices`) + `MAC Binding / Enrolled Device` (`/mac-binding`) + `Src IP Live Traffic` (`/metrics/conn/src`) | — |
| **Network** | `/network/topology` | `Topology (Logical & Physical)` (`/topology/logical`, `/topology/physical`) + `Route Status` (`/network/routes`) + `IPv6-PD` (`/network/ipv6-pd`) | — |
| **Network** | `/network/flows` | `Flow` (`/flow`), Flow Match Rules, `WanShaperPanel`, and end-to-end `RouteTrace` | — |
| **Network** | `/network/dns` | `DNS Upstream` (`/dns/upstream`) + `DNS Redirect` (`/dns/redirect`) + per-Flow DNS rules | — |
| **Network** | `/network/geo` | `Geo Domain / GeoSite` (`/geo/domain`) + `Geo IP` (`/geo/ip`) | — |
| **Network** | `/network/security` | `Firewall` (`/firewall-nat/firewall`) + `Static NAT v4` (`/firewall-nat/nat/v4`) + `Static NAT v6` (`/firewall-nat/nat/v6`) | — |
| **Services** | `/services/containers` | `Docker` (`/docker`) + `Native Container` (`/container`) + explicit opt-in Web PTY dock (`/api/ws/pty/sessions`) | `container` (native tab) |
| **Services** | `/services/domains` | Hostname coverage ledger and certificate expiry ruler, with DDNS (`/dns/ddns`), DNS provider profiles (`/dns/provider_profiles`), ACME accounts (`/cert/accounts`) and certificate orders (`/cert/certs`) | Optional Web Gateway associations |
| **Services** | `/services/gateway` | HTTPS reverse proxy (`/gateway`): scan host routes, configured certificate matches, and upstreams in a ledger with inline path forks | `gateway` |
| **Observe & Diagnostics** | `/insights/traffic` | Real-time & historical Traffic Attribution (Watershed flow diagram + grouped device/flow/exit table) | `metric_persistent` (history windows) |
| **Observe & Diagnostics** | `/insights/connections` | `Live Connections` (`/metrics/conn/live`) + `Iface Metric` (`/metrics/conn/iface`) + `Src/Dst IP` (`/metrics/conn/src`, `/metrics/conn/dst`) + `Connection History` (`/metrics/conn/history*`) | `metric_persistent` (history tabs) |
| **Observe & Diagnostics** | `/insights/dns` | `DNS Metrics & Logs` (`/metrics/dns`) | — |
| **Observe & Diagnostics** | `/insights/memory` | Process RSS, tracked live allocations and subsystem shares from a single snapshot | `mem_track` |
| **Observe & Diagnostics** | Drawer (`⌘K` / Trace) | Cross-page `Domain Route Trace` (DNS Rule -> Flow Mark -> WAN/Container Exit) | — |
| **System** | `/system/general` | `Config` (`/config` — core services, UI/API defaults, time, logging) | — |
| **System** | `/system/appearance` | Full-page theme & palette studio (backed by shared `src/lib/theme/` + `AppearancePanel`) | — |
| **System** | `/system/security` | Current session, sign-out and administrator password change | — |
| **System** | `/system/backup` | Export a TOML backup, validate a same-version file and confirm staging for the next router start | — |
| **System** | `/system/about` | `About` (`/about` — router version, capabilities, OpenAPI `/scalar` docs link) | — |

All 19 application routes in the table are shipped. Sign-in is at `/login`. The Web Gateway and memory diagnostics depend on the router build.

> Primary navigation links directly to each default sub-route. Parent paths (`/network`, `/services`, `/insights`, `/system`) redirect immediately to their default sub-route so deep links and breadcrumbs remain canonical. Every multi-page section caps its secondary navigation (`SectionSubNav`) at **3–5 items (hard max 5)** using a sticky shared hairline-underline bar (desktop `40px` with `14px` icons; mobile `44px` single-line horizontal scroll with short labels). Raw backend capability flags (`gateway`, `mem_track`, `metric_persistent`, `container`) stay strictly in route metadata and `⌘K` search keywords, never rendered on tabs or badges.

## Advanced Router Capability Design Principles

Vista is not a stripped-down "lite" UI. It keeps 90% of everyday interactions effortless while keeping 100% of power-user controls one click away.

### 1. Interactive Network Topology & Quick Interface Tuning (`/network/topology`)

- **Dual-mode switch**:
  - **Logical Topology Canvas**: Interactive graph connecting `WAN Uplinks <-> Router Core <-> LAN Bridges / Ports <-> VLAN / PPPoE` sessions. Clicking any node opens a docked desktop inspector or mobile bottom sheet to adjust Zone assignment, bridge membership, PPPoE/DHCPv4/IPv6-PD, MSS clamping, health checks, bandwidth shaping (`HTB/Cake`), and CPU `RPS/XPS` softirq queue affinity without hunting across separate menus.
  - **Physical NIC Port Matrix**: Hardware-oriented port layout showing physical link speed, duplex, carrier state, and offload settings, collapsing cleanly to a scannable vertical list on mobile (`390px`).
- **Topology and lockout prevention** use the same graph of physical ports, VLAN parents, bridge controllers, LAN memberships and WAN carriers. Evaluate disruptive actions with `assessInterfaceActionRisk` before submitting them. A known management path, possible paths through several live members and an unknown caller have distinct risk levels. Missing caller data requires confirmation for active network changes. Link speed and duplex stay unknown until the router supplies them.
- **LAN edits** use the topology endpoint’s consistent snapshot of networks and members. Replacing one port’s VLAN memberships retains its bridge memberships and echoes every original version alongside the complete desired set. Membership changes use the same caller-path assessment as other disruptive actions.

### 2. Overview & Custom Dashboard Evolution

- The default Overview (`/`) stays a high-signal troubleshooting workbench: objective WAN cards, synchronized traffic/latency, hardware performance, LAN port tree, route distribution, DNS health, and the right live dock. Clicking any WAN or LAN node opens its detail drawer with quick actions and a direct link into `/network/topology`.
- Live Overview joins WAN, interface, LAN and service snapshots with optional connection and DNS metrics. It retains only the current session’s last 15 minutes of chart samples in memory. Missing readings leave gaps. DNS uses the router’s own five-minute window.
- Domain inspection uses the router’s read-only DNS check. The returned rule ID selects the upstream and routing action. Configured exits describe policy, while live connection metrics describe observed traffic. The offline demo and local replay can show sample policies. DNS log traces keep the original query type and flow for the read-only re-check. The current device match reports IPv4 and IPv6 flows separately.
- State persistence is designed to align with Landscape's `GET/PUT /api/v1/system/dashboard/{profile}` preference model so power users can later opt into pinning an interactive mini-topology widget or rearranging overview modules without bloating the default home screen.

### 3. Progressive Disclosure (90% Clean Surface, 100% Underlying Power)

- **Smart Routing (`/network/flows`)** joins configured flows, the system default, DNS and destination IP rules, DNS runtime state and redirect targets into a shared directory. Distinguish configured channels from IDs that have rules or are only referenced. Show DNS and destination IP redirects together, with configured exits and observed IPv4 and IPv6 routes separately. An existing flow keeps its ID when edited. WAN exits join their CAKE egress shaper by link ID. Container exits and explicit blocks have no WAN queue. Keep the implicit default flow visible. Flow deletion removes its DNS and destination IP rules. Destination conditions match with OR and an empty list is inert. Failover ranks positive priorities independently for IPv4 and IPv6. Route verdicts and DNS diagnostics are read-only, with separate actions for cache changes.
- **DNS and destination rules** retain the original flow ID on edits. Imports use the router’s batch creation endpoints. A successful write refreshes the dependent policy views.
- Rule priorities use 0–65535, with 65534 as the maximum for port rules. Lower values win first. Port, DNS and ordinary destination IP matches break ties in that order. Policy writes, cache resets and refreshed snapshots expire the workbench verdict. The probe compares retests by destination address and accepts source and destination ports for five-tuple hashing. Its cache consistency check covers L1 and L2.
- GeoIP firewall blacklist entries use positive matching on the current router. Clear legacy inverse flags in the editor before enabling a disabled rule. Grouped IPv6 exposure shows the full set of targets affected by deleting a shared rule.
- **GeoSite and GeoIP** keep source IDs, cache keys and refresh tasks scoped by kind. A missing file can start a refresh. Report this separately from a running task or a failed download.
- **Security** keeps firewall sources and IPv4 port translations distinct from IPv6 port policies. The IPv4 port check is advisory and the router enforces conflicts on save.
- **IPv6-PD Visual Prefix Planner**: Turns raw delegated prefixes and IAID/subnet math into a visual allocation view inside `/network/topology` while preserving exact raw parameters for advanced editing.
- **Devices (`/devices`)** joins the live directory with enrolled devices by device ID, with unique MAC addresses as a fallback. Retain offline bindings and temporary visitors. Attribute traffic only to uniquely owned online addresses. Missing statistics stay unknown. The device drawer groups DHCP options, static assignments, icons and tags under Advanced.
- **Unified Containers & Web PTY (`/services/containers`)** keeps Docker and native container identities separate. Only probe the native runtime with the `container` capability. Image task streams use session-bound WebSockets. The shared Web PTY dock belongs to the authenticated app shell and opens from Containers and the global navigation. Logs and editable configuration are separate from list summaries.
- **Domain chains (`/services/domains` and `/services/gateway`)** join DDNS and DNS providers, certificate coverage and optional HTTPS routes by hostname. Router list responses can contain credentials and private keys. Project public fields before caching summaries and load edit payloads separately.
- **Insights** distinguishes unavailable collectors and unsupported persistent history from a measured zero. Query bounds and timestamps use the units of the corresponding router service.

## Core Engineering Invariants

1. **HashRouter for static `ServeDir` safety**: `src/App.tsx` uses `createHashRouter` so refreshing any deep link (`#/network/topology`, `#/?guide=cores`) never triggers a 404 from Landscape's static file server. Guide deep links always follow `#/<route>?guide=<topic>`.
2. **Configuration writes** merge edits into the original JSON, preserving unknown fields and replacing arrays as units. Echo a file section’s `hash` as `expected_hash` or a database row’s exact `update_at`. Only HTTP 409 with `config.conflict` or `lan_ipv6.config_conflict` signals a stale version. Reload or reconcile explicitly. Other 409s require resolving a domain constraint. Never retry a write automatically.
   - Use [query keys and invalidation groups](../src/lib/query-keys.ts) to refresh affected reads after a successful write. Session changes clear the query cache.
   - [Managed sockets](../src/lib/api/ws.ts) read the current token on each connection and stop on session changes. Task streams reconnect with bounded backoff after transient closures. A PTY opens a new shell per connection and requires explicit opt-in to reconnect.
   - Binary downloads use `fetchBinaryBlob` on the authenticated HTTP client. Only JSON responses carry the SDK’s `data` envelope.
   - The initialization export is a JSON envelope containing TOML. Import validation and staging require separate submissions. Staging writes the initialization file for the next startup and leaves the running configuration unchanged. Dashboard profiles use their own `updated_at` revision and distinguish a missing layout from a saved empty one.
   - Keep password submissions and backup contents out of the query cache and browser storage. Clear password fields on submit. Only the file that passed validation may be staged, and only after confirmation.
3. **Three-tier build & data isolation**:
   - **Live local capture replay**: Loopback-only in `pnpm dev:mock` via `VISTA_CAPTURE_FILE` in ignored `.env.mock.local`; never committed or bundled.
   - **Public offline demo (`dist/demo/`)**: Uses sanitized static MSW scenarios (`onboarding`, `home`, `power`, `incident`) with relative `base: "./"`.
   - **Production router bundle (`dist/web/`)**: Zero MSW workers, zero mock fixtures, zero dev scenario controls (`pnpm check:prod-guard` fails CI on any leak). All user-facing appearance controls (`src/lib/theme/` & `AppearancePanel`) ship in production.
4. **Strict layer boundary**: Raw `@landscape-router/types`, `axios`, `fetch`, and `new WebSocket` are restricted to `src/lib/api/` and `src/lib/domain/` (`vista/no-raw-api-in-features`). Older API shapes are normalized at the adapter boundary rather than inside React components.
5. **Pragmatic upstream boundary & live-adapter boundary**: Landscape Router is an actively evolving upstream, not an immutable black box. Lightweight normalization and multi-endpoint composition belong cleanly inside `src/lib/api/`. Clear backend bugs or broken contracts should be fixed upstream rather than papered over with complex frontend hacks (if a bug temporarily blocks a core flow, keep only a minimal `// TODO(upstream)` shim in `src/lib/api/`). When an upstream architectural choice would be invasive to rewrite, respect it and build the clearest experience around reality. Live router adapters are wired incrementally against `@landscape-router/types` (tracked in GitHub Milestones) while MSW fixtures keep offline development and the public demo self-contained; upstream API enhancements are tracked via the [Upstream API Proposal](../.github/ISSUE_TEMPLATE/upstream_api_proposal.yml) template.
6. **Router real-world runtime constraints**: Never enforce JWT expiry using the browser's `Date.now()` clock — freshly booted routers before NTP sync can lag behind client devices by hours and would trap users in a sign-in loop. Treat router `401` responses as authoritative for expiry, and do not block LAN router requests based on `navigator.onLine` heuristics.
7. **Backend version compatibility baseline**: Landscape Vista targets the active Landscape Router `0.29.x` generation (`>= 0.29.0`, locked to `@landscape-router/types`) rather than carrying multi-generation `0.x` legacy branches. Within `0.29.x`, optional modules are gated dynamically via `GET /api/v1/system/info/capabilities`, missing optional fields degrade gracefully, and unknown JSON fields are preserved on write. After sign-in, Vista checks `GET /api/v1/system/info`: compatible `0.29.x` routers stay silent, while older (`< 0.29.0`) or newer-series (`0.30.x+`, including pre-releases) routers show a restrained, dismissible compatibility notice and detail dialog that folds into a quiet version pill per host + version once dismissed.
