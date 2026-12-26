<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../.github/readme/logo-light.svg" />
  <img src="../.github/readme/logo-light.svg" width="64" height="64" alt="Landscape Vista 图标" />
</picture>

<h1>Landscape Vista</h1>

<p><strong>为 <a href="https://github.com/ThisSeanZhang/landscape">Landscape Router</a> 打造的优雅现代 Web 控制台。</strong><br />从界面风格、交互细节到代码架构都追求克制与优雅，让普通人上手即懂，同时完整承接 Landscape 的全部高阶能力。</p>

<p>
  <a href="../README.md">English</a> ·
  <strong>简体中文</strong>
</p>

<p>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-MIT-1d1d22?style=flat-square" alt="MIT 协议" /></a>
  <img src="https://img.shields.io/badge/React-19-2454cf?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-108f89?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3474e2?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/i18n-EN_%7C_%E4%B8%AD%E6%96%87-63636d?style=flat-square" alt="中英双语" />
</p>

<p>
  <a href="#核心特点">核心特点</a> ·
  <a href="#快速体验">快速体验</a> ·
  <a href="#构建与部署目标">构建与部署</a> ·
  <a href="#信息架构">信息架构</a> ·
  <a href="https://github.com/Cloud370/landscape-vista/milestones">开发进度</a> ·
  <a href="../.github/CONTRIBUTING.md">参与贡献</a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/hero-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="../.github/readme/hero-light.webp" />
  <img src="../.github/readme/hero-light.webp" width="100%" alt="Landscape Vista 桌面工作台与移动端实景" />
</picture>

<sub>随 GitHub 浅色 / 深色模式自动切换。图片直采自脱敏离线 Demo 构建。</sub>

</div>

---

> [!NOTE]
> **全站 19/19 路由就绪**：5+1 架构下全部 19 个功能路由均已落地并接入 Landscape Router `0.29.x`（`>= 0.29.0`）接口。推荐先用 `pnpm dev:mock` 在离线 Mock 模式下完整体验，或通过 `pnpm dev` 连接真机联调；覆盖生产路由器 `web_root` 前请做好备份并保留 `/scalar/*`。

## 核心特点

传统路由器后台往往走两个极端：要么简陋到只能看个假绿灯，要么把内核参数和几十张表格一股脑堆在脸上。Landscape Vista 从第一性原理出发，围绕“打开路由器 90% 的真实诉求”重新组织视觉与交互：

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>诚实遥测与流量归因</strong><br />
      上下行网速与链路延迟同轴对照、从设备经分流通道到出口的桑基归因图、自适应 1～64 核 CPU 视图、真实 LAN 网口分布与 DNS 构成。未启用探测时诚实标明，绝不造假「全局健康」绿灯。
    </td>
    <td width="50%" valign="top">
      <strong>零门槛底层原理引导（76 个主题）</strong><br />
      全站 19 个路由统一采用左侧点状虚线下划线 <code>GuideHoverCard</code>，直译 Landscape 真实的 eBPF、分流与内核机制，支持 <code>⌘K</code> 全局索引搜索与 <code>?guide=&lt;topic&gt;</code> 聚光定位。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>原位连续操作与全局终端</strong><br />
      通道名优先的智能分流卡片、毛玻璃连续编辑侧栏与只读裁决标尺，配合跨页不断连的全局双分屏路由器终端，iPhone 键盘弹出与触屏快捷条原生适配。
    </td>
    <td width="50%" valign="top">
      <strong>三层语义主题 + 移动端完整适配</strong><br />
      内置 6 套精选明暗色板，支持自由微调 11 个语义颜色角色、对比度与毛玻璃透明度；手机端（<code>390px</code>）无缝切换底部 5-Tab 栏与底弹抽屉。
    </td>
  </tr>
</table>

### 界面实拍

<table>
  <tr>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/traffic-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="../.github/readme/traffic-light.webp" />
        <img src="../.github/readme/traffic-light.webp" width="100%" alt="流量归因桑基图：设备经智能分流通道流向宽带与容器出口" />
      </picture>
      <br />
      <sub><strong>流量归因（<code>/insights/traffic</code>）</strong> · 桑基流向一眼看清设备 → 分流通道 → 出口占用</sub>
    </td>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/flows-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="../.github/readme/flows-light.webp" />
        <img src="../.github/readme/flows-light.webp" width="100%" alt="智能分流卡片工作台与右侧毛玻璃测试分流裁决标尺" />
      </picture>
      <br />
      <sub><strong>智能分流与裁决标尺（<code>/network/flows</code>）</strong> · 命名通道卡片、重定向视图与只读优先级裁决</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/topology-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="../.github/readme/topology-light.webp" />
        <img src="../.github/readme/topology-light.webp" width="100%" alt="交互式逻辑网络拓扑：物理网口、网桥、VLAN 与双 WAN 链路" />
      </picture>
      <br />
      <sub><strong>接口与逻辑拓扑（<code>/network/topology</code>）</strong> · 物理网口、网桥、VLAN 与双线 WAN 图谱及防锁死保护</sub>
    </td>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/terminal-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="../.github/readme/terminal-light.webp" />
        <img src="../.github/readme/terminal-light.webp" width="100%" alt="全局双分屏宿主机终端停靠在列对齐设备台账下方" />
      </picture>
      <br />
      <sub><strong>全局双分屏终端与设备台账（<code>/devices</code>）</strong> · 跨路由不断连宿主机终端 + 12 格设备活跃趋势条</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/system-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="../.github/readme/system-light.webp" />
        <img src="../.github/readme/system-light.webp" width="100%" alt="系统常规设置与 NTP 时间同步精度表盘" />
      </picture>
      <br />
      <sub><strong>精密系统仪表（<code>/system/general</code>）</strong> · NTP 偏移表盘、指标保留标尺与全局服务设置</sub>
    </td>
    <td width="50%" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/appearance-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="../.github/readme/appearance-light.webp" />
        <img src="../.github/readme/appearance-light.webp" width="100%" alt="语义级自定义主题与毛玻璃面板" />
      </picture>
      <br />
      <sub><strong>自定义外观工作室</strong> · 6 套预设色板、11 个语义颜色角色、对比度与毛玻璃调节</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>展开查看：点状虚线底层原理引导卡（深链自动聚光效果）</strong></summary>
<br />
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../.github/readme/guide-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="../.github/readme/guide-light.webp" />
    <img src="../.github/readme/guide-light.webp" width="88%" alt="通过深链打开 WAN eBPF 实时流量统计原理引导卡" />
  </picture>
  <br />
  <sub>访问 <code>#/?guide=traffic</code> 即可自动滚动聚光定位并弹出结构化引导卡，说明 Landscape 底层 eBPF 统计口径与实时读数，支持一键复制定位链接。</sub>
</p>
</details>

---

## 快速体验

环境要求：**Node.js 22.13+**（推荐 **24 LTS**）与 **pnpm**。

```bash
pnpm install
```

### 离线 Mock 体验（内置 4 组典型场景）

无需真实路由器，一键体验 `新手（2 核 ARM）`、`居家（4 核）`、`双线（16 核）` 与 `故障（8 核单核打满）`：

```bash
pnpm dev:mock
```

### 真机代理模式（供后续 API 适配开发使用）

```bash
cat <<'EOF' > .env.local
VITE_PROXY_ADDRESS=192.168.1.1
VITE_PROXY_PORT=6443
EOF
pnpm dev
```

Vite 默认监听 `127.0.0.1:5173`，并将 `/api`（HTTP 与 WebSocket）及 `/scalar` 代理至你的路由器。真机 API 适配进度统一在 [GitHub Milestones](https://github.com/Cloud370/landscape-vista/milestones) 追踪。

---

## 构建与部署目标

Vista 构建产物为纯静态 SPA，零 SSR，生产包（`dist/web/`）与离线 Demo（`dist/demo/`）物理隔离，且由自动守卫确保生产包不含任何 Mock 或开发工具：

```bash
pnpm build
pnpm check:prod-guard
```

概览、设备、网络、服务、观测与诊断及系统板块下的全部 19 个路由均已接入 **Landscape Router `0.29.x`（`>= 0.29.0`）** API。`dist/web/` 的部署目标为路由器的 `web_root` 目录。连接低版本路由器时，界面会给出非阻塞的升级提示。

> [!IMPORTANT]
> 未来将 `dist/web/` 覆盖进 `web_root` 时请务必**保留原有的 `/scalar/*` 目录**，否则访问 `/api/docs` 会白屏。

如需构建可离线试玩的独立 Demo 站到 `dist/demo/`（支持根目录或 GitHub Pages 子路径部署）：

```bash
pnpm build:demo
```

---

## 信息架构

Vista 将原版 Landscape 28+ 个页面按用户真实心智重组为 **「5 主板块 + 1 观测排障区」**，兼顾新手零门槛与 100% 高阶能力承接：

```mermaid
flowchart LR
  API["Landscape OpenAPI SDK\n(@landscape-router/types)"] --> Adapter["src/lib/api\n解包 · 会话 · WS"]
  Adapter --> Domain["src/lib/domain\n纯领域模型 · 诊断 · 遥测"]
  Domain --> UI["src/features & src/components\n5+1 架构 · UI 原语 · 引导卡"]
  Theme["src/lib/theme\n三层语义 Token"] --> UI
```

| 板块 | 路由 | 承接能力 |
| :--- | :--- | :--- |
| **概览** | `/` | WAN 链路、流量与延迟同轴图、1～64 核硬件性能、LAN 网口拓扑、分流分布、DNS 构成、实时侧栏与域名诊断 |
| **设备** | `/devices` | 统一局域网发现、ARP 在线历史、固定绑定、DHCP 租约与单设备实时速率 |
| **网络** | `/network/*` | 交互式逻辑/物理拓扑与快调网卡、智能分流（Flow + 整形）、DNS 解析、地区名单（Geo）、防火墙与端口映射 |
| **服务** | `/services/*` | Docker 与原生容器（含 Web PTY 终端）、域名/DDNS/证书一站式配置、反向代理网关 |
| **观测与诊断** | `/insights/*` | 实时与历史流量归因（桑基流向与明细）、实时与历史连接、DNS 查询日志、内存自检、随时可呼出的域名分流诊断 |
| **系统** | `/system/*` | 基础与全局服务、完整外观主题页、安全与密码、备份与恢复、关于 |

完整的 100% 页面映射与高阶交互设计原则见 [docs/architecture.md](./architecture.md)，各阶段推进进度请查看 [GitHub Milestones](https://github.com/Cloud370/landscape-vista/milestones)。

---

## 工程校验与自动化门禁

每次改动都经过静态检查、生产包防泄漏检查以及真实浏览器布局不变量检查：

```bash
pnpm test           # 领域模型、API 适配、真机概览、流量归因与 WebSocket 单元测试
pnpm check          # TypeScript + ESLint（8 条自定义 vista/* 规则）+ 双语与文档同步 + 单元测试 + Knip
pnpm build && pnpm check:prod-guard
pnpm build:demo && pnpm check:ui   # 全部 19 个路由 + 登录 × 5 视口（390/1024/1366/1920/2560）× 中英文
```

---

## 参与贡献

欢迎个人开发者与 AI 辅助协作共同参与。**PR 说明与 Issue 讨论支持中文或英文**，按你最顺手的语言表达即可；**Git Commit 信息请使用标准英文 Conventional Commits 格式**。

动手前请先阅读 [CONTRIBUTING.md](../.github/CONTRIBUTING.md) 与 [AGENTS.md](../AGENTS.md)。

## 开源协议

基于 [MIT License](../LICENSE) 开源。
