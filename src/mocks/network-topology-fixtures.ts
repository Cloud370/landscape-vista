import { delay, http, HttpResponse } from "msw";
import type {
  AddController,
  CallerIdentityResponse,
  ChangeZone,
  CreateLanNetworkConfig,
  CreateWanLinkConfig,
  IfaceCpuSoftBalance,
  IfacesInfo,
  IPV6PDPrefixStatus,
  LanNetworkConfig,
  LanSwitchStatus,
  LanTopology,
  LDIAPrefix,
  ManageIface,
  NetworkIfaceConfig,
  ReplaceLanIfaceMemberships,
  RouteStatusView,
  ServiceStatus,
  SysIface,
  VlanCreate,
  WanLinkConfig,
  WanLinkSectionsSnapshot,
  WanLinkStatus,
} from "@landscape-router/types/api/schemas/index.ts";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import {
  getMockScenario,
  subscribeMockScenario,
  type MockScenarioId,
} from "./scenarios";

interface ScenarioTopologyStore {
  ifaces: IfacesInfo;
  lan: LanTopology;
  switchStatus: (LanSwitchStatus & { unsupported_ifaces?: string[] }) | null;
  links: WanLinkConfig[];
  statuses: Record<string, WanLinkStatus>;
  runtimes: Record<string, WanLinkSectionsSnapshot>;
  prefixStatuses: Record<string, IPV6PDPrefixStatus>;
  prefixes: Record<string, LDIAPrefix | null>;
  dhcp: Record<string, ServiceStatus>;
  lanIpv6: Record<string, ServiceStatus>;
  routing: RouteStatusView;
  caller: CallerIdentityResponse | null;
  cpuBalance: Record<string, IfaceCpuSoftBalance | null>;
  nextIfindex: number;
}

const RUNNING: ServiceStatus = { t: "running" };
const STOPPED: ServiceStatus = { t: "stop" };
const DISABLED: ServiceStatus = { t: "disabled" };
const FAILED: ServiceStatus = { t: "failed" };

function sysIface(
  index: number,
  iface_name: string,
  opts: Partial<SysIface> & { up?: boolean } = {},
): SysIface {
  const up = opts.up ?? true;
  return {
    index,
    iface_name,
    dev_type: opts.dev_type ?? "ethernet",
    dev_kind: opts.dev_kind ?? "unknow",
    carrier: opts.carrier ?? up,
    dev_status: opts.dev_status ?? { t: up ? "up" : "down" },
    is_wireless: opts.is_wireless ?? false,
    mac: opts.mac ?? `02:00:5e:00:01:${index.toString(16).padStart(2, "0")}`,
    controller_id: opts.controller_id,
    peer_link_id: opts.peer_link_id,
    vlan_id: opts.vlan_id,
  };
}

function ifaceConfig(
  name: string,
  opts: Partial<NetworkIfaceConfig> = {},
): NetworkIfaceConfig {
  return {
    name,
    zone_type: opts.zone_type ?? "undefined",
    enable_in_boot: opts.enable_in_boot ?? true,
    lifecycle: opts.lifecycle ?? "landscape",
    wifi_mode: opts.wifi_mode ?? "undefined",
    create_dev_type: opts.create_dev_type ?? { t: "no_need_to_create" },
    controller_name: opts.controller_name ?? null,
    xps_rps: opts.xps_rps ?? null,
    update_at: opts.update_at ?? 1735100001.25,
  };
}

function createScenarioStore(scenario: MockScenarioId): ScenarioTopologyStore {
  if (scenario === "onboarding") {
    return {
      ifaces: {
        managed: [
          {
            config: ifaceConfig("eth0", { zone_type: "wan" }),
            status: sysIface(2, "eth0", { mac: "02:00:5e:10:00:01" }),
          },
          {
            config: ifaceConfig("eth1", { zone_type: "lan" }),
            status: sysIface(3, "eth1", { mac: "02:00:5e:10:00:02" }),
          },
        ],
        unmanaged: [
          { status: sysIface(4, "eth2", { up: false, carrier: false, mac: "02:00:5e:10:00:03" }) },
          { status: sysIface(5, "eth3", { up: true, carrier: true, mac: "02:00:5e:10:00:04" }) },
        ],
      },
      lan: {
        networks: [
          {
            id: "lan-default",
            name: "Local LAN",
            enable_routing: true,
            mode: { t: "interface", iface_name: "eth1", create_bridge: false },
            update_at: 1735100101.25,
          },
        ],
        members: [],
      },
      switchStatus: null,
      links: [
        {
          id: "wan-primary",
          name: "WAN Uplink",
          attach_iface_name: "eth0",
          session: {
            kind: { t: "ethernet" },
            v4: { enable: false, model: { t: "dhcp_client", default_router: true } },
            pd: { enable: false, mac: "02:00:5e:10:00:01", expected_pd_len: 60 },
          },
          vlan: { t: "none" },
          nat: { enable: true },
          firewall: { enable: true },
          mss: { enable: false },
          health_check: { enable: false },
          update_at: 1735100102.25,
        },
      ],
      statuses: {
        "wan-primary": {
          state: "idle",
          session: DISABLED,
          ipv4: DISABLED,
          pd: DISABLED,
          nat4: DISABLED,
          nat6: DISABLED,
          mss: DISABLED,
          firewall: DISABLED,
          health_check: DISABLED,
          health_check_v6: DISABLED,
        },
      },
      runtimes: {},
      prefixStatuses: {},
      prefixes: {},
      dhcp: { "lan-default": RUNNING },
      lanIpv6: { "lan-default": DISABLED },
      routing: {
        ipv4_wan: [],
        ipv6_wan: [],
        ipv4_lan: [
          {
            owner: "eth1",
            info: {
              iface_name: "eth1",
              iface_ip: "198.51.100.1",
              ifindex: 3,
              prefix: 24,
              mode: "Reachable",
            },
          },
        ],
        ipv6_lan: [],
      },
      // Caller intentionally unresolved in onboarding scenario to test honest unknown notice.
      caller: null,
      cpuBalance: {},
      nextIfindex: 20,
    };
  }

  if (scenario === "home") {
    return {
      ifaces: {
        managed: [
          {
            config: ifaceConfig("eth0", { zone_type: "wan" }),
            status: sysIface(2, "eth0", { mac: "02:00:5e:20:00:01" }),
          },
          {
            config: ifaceConfig("br0", { zone_type: "lan", create_dev_type: { t: "bridge" } }),
            status: sysIface(6, "br0", { dev_kind: "bridge", mac: "02:00:5e:20:00:b0" }),
          },
          {
            config: ifaceConfig("eth1", { zone_type: "lan", controller_name: "br0" }),
            status: sysIface(3, "eth1", { controller_id: 6, mac: "02:00:5e:20:00:02" }),
          },
          {
            config: ifaceConfig("eth2", { zone_type: "lan", controller_name: "br0" }),
            status: sysIface(4, "eth2", { controller_id: 6, mac: "02:00:5e:20:00:03" }),
          },
        ],
        unmanaged: [
          { status: sysIface(5, "eth3", { up: false, carrier: false, mac: "02:00:5e:20:00:04" }) },
          { status: sysIface(7, "ppp0", { dev_type: "ppp", mac: "00:00:00:00:00:00" }) },
        ],
      },
      lan: {
        networks: [
          {
            id: "lan-home",
            name: "Home Bridge",
            enable_routing: true,
            mode: { t: "interface", iface_name: "br0", create_bridge: true },
            update_at: 1735100201.5,
          },
        ],
        members: [],
      },
      switchStatus: null,
      links: [
        {
          id: "wan-fiber-1",
          name: "Fiber PPPoE",
          attach_iface_name: "eth0",
          session: {
            kind: {
              t: "pppd",
              peer_id: "fiber-demo@isp.example",
              password: "mock-secret-never-in-graph",
              ppp_iface_name: "ppp0",
            },
            v4: { enable: true, model: { t: "ipcp", default_router: true } },
            pd: { enable: true, mac: "02:00:5e:20:00:01", expected_pd_len: 60, default_router: true },
          },
          vlan: { t: "none" },
          nat: { enable: true },
          firewall: { enable: true },
          mss: { enable: true, clamp_size: 1452 },
          health_check: { enable: true, interval_secs: 15 },
          update_at: 1735100202.5,
        },
      ],
      statuses: {
        "wan-fiber-1": {
          state: "running",
          session: RUNNING,
          ipv4: RUNNING,
          pd: RUNNING,
          nat4: RUNNING,
          nat6: RUNNING,
          mss: RUNNING,
          firewall: RUNNING,
          health_check: RUNNING,
          health_check_v6: RUNNING,
        },
      },
      runtimes: {
        "wan-fiber-1": {
          session: {
            t: "pppd",
            online: { connected_at: 1735000000, local_ip: "192.0.2.42", peer_ip: "192.0.2.1" },
          },
          v4: {
            t: "pppd",
            online: { connected_at: 1735000000, local_ip: "192.0.2.42", peer_ip: "192.0.2.1" },
          },
          pd: {
            bound: {
              prefix_ip: "2001:db8:20::",
              prefix_len: 60,
              preferred_secs: 3600,
              valid_secs: 7200,
              wan_ip: "2001:db8:20::1",
            },
          },
          nat4: RUNNING,
          nat6: RUNNING,
          mss: RUNNING,
          firewall: RUNNING,
          health_check: {
            running: {
              state: "healthy",
              rtt_ewma_ms: 8.4,
              probes: [{ target: "192.0.2.1", rtt_ms: 8.4 }],
            },
          },
          health_check_v6: "idle",
        },
      },
      prefixStatuses: {
        "wan-fiber-1": {
          actual_prefix: {
            prefix_ip: "2001:db8:20::",
            prefix_len: 60,
            preferred_lifetime: 3600,
            valid_lifetime: 7200,
            last_update_time: 1735100000,
          },
          expected_pd_len: 60,
          meets_expected_pd_len: true,
        },
      },
      prefixes: {
        "wan-fiber-1": {
          prefix_ip: "2001:db8:20::",
          prefix_len: 60,
          preferred_lifetime: 3600,
          valid_lifetime: 7200,
          last_update_time: 1735100000,
        },
      },
      dhcp: { "lan-home": RUNNING },
      lanIpv6: { "lan-home": RUNNING },
      routing: {
        ipv4_wan: [
          {
            owner: { Link: "wan-fiber-1" },
            health: "healthy",
            info: {
              iface_name: "ppp0",
              iface_ip: "192.0.2.42",
              gateway_ip: "192.0.2.1",
              ifindex: 7,
              default_route: true,
              is_docker: false,
              weight: 1,
            },
          },
        ],
        ipv6_wan: [],
        ipv4_lan: [
          {
            owner: "br0",
            info: {
              iface_name: "br0",
              iface_ip: "198.51.100.1",
              ifindex: 6,
              prefix: 24,
              mode: "Reachable",
            },
          },
        ],
        ipv6_lan: [
          {
            key: { iface_name: "br0", subnet: "2001:db8:20::", prefix_len: 64 },
            info: {
              iface_name: "br0",
              iface_ip: "2001:db8:20::1",
              ifindex: 6,
              prefix: 64,
              mode: "Reachable",
            },
          },
        ],
      },
      // Two active bridge members (eth1 + eth2) under br0 -> honest `possible_member` caution.
      caller: {
        iface_name: "br0",
        ip: "198.51.100.18",
        ip_version: "ipv4",
        mac: "02:00:5e:99:00:18",
        source: "dhcp_v4",
        hostname: "admin-laptop",
      },
      cpuBalance: {
        eth0: { rps: "3", xps: "3" },
        br0: { rps: "c", xps: "c" },
      },
      nextIfindex: 20,
    };
  }

  const isIncident = scenario === "incident";

  return {
    ifaces: {
      managed: [
        {
          config: ifaceConfig("eth0", {
            zone_type: "wan",
            enable_in_boot: true,
            xps_rps: { rps: "f", xps: "3" },
          }),
          status: sysIface(2, "eth0", { mac: "02:00:5e:30:00:01" }),
        },
        {
          config: ifaceConfig("eth0.35", {
            zone_type: "wan",
            create_dev_type: { t: "vlan", parent_iface_name: "eth0", vlan_id: 35 },
          }),
          status: sysIface(12, "eth0.35", {
            dev_kind: "vlan",
            vlan_id: 35,
            peer_link_id: 2,
            mac: "02:00:5e:30:00:01",
          }),
        },
        {
          config: ifaceConfig("eth1", { zone_type: "wan", enable_in_boot: true }),
          status: sysIface(3, "eth1", {
            up: !isIncident,
            carrier: !isIncident,
            mac: "02:00:5e:30:00:02",
          }),
        },
        {
          config: ifaceConfig("br0", { zone_type: "lan", create_dev_type: { t: "bridge" } }),
          status: sysIface(8, "br0", { dev_kind: "bridge", mac: "02:00:5e:30:00:b0" }),
        },
        {
          config: ifaceConfig("eth2", { zone_type: "lan", controller_name: "br0" }),
          status: sysIface(4, "eth2", { controller_id: 8, mac: "02:00:5e:30:00:03" }),
        },
        {
          config: ifaceConfig("eth3", {
            zone_type: "lan",
            controller_name: "br0",
            enable_in_boot: false,
          }),
          status: sysIface(5, "eth3", {
            controller_id: 8,
            up: false,
            carrier: false,
            mac: "02:00:5e:30:00:04",
          }),
        },
        {
          config: ifaceConfig("eth4", { zone_type: "lan" }),
          status: sysIface(6, "eth4", { mac: "02:00:5e:30:00:05" }),
        },
        ...(isIncident
          ? [
              {
                config: ifaceConfig("eth6", { zone_type: "lan", controller_name: "br0" }),
                status: undefined,
              },
            ]
          : []),
      ],
      unmanaged: [
        { status: sysIface(7, "eth5", { up: true, carrier: true, mac: "02:00:5e:30:00:06" }) },
        {
          status: sysIface(13, "vlan7", {
            dev_kind: "vlan",
            vlan_id: 7,
            peer_link_id: 7,
            mac: "02:00:5e:30:00:06",
          }),
        },
        { status: sysIface(9, "ppp0", { dev_type: "ppp", mac: "00:00:00:00:00:00" }) },
        { status: sysIface(10, "veth0", { dev_kind: "veth", mac: "02:00:5e:ff:00:01" }) },
      ],
    },
    lan: {
      networks: [
        {
          id: "lan-home",
          name: "Core LAN",
          enable_routing: true,
          mode: { t: "interface", iface_name: "br0", create_bridge: true },
          update_at: 1735100301.25,
        },
        {
          id: "lan-office",
          name: "Office VLAN 20",
          enable_routing: true,
          mode: { t: "vlan_filtering", vid: 20, pcp: 0 },
          update_at: 1735100302.25,
        },
        {
          id: "lan-iot",
          name: "IoT VLAN 30",
          enable_routing: true,
          mode: { t: "vlan_filtering", vid: 30, pcp: 0 },
          update_at: 1735100303.25,
        },
      ],
      members: [
        { iface_name: "eth4", lan_network_id: "lan-office", tagged: true, update_at: 1735100310.25 },
        { iface_name: "eth4", lan_network_id: "lan-iot", tagged: false, update_at: 1735100311.25 },
      ],
    },
    switchStatus: {
      pending: false,
      missing_ifaces: isIncident ? ["eth6"] : [],
      unsupported_ifaces: ["eth5"],
      svis: [
        { vid: 20, ifindex: 20, mac: "02:00:5e:30:20:00", up: true },
        { vid: 30, ifindex: 21, mac: "02:00:5e:30:30:00", up: true },
      ],
      ifaces: [
        { iface_name: "eth4", ifindex: 6, up: true, tc: true, xdp: true, routed_vids: [20, 30] },
      ],
    },
    links: [
      {
        id: "wan-fiber-1",
        name: "Primary Fiber",
        attach_iface_name: "eth0.35",
        session: {
          kind: {
            t: "pppd",
            peer_id: "fiber-main@isp.example",
            password: "mock-pppoe-password-hidden",
            ppp_iface_name: "ppp0",
          },
          v4: { enable: true, model: { t: "ipcp", default_router: true } },
          pd: { enable: true, mac: "02:00:5e:30:00:01", expected_pd_len: 56, default_router: true },
        },
        vlan: { t: "none" },
        nat: { enable: true },
        firewall: { enable: true },
        mss: { enable: true, clamp_size: 1452 },
        health_check: { enable: true, interval_secs: 10 },
        update_at: 1735100320.5,
      },
      {
        id: "wan-5g-2",
        name: "Backup 5G Link",
        attach_iface_name: "eth1",
        session: {
          kind: { t: "ethernet" },
          v4: { enable: true, model: { t: "dhcp_client", default_router: false } },
          pd: { enable: true, mac: "02:00:5e:30:00:02", expected_pd_len: 56, default_router: false },
        },
        vlan: isIncident
          ? { t: "qinq", s_vid: 100, c_vid: 200 }
          : { t: "single", vid: 100, pcp: 0 },
        nat: { enable: true },
        firewall: { enable: true },
        mss: { enable: false },
        health_check: { enable: true, interval_secs: 15 },
        update_at: 1735100321.5,
      },
    ],
    statuses: {
      "wan-fiber-1": {
        state: isIncident ? "degraded" : "running",
        session: RUNNING,
        ipv4: RUNNING,
        pd: RUNNING,
        nat4: RUNNING,
        nat6: RUNNING,
        mss: RUNNING,
        firewall: RUNNING,
        health_check: RUNNING,
        health_check_v6: RUNNING,
      },
      "wan-5g-2": {
        state: isIncident ? "failed" : "running",
        session: isIncident ? FAILED : RUNNING,
        ipv4: isIncident ? STOPPED : RUNNING,
        pd: isIncident ? STOPPED : RUNNING,
        nat4: isIncident ? STOPPED : RUNNING,
        nat6: isIncident ? STOPPED : RUNNING,
        mss: DISABLED,
        firewall: RUNNING,
        health_check: isIncident ? FAILED : RUNNING,
        health_check_v6: DISABLED,
      },
    },
    runtimes: {
      "wan-fiber-1": {
        session: {
          t: "pppd",
          online: { connected_at: 1734950000, local_ip: "192.0.2.10", peer_ip: "192.0.2.1" },
        },
        v4: {
          t: "pppd",
          online: { connected_at: 1734950000, local_ip: "192.0.2.10", peer_ip: "192.0.2.1" },
        },
        pd: {
          bound: {
            prefix_ip: "2001:db8:100::",
            prefix_len: 56,
            preferred_secs: 3600,
            valid_secs: 7200,
            wan_ip: "2001:db8:100::1",
          },
        },
        nat4: RUNNING,
        nat6: RUNNING,
        mss: RUNNING,
        firewall: RUNNING,
        health_check: {
          running: {
            state: isIncident ? "unhealthy" : "healthy",
            rtt_ewma_ms: isIncident ? 92.6 : 11.2,
            probes: [{ target: "192.0.2.1", rtt_ms: isIncident ? 92.6 : 11.2 }],
          },
        },
        health_check_v6: {
          running: {
            state: "healthy",
            rtt_ewma_ms: 13.4,
            probes: [{ target: "2001:db8:100::1", rtt_ms: 13.4 }],
          },
        },
      },
      "wan-5g-2": {
        session: isIncident ? { t: "stopped" } : { t: "ethernet" },
        v4: isIncident
          ? { t: "stopped" }
          : {
              t: "dhcp",
              bound: { ip: "203.0.113.18", prefix: 24, lease_secs: 3600, renew_secs: 1800 },
            },
        pd: isIncident
          ? "stopped"
          : {
              bound: {
                prefix_ip: "2001:db8:200::",
                prefix_len: 60,
                preferred_secs: 1800,
                valid_secs: 3600,
                wan_ip: "2001:db8:200::1",
              },
            },
        nat4: isIncident ? STOPPED : RUNNING,
        nat6: isIncident ? STOPPED : RUNNING,
        mss: DISABLED,
        firewall: RUNNING,
        health_check: isIncident
          ? { running: { state: "unhealthy", rtt_ewma_ms: null, probes: [{ target: "203.0.113.1", rtt_ms: null }] } }
          : { running: { state: "healthy", rtt_ewma_ms: 28.5, probes: [{ target: "203.0.113.1", rtt_ms: 28.5 }] } },
        health_check_v6: "idle",
      },
    },
    prefixStatuses: {
      "wan-fiber-1": {
        actual_prefix: {
          prefix_ip: "2001:db8:100::",
          prefix_len: 56,
          preferred_lifetime: 3600,
          valid_lifetime: 7200,
          last_update_time: 1735100000,
        },
        expected_pd_len: 56,
        meets_expected_pd_len: true,
      },
      "wan-5g-2": {
        actual_prefix: {
          prefix_ip: "2001:db8:200::",
          prefix_len: 60,
          preferred_lifetime: 1800,
          valid_lifetime: 3600,
          last_update_time: 1735100000,
        },
        expected_pd_len: 56,
        meets_expected_pd_len: false,
      },
    },
    prefixes: {
      "wan-fiber-1": {
        prefix_ip: "2001:db8:100::",
        prefix_len: 56,
        preferred_lifetime: 3600,
        valid_lifetime: 7200,
        last_update_time: 1735100000,
      },
      "wan-5g-2": {
        prefix_ip: "2001:db8:200::",
        prefix_len: 60,
        preferred_lifetime: 1800,
        valid_lifetime: 3600,
        last_update_time: 1735100000,
      },
    },
    dhcp: {
      "lan-home": RUNNING,
      "lan-office": RUNNING,
      "lan-iot": STOPPED,
    },
    lanIpv6: {
      "lan-home": RUNNING,
      "lan-office": RUNNING,
      "lan-iot": DISABLED,
    },
    routing: {
      ipv4_wan: [
        {
          owner: { Link: "wan-fiber-1" },
          health: isIncident ? "unhealthy" : "healthy",
          info: {
            iface_name: "ppp0",
            iface_ip: "192.0.2.10",
            gateway_ip: "192.0.2.1",
            ifindex: 9,
            default_route: true,
            is_docker: false,
            weight: 1,
          },
        },
        ...(!isIncident
          ? [
              {
                owner: { Link: "wan-5g-2" } as const,
                health: "healthy" as const,
                info: {
                  iface_name: "eth1",
                  iface_ip: "203.0.113.18",
                  gateway_ip: "203.0.113.1",
                  ifindex: 3,
                  default_route: false,
                  is_docker: false,
                  weight: 1,
                },
              },
            ]
          : []),
      ],
      ipv6_wan: [],
      ipv4_lan: [
        {
          owner: "br0",
          info: {
            iface_name: "br0",
            iface_ip: "198.51.100.1",
            ifindex: 8,
            prefix: 24,
            mode: "Reachable",
          },
        },
        {
          owner: "ld_sw.20",
          info: {
            iface_name: "ld_sw.20",
            iface_ip: "198.51.100.129",
            ifindex: 20,
            prefix: 25,
            mode: "Reachable",
            vid: 20,
          },
        },
        {
          owner: "ld_sw.30",
          info: {
            iface_name: "ld_sw.30",
            iface_ip: "192.0.2.129",
            ifindex: 21,
            prefix: 25,
            mode: "Reachable",
            vid: 30,
          },
        },
      ],
      ipv6_lan: [
        {
          key: { iface_name: "br0", subnet: "2001:db8:100::", prefix_len: 64 },
          info: {
            iface_name: "br0",
            iface_ip: "2001:db8:100::1",
            ifindex: 8,
            prefix: 64,
            mode: "Reachable",
          },
        },
        {
          key: { iface_name: "ld_sw.20", subnet: "2001:db8:100:14::", prefix_len: 64 },
          info: {
            iface_name: "ld_sw.20",
            iface_ip: "2001:db8:100:14::1",
            ifindex: 20,
            prefix: 64,
            mode: "Reachable",
          },
        },
        {
          key: { iface_name: "ld_sw.20", subnet: "2001:db8:200:2::", prefix_len: 64 },
          info: {
            iface_name: "ld_sw.20",
            iface_ip: "2001:db8:200:2::1",
            ifindex: 20,
            prefix: 64,
            mode: "Reachable",
          },
        },
      ],
    },
    // eth2 is sole active member of br0 (eth3 is down), so caller path resolves critical all the way to eth2.
    caller: {
      iface_name: "br0",
      ip: "198.51.100.24",
      ip_version: "ipv4",
      mac: "02:00:5e:88:00:24",
      source: "dhcp_v4",
      hostname: "workstation-main",
    },
    cpuBalance: {
      eth0: { rps: "f", xps: "3" },
      eth2: { rps: "c", xps: "c" },
      eth4: { rps: "5", xps: "a" },
    },
    nextIfindex: 30,
  };
}

const stores = new Map<MockScenarioId, ScenarioTopologyStore>();

function currentStore(): ScenarioTopologyStore {
  const id = getMockScenario();
  let store = stores.get(id);
  if (!store) {
    store = createScenarioStore(id);
    stores.set(id, store);
  }
  return store;
}

subscribeMockScenario(() => {
  void queryClient.invalidateQueries({ queryKey: queryKeys.topology.all });
});

function nextRevision(prev?: number) {
  const nowSec = Date.now() / 1000;
  return prev !== undefined && nowSec <= prev ? prev + 0.001 : nowSec;
}

let mockSeq = 1;
function mockId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${mockSeq++}`;
}

export const networkTopologyMockHandlers = [
  // Interfaces: static paths before parameterized routes
  http.get("/api/v1/interfaces/all", async () => {
    await delay(55);
    return HttpResponse.json({ data: structuredClone(currentStore().ifaces) });
  }),

  http.post("/api/v1/interfaces/zone", async ({ request }) => {
    await delay(80);
    const body = (await request.json()) as ChangeZone;
    const store = currentStore();
    const item = store.ifaces.managed.find((m) => m.config.name === body.iface_name);
    if (!item) return HttpResponse.json({ error_id: "iface.not_found" }, { status: 404 });
    item.config.zone_type = body.zone;
    item.config.update_at = nextRevision(item.config.update_at);
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/interfaces/controller", async ({ request }) => {
    await delay(80);
    const body = (await request.json()) as AddController;
    const store = currentStore();
    const item = store.ifaces.managed.find((m) => m.config.name === body.link_name);
    if (!item) return HttpResponse.json({ error_id: "iface.not_found" }, { status: 404 });
    item.config.controller_name = body.master_name ?? null;
    if (item.status) {
      item.status.controller_id = body.master_ifindex ?? undefined;
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/interfaces/vlan", async ({ request }) => {
    await delay(85);
    const body = (await request.json()) as VlanCreate;
    const store = currentStore();
    const vlanName = body.name?.trim() || `${body.parent_iface_name}.${body.vlan_id}`;
    if (store.ifaces.managed.some((m) => m.config.name === vlanName)) {
      return HttpResponse.json({ error_id: "iface.exists" }, { status: 409 });
    }
    const parent =
      store.ifaces.managed.find((m) => m.config.name === body.parent_iface_name)?.status ??
      store.ifaces.unmanaged.find((u) => u.status.iface_name === body.parent_iface_name)?.status;
    const idx = store.nextIfindex++;
    store.ifaces.managed.push({
      config: ifaceConfig(vlanName, {
        zone_type: "undefined",
        create_dev_type: {
          t: "vlan",
          parent_iface_name: body.parent_iface_name,
          vlan_id: body.vlan_id,
        },
      }),
      status: sysIface(idx, vlanName, {
        dev_kind: "vlan",
        vlan_id: body.vlan_id,
        peer_link_id: parent?.index,
        mac: parent?.mac,
      }),
    });
    return HttpResponse.json({ data: null });
  }),

  http.delete("/api/v1/interfaces/vlan/:vlanName", async ({ params }) => {
    await delay(75);
    const name = decodeURIComponent(String(params.vlanName));
    const store = currentStore();
    store.ifaces.managed = store.ifaces.managed.filter((m) => m.config.name !== name);
    store.ifaces.unmanaged = store.ifaces.unmanaged.filter((u) => u.status.iface_name !== name);
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete("/api/v1/interfaces/bridge/:bridgeName", async ({ params }) => {
    await delay(75);
    const name = decodeURIComponent(String(params.bridgeName));
    const store = currentStore();
    const target = store.ifaces.managed.find((m) => m.config.name === name);
    const targetIdx = target?.status?.index;
    store.ifaces.managed = store.ifaces.managed.filter((m) => m.config.name !== name);
    for (const m of store.ifaces.managed) {
      if (m.config.controller_name === name) m.config.controller_name = null;
      if (targetIdx !== undefined && m.status?.controller_id === targetIdx) {
        m.status.controller_id = undefined;
      }
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.post("/api/v1/interfaces/manage/:ifaceName", async ({ params, request }) => {
    await delay(80);
    const name = decodeURIComponent(String(params.ifaceName));
    const body = (await request.json()) as ManageIface;
    const store = currentStore();
    const unIdx = store.ifaces.unmanaged.findIndex((u) => u.status.iface_name === name);
    if (unIdx >= 0) {
      const [removed] = store.ifaces.unmanaged.splice(unIdx, 1);
      store.ifaces.managed.push({
        config: ifaceConfig(name, {
          zone_type: body.zone,
          lifecycle: body.lifecycle,
          create_dev_type:
            removed!.status.dev_kind === "vlan" && removed!.status.vlan_id
              ? { t: "vlan", parent_iface_name: "eth5", vlan_id: removed!.status.vlan_id }
              : removed!.status.dev_kind === "bridge"
                ? { t: "bridge" }
                : { t: "no_need_to_create" },
        }),
        status: removed!.status,
      });
      return HttpResponse.json({ data: null });
    }
    const existing = store.ifaces.managed.find((m) => m.config.name === name);
    if (existing) {
      existing.config.zone_type = body.zone;
      existing.config.lifecycle = body.lifecycle;
      return HttpResponse.json({ data: null });
    }
    return HttpResponse.json({ error_id: "iface.not_found" }, { status: 404 });
  }),

  http.delete("/api/v1/interfaces/manage/:ifaceName", async ({ params }) => {
    await delay(80);
    const name = decodeURIComponent(String(params.ifaceName));
    const store = currentStore();
    const idx = store.ifaces.managed.findIndex((m) => m.config.name === name);
    if (idx < 0) return HttpResponse.json({ error_id: "iface.not_found" }, { status: 404 });
    const [removed] = store.ifaces.managed.splice(idx, 1);
    if (removed?.status) {
      store.ifaces.unmanaged.push({ status: removed.status });
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/v1/interfaces/:ifaceName/cpu_balance", async ({ params }) => {
    await delay(45);
    const name = decodeURIComponent(String(params.ifaceName));
    const store = currentStore();
    const balance = store.cpuBalance[name] ?? null;
    return HttpResponse.json({ data: balance ? structuredClone(balance) : null });
  }),

  http.post("/api/v1/interfaces/:ifaceName/cpu_balance", async ({ params, request }) => {
    await delay(75);
    const name = decodeURIComponent(String(params.ifaceName));
    const body = (await request.json()) as IfaceCpuSoftBalance | null;
    const store = currentStore();
    store.cpuBalance[name] = body ? { rps: body.rps, xps: body.xps } : null;
    const managed = store.ifaces.managed.find((m) => m.config.name === name);
    if (managed) managed.config.xps_rps = store.cpuBalance[name];
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/interfaces/:ifaceName/status/:status", async ({ params }) => {
    await delay(75);
    const name = decodeURIComponent(String(params.ifaceName));
    const up = String(params.status) === "true";
    const store = currentStore();
    const item = store.ifaces.managed.find((m) => m.config.name === name);
    if (item?.status) {
      item.status.dev_status = { t: up ? "up" : "down" };
      item.status.carrier = up;
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/interfaces/:ifaceName/boot/:status", async ({ params }) => {
    await delay(65);
    const name = decodeURIComponent(String(params.ifaceName));
    const enabled = String(params.status) === "true";
    const store = currentStore();
    const item = store.ifaces.managed.find((m) => m.config.name === name);
    if (item) {
      item.config.enable_in_boot = enabled;
    }
    return HttpResponse.json({ data: null });
  }),

  http.delete("/api/v1/interfaces/:ifaceName", async ({ params }) => {
    await delay(75);
    const name = decodeURIComponent(String(params.ifaceName));
    const store = currentStore();
    store.ifaces.managed = store.ifaces.managed.filter((m) => m.config.name !== name);
    return new HttpResponse(null, { status: 204 });
  }),

  // LAN Networks
  http.get("/api/v1/services/lan-networks/topology", async () => {
    await delay(55);
    return HttpResponse.json({ data: structuredClone(currentStore().lan) });
  }),

  http.get("/api/v1/services/lan-networks/status", async () => {
    await delay(50);
    const status = currentStore().switchStatus;
    return HttpResponse.json({ data: status ? structuredClone(status) : null });
  }),

  http.post("/api/v1/services/lan-networks", async ({ request }) => {
    await delay(90);
    const body = (await request.json()) as CreateLanNetworkConfig;
    const store = currentStore();
    const id = mockId("lan");
    const created: LanNetworkConfig = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(),
    };
    store.lan.networks.push(created);
    if (created.mode.t === "interface" && created.mode.create_bridge) {
      const brName = created.mode.iface_name;
      if (!store.ifaces.managed.some((m) => m.config.name === brName)) {
        const idx = store.nextIfindex++;
        store.ifaces.managed.push({
          config: ifaceConfig(brName, { zone_type: "lan", create_dev_type: { t: "bridge" } }),
          status: sysIface(idx, brName, { dev_kind: "bridge" }),
        });
      }
    } else if (created.mode.t === "vlan_filtering") {
      if (!store.switchStatus) {
        store.switchStatus = { pending: false, missing_ifaces: [], svis: [], ifaces: [] };
      }
      store.switchStatus.svis.push({
        vid: created.mode.vid,
        ifindex: store.nextIfindex++,
        mac: `02:00:5e:40:${(created.mode.vid & 0xff).toString(16).padStart(2, "0")}:00`,
        up: true,
      });
    }
    store.dhcp[id] = DISABLED;
    store.lanIpv6[id] = DISABLED;
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.put("/api/v1/services/lan-networks/ifaces/:ifaceName", async ({ params, request }) => {
    await delay(85);
    const ifaceName = decodeURIComponent(String(params.ifaceName));
    const body = (await request.json()) as ReplaceLanIfaceMemberships;
    const store = currentStore();
    store.lan.members = store.lan.members.filter((m) => m.iface_name !== ifaceName);
    for (const [lanId, tagged] of Object.entries(body.tagged_by_network)) {
      store.lan.members.push({
        iface_name: ifaceName,
        lan_network_id: lanId,
        tagged: Boolean(tagged),
        update_at: nextRevision(),
      });
    }
    return HttpResponse.json({ data: null });
  }),

  http.put("/api/v1/services/lan-networks/:id/members/:ifaceName", async ({ params, request }) => {
    await delay(80);
    const id = String(params.id);
    const ifaceName = decodeURIComponent(String(params.ifaceName));
    const body = (await request.json()) as { tagged?: boolean; update_at?: number };
    const store = currentStore();
    const existing = store.lan.members.find(
      (m) => m.lan_network_id === id && m.iface_name === ifaceName,
    );
    if (existing) {
      existing.tagged = Boolean(body.tagged);
      existing.update_at = nextRevision(existing.update_at);
    } else {
      store.lan.members.push({
        iface_name: ifaceName,
        lan_network_id: id,
        tagged: Boolean(body.tagged),
        update_at: nextRevision(),
      });
    }
    return HttpResponse.json({ data: null });
  }),

  http.delete("/api/v1/services/lan-networks/:id/members/:ifaceName", async ({ params }) => {
    await delay(75);
    const id = String(params.id);
    const ifaceName = decodeURIComponent(String(params.ifaceName));
    const store = currentStore();
    store.lan.members = store.lan.members.filter(
      (m) => !(m.lan_network_id === id && m.iface_name === ifaceName),
    );
    return new HttpResponse(null, { status: 204 });
  }),

  http.put("/api/v1/services/lan-networks/:id", async ({ params, request }) => {
    await delay(85);
    const id = String(params.id);
    const body = (await request.json()) as LanNetworkConfig;
    const store = currentStore();
    const idx = store.lan.networks.findIndex((n) => n.id === id);
    if (idx < 0) return HttpResponse.json({ error_id: "lan.not_found" }, { status: 404 });
    const existing = store.lan.networks[idx]!;
    if (
      existing.update_at !== undefined &&
      body.update_at !== undefined &&
      Math.abs(existing.update_at - body.update_at) > 1e-6
    ) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: LanNetworkConfig = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(existing.update_at),
    };
    store.lan.networks[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/services/lan-networks/:id", async ({ params }) => {
    await delay(80);
    const id = String(params.id);
    const store = currentStore();
    store.lan.networks = store.lan.networks.filter((n) => n.id !== id);
    store.lan.members = store.lan.members.filter((m) => m.lan_network_id !== id);
    delete store.dhcp[id];
    delete store.lanIpv6[id];
    return new HttpResponse(null, { status: 204 });
  }),

  // WAN Links
  http.get("/api/v1/services/wan-links/status", async () => {
    await delay(50);
    return HttpResponse.json({ data: structuredClone(currentStore().statuses) });
  }),

  http.get("/api/v1/services/wan-links", async () => {
    await delay(55);
    return HttpResponse.json({ data: structuredClone(currentStore().links) });
  }),

  http.post("/api/v1/services/wan-links", async ({ request }) => {
    await delay(90);
    const body = (await request.json()) as CreateWanLinkConfig;
    const store = currentStore();
    const id = mockId("wan");
    const created: WanLinkConfig = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(),
    };
    store.links.push(created);
    const v4Enabled = Boolean(created.session.v4?.enable);
    const pdEnabled = Boolean(created.session.pd?.enable);
    store.statuses[id] = {
      state: v4Enabled || pdEnabled ? "running" : "idle",
      session: v4Enabled || pdEnabled ? RUNNING : DISABLED,
      ipv4: v4Enabled ? RUNNING : DISABLED,
      pd: pdEnabled ? RUNNING : DISABLED,
      nat4: created.nat?.enable ? RUNNING : DISABLED,
      nat6: created.nat?.enable ? RUNNING : DISABLED,
      mss: created.mss?.enable ? RUNNING : DISABLED,
      firewall: created.firewall?.enable ? RUNNING : DISABLED,
      health_check: created.health_check?.enable ? RUNNING : DISABLED,
      health_check_v6: DISABLED,
    };
    return HttpResponse.json({ data: structuredClone(created) });
  }),

  http.get("/api/v1/services/wan-links/:id/runtime-status", async ({ params }) => {
    await delay(45);
    const id = String(params.id);
    const runtime = currentStore().runtimes[id] ?? null;
    if (!runtime) return new HttpResponse(null, { status: 404 });
    return HttpResponse.json({ data: structuredClone(runtime) });
  }),

  http.get("/api/v1/services/wan-links/:id", async ({ params }) => {
    await delay(65);
    const id = String(params.id);
    const link = currentStore().links.find((item) => item.id === id);
    if (!link) return HttpResponse.json({ error_id: "wan.not_found" }, { status: 404 });
    return HttpResponse.json({ data: structuredClone(link) });
  }),

  http.put("/api/v1/services/wan-links/:id", async ({ params, request }) => {
    await delay(90);
    const id = String(params.id);
    const body = (await request.json()) as WanLinkConfig;
    const store = currentStore();
    const idx = store.links.findIndex((item) => item.id === id);
    if (idx < 0) return HttpResponse.json({ error_id: "wan.not_found" }, { status: 404 });
    const existing = store.links[idx]!;
    if (
      existing.update_at !== undefined &&
      body.update_at !== undefined &&
      Math.abs(existing.update_at - body.update_at) > 1e-6
    ) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const updated: WanLinkConfig = {
      ...structuredClone(body),
      id,
      update_at: nextRevision(existing.update_at),
    };
    store.links[idx] = updated;
    return HttpResponse.json({ data: structuredClone(updated) });
  }),

  http.delete("/api/v1/services/wan-links/:id", async ({ params }) => {
    await delay(80);
    const id = String(params.id);
    const store = currentStore();
    store.links = store.links.filter((item) => item.id !== id);
    delete store.statuses[id];
    delete store.runtimes[id];
    delete store.prefixStatuses[id];
    delete store.prefixes[id];
    return new HttpResponse(null, { status: 204 });
  }),

  // IPv6-PD, DHCPv4, LAN IPv6, Routing & Caller Identity
  http.get("/api/v1/services/ipv6pd/prefix-status", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(currentStore().prefixStatuses) });
  }),

  http.get("/api/v1/services/ipv6pd/infos", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(currentStore().prefixes) });
  }),

  http.get("/api/v1/services/dhcp_v4/status", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(currentStore().dhcp) });
  }),

  http.get("/api/v1/services/lan_ipv6/status", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(currentStore().lanIpv6) });
  }),

  http.get("/api/v1/services/routing/status", async () => {
    await delay(45);
    return HttpResponse.json({ data: structuredClone(currentStore().routing) });
  }),

  http.get("/api/v1/services/client/caller", async () => {
    await delay(40);
    return HttpResponse.json({ data: structuredClone(currentStore().caller) });
  }),
];
