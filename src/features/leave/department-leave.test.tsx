// @vitest-environment jsdom
import { afterEach, describe, it, expect } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { summariseDay, upcomingRequests, leaveMarker } from "@/features/leave/department-leave";
import { DayCalendarTab } from "@/features/leave/tabs/DayCalendarTab";
import { UpcomingLeaveTab } from "@/features/leave/tabs/UpcomingLeaveTab";
import type { LeaveRow } from "@/features/leave/tabs/shared";
import { londonDateISO } from "@/lib/utils";
import { addDaysIso } from "@/features/leave/leave-count";

const today = londonDateISO();
const profiles = new Map([
  ["a", { id: "a", full_name: "Casey Example", grade: "trainee" }],
  ["b", { id: "b", full_name: "Alex Test", grade: "consultant" }],
]);
function row(id: string, changes: Partial<LeaveRow> = {}): LeaveRow {
  return {
    id,
    staff_id: "a",
    start_date: today,
    end_date: today,
    half_day_start: null,
    half_day_end: null,
    status: "approved",
    type: "annual",
    reason: null,
    conflict_notes: null,
    decision_notes: null,
    created_at: today,
    decided_at: null,
    ...changes,
  };
}
const data = [
  row("1", { half_day_end: "am" }),
  row("2", { half_day_end: "am" }),
  row("3", { status: "pending", half_day_start: "pm" }),
  row("4", { staff_id: "b", status: "pending" }),
  row("5", { staff_id: "b", status: "cancelled" }),
];
afterEach(cleanup);
describe("Department leave", () => {
  it("counts people once per status and half, keeping the original requests", () => {
    const { items, groups, grades } = summariseDay(data, profiles, today);
    expect(grades.approved).toEqual({ consultant: 0, trainee: 1, sas: 0, other: 0 });
    expect(grades.pending.consultant).toBe(1);
    expect(items).toHaveLength(4);
    expect(groups.approved.day.size).toBe(1);
    expect(groups.approved.am.size).toBe(1);
    expect(groups.approved.pm.size).toBe(0);
    expect(groups.pending.am.size).toBe(1);
    expect(groups.pending.pm.size).toBe(2);
  });
  it("keeps the boundary sessions through British Summer Time and flags impossible halves", () => {
    const rows = [
      row("x", {
        start_date: "2027-03-27",
        end_date: "2027-03-29",
        half_day_start: "pm",
        half_day_end: "am",
      }),
    ];
    const mark = leaveMarker([
      ...rows,
      row("y", { start_date: "2027-03-28", end_date: "2027-03-28" }),
    ]);
    for (const [date, session] of [
      ["2027-03-27", "PM only"],
      ["2027-03-28", "Full day"],
      ["2027-03-29", "AM only"],
    ]) {
      expect(mark(date)).toBe(true);
      expect(summariseDay(rows, profiles, date).items[0].session).toBe(session);
    }
    expect(mark("2027-03-30")).toBe(false);
    const bad = summariseDay(
      [row("z", { half_day_start: "pm", half_day_end: "am" })],
      profiles,
      today,
    );
    expect(bad.ambiguous).toBe(1);
    expect(bad.groups.approved.day.size).toBe(0);
  });
  it("retains ongoing requests and includes only the first seven calendar dates", () => {
    const rows = [
      row("ongoing", { start_date: addDaysIso(today, -4) }),
      ...[6, 7].map((i) =>
        row(String(i), { start_date: addDaysIso(today, i), end_date: addDaysIso(today, i) }),
      ),
    ];
    expect(
      upcomingRequests(rows, profiles, today, 7, " eXaMple casey ", "approved").map(
        (i) => i.row.id,
      ),
    ).toEqual(["ongoing", "6"]);
  });
  it("shows a loading notice instead of zero people or an empty list", () => {
    render(<DayCalendarTab loading activeRows={[]} profileById={profiles} />);
    expect(screen.getByRole("status").textContent).toContain("Loading");
    expect(screen.queryByText(/no approved|pending/i)).toBeNull();
  });
  it("filters the list without changing the department totals, then resets in one tap", () => {
    render(<DayCalendarTab loading={false} activeRows={data} profileById={profiles} />);
    expect(screen.getByRole("status").textContent).toContain("2 people · 4 requests");
    fireEvent.click(screen.getByRole("button", { name: "PM" }));
    expect(screen.getByRole("status").textContent).toContain("2 people · 2 requests");
    fireEvent.change(screen.getByLabelText("Request status"), { target: { value: "approved" } });
    expect(screen.getByRole("status").textContent).toContain("No requests match");
    fireEvent.click(screen.getByText("Clear filters"));
    fireEvent.change(screen.getByLabelText("Filter by staff name"), { target: { value: "Casey" } });
    expect(screen.getByRole("status").textContent).toContain("1 person · 3 requests");
    fireEvent.click(screen.getByLabelText("Next day"));
    expect(screen.getByRole("status").textContent).toContain(
      "No approved or pending leave recorded",
    );
  });
  it("searches beyond the first 40 upcoming requests and keeps shared notes private", () => {
    const many = Array.from({ length: 40 }, (_, i) => row(String(i)));
    render(
      <UpcomingLeaveTab
        loading={false}
        allUpcoming={[
          ...many,
          row("extra", {
            staff_id: "b",
            reason: "hidden reason",
            decision_notes: "hidden decision",
          }),
        ]}
        profileById={profiles}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("40 of 41");
    fireEvent.change(screen.getByLabelText("Filter by staff name"), { target: { value: "alex" } });
    expect(screen.getByText("Alex Test")).toBeTruthy();
    expect(screen.queryByText(/hidden/)).toBeNull();
  });
});
