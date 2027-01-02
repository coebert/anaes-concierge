// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import OnCallPatterns from "./OnCallPatterns";
import { workloadEquity, type Person, type WorkloadDuty } from "./model";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    className,
    search,
    "aria-label": label,
  }: {
    children: ReactNode;
    className?: string;
    search?: { date: string };
    "aria-label"?: string;
  }) => (
    <a href={"/calendar?date=" + search?.date} className={className} aria-label={label}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);

const person: Person = {
  id: "synthetic",
  full_name: "Synthetic Clinician",
  active: true,
  grade: "consultant",
  training_level: null,
  start_date: "2026-01-01",
  rotation_end_date: null,
  left_at: null,
};
const duty: WorkloadDuty = {
  id: "d1",
  staff_id: person.id,
  session_date: "2026-12-05",
  session: "night",
  duty_type: "icu_consultant_oncall",
  role_on_list: null,
  is_non_sag: false,
  extra_type: null,
  theatre_session_id: null,
  theatre_sessions: null,
  attending_consultant_ids: null,
};
const verify = (d: string) => d === "2026-12-09";
const fixture = (duties: WorkloadDuty[]) =>
  workloadEquity({
    window: { start: "2026-12-01", end: "2026-12-12" },
    people: [person],
    plans: [],
    allowances: [],
    leave: [],
    duties,
    verify,
  }).rows;
describe("On-call pattern interface", () => {
  it("renders role counts, unavailable adjustment, and expands linked weekly cells with source warnings", () => {
    render(<OnCallPatterns rows={fixture([duty])} invalidRows={0} verify={verify} />);
    expect(screen.getByText("ICU").parentElement?.textContent).toContain("1");
    expect(screen.getByText("Adjusted planned rate").parentElement?.textContent).toContain("—");
    expect(screen.getByText(/Observed counts only/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View weeks" }));
    const unknown = screen.getByRole("link", { name: /source needs verification/ });
    expect(unknown.getAttribute("href")).toBe("/calendar?date=2026-12-07");
    expect(unknown.textContent).toContain("Verify");
    fireEvent.click(screen.getByRole("button", { name: "Hide weeks" }));
    expect(screen.queryByRole("link", { name: /source needs verification/ })).toBeNull();
  });
  it("shows a dash rather than workload zero when there are no recorded slots", () => {
    render(<OnCallPatterns rows={fixture([])} invalidRows={0} verify={verify} />);
    expect(screen.getByText("Planned calls").parentElement?.textContent).toContain("—");
    expect(screen.getByText("Max in 7 days¹").parentElement?.textContent).toContain("—");
  });
});
