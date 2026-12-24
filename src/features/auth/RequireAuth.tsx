import { Fragment, type ReactNode } from "react";
import { createPath, Navigate, parsePath, useLocation } from "react-router";
import { useSession } from "@/lib/api/session";
import { ALL_SECTIONS, LOGIN_ROUTE } from "@/router/routes";

// Only registered workspace destinations can be restored, including parent redirects.
const destinations = new Set(ALL_SECTIONS.flatMap((section) => [
  section.path, ...(section.subRoutes ?? []).map((route) => route.path),
]));

export function loginDestination(search: string) {
  const target = new URLSearchParams(search).get("returnTo");
  if (!target) return "/";
  const { pathname } = parsePath(target);
  return pathname && destinations.has(pathname) ? target : "/";
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  if (session.isAuthenticated) return <Fragment key={session.sessionId ?? session.username}>{children}</Fragment>;

  const returnTo = createPath(location);
  const search = returnTo === "/" ? "" : new URLSearchParams({ returnTo }).toString();
  return <Navigate to={{ pathname: LOGIN_ROUTE.path, search }} replace />;
}
