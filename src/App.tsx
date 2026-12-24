import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHashRouter, Navigate, RouterProvider, useLocation, type RouteObject } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { SectionPlaceholderPage } from "@/features/placeholder/SectionPlaceholderPage";
import { ALL_SECTIONS } from "@/router/routes";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
    },
    mutations: {
      retry: false,
    },
  },
});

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
        element: <SectionPlaceholderPage section={section} activeSubRoute={sub} />,
      });
    }
  } else {
    sectionRoutes.push({
      path: parentRelativePath,
      element: <SectionPlaceholderPage section={section} />,
    });
  }
}

const router = createHashRouter([
  {
    path: "/",
    Component: AppShell,
    children: [{ index: true, Component: OverviewPage }, ...sectionRoutes],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
