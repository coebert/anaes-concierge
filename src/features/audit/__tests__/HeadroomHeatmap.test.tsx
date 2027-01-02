// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    ...props
  }: React.ComponentProps<"a"> & { to: string; params: { date: string } }) => (
    <a {...props} href={"/robustness/day/" + params.date}>
      {children}
    </a>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { HeadroomHeatmap } from "../HeadroomHeatmap";
import type { DayCapacity, HalfDayCapacity } from "../robustness";
afterEach(cleanup);
const half: HalfDayCapacity = {
  required: 5,
  soloCapable: 2,
  consultantsAvailable: 1,
  seniorTraineesAvailable: 1,
  juniorTraineesAvailable: 0,
  sasAvailable: 0,
  consultantsOnSpa: 1,
  onLeave: 0,
  onOtherDuty: 0,
  headroom: -1,
  headroomWithSpa: 0,
  risk: "spa_required",
  unfilled: 3,
};
const days: DayCapacity[] = [{ date: "2027-01-04", dow: 1, am: half, pm: half }];
describe("staffing resilience heatmap UI", () => {
  it("uses clear labels and date links, withholding only the uncertain prior-night AM", () => {
    render(
      <HeadroomHeatmap
        days={days}
        start="2027-01-04"
        end="2027-01-04"
        sourceCurrent={(date) => date === "2027-01-04"}
        error={null}
        refreshing={false}
        onRefresh={() => {}}
      />,
    );
    const panel = screen.getByRole("region", { name: /staffing resilience heatmap/i });
    const link = within(panel).getByRole("link", {
      name: /04\/01\/2027.*AM: Verify source.*PM:.*estimated headroom -1/i,
    });
    expect(link.getAttribute("href")).toBe("/robustness/day/2027-01-04");
    expect(screen.getByText(/1\/2 halves assessed with current source/i)).toBeTruthy();
  });
  it("shows failed source evidence with retry, and no clinical colours or numbers for uncertain halves", () => {
    const retry = vi.fn();
    render(
      <HeadroomHeatmap
        days={days}
        start="2027-01-04"
        end="2027-01-04"
        sourceCurrent={() => false}
        error={null}
        sourceError={new Error("Evidence unavailable")}
        refreshing={false}
        onRefresh={retry}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("Evidence unavailable");
    expect(screen.getByText(/0\/2 halves assessed with current source/i)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /AM: Verify source.*PM: Verify source/i }).textContent,
    ).not.toContain("-1");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it("pages the 12-week heatmap in four-week groups", () => {
    render(
      <HeadroomHeatmap
        days={[]}
        start="2027-01-04"
        end="2027-03-28"
        sourceCurrent={() => false}
        error={null}
        refreshing={false}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByText("Weeks 1–4 of 12")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Later weeks" }));
    expect(screen.getByText("Weeks 5–8 of 12")).toBeTruthy();
  });
});
