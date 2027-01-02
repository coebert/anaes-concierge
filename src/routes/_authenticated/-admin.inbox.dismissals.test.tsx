// @vitest-environment jsdom
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

afterEach(() => cleanup());

const { calls, state } = vi.hoisted(() => ({
  calls: [] as { table: string; order: readonly string[] }[],
  state: { failDismissals: false, failEvidence: false, allowed: true, evidenceReads: 0 },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  Navigate: () => null,
  Link: ({
    children,
    to,
    search,
  }: {
    children: React.ReactNode;
    to: string;
    search?: Record<string, string>;
  }) => <a href={to + (search ? "?" + new URLSearchParams(search).toString() : "")}>{children}</a>,
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({
    hasRole: (role: string) => state.allowed && role === "rota_coordinator",
    loading: false,
    user: { id: "u-synthetic" },
  }),
}));
vi.mock("@/hooks/use-london-today", () => ({ useLondonToday: () => "2027-01-02" }));
vi.mock("@/features/duties/week-evidence", async () => {
  const { needsPublicationCheck } = await import("@/features/duties/week-publication-check");
  return {
    needsPublicationCheck,
    weekEvidence: (start: string, end: string) => ({
      queryKey: ["test-week-evidence", start, end],
      queryFn: async () => {
        state.evidenceReads++;
        if (state.failEvidence) throw new Error("Test evidence unavailable");
        const d = new Date(start + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        const rows = [];
        while (d.toISOString().slice(0, 10) <= end) {
          const weekStart = d.toISOString().slice(0, 10);
          const first: boolean = rows.length === 0;
          rows.push({
            week: {
              weekStart,
              state: first ? "stale" : "current",
              daysTotal: 7,
              daysOk: 7,
              daysProblem: 0,
              lastKnownGoodAt: "2026-12-30T10:00:00Z",
              latestAttemptAt: "2026-12-30T10:00:00Z",
              latestAttemptOutcome: "ok",
              beforeTracking: false,
            },
            source: {
              weekStart,
              status: first ? "setup" : "published",
              observedAt: "2027-01-02T08:00:00Z",
              stale: false,
            },
            verify: first,
          });
          d.setUTCDate(d.getUTCDate() + 7);
        }
        return rows;
      },
      retry: false,
    }),
  };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/paged-select", () => ({
  pagedRows: vi.fn(async (table: string, _cols: string, opts: { order: readonly string[] }) => {
    calls.push({ table, order: opts.order });
    if (table === "inbox_dismissals" && state.failDismissals)
      throw new Error("inbox_dismissals page failed");
    return { data: [], error: null };
  }),
}));

import { Route } from "./admin.inbox";

const Page = (Route as unknown as { options: { component: () => React.ReactElement } }).options
  .component;

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  calls.length = 0;
  state.failDismissals = false;
  state.failEvidence = false;
  state.allowed = true;
  state.evidenceReads = 0;
});

describe("coordinator inbox dismissals", () => {
  it("orders dismissals by the real key item_id (there is no id column)", async () => {
    renderPage();
    await screen.findByText(/no outstanding decision items/i);
    expect(calls.find((c) => c.table === "inbox_dismissals")?.order).toEqual(["item_id"]);
  });

  it("a failed dismissal read shows Retry instead of an inbox; Retry recovers", async () => {
    state.failDismissals = true;
    renderPage();
    await screen.findByText(/inbox_dismissals page failed/);
    expect(screen.queryByText(/no outstanding decision items/i)).toBeNull();
    state.failDismissals = false;
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(screen.getByText(/no outstanding decision items/i)).toBeTruthy());
  });

  it("filters distinct weekly verification issues and changes horizon", async () => {
    renderPage();
    const panel = await screen.findByRole("region", { name: /rota verification queue/i });
    await within(panel).findByText(/1 of 3 weeks need verification/i);
    expect(within(panel).getByText("Import out of date")).toBeTruthy();
    expect(within(panel).getByText("Publication: Setup")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /import \(1\)/i }));
    expect(
      within(panel)
        .getByRole("link", { name: /open week in calendar/i })
        .getAttribute("href"),
    ).toBe("/calendar?date=2027-01-02&view=week");
    fireEvent.click(within(panel).getByRole("button", { name: "7 days" }));
    await within(panel).findByText(/1 of 2 weeks need verification/i);
  });

  it("a failed evidence read is independently retryable without hiding the decision inbox", async () => {
    state.failEvidence = true;
    renderPage();
    const panel = screen.getByRole("region", { name: /rota verification queue/i });
    await within(panel).findByText(/test evidence unavailable/i);
    await screen.findByText(/no outstanding decision items/i);
    expect(within(panel).queryByText(/weeks need verification/i)).toBeNull();
    state.failEvidence = false;
    fireEvent.click(within(panel).getByRole("button", { name: /retry/i }));
    await within(panel).findByText(/1 of 3 weeks need verification/i);
  });

  it("does not mount inbox or evidence queries for an ordinary member", () => {
    state.allowed = false;
    renderPage();
    expect(calls).toEqual([]);
    expect(state.evidenceReads).toBe(0);
    expect(screen.queryByRole("region", { name: /rota verification queue/i })).toBeNull();
  });
});
