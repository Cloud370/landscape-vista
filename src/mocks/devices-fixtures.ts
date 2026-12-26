import { delay, http, HttpResponse } from "msw";
import type {
  CreateDeviceTag,
  DeviceTag,
  EnrolledDevice,
  IpRealtimeStat,
  LanDeviceView,
  LanNetworkConfig,
  ValidateIpPayload,
} from "@landscape-router/types/api/schemas/index.ts";
import { lanIfaceName } from "@/lib/domain/lan";
import { onlineAddressOwners, summarizeLan } from "@/lib/domain/telemetry";
import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import {
  getMockScenario,
  subscribeMockScenario,
  type MockScenarioId,
} from "./scenarios";

interface ScenarioDeviceStore {
  networks: LanNetworkConfig[];
  subnets: Record<string, string>;
  tags: DeviceTag[];
  enrolled: EnrolledDevice[];
  discovered: LanDeviceView[];
  stats: IpRealtimeStat[];
}

const LAN_HOME_ID = "10000000-aaaa-4ddd-bbbb-000000000001";
const LAN_GUEST_ID = "10000000-aaaa-4ddd-bbbb-000000000002";
const LAN_LAB_ID = "10000000-aaaa-4ddd-bbbb-000000000003";

const MIN = 60_000;
const HOUR = 60 * MIN;

function presencePattern(pattern: string): boolean[] {
  return [...pattern].map((ch) => ch === "1");
}

function nowBase() {
  return Date.now();
}

function stat(
  ip: string,
  ingress_bps: number,
  egress_bps: number,
  active_conns: number,
): IpRealtimeStat {
  return {
    ip,
    stats: {
      ingress_bps,
      egress_bps,
      ingress_pps: Math.round(ingress_bps / 9_000),
      egress_pps: Math.round(egress_bps / 9_000),
      active_conns,
    },
  };
}

function createScenarioStore(scenario: MockScenarioId): ScenarioDeviceStore {
  const now = nowBase();
  const leaseSoon = { ip: "", last_request: now - 5 * HOUR, expires: now + 7 * HOUR + 18 * MIN };
  const leaseShort = { ip: "", last_request: now - 50 * MIN, expires: now + 42 * MIN };
  const leaseLong = { ip: "", last_request: now - 2 * HOUR, expires: now + 22 * HOUR };

  if (scenario === "onboarding") {
    return {
      networks: [
        { id: LAN_HOME_ID, name: "Home LAN", mode: { t: "interface", iface_name: "br0" } },
      ],
      subnets: { [LAN_HOME_ID]: "192.0.2." },
      tags: [],
      enrolled: [
        {
          id: "dev-onb-macbook",
          name: "MacBook-Air",
          mac: "02:aa:10:00:01:01",
          ipv4: "192.0.2.10",
          lan_network_id: LAN_HOME_ID,
          icon: { t: "preset", name: "laptop" },
          tag_ids: [],
          update_at: 1735000001.25,
        },
      ],
      discovered: [
        {
          entry_id: "ent-onb-1",
          device_id: "dev-onb-macbook",
          display_name: "MacBook-Air",
          hostname: "MacBook-Air",
          mac: "02:aa:10:00:01:01",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.10", source: "static" },
          ipv6_addrs: [{ ip: "fe80::2aa:10ff:fe00:101", source: "link_local" }],
          arp_presence: presencePattern("000000001111111111111111"),
          last_active: now - 15_000,
          online: true,
        },
        {
          entry_id: "ent-onb-2",
          hostname: "pixel-9-pro-wireless-client",
          mac: "02:aa:10:00:01:02",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.21", source: "lease" },
          dhcp_lease: { ...leaseSoon, ip: "192.0.2.21" },
          ipv6_addrs: [],
          arp_presence: presencePattern("000000111111001111111111"),
          last_active: now - 40_000,
          online: true,
        },
        {
          entry_id: "ent-onb-3",
          mac: "02:aa:10:00:01:03",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.45", source: "arp" },
          ipv6_addrs: [],
          arp_presence: presencePattern("000000000000001100111111"),
          last_active: now - 3 * MIN,
          online: true,
        },
      ],
      stats: [
        stat("192.0.2.10", 11_400_000, 2_100_000, 48),
        stat("192.0.2.21", 3_200_000, 700_000, 19),
        stat("192.0.2.45", 0, 0, 2),
      ],
    };
  }

  const baseTags: DeviceTag[] = [
    { id: "tag-work", name: "Work", color: "#2f5be0", update_at: 1735000000.1 },
    { id: "tag-media", name: "Media", color: "#0e98a6", update_at: 1735000000.2 },
    { id: "tag-server", name: "Server", color: "#1e9455", update_at: 1735000000.3 },
    { id: "tag-iot", name: "IoT", color: "#c47a0a", update_at: 1735000000.4 },
  ];

  if (scenario === "home") {
    return {
      networks: [
        { id: LAN_HOME_ID, name: "Home LAN", mode: { t: "interface", iface_name: "br0" } },
        { id: LAN_GUEST_ID, name: "Guest Wi-Fi", mode: { t: "vlan_filtering", vid: 20 } },
      ],
      subnets: { [LAN_HOME_ID]: "192.0.2.", [LAN_GUEST_ID]: "198.51.100." },
      tags: baseTags.slice(0, 3),
      enrolled: [
        {
          id: "dev-home-tv",
          name: "Living Room TV",
          mac: "02:bb:20:00:00:30",
          lan_network_id: LAN_HOME_ID,
          icon: { t: "preset", name: "tv" },
          tag_ids: ["tag-media"],
          remark: "4K lounge display",
          update_at: 1735000100.5,
        },
        {
          id: "dev-home-laptop",
          name: "Work-Laptop",
          mac: "02:bb:20:00:00:12",
          ipv4: "192.0.2.12",
          lan_network_id: LAN_HOME_ID,
          icon: { t: "preset", name: "laptop" },
          tag_ids: ["tag-work"],
          update_at: 1735000101.5,
        },
        {
          id: "dev-home-nas",
          name: "Family NAS",
          mac: "02:bb:20:00:00:20",
          ipv4: "192.0.2.20",
          hostname: "family-nas",
          lan_network_id: LAN_HOME_ID,
          icon: { t: "preset", name: "nas" },
          tag_ids: ["tag-server", "tag-media"],
          update_at: 1735000102.5,
        },
        {
          id: "dev-home-printer",
          name: "Study Printer",
          mac: "02:bb:20:00:00:90",
          ipv4: "192.0.2.90",
          lan_network_id: LAN_HOME_ID,
          icon: { t: "preset", name: "printer" },
          tag_ids: ["tag-work"],
          update_at: 1735000103.5,
        },
      ],
      discovered: [
        {
          entry_id: "ent-home-tv",
          device_id: "dev-home-tv",
          display_name: "Living Room TV",
          hostname: "AppleTV-4K-Lounge",
          mac: "02:bb:20:00:00:30",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.30", source: "lease" },
          dhcp_lease: { ...leaseSoon, ip: "192.0.2.30" },
          ipv6_addrs: [{ ip: "2001:db8:100::30", source: "slaac" }],
          arp_presence: presencePattern("001111111111111111111111"),
          last_active: now - 12_000,
          online: true,
        },
        {
          entry_id: "ent-home-laptop",
          device_id: "dev-home-laptop",
          display_name: "Work-Laptop",
          hostname: "Work-Laptop",
          mac: "02:bb:20:00:00:12",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.12", source: "static" },
          ipv6_addrs: [
            { ip: "2001:db8:100::12", source: "dhcpv6" },
            { ip: "fe80::2bb:20ff:fe00:12", source: "link_local" },
          ],
          arp_presence: presencePattern("111111111111111111111111"),
          last_active: now - 5_000,
          online: true,
        },
        {
          entry_id: "ent-home-nas",
          device_id: "dev-home-nas",
          display_name: "Family NAS",
          hostname: "truenas-home-01",
          mac: "02:bb:20:00:00:20",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.20", source: "static" },
          ipv6_addrs: [{ ip: "2001:db8:100::20", source: "static" }],
          arp_presence: presencePattern("111111111111111111111111"),
          last_active: now - 2_000,
          online: true,
        },
        {
          entry_id: "ent-home-phone",
          hostname: "android-9f8e7d6c5b4a3210-pixel",
          mac: "02:bb:20:00:00:54",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.54", source: "lease" },
          dhcp_lease: { ...leaseShort, ip: "192.0.2.54" },
          ipv6_addrs: [],
          arp_presence: presencePattern("000011100011111001111111"),
          last_active: now - 25_000,
          online: true,
        },
        {
          entry_id: "ent-home-unnamed",
          mac: "02:bb:20:00:00:88",
          iface_name: "br0",
          ipv4: { ip: "192.0.2.88", source: "arp" },
          ipv6_addrs: [],
          arp_presence: presencePattern("000000000011000011110011"),
          last_active: now - 4 * MIN,
          online: true,
        },
        {
          entry_id: "ent-home-guest",
          hostname: "visitor-ipad-pro",
          mac: "02:bb:20:00:20:14",
          iface_name: "ld_sw.20",
          ipv4: { ip: "198.51.100.14", source: "lease" },
          dhcp_lease: { ...leaseLong, ip: "198.51.100.14" },
          ipv6_addrs: [],
          arp_presence: presencePattern("000000000000000011111111"),
          last_active: now - 45_000,
          online: true,
        },
      ],
      stats: [
        stat("192.0.2.30", 42_500_000, 1_800_000, 24),
        stat("192.0.2.12", 18_200_000, 6_400_000, 76),
        stat("192.0.2.20", 9_600_000, 14_300_000, 34),
        stat("192.0.2.54", 0, 0, 6),
        stat("198.51.100.14", 4_800_000, 900_000, 15),
      ],
    };
  }

  // Default rich "power" & "incident" scenarios (dual/multi-LAN, all identity & IP source combinations).
  const isIncident = scenario === "incident";
  const networks: LanNetworkConfig[] = [
    { id: LAN_HOME_ID, name: "Home LAN", mode: { t: "interface", iface_name: "br0" } },
    { id: LAN_GUEST_ID, name: "Guest VLAN", mode: { t: "vlan_filtering", vid: 20 } },
    { id: LAN_LAB_ID, name: "Lab VLAN", mode: { t: "vlan_filtering", vid: 30 } },
  ];

  const enrolled: EnrolledDevice[] = [
    {
      id: "dev-tv",
      name: "Living Room TV",
      mac: "02:cc:30:00:00:30",
      lan_network_id: LAN_HOME_ID,
      icon: { t: "preset", name: "tv" },
      tag_ids: ["tag-media"],
      remark: "Main 4K streaming box",
      show_in_topology: true,
      update_at: 1735001001.25,
      // Preserved unknown future field for optimistic concurrency tests
      ...({ custom_vendor_meta: { rack: "living" } } as Record<string, unknown>),
    },
    {
      id: "dev-macbook",
      name: "MacBook-Pro",
      mac: "02:cc:30:00:00:10",
      ipv4: "192.0.2.10",
      lan_network_id: LAN_HOME_ID,
      icon: { t: "preset", name: "laptop" },
      tag_ids: ["tag-work"],
      show_in_topology: true,
      update_at: 1735001002.25,
    },
    {
      id: "dev-nas",
      name: "Home NAS",
      mac: "02:cc:30:00:00:20",
      ipv4: "192.0.2.20",
      ipv6: "::20",
      hostname: "home-nas",
      lan_network_id: LAN_LAB_ID,
      icon: { t: "preset", name: "nas" },
      tag_ids: ["tag-server", "tag-media"],
      remark: "ZFS storage + backup",
      show_in_topology: true,
      dhcp_custom_options: [
        { TFTPServerName: "192.0.2.5" },
        { BootfileName: "ipxe.kpxe" },
      ],
      dhcp_filter_options: [15, 66],
      update_at: 1735001003.25,
    },
    {
      id: "dev-workstation",
      name: "Build-Workstation",
      mac: "02:cc:30:00:00:15",
      ipv4: "192.0.2.15",
      lan_network_id: LAN_LAB_ID,
      icon: { t: "preset", name: "desktop" },
      tag_ids: ["tag-work", "tag-server"],
      update_at: 1735001004.25,
    },
    {
      id: "dev-console",
      name: "Game Console",
      mac: "02:cc:30:00:00:42",
      ipv4: "192.0.2.42",
      lan_network_id: LAN_HOME_ID,
      icon: { t: "preset", name: "gamepad" },
      tag_ids: ["tag-media"],
      update_at: 1735001005.25,
    },
    {
      id: "dev-ap",
      name: "Hallway AP",
      mac: "02:cc:30:00:00:04",
      ipv4: "192.0.2.4",
      lan_network_id: LAN_HOME_ID,
      icon: { t: "preset", name: "access_point" },
      tag_ids: ["tag-server"],
      update_at: 1735001006.25,
    },
    {
      id: "dev-cam",
      name: "Entry Camera",
      mac: "02:cc:30:00:00:61",
      ipv4: "192.0.2.61",
      lan_network_id: LAN_HOME_ID,
      icon: { t: "preset", name: "camera" },
      tag_ids: ["tag-iot"],
      update_at: 1735001007.25,
    },
    {
      id: "dev-offline-backup",
      name: "Cold Backup Box",
      mac: "02:cc:30:00:00:99",
      ipv4: "192.0.2.99",
      lan_network_id: LAN_LAB_ID,
      icon: { t: "preset", name: "server" },
      tag_ids: ["tag-server"],
      remark: "Powered on weekly for offsite sync",
      update_at: 1735001008.25,
    },
  ];

  const discovered: LanDeviceView[] = [
    {
      entry_id: "ent-tv",
      device_id: "dev-tv",
      display_name: "Living Room TV",
      hostname: "AppleTV-4K-A1B2",
      mac: "02:cc:30:00:00:30",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.30", source: "lease" },
      dhcp_lease: { ...leaseSoon, ip: "192.0.2.30" },
      ipv6_addrs: [
        { ip: "2001:db8:200::30", source: "slaac" },
        { ip: "fe80::2cc:30ff:fe00:30", source: "link_local" },
      ],
      arp_presence: presencePattern("000111111111111111111111"),
      last_active: now - 8_000,
      online: true,
    },
    {
      entry_id: "ent-macbook",
      device_id: "dev-macbook",
      display_name: "MacBook-Pro",
      hostname: "macbook-pro",
      mac: "02:cc:30:00:00:10",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.10", source: "static" },
      ipv6_addrs: [{ ip: "2001:db8:200::10", source: "dhcpv6" }],
      arp_presence: presencePattern("111111111111111111111111"),
      last_active: now - 4_000,
      online: true,
    },
    {
      entry_id: "ent-nas",
      device_id: "dev-nas",
      display_name: "Home NAS",
      hostname: "truenas-core-01",
      mac: "02:cc:30:00:00:20",
      iface_name: "ld_sw.30",
      ipv4: { ip: "192.0.2.20", source: "static" },
      ipv6_addrs: [{ ip: "2001:db8:300::20", source: "static" }],
      arp_presence: presencePattern("111111111111111111111111"),
      last_active: now - 3_000,
      online: true,
    },
    {
      entry_id: "ent-workstation",
      device_id: "dev-workstation",
      display_name: "Build-Workstation",
      hostname: "Build-Workstation",
      mac: "02:cc:30:00:00:15",
      iface_name: "ld_sw.30",
      ipv4: { ip: "192.0.2.15", source: "static" },
      ipv6_addrs: [{ ip: "2001:db8:300::15", source: "dhcpv6" }],
      arp_presence: presencePattern(isIncident ? "111111111111111100000000" : "111111111111111111111111"),
      last_active: isIncident ? now - 2 * HOUR : now - 11_000,
      online: !isIncident,
    },
    {
      entry_id: "ent-console",
      device_id: "dev-console",
      display_name: "Game Console",
      hostname: "ps5-console-84c1",
      mac: "02:cc:30:00:00:42",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.42", source: "static" },
      ipv6_addrs: [],
      arp_presence: presencePattern("111111111000000000000000"),
      last_active: now - 3 * HOUR - 20 * MIN,
      online: false,
    },
    {
      entry_id: "ent-ap",
      device_id: "dev-ap",
      display_name: "Hallway AP",
      hostname: "u7-pro-hallway",
      mac: "02:cc:30:00:00:04",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.4", source: "arp" },
      ipv6_addrs: [],
      arp_presence: presencePattern("111111111111111111111111"),
      last_active: now - 6_000,
      online: true,
    },
    {
      entry_id: "ent-cam",
      device_id: "dev-cam",
      display_name: "Entry Camera",
      hostname: "Entry Camera",
      mac: "02:cc:30:00:00:61",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.61", source: "static" },
      ipv6_addrs: [],
      arp_presence: presencePattern(isIncident ? "111111111111000000000000" : "111111111111111111111111"),
      last_active: isIncident ? now - 4 * HOUR : now - 15_000,
      online: !isIncident,
    },
    {
      entry_id: "ent-unreg-phone",
      hostname: "android-9f8e7d6c5b4a3210-pixel",
      mac: "02:cc:30:00:00:54",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.54", source: "lease" },
      dhcp_lease: { ...leaseShort, ip: "192.0.2.54" },
      ipv6_addrs: [{ ip: "2001:db8:200::54", source: "slaac" }],
      arp_presence: presencePattern("000111000111110011111111"),
      last_active: now - 30_000,
      online: true,
    },
    {
      entry_id: "ent-unreg-guest-tab",
      hostname: "guest-tablet-surface-pro-2026",
      mac: "02:cc:30:00:20:14",
      iface_name: "ld_sw.20",
      ipv4: { ip: "198.51.100.14", source: "lease" },
      dhcp_lease: { ...leaseLong, ip: "198.51.100.14" },
      ipv6_addrs: [],
      arp_presence: presencePattern("000000000000011111111111"),
      last_active: now - 52_000,
      online: true,
    },
    {
      entry_id: "ent-unnamed-arp",
      mac: "02:cc:30:00:00:88",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.88", source: "arp" },
      ipv6_addrs: [],
      arp_presence: presencePattern("000000001100001111001111"),
      last_active: now - 2 * MIN,
      online: true,
    },
    {
      entry_id: "ent-unnamed-guest",
      mac: "02:cc:30:00:20:77",
      iface_name: "ld_sw.20",
      ipv4: { ip: "198.51.100.77", source: "lease" },
      dhcp_lease: { ...leaseShort, ip: "198.51.100.77" },
      ipv6_addrs: [],
      arp_presence: presencePattern("000000000000000000111111"),
      last_active: now - 4 * MIN,
      online: true,
    },
    {
      entry_id: "ent-unreg-offline",
      hostname: "esp32-sensor-balcony",
      mac: "02:cc:30:00:00:73",
      iface_name: "br0",
      ipv4: { ip: "192.0.2.73", source: "arp" },
      ipv6_addrs: [],
      arp_presence: presencePattern("111110000000000000000000"),
      last_active: now - 16 * HOUR,
      online: false,
    },
  ];

  if (scenario === "power") {
    for (let index = 0; index < 46; index++) {
      const number = String(index + 1).padStart(2, "0");
      const iface = index < 10 ? "br0" : index < 28 ? "ld_sw.20" : "ld_sw.30";
      const prefix = iface === "ld_sw.20" ? "198.51.100" : "192.0.2";
      const address = `${prefix}.${101 + index}`;
      const online = index % 5 !== 0;
      discovered.push({
        entry_id: `ent-demo-${number}`,
        hostname: index % 11 === 0 ? undefined : index % 9 === 0
          ? `demo-studio-shared-workbench-monitoring-station-${number}`
          : `demo-device-${number}`,
        mac: `02:ee:f3:00:00:${index.toString(16).padStart(2, "0")}`,
        iface_name: iface,
        ipv4: index % 7 === 0 ? undefined : { ip: address, source: "arp" },
        ipv6_addrs: index % 3 === 0 ? [{ ip: `2001:db8:200::f${number}`, source: "slaac" }] : [],
        arp_presence: presencePattern(online ? "001100011100111100111111" : "111100000000000000000000"),
        last_active: now - (online ? index * 11_000 : 5 * HOUR),
        online,
      });
    }
  }

  const stats: IpRealtimeStat[] = [
    stat("192.0.2.30", 68_400_000, 2_400_000, 32),
    stat("192.0.2.10", 24_800_000, 9_100_000, 94),
    stat("192.0.2.20", 14_200_000, 38_600_000, 51),
    stat("192.0.2.15", 5_400_000, 1_900_000, 28),
    stat("192.0.2.54", 0, 0, 7),
    stat("192.0.2.61", 120_000, 4_200_000, 4),
    stat("198.51.100.14", 6_100_000, 850_000, 18),
    stat("192.0.2.88", 0, 0, 0),
  ];

  return {
    networks,
    subnets: {
      [LAN_HOME_ID]: "192.0.2.",
      [LAN_GUEST_ID]: "198.51.100.",
      [LAN_LAB_ID]: "192.0.2.",
    },
    tags: baseTags.map((tag) => ({ ...tag })),
    enrolled,
    discovered,
    stats,
  };
}

const stores = new Map<MockScenarioId, ScenarioDeviceStore>();

function currentStore(): ScenarioDeviceStore {
  const id = getMockScenario();
  let store = stores.get(id);
  if (!store) {
    store = createScenarioStore(id);
    stores.set(id, store);
  }
  return store;
}

export function mockLanSummary() {
  const { networks, discovered, stats } = currentStore();
  const owners = onlineAddressOwners(discovered);
  const scenario = getMockScenario();
  const readings = networks.flatMap((network) => {
    const ifaceName = lanIfaceName(network);
    const dhcp = scenario === "incident" && network.id === LAN_LAB_ID ? "stopped" as const : "running" as const;
    return ifaceName ? [{ ifaceName, dhcp, downloadBps: 0, uploadBps: 0 }] : [];
  });
  const readingByIface = new Map(readings.map((reading) => [reading.ifaceName, reading]));
  for (const { ip, stats: { ingress_bps, egress_bps } } of stats) {
    const iface = owners.get(ip)?.iface_name;
    const reading = iface ? readingByIface.get(iface) : undefined;
    if (reading) {
      reading.downloadBps += ingress_bps;
      reading.uploadBps += egress_bps;
    }
  }
  return summarizeLan(readings, discovered);
}

subscribeMockScenario(() => {
  void queryClient.invalidateQueries({ queryKey: queryKeys.devices.all });
});

function normalizeMac(mac: string) {
  return mac.trim().toLowerCase().replaceAll("-", ":");
}

function nextRevision(prev?: number) {
  const nowSec = Date.now() / 1000;
  return prev !== undefined && nowSec <= prev ? prev + 0.001 : nowSec;
}

let mockSeq = 1;
function mockId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${mockSeq++}`;
}

const DISALLOWED_DHCP_FILTER_CODES = new Set([0, 1, 3, 6, 51, 53, 54, 255]);

function validateMockEnrolledPayload(payload: EnrolledDevice): string | null {
  if (typeof payload.hostname === "string" && payload.hostname.trim().length === 0) {
    return "enrolled_device.empty_hostname";
  }
  for (const code of payload.dhcp_filter_options ?? []) {
    if (!Number.isInteger(code) || code < 0 || code > 255 || DISALLOWED_DHCP_FILTER_CODES.has(code)) {
      return "dhcp.disallowed_filter_option";
    }
  }
  for (const opt of payload.dhcp_custom_options ?? []) {
    if ("VendorExtensions" in opt) {
      const hex = opt.VendorExtensions.trim();
      if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
        return "dhcp.invalid_vendor_hex";
      }
    }
  }
  return null;
}

function syncDiscoveryLink(store: ScenarioDeviceStore, device: EnrolledDevice) {
  const normMac = normalizeMac(device.mac);
  const entry = store.discovered.find(
    (d) => d.device_id === device.id || (d.mac && normalizeMac(d.mac) === normMac),
  );
  if (!entry) return;
  entry.device_id = device.id;
  entry.display_name = device.name;
  if (device.ipv4 && entry.ipv4 && entry.ipv4.ip === device.ipv4) {
    entry.ipv4 = { ip: device.ipv4, source: "static" };
  }
}

export const deviceMockHandlers = [
  http.get("/api/v1/services/lan_devices", async () => {
    await delay(80);
    return HttpResponse.json({ data: currentStore().discovered });
  }),

  http.get("/api/v1/devices/all", async () => {
    await delay(60);
    return HttpResponse.json({ data: currentStore().enrolled });
  }),

  http.post("/api/v1/devices/all", async ({ request }) => {
    await delay(120);
    const store = currentStore();
    const payload = (await request.json()) as EnrolledDevice;
    const validationError = validateMockEnrolledPayload(payload);
    if (validationError) {
      return HttpResponse.json({ error_id: validationError }, { status: 422 });
    }
    const normMac = normalizeMac(payload.mac ?? "");
    if (store.enrolled.some((item) => normalizeMac(item.mac) === normMac)) {
      return HttpResponse.json({ error_id: "device.mac_exists" }, { status: 409 });
    }
    if (payload.ipv4 && store.enrolled.some((item) => item.ipv4 === payload.ipv4 && item.lan_network_id === payload.lan_network_id)) {
      return HttpResponse.json({ error_id: "device.ip_exists" }, { status: 409 });
    }
    const created: EnrolledDevice = {
      ...payload,
      id: mockId("dev"),
      mac: normMac,
      tag_ids: Array.isArray(payload.tag_ids) ? payload.tag_ids : [],
      update_at: nextRevision(),
    };
    store.enrolled.push(created);
    syncDiscoveryLink(store, created);
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/devices/tags", async () => {
    await delay(40);
    return HttpResponse.json({ data: currentStore().tags });
  }),

  http.post("/api/v1/devices/tags", async ({ request }) => {
    await delay(90);
    const store = currentStore();
    const payload = (await request.json()) as CreateDeviceTag;
    const name = payload.name?.trim();
    if (!name) {
      return HttpResponse.json({ error_id: "device_tag.invalid_name" }, { status: 400 });
    }
    if (store.tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) {
      return HttpResponse.json({ error_id: "device_tag.name_exists" }, { status: 409 });
    }
    const created: DeviceTag = {
      id: mockId("tag"),
      name,
      color: payload.color || "#2f5be0",
      update_at: nextRevision(),
    };
    store.tags.push(created);
    return HttpResponse.json({ data: created });
  }),

  http.put("/api/v1/devices/tags/:id", async ({ params, request }) => {
    await delay(90);
    const store = currentStore();
    const id = String(params.id);
    const index = store.tags.findIndex((tag) => tag.id === id);
    if (index < 0) {
      return HttpResponse.json({ error_id: "device_tag.not_found" }, { status: 404 });
    }
    const existing = store.tags[index]!;
    const payload = (await request.json()) as DeviceTag;
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const name = payload.name?.trim() || existing.name;
    if (store.tags.some((tag) => tag.id !== id && tag.name.toLowerCase() === name.toLowerCase())) {
      return HttpResponse.json({ error_id: "device_tag.name_exists" }, { status: 409 });
    }
    const updated: DeviceTag = {
      ...existing,
      ...payload,
      id,
      name,
      update_at: nextRevision(existing.update_at),
    };
    store.tags[index] = updated;
    return HttpResponse.json({ data: updated });
  }),

  http.delete("/api/v1/devices/tags/:id", async ({ params }) => {
    await delay(80);
    const store = currentStore();
    const id = String(params.id);
    store.tags = store.tags.filter((tag) => tag.id !== id);
    for (const dev of store.enrolled) {
      if (dev.tag_ids.includes(id)) {
        dev.tag_ids = dev.tag_ids.filter((tid) => tid !== id);
        dev.update_at = nextRevision(dev.update_at);
      }
    }
    return HttpResponse.json({ data: null });
  }),

  http.post("/api/v1/devices/validate_ip", async ({ request }) => {
    await delay(80);
    const store = currentStore();
    const payload = (await request.json()) as ValidateIpPayload;
    const prefix = store.subnets[payload.lan_network_id];
    if (!prefix) {
      return HttpResponse.json({ data: false });
    }
    const inSubnet = payload.ipv4.startsWith(prefix);
    const octet = Number(payload.ipv4.slice(prefix.length));
    const validHost = inSubnet && Number.isInteger(octet) && octet >= 2 && octet <= 254;
    return HttpResponse.json({ data: validHost });
  }),

  http.get("/api/v1/devices/check_invalid/:lanNetworkId", async () => {
    return HttpResponse.json({ data: [] });
  }),

  http.get("/api/v1/devices/:id", async ({ params }) => {
    const id = String(params.id);
    const found = currentStore().enrolled.find((item) => item.id === id) ?? null;
    return HttpResponse.json({ data: found });
  }),

  http.put("/api/v1/devices/:id", async ({ params, request }) => {
    await delay(120);
    const store = currentStore();
    const id = String(params.id);
    const index = store.enrolled.findIndex((item) => item.id === id);
    if (index < 0) {
      return HttpResponse.json({ error_id: "device.not_found" }, { status: 404 });
    }
    const existing = store.enrolled[index]!;
    const payload = (await request.json()) as EnrolledDevice;
    const validationError = validateMockEnrolledPayload(payload);
    if (validationError) {
      return HttpResponse.json({ error_id: validationError }, { status: 422 });
    }
    if (payload.update_at !== existing.update_at) {
      return HttpResponse.json({ error_id: "config.conflict" }, { status: 409 });
    }
    const normMac = normalizeMac(payload.mac ?? existing.mac);
    if (store.enrolled.some((item) => item.id !== id && normalizeMac(item.mac) === normMac)) {
      return HttpResponse.json({ error_id: "device.mac_exists" }, { status: 409 });
    }
    const updated: EnrolledDevice = {
      ...payload,
      id,
      mac: normMac,
      tag_ids: Array.isArray(payload.tag_ids) ? payload.tag_ids : [],
      update_at: nextRevision(existing.update_at),
    };
    store.enrolled[index] = updated;
    syncDiscoveryLink(store, updated);
    return HttpResponse.json({ data: null });
  }),

  http.delete("/api/v1/devices/:id", async ({ params }) => {
    await delay(100);
    const store = currentStore();
    const id = String(params.id);
    store.enrolled = store.enrolled.filter((item) => item.id !== id);
    for (const entry of store.discovered) {
      if (entry.device_id === id) {
        delete entry.device_id;
        delete entry.display_name;
        if (entry.ipv4?.source === "static") {
          entry.ipv4 = { ip: entry.ipv4.ip, source: entry.dhcp_lease ? "lease" : "arp" };
        }
      }
    }
    return HttpResponse.json({ data: null });
  }),

  http.get("/api/v1/services/lan-networks", async () => {
    await delay(40);
    return HttpResponse.json({ data: currentStore().networks });
  }),

  http.get("/api/v1/metrics/connections/src_ip_stats", async () => {
    await delay(50);
    return HttpResponse.json({ data: currentStore().stats });
  }),
];
