// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import OpportunityPanel from "./OpportunityPanel";
import ExposurePanel from "./ExposurePanel";
import CohortPanel from "./CohortPanel";
import type { Exposure, Opportunity } from "./model";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
afterEach(cleanup);
const row: Exposure = {
  person: {
    id: "a",
    full_name: "Example A",
    grade: "trainee",
    training_level: "ST4",
    ltft_days_off: [],
    start_date: "2026-08-01",
    rotation_end_date: "2027-02-01",
  },
  start: "2026-12-01",
  end: "2027-01-03",
  datesKnown: true,
  sourceDays: 2,
  unresolved: 0,
  excludedOutside: 0,
  slots: [
    {
      id: "past",
      date: "2026-12-28",
      slot: "am",
      specialtyId: "ent",
      role: "supervised",
      namedSenior: true,
      verify: true,
    },
  ],
};
const options = [
  { id: "ent", name: "ENT" },
  { id: "ortho", name: "Orthopaedics" },
];
const records: Opportunity[] = (["discuss", "check", "rostered", "conflict"] as const).map(
  (state, i) => ({
    state,
    session: {
      id: "list" + i,
      session_date: "2027-01-04",
      session: "am",
      specialty_id: "ent",
      theatre_id: "t",
    },
    theatre: "Theatre " + (i + 1),
    specialty: "ENT",
    seniors: ["Example Senior"],
    otherTrainees: [],
    reasons: [state === "discuss" ? "Confirm capacity" : "Synthetic check"],
  }),
);
describe("training dashboard panels", () => {
  it("filters upcoming records by status without changing the underlying records", () => {
    render(<OpportunityPanel rows={records} specialty="ENT" />);
    expect(screen.getAllByRole("article")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "For discussion · 1" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByText("Confirm capacity")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Recorded conflict · 1" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByText("ENT · Theatre 4")).toBeTruthy();
  });
  it("expands source slots, exposes specialties with no records, and navigates to the selected list specialty", () => {
    const selectSpecialty = vi.fn();
    render(
      <ExposurePanel
        row={row}
        specialties={options}
        targets={[]}
        selectSpecialty={selectSpecialty}
      />,
    );
    expect(screen.getByText(/2 source dates to check/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View slots" }));
    expect(screen.getByText("Verify source")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Include all specialties" }));
    expect(screen.getByText("No linked slots · evidence incomplete")).toBeTruthy();
    const ortho = screen.getByRole("heading", { name: "Orthopaedics" }).parentElement!
      .parentElement!;
    fireEvent.click(within(ortho).getByRole("button", { name: "Find lists" }));
    expect(selectSpecialty).toHaveBeenCalledWith("ortho");
  });
  it("filters cohort by grade and selects the requested trainee", () => {
    const b: Exposure = {
      ...row,
      person: { ...row.person, id: "b", full_name: "Example B", training_level: "CT2" },
      slots: [],
    };
    const select = vi.fn();
    render(
      <CohortPanel
        rows={[row, b]}
        specialtyId="ent"
        specialtyName="ENT"
        selected="a"
        select={select}
      />,
    );
    fireEvent.change(screen.getByLabelText("Training level"), { target: { value: "CT2" } });
    expect(screen.queryByText("Example A")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Review trainee" }));
    expect(select).toHaveBeenCalledWith("b");
  });
});
