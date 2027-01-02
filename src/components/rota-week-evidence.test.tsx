// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RotaWeekEvidence } from "./rota-week-evidence";
import { loadImportCoverage, type SyncCoverageRow } from "@/features/audit/rota-sync-coverage";
import { loadWeekStatus, type WeekStatusRow } from "@/features/audit/rota-week-status";
import type { WeekStatusCode } from "@/features/clwrota/week-status-core";

vi.mock("@/features/audit/rota-sync-coverage", async (load) => ({
  ...(await load<typeof import("@/features/audit/rota-sync-coverage")>()),
  loadImportCoverage: vi.fn(),
}));
vi.mock("@/features/audit/rota-week-status", async (load) => ({
  ...(await load<typeof import("@/features/audit/rota-week-status")>()),
  loadWeekStatus: vi.fn(),
}));

const when = new Date().toISOString();
const week = (week_start: string, status_code: WeekStatusCode): WeekStatusRow => ({
  week_start,
  status_code,
  source_values: [],
  rows_seen: 20,
  planned_rows: 20,
  actual_rows: 0,
  observed_at: when,
  status_since: when,
});
const coverage = (week_start: string): SyncCoverageRow => ({
  week_start,
  days_total: 7,
  days_ok: 7,
  days_partial_only: 0,
  days_latest_not_ok: 0,
  last_full_ok_at: when,
  newest_ok_at: when,
  latest_attempt_at: when,
  latest_attempt_outcome: "ok",
  tracking_since: when,
});
const previous = "2026-12-14",
  start = "2026-12-21",
  end = "2026-12-27";
const previousNight = "2026-12-20";
function show(current: WeekStatusCode, prior: WeekStatusCode, usePreviousNight = true) {
  vi.mocked(loadWeekStatus).mockResolvedValue({
    capture: "available",
    rows: [week(previous, prior), week(start, current)],
  });
  vi.mocked(loadImportCoverage).mockResolvedValue({
    capture: "available",
    rows: [coverage(previous), coverage(start)],
  });
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  render(
    <QueryClientProvider client={client}>
      <RotaWeekEvidence
        start={start}
        end={end}
        previousNight={usePreviousNight ? previousNight : undefined}
      />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("personal rota publication evidence", () => {
  it("shows Setup inline for the visible week while checking Sunday for overnight duties", async () => {
    show("setup", "published");
    await screen.findByText("Source · Setup (provisional)");
    expect(screen.getByText("Confirm changes and empty dates in CLWRota.")).toBeTruthy();
    expect(screen.queryByText(/of 2 weeks/)).toBeNull();
    expect(loadWeekStatus).toHaveBeenCalledWith(previousNight, end);
  });
  it("labels previous Sunday separately when it needs checking", async () => {
    show("published", "setup");
    await screen.findByText("Source · Published");
    const status = screen.getByRole("status");
    expect(within(status).getByText(/Check the night of 20\/12\/2026/)).toBeTruthy();
    expect(within(status).queryByText("Confirm changes and empty dates in CLWRota.")).toBeNull();
  });
  it("keeps other calendar views limited to the dates requested", async () => {
    show("published", "setup", false);
    await screen.findByText("Source · Published");
    expect(loadImportCoverage).toHaveBeenCalledWith(start, end);
    expect(screen.queryByText(/Check the night/)).toBeNull();
  });
  it("shows clean day evidence and separate import/publication checks across a two-week range", async () => {
    vi.mocked(loadWeekStatus).mockResolvedValue({
      capture: "available",
      rows: [week(previous, "published"), week(start, "setup")],
    });
    vi.mocked(loadImportCoverage).mockResolvedValue({
      capture: "available",
      rows: [
        { ...coverage(previous), days_latest_not_ok: 2, latest_attempt_outcome: "ok" },
        coverage(start),
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    render(
      <QueryClientProvider client={client}>
        <RotaWeekEvidence start={previous} end={end} />
      </QueryClientProvider>,
    );
    const heading = await screen.findByText("Check 2 of 2 weeks in CLWRota");
    expect(screen.getByText(/weeks need an import check/).textContent).toBe(
      "1 of 2 weeks need an import check",
    );
    expect(screen.getByText(/weeks need a publication check/).textContent).toBe(
      "1 of 2 weeks need a publication check",
    );
    fireEvent.click(heading);
    expect(screen.getByText("Some dates need re-import")).toBeTruthy();
    expect(screen.getByText("2 days with an incomplete latest attempt")).toBeTruthy();
    expect(screen.getAllByText("7/7 days with a clean import on record")).toHaveLength(2);
    expect(screen.getAllByText(/Publication observed/)).toHaveLength(2);
  });
  it("shows Retry rather than a green summary when coverage cannot be loaded", async () => {
    vi.mocked(loadImportCoverage).mockRejectedValueOnce(new Error("synthetic incomplete summary"));
    vi.mocked(loadWeekStatus).mockResolvedValue({
      capture: "available",
      rows: [week(start, "published")],
    });
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    render(
      <QueryClientProvider client={client}>
        <RotaWeekEvidence start={start} end={end} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByText(/weeks imported and published/)).toBeNull();
  });
});
