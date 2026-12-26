import type { TFunction } from "i18next";
import { LANDSCAPE_DOCS_URL as docs } from "@/lib/domain/compatibility";
import type { ReachableRoutePath } from "@/router/routes";

interface GuideDefinition {
  route: ReachableRoutePath;
  category: "concept" | "metrics" | "routing";
  keywords: readonly string[];
  surface?: "trace";
  docsUrl?: string;
}

// Topic IDs are public URL fragments. Keep labels and explanations in both locales.
const topics = {
  domainCoverageChain: {
    route: "/services/domains", category: "routing",
    keywords: ["域名覆盖", "动态域名", "通配符", "反向代理", "hostname", "wildcard", "DDNS", "TLS"],
  },
  certExpiryRuler: {
    route: "/services/domains", category: "metrics",
    keywords: ["证书到期", "续签", "时标", "expiry", "certificates", "renewal", "SAN"],
  },
  wan: {
    route: "/", category: "concept", docsUrl: docs,
    keywords: ["宽带", "外网", "主线", "备线", "线路", "WAN", "PPPoE", "uplink", "ISP"],
  },
  traffic: {
    route: "/", category: "metrics",
    keywords: ["流量", "网速", "下载", "上传", "带宽", "throughput", "bandwidth", "Mbps"],
  },
  latency: {
    route: "/", category: "metrics",
    keywords: ["延迟", "丢包", "探测", "ping", "packet loss", "RTT", "probe"],
  },
  cores: {
    route: "/", category: "metrics",
    keywords: ["软中断", "多核", "单核", "频率", "CPU", "softirq", "core usage", "MHz"],
  },
  load: {
    route: "/", category: "metrics",
    keywords: ["负载", "负载均值", "排队", "CPU", "load average", "loadavg"],
  },
  memory: {
    route: "/", category: "metrics",
    keywords: ["内存", "交换空间", "RAM", "swap", "memory"],
  },
  processMemory: {
    route: "/insights/memory", category: "metrics",
    keywords: ["常驻内存", "活跃内存", "子系统", "内存追踪", "RSS", "live bytes", "allocation", "subsystem"],
  },
  initConfig: {
    route: "/system/backup", category: "concept",
    keywords: ["备份", "恢复", "启动配置", "初始化锁", "TOML", "restore", "backup", "restart", "initialization"],
  },
  timeSync: {
    route: "/system/general", category: "concept",
    keywords: ["时间", "校时", "时钟", "NTP", "同步", "偏差", "time", "clock", "sync", "offset"],
  },
  metricStorage: {
    route: "/system/general", category: "metrics",
    keywords: ["统计", "指标", "保留", "存储", "持久化", "SQLite", "metric", "retention", "storage", "metric_persistent"],
  },
  connections: {
    route: "/", category: "concept",
    keywords: ["连接", "会话", "连接跟踪", "TCP", "UDP", "conntrack", "sessions"],
  },
  lan: {
    route: "/", category: "concept", docsUrl: docs,
    keywords: ["DHCP", "ARP", "局域网", "网口", "设备", "LAN", "local network"],
  },
  flow: {
    route: "/", category: "routing", docsUrl: docs,
    keywords: ["分流", "通道", "容器", "出口", "netns", "flow", "smart route", "container"],
  },
  dns: {
    route: "/", category: "metrics", docsUrl: docs,
    keywords: ["解析", "缓存", "命中率", "DNS", "cache", "hit rate"],
  },
  filters: {
    route: "/", category: "concept",
    keywords: ["过滤", "拦截", "阻断", "DNS", "NXDOMAIN", "filter", "block"],
  },
  percentile: {
    route: "/", category: "metrics",
    keywords: ["P50", "P95", "P99", "尾延迟", "耗时", "DNS", "percentile", "tail latency"],
  },
  rule: {
    route: "/", category: "routing", surface: "trace", docsUrl: docs,
    keywords: ["域名规则", "解析规则", "上游", "DNS", "GeoSite", "upstream", "resolver"],
  },
  mark: {
    route: "/", category: "routing", surface: "trace", docsUrl: docs,
    keywords: ["分流", "分流动作", "标记", "重定向", "mark", "redirect", "flow id"],
  },
  trafficAttribution: {
    route: "/insights/traffic", category: "metrics",
    keywords: ["流量归因", "累计流量", "活跃连接", "本机", "外部来源", "traffic attribution", "cumulative", "router", "external", "history"],
  },
  deviceIpSource: {
    route: "/devices", category: "concept", docsUrl: docs,
    keywords: ["IP 来源", "固定 IP", "静态", "租约", "DHCP", "ARP", "static", "lease", "ip source", "mac binding"],
  },
  devicePresence: {
    route: "/devices", category: "metrics",
    keywords: ["在线轨迹", "活跃轨迹", "24次扫描", "ARP", "设备发现", "presence", "arp_presence", "scans", "24 scans", "liveness", "trail"],
  },
  connectionsLive: {
    route: "/insights/connections", category: "metrics",
    keywords: ["实时连接", "五元组", "连接跟踪", "冻结行序", "协议", "live connections", "conntrack", "5-tuple", "order lock", "tcp", "udp"],
  },
  connectionHistory: {
    route: "/insights/connections", category: "metrics",
    keywords: ["历史连接", "持久化", "累计字节", "连接归档", "connection history", "persisted", "cumulative bytes", "metric_persistent"],
  },
  dnsLogStatus: {
    route: "/insights/dns", category: "metrics",
    keywords: ["DNS日志", "查询记录", "缓存命中", "慢查询", "过滤", "拦截", "失败", "NXDOMAIN", "dns logs", "slow query", "cache hit"],
  },
  dnsRouting: {
    route: "/network/dns", category: "routing", docsUrl: docs,
    keywords: ["DNS规则", "上游", "DoH", "DoT", "DoQ", "遮蔽", "优先级", "通道", "dns rule", "upstream", "shadowed", "pipeline", "flow"],
  },
  dnsRedirects: {
    route: "/network/dns", category: "routing", docsUrl: docs,
    keywords: ["DNS重定向", "静态解析", "动态重定向", "拦截", "ACME", "NXDOMAIN", "dns redirect", "split dns", "block", "metadata"],
  },
  geoRulesets: {
    route: "/network/geo", category: "routing", docsUrl: docs,
    keywords: ["地区与名单", "规则集", "GeoSite", "GeoIP", "缓存键", "域名命中", "IP命中", "AdGuard", "CIDR", "geo lists", "ruleset", "cache key", "lookup"],
  },
  staticNatExposure: {
    route: "/network/security", category: "concept", docsUrl: docs,
    keywords: ["端口映射", "静态映射", "公网暴露", "防火墙", "黑名单", "动态 NAT", "冲突预检", "static nat", "port forwarding", "exposure", "firewall", "blacklist"],
  },
  ipv6InboundAllow: {
    route: "/network/security", category: "concept", docsUrl: docs,
    keywords: ["IPv6", "入站放行", "全端口放行", "直连", "防火墙", "inbound allow", "all ports", "ipv6 exposure"],
  },
  topologyGuard: {
    route: "/network/topology", category: "concept", docsUrl: docs,
    keywords: ["拓扑", "逻辑拓扑", "物理网口", "管理链路", "防断网", "影响预演", "网桥", "VLAN", "RPS", "XPS", "topology", "caller path", "impact overlay", "backplane", "bridge"],
  },
  ipv6PdMatrix: {
    route: "/network/topology", category: "metrics", docsUrl: docs,
    keywords: ["IPv6-PD", "前缀委派", "前缀矩阵", "子网", "/56", "/60", "/64", "ipv6 pd", "prefix delegation", "matrix", "unobserved"],
  },
  flowRedirect: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["分流出口", "重定向", "redirects", "smart route exit"],
  },
  flowSwimlanes: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["分流通道", "策略路由", "入站归属", "目标规则", "主备容灾", "权重", "阻断出口", "smart route", "flow", "balance mode", "failover", "verdict"],
  },
  cakeEgressShaper: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["CAKE", "队列整形", "上行整形", "出口限速", "diffserv4", "缓冲膨胀", "overhead", "mpu", "ack_filter", "egress shaper", "bufferbloat", "qos"],
  },
  containerNetnsExits: {
    route: "/services/containers", category: "routing", docsUrl: docs,
    keywords: ["Docker", "容器", "容器出口", "netns", "分流出口", "命名空间", "container exit", "routing exit", "namespace"],
  },
  dockerRegistryPorts: {
    route: "/services/containers", category: "concept",
    keywords: ["Docker", "镜像", "仓库端口", "标签", "registry port", "pull image", "image tag"],
  },
  routerHostPty: {
    route: "/services/containers", category: "concept", docsUrl: docs,
    keywords: ["终端", "宿主机", "路由器终端", "Shell", "Web PTY", "PTY", "terminal", "host shell", "console", "on-demand terminal", "按需打开"],
  },
  routeCache: {
    route: "/network/flows", category: "routing",
    keywords: ["路由缓存", "刷新缓存", "route cache", "flush route cache"],
  },
  dnsRecordCache: {
    route: "/network/dns", category: "routing",
    keywords: ["DNS缓存", "清除记录", "DNS cache", "invalidate", "refresh record"],
  },
  geoLibrarySync: {
    route: "/network/geo", category: "routing",
    keywords: ["规则库同步", "更新名单", "GeoSite", "GeoIP", "sync rule libraries", "refresh"],
  },
  firewallBlacklist: {
    route: "/network/security", category: "concept",
    keywords: ["防火墙黑名单", "源地址", "CIDR", "firewall blacklist", "source network", "GeoIP"],
  },
  ipv6AllPorts: {
    route: "/network/security", category: "concept",
    keywords: ["全端口放行", "IPv6 风险", "all ports", "inbound exposure"],
  },
  dynamicDns: {
    route: "/services/domains", category: "routing",
    keywords: ["动态域名", "地址更新", "DDNS", "dynamic dns", "dns provider"],
  },
  gatewayReverseProxy: {
    route: "/services/gateway", category: "routing",
    keywords: ["反向代理", "证书覆盖", "路径分流", "reverse proxy", "TLS termination", "SNI", "path prefix"],
  },
  gatewayLegacyPrefix: {
    route: "/services/gateway", category: "routing",
    keywords: ["旧版路径", "路径前缀", "legacy prefix", "host rule"],
  },
  deviceSubnetSummary: {
    route: "/devices", category: "concept", docsUrl: docs,
    keywords: ["网段摘要", "子网", "局域网网段", "未归属", "LAN", "subnet", "segment", "unassigned", "devices"],
  },
  deviceFlowAssignment: {
    route: "/devices", category: "routing", docsUrl: docs,
    keywords: ["设备归属", "设备分流", "分流通道", "已登记设备", "MAC", "device route", "smart route", "flow match", "enrolled device"],
  },
  nicQueueOffload: {
    route: "/network/topology", category: "metrics", docsUrl: docs,
    keywords: ["物理网口", "网卡", "队列", "软中断", "RPS", "XPS", "卸载", "亲和力", "NIC", "physical port", "queue", "offload", "softirq", "CPU affinity"],
  },
  bridgeAndVlan: {
    route: "/network/topology", category: "concept", docsUrl: docs,
    keywords: ["网桥", "桥接", "VLAN", "SVI", "VID", "PCP", "Tagged", "Untagged", "Trunk", "Access", "bridge", "vlan filtering", "port membership"],
  },
  wanHealthDefaultRoute: {
    route: "/network/topology", category: "routing", docsUrl: docs,
    keywords: ["WAN", "健康探测", "默认路由", "拨号", "PPPoE", "MSS", "钳制", "NAT", "health check", "default route", "mss clamping", "probe gateway"],
  },
  lanDhcpIpv6Service: {
    route: "/network/topology", category: "concept", docsUrl: docs,
    keywords: ["LAN", "DHCP", "DHCPv4", "DHCPv6", "RA", "IPv6", "子网分配", "租约", "router advertisement", "subnet allocation", "lan routing"],
  },
  defaultFlowZero: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["默认通道", "Flow 0", "#0", "兜底", "默认路由", "default flow", "default route", "fallback"],
  },
  flowExitBalance: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["负载均衡", "主备", "容灾", "权重", "主备优先级", "五元组", "目标 IP", "多出口", "load balance", "failover", "priority", "weight", "five tuple", "dst ip", "multi-wan"],
  },
  flowEntryMatch: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["入站规则", "入站归属", "设备归属", "源 IP", "CIDR", "MAC", "QoS", "inbound match", "entry rule", "device match", "flow match"],
  },
  flowVerdictTest: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["测试分流", "分流推演", "只读推演", "缓存漂移", "缓存一致性", "L1", "L2", "WanPin", "route test", "verdict", "simulation", "cache drift"],
  },
  dnsRuleAction: {
    route: "/network/dns", category: "routing", docsUrl: docs,
    keywords: ["分流动作", "保持当前通道", "直连", "重定向", "丢弃", "允许重用端口", "mark action", "keep going", "direct", "redirect", "drop", "allow reuse port"],
  },
  dnsIpFilter: {
    route: "/network/dns", category: "routing", docsUrl: docs,
    keywords: ["IPv4 过滤", "IPv6 过滤", "仅 IPv4", "仅 IPv6", "AAAA", "过滤", "filter", "only_ipv4", "only_ipv6", "unfilter"],
  },
  dnsUpstreams: {
    route: "/network/dns", category: "concept", docsUrl: docs,
    keywords: ["上游", "DoH", "DoT", "DoQ", "HTTPS", "TLS", "QUIC", "明文", "绑定地址", "IP 校验", "upstream", "resolver", "bind address", "ip validation"],
  },
  geoKeyProbe: {
    route: "/network/geo", category: "routing", docsUrl: docs,
    keywords: ["命中探测", "缓存键", "域名测试", "IP 测试", "属性标签", "GeoSite", "GeoIP", "lookup", "probe", "cache key", "attribute"],
  },
  containerRuntimes: {
    route: "/services/containers", category: "concept", docsUrl: docs,
    keywords: ["Docker", "原生容器", "OCI", "容器运行时", "自启", "网桥", "container", "native container", "runtime", "autostart"],
  },
  acmeAccounts: {
    route: "/services/domains", category: "concept", docsUrl: docs,
    keywords: ["ACME", "账户", "Let's Encrypt", "ZeroSSL", "EAB", "测试环境", "Staging", "证书签发", "acme account", "staging", "production"],
  },
  dnsProviders: {
    route: "/services/domains", category: "concept", docsUrl: docs,
    keywords: ["DNS 服务商", "凭据", "API Token", "DNS-01", "DDNS", "Cloudflare", "Aliyun", "DNSPod", "dns provider", "credentials", "validate"],
  },
  gatewayPathForks: {
    route: "/services/gateway", category: "routing", docsUrl: docs,
    keywords: ["路径前缀", "路径分流", "保留前缀", "去除前缀", "path prefix", "path fork", "preserve", "strip prefix", "rewrite", "gateway"],
  },
  gatewayUpstreamHeaders: {
    route: "/services/gateway", category: "routing", docsUrl: docs,
    keywords: ["上游回源", "透传头", "请求头", "客户端 IP", "负载均衡", "跳过证书校验", "upstream", "request headers", "client ip", "skip verify", "health check", "gateway"],
  },
  ifaceIpStats: {
    route: "/insights/connections", category: "metrics",
    keywords: ["网卡统计", "接口统计", "IP 排行", "源 IP", "目标 IP", "PPS", "相对峰值", "interface stats", "ip ranking", "source ip", "destination ip", "metric_persistent"],
  },
  systemDnsCacheDoh: {
    route: "/system/general", category: "concept", docsUrl: docs,
    keywords: ["DNS 缓存", "缓存容量", "TTL", "负缓存", "DoH 服务", "监听端口", "内网后缀", "dns cache", "negative ttl", "doh server", "lan suffix"],
  },
  appearanceStudio: {
    route: "/system/appearance", category: "concept",
    keywords: ["外观", "主题", "配色", "深色模式", "浅色模式", "毛玻璃", "对比度", "自定义颜色", "本地存储", "appearance", "theme", "palette", "glass", "custom colors"],
  },
  systemSessionSecurity: {
    route: "/system/security", category: "concept",
    keywords: ["管理会话", "登录", "密码", "HTTPS", "令牌", "退出登录", "session", "password", "auth", "token", "security"],
  },
  backupExportSnapshot: {
    route: "/system/backup", category: "concept",
    keywords: ["导出备份", "配置快照", "TOML", "导出配置", "凭据", "export backup", "snapshot", "toml", "config export"],
  },
  systemCapabilitiesCompat: {
    route: "/system/about", category: "concept", docsUrl: docs,
    keywords: ["内置模块", "能力位", "版本兼容", "OpenAPI", "Scalar", "gateway", "mem_track", "metric_persistent", "container", "capabilities", "compatibility", "api docs"],
  },
  systemUiDefaults: {
    route: "/system/general", category: "concept",
    keywords: ["默认语言", "默认主题", "时区", "路由器时区", "统计分桶", "ui defaults", "timezone", "default theme", "default language"],
  },
  lanHostnameDns: {
    route: "/system/general", category: "routing", docsUrl: docs,
    keywords: ["内网域名", "局域网后缀", ".lan", "主机名解析", "设备域名", "DHCP 主机名", "lan hostname", "lan suffix", "local domain"],
  },
  dnsRuleSources: {
    route: "/network/dns", category: "routing", docsUrl: docs,
    keywords: ["匹配来源", "域名规则", "GeoSite", "正则", "精确域名", "后缀域名", "取反", "属性标签", "match sources", "domain match", "regex", "inverse", "attribute"],
  },
  dstIpRouteRules: {
    route: "/network/flows", category: "routing", docsUrl: docs,
    keywords: ["目标 IP 规则", "目标端口", "端口优先级", "端口上限", "CIDR", "GeoIP", "destination ip", "port rule", "port limit", "dst ip", "flow rule"],
  },
} satisfies Record<string, GuideDefinition>;

export type GuideTopic = keyof typeof topics;
export const guides: Readonly<Record<GuideTopic, GuideDefinition>> = topics;

export function listGuideTopics() {
  return Object.keys(guides) as GuideTopic[];
}

export function buildGuideLink(topic: GuideTopic) {
  return `#${guides[topic].route}?guide=${topic}`;
}

function normalize(text: string) {
  return text.normalize("NFKC").trim().toLowerCase();
}

export function searchGuideTopics(query: string, t: TFunction) {
  const terms = normalize(query).split(/\s+/);
  if (!terms[0]) return listGuideTopics();

  return listGuideTopics().filter((topic) => {
    const copy = ["zh-CN", "en-US"].flatMap((lng) => [
      t(`guide.${topic}.title`, { lng }),
      t(`guide.${topic}.description`, { lng }),
    ]);
    const index = normalize([topic, ...guides[topic].keywords, ...copy].join(" "));
    return terms.every((term) => index.includes(term));
  });
}
