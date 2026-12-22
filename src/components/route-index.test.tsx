// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { render, act } from "@testing-library/react";
import {
  createRootRoute,
  createRoute,
  createMemoryHistory,
  createRouter,
  RouterProvider,
  Outlet,
} from "@tanstack/react-router";
import { RouteIndex } from "./route-index";
it("opens a nested report by URL, then switches between overview and report without mounting both", async () => {
  const mounted = vi.fn();
  const Overview = () => {
    mounted();
    return <div>Report list</div>;
  };
  const root = createRootRoute({ component: Outlet });
  const parent = createRoute({
    getParentRoute: () => root,
    path: "reports",
    component: () => (
      <RouteIndex>
        <Overview />
      </RouteIndex>
    ),
  });
  const detail = createRoute({
    getParentRoute: () => parent,
    path: "detail",
    component: () => <div>Report detail</div>,
  });
  const router = createRouter({
    routeTree: root.addChildren([parent.addChildren([detail])]),
    history: createMemoryHistory({ initialEntries: ["/reports/detail"] }),
    defaultPendingMinMs: 0,
    defaultPendingMs: 0,
  });
  await router.load();
  const view = render(<RouterProvider router={router} />);
  try {
    expect(await view.findByText("Report detail")).toBeTruthy();
    expect(mounted).not.toHaveBeenCalled();
    await act(async () => {
      await router.navigate({ to: "/reports" });
    });
    expect(await view.findByText("Report list")).toBeTruthy();
    await act(async () => {
      await router.navigate({ to: "/reports/detail" });
    });
    expect(await view.findByText("Report detail")).toBeTruthy();
    expect(view.queryByText("Report list")).toBeNull();
  } finally {
    view.unmount();
  }
});
