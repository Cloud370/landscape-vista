import { QueryClientProvider } from "@tanstack/react-query";
import { createHashRouter, Navigate, RouterProvider, useLocation, type RouteObject } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToastProvider } from "@/components/ui/toast";
import { LoginPage } from "@/features/auth/LoginPage";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { SectionPlaceholderPage } from "@/features/placeholder/SectionPlaceholderPage";
import { AboutPage } from "@/features/system/AboutPage";
import { queryClient } from "@/lib/query-client";
import { ALL_SECTIONS, LOGIN_ROUTE } from "@/router/routes";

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
      sectionRoutes.push({
        path: sub.path.slice(1),
        element: sub.id === "system-about"
          ? <AboutPage section={section} />
          : <SectionPlaceholderPage section={section} activeSubRoute={sub} />,
      });
    }
  } else {
    sectionRoutes.push({
      path: parentRelativePath,
      element: <SectionPlaceholderPage section={section} />,
    });
  }
}

export const router = createHashRouter([
  { ...LOGIN_ROUTE, Component: LoginPage },
  {
    path: "/",
    element: <RequireAuth><AppShell /></RequireAuth>,
    children: [{ index: true, Component: OverviewPage }, ...sectionRoutes],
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
