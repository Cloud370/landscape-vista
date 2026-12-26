import type { ComponentType } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createHashRouter, Navigate, RouterProvider, useLocation, type RouteObject } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToastProvider } from "@/components/ui/toast";
import { LoginPage } from "@/features/auth/LoginPage";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { SectionPlaceholderPage } from "@/features/placeholder/SectionPlaceholderPage";
import { queryClient } from "@/lib/query-client";
import { ALL_SECTIONS, LOGIN_ROUTE, type VistaSectionMeta } from "@/router/routes";

type SectionPageLoader = () => Promise<ComponentType<{ section: VistaSectionMeta }>>;

const pageLoaders = new Map<string, SectionPageLoader>([
  ["devices", () => import("@/features/devices/DevicesPage").then((m) => m.DevicesPage)],
  ["network-topology", () => import("@/features/network/TopologyPage").then((m) => m.TopologyPage)],
  ["network-flows", () => import("@/features/network/FlowsPage").then((m) => m.FlowsPage)],
  ["network-dns", () => import("@/features/network/DnsPage").then((m) => m.DnsPage)],
  ["network-geo", () => import("@/features/network/GeoPage").then((m) => m.GeoPage)],
  ["services-domains", () => import("@/features/services/DomainsPage").then((m) => m.DomainsPage)],
  ["network-security", () => import("@/features/network/SecurityPage").then((m) => m.SecurityPage)],
  ["services-containers", () => import("@/features/services/ContainersPage").then((m) => m.ContainersPage)],
  ["services-gateway", () => import("@/features/services/GatewayPage").then((m) => m.GatewayPage)],
  ["insights-traffic", () => import("@/features/insights/TrafficInsightsPage").then((m) => m.TrafficInsightsPage)],
  ["insights-connections", () => import("@/features/insights/ConnectionsPage").then((m) => m.ConnectionsPage)],
  ["insights-dns", () => import("@/features/insights/DnsLogsPage").then((m) => m.DnsLogsPage)],
  ["insights-memory", () => import("@/features/insights/MemoryPage").then((m) => m.MemoryPage)],
  ["system-general", () => import("@/features/system/GeneralPage").then((m) => m.GeneralPage)],
  ["system-appearance", () => import("@/features/system/AppearancePage").then((m) => m.AppearancePage)],
  ["system-security", () => import("@/features/system/SecurityPage").then((m) => m.SecurityPage)],
  ["system-backup", () => import("@/features/system/BackupPage").then((m) => m.BackupPage)],
  ["system-about", () => import("@/features/system/AboutPage").then((m) => m.AboutPage)],
]);

function lazySectionRoute(loader: SectionPageLoader, section: VistaSectionMeta) {
  return async () => {
    const Page = await loader();
    return {
      Component() {
        return <Page section={section} />;
      },
    };
  };
}

function RedirectPreservingSearch({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={{ pathname: to, search }} replace />;
}

const sectionRoutes: RouteObject[] = [];

for (const section of ALL_SECTIONS) {
  if (section.path === "/") continue;

  const parentRelativePath = section.path.slice(1);
  if (section.subRoutes && section.subRoutes.length > 0) {
    const defaultSub = section.subRoutes[0];
    if (defaultSub) {
      sectionRoutes.push({
        path: parentRelativePath,
        element: <RedirectPreservingSearch to={defaultSub.path} />,
      });
    }
    for (const sub of section.subRoutes) {
      const loader = pageLoaders.get(sub.id);
      sectionRoutes.push(
        loader
          ? { path: sub.path.slice(1), lazy: lazySectionRoute(loader, section) }
          : { path: sub.path.slice(1), element: <SectionPlaceholderPage section={section} activeSubRoute={sub} /> },
      );
    }
  } else {
    const loader = pageLoaders.get(section.id);
    sectionRoutes.push(
      loader
        ? { path: parentRelativePath, lazy: lazySectionRoute(loader, section) }
        : { path: parentRelativePath, element: <SectionPlaceholderPage section={section} /> },
    );
  }
}

export const router = createHashRouter([
  { ...LOGIN_ROUTE, Component: LoginPage },
  {
    path: "/",
    HydrateFallback: () => null,
    element: <RequireAuth><AppShell /></RequireAuth>,
    children: [
      {
        index: true,
        lazy: () => import("@/features/overview/OverviewPage").then((m) => ({ Component: m.OverviewPage })),
      },
      ...sectionRoutes,
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
