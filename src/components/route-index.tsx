import { Outlet, useChildMatches } from "@tanstack/react-router";
import type { ReactNode } from "react";

// Render the overview only at the parent URL. Do not mount its data
// queries (or any editors) in the background behind a detail screen.
export function RouteIndex({ children }: { children: ReactNode }) {
  const showChild = useChildMatches({ select: (matches) => matches.length > 0 });
  return showChild ? <Outlet /> : <>{children}</>;
}
