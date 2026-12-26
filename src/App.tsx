import type { ComponentType } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createHashRouter, Navigate, RouterProvider, useLocation, type RouteObject } from "react-router";
import { WorkspaceError, WorkspaceLoading } from "@/components/layout/WorkspaceLoading";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToastProvider } from "@/components/ui/toast";
import { LoginPage } from "@/features/auth/LoginPage";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { SectionPlaceholderPage } from "@/features/placeholder/SectionPlaceholderPage";
import { queryClient } from "@/lib/query-client";
import { ALL_SECTIONS, defaultSectionPath, LOGIN_ROUTE } from "@/router/routes";

type SectionPageLoader = () => Promise<ComponentType>;

const pageLoaders = new Map<string, SectionPageLoader>([
  ["devices", () => import("@/features/devices/DevicesWorkbench").then((m) => m.DevicesWorkbench)],
  ["network-topology", () => import("@/features/network/topology/TopologyWorkbench").then((m) => m.TopologyWorkbench)],
  ["network-flows", () => import("@/features/network/flows/FlowsWorkbench").then((m) => m.FlowsWorkbench)],
  ["network-dns", () => import("@/features/network/dns/DnsWorkbench").then((m) => m.DnsWorkbench)],
  ["network-geo", () => import("@/features/network/geo/GeoWorkbench").then((m) => m.GeoWorkbench)],
  ["network-security", () => import("@/features/network/security/SecurityWorkbench").then((m) => m.SecurityWorkbench)],
  ["services-containers", () => import("@/features/services/containers/ContainersWorkbench").then((m) => m.ContainersWorkbench)],
  ["services-domains", () => import("@/features/services/DomainsPage").then((m) => m.DomainsPage)],
  ["services-gateway", () => import("@/features/services/GatewayPage").then((m) => m.GatewayPage)],
  ["insights-traffic", () => import("@/features/insights/TrafficInsightsWorkbench").then((m) => m.TrafficInsightsWorkbench)],
  ["insights-connections", () => import("@/features/insights/connections/ConnectionsWorkbench").then((m) => m.ConnectionsWorkbench)],
  ["insights-dns", () => import("@/features/insights/dns/DnsLogsWorkbench").then((m) => m.DnsLogsWorkbench)],
  ["insights-memory", () => import("@/features/insights/MemoryPage").then((m) => m.MemoryPage)],
  ["system-general", () => import("@/features/system/GeneralPage").then((m) => m.GeneralPage)],
  ["system-appearance", () => import("@/features/system/AppearancePage").then((m) => m.AppearancePage)],
  ["system-security", () => import("@/features/system/SecurityPage").then((m) => m.SecurityPage)],
  ["system-backup", () => import("@/features/system/BackupPage").then((m) => m.BackupPage)],
  ["system-about", () => import("@/features/system/AboutPage").then((m) => m.AboutPage)],
]);

function lazyPageRoute(path: string, loader: SectionPageLoader): RouteObject {
  return {
    path,
    HydrateFallback: WorkspaceLoading,
    ErrorBoundary: WorkspaceError,
    lazy: async () => ({ Component: await loader() }),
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
        element: <RedirectPreservingSearch to={defaultSectionPath(section)} />,
      });
    }
    for (const sub of section.subRoutes) {
      const loader = pageLoaders.get(sub.id);
      sectionRoutes.push(
        loader
          ? lazyPageRoute(sub.path.slice(1), loader)
          : { path: sub.path.slice(1), element: <SectionPlaceholderPage section={section} activeSubRoute={sub} /> },
      );
    }
  } else {
    const loader = pageLoaders.get(section.id);
    sectionRoutes.push(
      loader
        ? lazyPageRoute(parentRelativePath, loader)
        : { path: parentRelativePath, element: <SectionPlaceholderPage section={section} /> },
    );
  }
}

export const router = createHashRouter([
  { ...LOGIN_ROUTE, Component: LoginPage },
  {
    path: "/",
    element: <RequireAuth><AppShell /></RequireAuth>,
    children: [
      {
        index: true,
        HydrateFallback: WorkspaceLoading,
        ErrorBoundary: WorkspaceError,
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
