// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route } from "@/routes/_authenticated/admin.icu-dashboard";

vi.mock("@/hooks/use-london-today", () => ({ useLondonToday: () => "2026-12-22" }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/features/analytics/icu-compare.functions", () => ({
  compareIcuSessions: vi.fn(),
  listIcuTraces: vi.fn(),
}));
vi.mock("@/routes/_authenticated/-icu-feed-card", () => ({
  IcuFeedCard: ({ startIso, endIso }: { startIso: string; endIso: string }) => (
    <output data-testid="feed-range">{startIso + " / " + endIso}</output>
  ),
}));

it("passes only applied ISO dates to the ICU feed and shows UK dates to the reader", () => {
  const client = new QueryClient();
  const Dashboard = Route.options.component!;
  const view = render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  );
  try {
    const feed = () => view.getByTestId("feed-range").textContent;
    const compare = view.getByTestId("icu-dashboard-compare") as HTMLButtonElement;
    expect(feed()).toBe("2026-09-24 / 2026-12-22");
    expect(view.getByText("Showing 24/09/2026 to 22/12/2026")).toBeTruthy();
    fireEvent.change(view.getByTestId("icu-dashboard-end"), { target: { value: "2026-10-31" } });
    expect(feed()).toBe("2026-09-24 / 2026-12-22");
    expect(compare.disabled).toBe(true);
    fireEvent.click(view.getByTestId("icu-dashboard-apply"));
    expect(feed()).toBe("2026-09-24 / 2026-10-31");
    expect(compare.disabled).toBe(false);
    fireEvent.click(view.getByText("Next 60 days"));
    expect(feed()).toBe("2026-12-22 / 2027-02-19");
    fireEvent.change(view.getByTestId("icu-dashboard-end"), { target: { value: "2026-12-01" } });
    expect((view.getByTestId("icu-dashboard-apply") as HTMLButtonElement).disabled).toBe(true);
    expect(compare.disabled).toBe(true);
  } finally {
    view.unmount();
    client.clear();
  }
});
