# Glossary (Landscape Internals -> Human Copy)

Every user-facing label must stay consistent across pages and languages. Show the plain-language term first; reveal the underlying Landscape concept only in tooltips, summaries, or advanced sections. Never expose raw backend capability flags (`gateway`, `mem_track`, `metric_persistent`, `container`) in navigation tabs, badges, or main copy — keep them in `⌘K` search keywords only, and follow the dual-tone copy standard in [docs/i18n.md](i18n.md) (precise in facts, concise and plain-spoken in guidance).

| Landscape Internal | zh-CN (Primary UI) | en-US (Primary UI) | Plain-language mental model |
| :--- | :--- | :--- | :--- |
| WAN Interface / Link | 宽带出口 | Internet Link / WAN | Upstream ISP connection (fiber, dial-up, backup link). |
| LAN Interface (`enp2s0`, bridge) | 局域网接口 / LAN 接口 | LAN Interface / LAN Port | Physical or bridged internal router port serving downstream switches, APs, and wired devices. |
| LAN Interface / DHCPv4 | 局域网 | Local Network | Internal network serving home devices and IP assignment. |
| ARP / Online Presence History | ARP 在线历史 / 已发现设备 | Discovered Devices / Presence | Devices seen on LAN interfaces via ARP/neighbor tables, including recently offline hosts. |
| Enrolled Device / MAC Binding | 固定设备 / 设备 | Device | A phone, laptop, TV, or NAS connected to the router. |
| Health Check (`health_check`) | 健康探测 | Health Check | Periodic reachability probe on a WAN link that measures latency and packet loss independently from session state. |
| Logical / Physical Topology | 逻辑拓扑 / 物理拓扑 | Logical / Physical Topology | Two complementary views of the router: logical WAN/Core/LAN/VLAN paths vs. physical NIC ports. |
| MSS Clamping | MSS 钳制 | MSS Clamping | Adjusting TCP max segment size on PPPoE/tunnel links to prevent packet fragmentation stalls. |
| Flow (`flow_id`) | 智能分流通道 | Smart Route | A named traffic lane deciding which exit a device or domain takes. |
| Flow Match Rule | 设备归属规则 | Device Match | Which devices or IPs enter a Smart Route. |
| Flow target / `netns` | 容器出口 / 出口 | Container Exit / Exit | A policy can send traffic to a WAN interface or a container network namespace (`netns`); an explicit empty list blocks traffic. |
| DNS Mark | 分流动作 | Routing action | A rule can redirect a match to a named route by its Flow ID. |
| DNS Rule / Upstream | 域名解析规则 | DNS Rule | How specific domains are resolved and tagged for routing. |
| DNS Filter / Block | DNS 过滤 / 拦截 | DNS Filter / Block | Queries filtered by answer type (e.g. `only_ipv4`) or blocked by policy, counted separately from cache hits and errors. |
| DNS P50 / P95 Latency | P50 / P95 延迟 | P50 / P95 Latency | Median (50th percentile) and tail (95th percentile) DNS response times showing normal speed vs. slow outliers. |
| GeoSite / GeoIP | 地区与服务清单 | Region & Service Lists | Curated domain/IP groups (streaming, domestic, gaming). |
| NAT / Static Mapping | 端口映射 | Port Forwarding | Exposing an internal device port to the public internet. |
| Gateway (Reverse Proxy) | 域名反向代理 | Web Gateway | Routing HTTPS domains safely to local web services. |
| WAN Shaper (HTB/Cake) | 带宽与队列整形 | Bandwidth Shaping | Preventing one upload/download from causing latency spikes. |
| Self Monitor | 路由器体征 | Router Vitals | CPU, memory, and temperature health of the router itself. |
