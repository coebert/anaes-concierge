// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ChangeTimeline } from "../ChangeTimeline";
import type { LastMinuteChangeRow } from "../last-minute-changes.functions";
afterEach(cleanup);
function row(id: string, date: string, action: string = "update"): LastMinuteChangeRow {
  return {
    id,
    sessionDate: date,
    action,
    changedAt: date + "T07:00:00Z",
    sessionStartTs: date + "T08:00:00Z",
    session: "am",
    hoursBeforeSession: 1,
    staffId: null,
    staffName: "Synthetic",
    prevStaffName: null,
    group: "unknown",
    changedByName: null,
    fromList: null,
    toList: null,
  };
}

describe("change timeline UI", () => {
  it("shows exact counts and passes the bucket boundaries to the drill-down", () => {
    const select = vi.fn();
    render(
      <ChangeTimeline
        rows={[row("a", "2027-01-02", "insert"), row("b", "2027-01-02", "delete")]}
        start="2027-01-01"
        end="2027-01-07"
        onSelect={select}
      />,
    );
    const panel = screen.getByRole("region", { name: "Change timeline" });
    const button = within(panel).getByRole("button", { name: /02\/01\/2027.*2 events/i });
    expect(button.textContent).toContain("Added: 1");
    expect(button.textContent).toContain("Removed: 1");
    fireEvent.click(button);
    expect(select).toHaveBeenCalledWith(
      expect.objectContaining({ start: "2027-01-02", end: "2027-01-02", total: 2 }),
    );
  });

  it("paginates long daily event lists without hiding their total", () => {
    const rows = Array.from({ length: 15 }, (_, i) =>
      row(String(i), "2027-01-" + String(i + 1).padStart(2, "0")),
    );
    render(<ChangeTimeline rows={rows} start="2027-01-01" end="2027-01-15" onSelect={() => {}} />);
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /15\/01\/2027/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: /15\/01\/2027/ })).toBeTruthy();
  });

  it("distinguishes an empty result from invalid timeline data", () => {
    const p = render(
      <ChangeTimeline rows={[]} start="2027-01-01" end="2027-01-07" onSelect={() => {}} />,
    );
    expect(screen.getByText(/no audit events returned/i)).toBeTruthy();
    p.rerender(
      <ChangeTimeline
        rows={[row("a", "2027-02-01")]}
        start="2027-01-01"
        end="2027-01-07"
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/no audit events returned/i)).toBeNull();
  });
});
