import {
  Activity,
  ArchiveRestore,
  ArrowLeftRight,
  BarChart3,
  Box,
  Cpu,
  GitBranch,
  Globe,
  Info,
  KeyRound,
  Laptop,
  Layers,
  Lock,
  MapPin,
  Network,
  Palette,
  ScrollText,
  Shield,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";

import type { BackendCapability } from "@/lib/domain/compatibility";

type RouteStatus = "shipped" | "planned";

type SectionId = "overview" | "devices" | "network" | "services" | "insights" | "system";

export interface VistaSubRouteMeta {
  id: string;
  path: string;
  labelKey: string;
  mobileLabelKey?: string;
  descriptionKey: string;
  icon: LucideIcon;
  capability?: BackendCapability;
  status: RouteStatus;
  searchKeywords: readonly string[];
}

export interface VistaSectionMeta {
  id: SectionId;
  path: string;
  labelKey: string;
  descriptionKey: string;
  icon: LucideIcon;
  status: RouteStatus;
  capability?: BackendCapability;
  searchKeywords: readonly string[];
  subRoutes?: readonly VistaSubRouteMeta[];
}

export const LOGIN_ROUTE = { path: "/login" } as const;

export const TOP_ROUTES = [
  {
    id: "overview",
    path: "/",
    labelKey: "nav.overview",
    descriptionKey: "placeholder.overviewDesc",
    icon: Activity,
    status: "shipped",
    searchKeywords: ["overview", "home", "dashboard", "speed", "traffic", "latency", "概览", "首页", "网速"],
  },
  {
    id: "devices",
    path: "/devices",
    labelKey: "nav.devices",
    descriptionKey: "placeholder.devicesDesc",
    icon: Laptop,
    status: "shipped",
    searchKeywords: [
      "devices",
      "clients",
      "lan devices",
      "dhcp",
      "arp",
      "mac",
      "mac binding",
      "enrolled",
      "src ip",
      "设备",
      "终端",
      "局域网设备",
      "固定设备",
      "单设备流量",
    ],
  },
  {
    id: "network",
    path: "/network",
    labelKey: "nav.network",
    descriptionKey: "placeholder.networkDesc",
    icon: Network,
    status: "shipped",
    searchKeywords: ["wan", "lan", "network", "topology", "flow", "dns", "geo", "firewall", "nat", "网络", "分流"],
    subRoutes: [
      {
        id: "network-topology",
        path: "/network/topology",
        labelKey: "nav.sub.networkTopology",
        mobileLabelKey: "nav.subMobile.networkTopology",
        descriptionKey: "placeholder.sub.networkTopologyDesc",
        icon: Network,
        status: "shipped",
        searchKeywords: [
          "topology",
          "logical",
          "physical",
          "interface",
          "iface",
          "nic",
          "port",
          "bridge",
          "vlan",
          "pppoe",
          "dhcp",
          "ipv6",
          "ipv6-pd",
          "mss",
          "shaper",
          "rps",
          "xps",
          "routes",
          "health check",
          "拓扑",
          "逻辑拓扑",
          "物理拓扑",
          "网卡",
          "接口",
          "网口",
          "桥接",
          "拨号",
          "路由表",
          "软中断",
        ],
      },
      {
        id: "network-flows",
        path: "/network/flows",
        labelKey: "nav.sub.networkFlows",
        mobileLabelKey: "nav.subMobile.networkFlows",
        descriptionKey: "placeholder.sub.networkFlowsDesc",
        icon: GitBranch,
        status: "shipped",
        searchKeywords: [
          "flow",
          "smart route",
          "mark",
          "match",
          "shaper",
          "netns",
          "policy routing",
          "route trace",
          "分流",
          "智能分流",
          "通道",
          "队列整形",
          "限速",
          "策略路由",
        ],
      },
      {
        id: "network-dns",
        path: "/network/dns",
        labelKey: "nav.sub.networkDns",
        mobileLabelKey: "nav.subMobile.networkDns",
        descriptionKey: "placeholder.sub.networkDnsDesc",
        icon: Globe,
        status: "shipped",
        searchKeywords: [
          "dns",
          "upstream",
          "redirect",
          "doh",
          "dot",
          "rule",
          "filter",
          "block",
          "解析",
          "域名解析",
          "上游",
          "重定向",
          "过滤",
        ],
      },
      {
        id: "network-geo",
        path: "/network/geo",
        labelKey: "nav.sub.networkGeo",
        mobileLabelKey: "nav.subMobile.networkGeo",
        descriptionKey: "placeholder.sub.networkGeoDesc",
        icon: MapPin,
        status: "shipped",
        searchKeywords: [
          "geo",
          "geosite",
          "geoip",
          "geo domain",
          "region",
          "list",
          "地区",
          "名单",
          "服务清单",
          "规则集",
        ],
      },
      {
        id: "network-security",
        path: "/network/security",
        labelKey: "nav.sub.networkSecurity",
        mobileLabelKey: "nav.subMobile.networkSecurity",
        descriptionKey: "placeholder.sub.networkSecurityDesc",
        icon: Shield,
        status: "shipped",
        searchKeywords: [
          "firewall",
          "nat",
          "static nat",
          "nat v4",
          "nat v6",
          "port forwarding",
          "security",
          "防火墙",
          "端口映射",
          "安全",
        ],
      },
    ],
  },
  {
    id: "services",
    path: "/services",
    labelKey: "nav.services",
    descriptionKey: "placeholder.servicesDesc",
    icon: Layers,
    status: "shipped",
    searchKeywords: ["services", "docker", "container", "ddns", "cert", "gateway", "服务", "容器", "反代"],
    subRoutes: [
      {
        id: "services-containers",
        path: "/services/containers",
        labelKey: "nav.sub.servicesContainers",
        mobileLabelKey: "nav.subMobile.servicesContainers",
        descriptionKey: "placeholder.sub.servicesContainersDesc",
        icon: Box,
        status: "shipped",
        searchKeywords: [
          "docker",
          "container",
          "netns",
          "pty",
          "terminal",
          "app",
          "容器",
          "应用",
          "终端",
        ],
      },
      {
        id: "services-domains",
        path: "/services/domains",
        labelKey: "nav.sub.servicesDomains",
        mobileLabelKey: "nav.subMobile.servicesDomains",
        descriptionKey: "placeholder.sub.servicesDomainsDesc",
        icon: KeyRound,
        status: "shipped",
        searchKeywords: [
          "domain",
          "ddns",
          "cert",
          "acme",
          "ssl",
          "tls",
          "dns provider",
          "域名",
          "证书",
          "动态域名",
        ],
      },
      {
        id: "services-gateway",
        path: "/services/gateway",
        labelKey: "nav.sub.servicesGateway",
        mobileLabelKey: "nav.subMobile.servicesGateway",
        descriptionKey: "placeholder.sub.servicesGatewayDesc",
        icon: ArrowLeftRight,
        capability: "gateway",
        status: "shipped",
        searchKeywords: ["gateway", "reverse proxy", "https", "proxy", "web", "反向代理", "网关", "反代"],
      },
    ],
  },
  {
    id: "system",
    path: "/system",
    labelKey: "nav.system",
    descriptionKey: "placeholder.systemDesc",
    icon: SlidersHorizontal,
    status: "shipped",
    searchKeywords: ["system", "settings", "config", "appearance", "password", "backup", "about", "系统", "设置"],
    subRoutes: [
      {
        id: "system-general",
        path: "/system/general",
        labelKey: "nav.sub.systemGeneral",
        mobileLabelKey: "nav.subMobile.systemGeneral",
        descriptionKey: "placeholder.sub.systemGeneralDesc",
        icon: SlidersHorizontal,
        status: "shipped",
        searchKeywords: ["config", "general", "settings", "time", "log", "service", "基础", "配置", "服务"],
      },
      {
        id: "system-appearance",
        path: "/system/appearance",
        labelKey: "nav.sub.systemAppearance",
        mobileLabelKey: "nav.subMobile.systemAppearance",
        descriptionKey: "placeholder.sub.systemAppearanceDesc",
        icon: Palette,
        status: "shipped",
        searchKeywords: ["appearance", "theme", "palette", "dark", "light", "color", "glass", "外观", "主题", "配色"],
      },
      {
        id: "system-security",
        path: "/system/security",
        labelKey: "nav.sub.systemSecurity",
        mobileLabelKey: "nav.subMobile.systemSecurity",
        descriptionKey: "placeholder.sub.systemSecurityDesc",
        icon: Lock,
        status: "shipped",
        searchKeywords: ["security", "password", "auth", "session", "token", "access", "安全", "密码", "访问"],
      },
      {
        id: "system-backup",
        path: "/system/backup",
        labelKey: "nav.sub.systemBackup",
        mobileLabelKey: "nav.subMobile.systemBackup",
        descriptionKey: "placeholder.sub.systemBackupDesc",
        icon: ArchiveRestore,
        status: "shipped",
        searchKeywords: ["backup", "restore", "export", "import", "snapshot", "rollback", "备份", "恢复", "导入", "导出"],
      },
      {
        id: "system-about",
        path: "/system/about",
        labelKey: "nav.sub.systemAbout",
        descriptionKey: "placeholder.sub.systemAboutDesc",
        icon: Info,
        status: "shipped",
        searchKeywords: ["about", "version", "openapi", "scalar", "docs", "关于", "版本", "文档"],
      },
    ],
  },
] as const satisfies readonly VistaSectionMeta[];

export const OBSERVE_ROUTES = [
  {
    id: "insights",
    path: "/insights",
    labelKey: "nav.insights",
    descriptionKey: "placeholder.insightsDesc",
    icon: BarChart3,
    status: "shipped",
    searchKeywords: [
      "insights",
      "metrics",
      "observe",
      "connections",
      "dns logs",
      "memory",
      "流量",
      "连接",
      "观测",
      "统计",
    ],
    subRoutes: [
      {
        id: "insights-traffic",
        path: "/insights/traffic",
        labelKey: "nav.sub.insightsTraffic",
        mobileLabelKey: "nav.subMobile.insightsTraffic",
        descriptionKey: "placeholder.sub.insightsTrafficDesc",
        icon: GitBranch,
        status: "shipped",
        searchKeywords: [
          "traffic",
          "watershed",
          "flow",
          "sankey",
          "bandwidth",
          "realtime",
          "流向",
          "实时流向",
          "桑基",
          "流量分析",
          "带宽",
        ],
      },
      {
        id: "insights-connections",
        path: "/insights/connections",
        labelKey: "nav.sub.insightsConnections",
        mobileLabelKey: "nav.subMobile.insightsConnections",
        descriptionKey: "placeholder.sub.insightsConnectionsDesc",
        icon: Activity,
        status: "shipped",
        searchKeywords: [
          "connections",
          "conntrack",
          "live",
          "history",
          "metric_persistent",
          "iface metric",
          "src",
          "dst",
          "tcp",
          "udp",
          "流量",
          "连接",
          "实时连接",
          "历史连接",
        ],
      },
      {
        id: "insights-dns",
        path: "/insights/dns",
        labelKey: "nav.sub.insightsDns",
        mobileLabelKey: "nav.subMobile.insightsDns",
        descriptionKey: "placeholder.sub.insightsDnsDesc",
        icon: ScrollText,
        status: "shipped",
        searchKeywords: [
          "dns metric",
          "dns log",
          "p50",
          "p95",
          "cache",
          "nxdomain",
          "DNS日志",
          "解析统计",
          "缓存命中",
        ],
      },
      {
        id: "insights-memory",
        path: "/insights/memory",
        labelKey: "nav.sub.insightsMemory",
        mobileLabelKey: "nav.subMobile.insightsMemory",
        descriptionKey: "placeholder.sub.insightsMemoryDesc",
        icon: Cpu,
        capability: "mem_track",
        status: "shipped",
        searchKeywords: ["memory", "self monitor", "mem_track", "heap", "ram", "内存", "内存自检", "自检"],
      },
    ],
  },
] as const satisfies readonly VistaSectionMeta[];

export const ALL_SECTIONS: readonly VistaSectionMeta[] = [...TOP_ROUTES, ...OBSERVE_ROUTES];

export function defaultSectionPath(section: VistaSectionMeta) {
  return section.subRoutes?.[0]?.path ?? section.path;
}

type RegisteredSection = (typeof TOP_ROUTES)[number] | (typeof OBSERVE_ROUTES)[number];
export type ReachableRoutePath = RegisteredSection extends infer S
  ? S extends { readonly subRoutes: readonly (infer Sub)[] }
    ? Sub extends { readonly path: infer P extends string }
      ? P
      : never
    : S extends { readonly path: infer P extends string }
      ? P
      : never
  : never;

export interface SearchableRouteItem {
  id: string;
  path: string;
  labelKey: string;
  parentLabelKey?: string;
  icon: LucideIcon;
  capability?: BackendCapability;
  searchKeywords: readonly string[];
}

export function findRouteMatch(pathname: string): {
  section: VistaSectionMeta;
  subRoute?: VistaSubRouteMeta;
} {
  for (const section of ALL_SECTIONS) {
    if (section.subRoutes) {
      const subMatch = section.subRoutes.find(
        (sub) => pathname === sub.path || pathname.startsWith(`${sub.path}/`),
      );
      if (subMatch) {
        return { section, subRoute: subMatch };
      }
    }
    if (
      section.path === "/"
        ? pathname === "/"
        : pathname === section.path || pathname.startsWith(`${section.path}/`)
    ) {
      return { section };
    }
  }
  return { section: TOP_ROUTES[0] };
}

export function flattenSearchableRoutes(): readonly SearchableRouteItem[] {
  const items: SearchableRouteItem[] = [];
  for (const section of ALL_SECTIONS) {
    items.push({
      id: section.id,
      path: section.subRoutes?.[0]?.path ?? section.path,
      labelKey: section.labelKey,
      icon: section.icon,
      capability: section.capability,
      searchKeywords: section.searchKeywords,
    });
    if (section.subRoutes) {
      for (const sub of section.subRoutes) {
        items.push({
          id: sub.id,
          path: sub.path,
          labelKey: sub.labelKey,
          parentLabelKey: section.labelKey,
          icon: sub.icon,
          capability: sub.capability,
          searchKeywords: sub.searchKeywords,
        });
      }
    }
  }
  return items;
}
