// @vitest-environment jsdom
import { render, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import NightCover from "./NightCover";
afterEach(cleanup);
const cell = { sheet: "CT", address: "C2", row: 1, column: 2 };
const other = { sheet: "SPR", address: "H2", row: 1, column: 7 };
const rows = Array.from({ length: 16 }, (_, n) => ({
  date: "2026-12-" + String(n + 1).padStart(2, "0"),
  missing: n === 0 ? ["SHO", "SpR"] : n === 1 ? ["SHO"] : [],
  cross: n === 2,
  refs: [other, cell],
  detail: "Check duties",
  sho: n < 2 ? "None identified" : n === 2 ? "Dr Smith (covering SHO)" : "Dr Day",
  registrar: "Dr Jones",
}));
const cover = { rows, missing: 2, cross: 1, detail: "14 of 16 nights show both roles." };
it("counts a double gap once, keeps role filters distinct and jumps to the affected cell", () => {
  const jump = vi.fn(),
    issue = { date: rows[0].date, rule: "night_cover", highlightRefs: [cell] };
  const view = render(<NightCover cover={cover} findings={[issue]} jump={jump} />);
  expect(view.getByText("Needs review (2)")).toBeTruthy();
  expect(view.getByText("SHO gaps (2)")).toBeTruthy();
  fireEvent.click(view.getByText("SpR gaps (1)"));
  expect(view.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.click(view.getByText("View in rota"));
  expect(jump).toHaveBeenCalledWith(cell, issue);
  fireEvent.click(view.getByText("Red SHO duties (1)"));
  expect(view.getByText(/Dr Smith/)).toBeTruthy();
});
it("jumps across pages and finds the final night without changing the whole-rota count", () => {
  const v = render(<NightCover cover={cover} findings={[]} jump={vi.fn()} />);
  fireEvent.click(v.getByText("All nights (16)"));
  fireEvent.click(v.getByLabelText("Next nights"));
  expect(v.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.change(v.getByLabelText("Doctor shown on duty"), { target: { value: "SMITH" } });
  expect(v.getAllByRole("listitem")).toHaveLength(1);
  fireEvent.change(v.getByLabelText("Find a night"), { target: { value: "2026-12-16" } });
  expect(v.getByText("16 Dec 2026")).toBeTruthy();
  expect(v.getByText("Needs review (2)")).toBeTruthy();
  fireEvent.change(v.getByLabelText("Find a night"), { target: { value: "2026-12-18" } });
  expect(v.getByText(/outside the rota/)).toBeTruthy();
});
it("does not show a complete roster when night dates could not be assessed", () => {
  const v = render(
    <NightCover cover={{ rows: [], detail: "Verify dates" }} findings={[]} jump={vi.fn()} />,
  );
  expect(v.getByRole("alert").textContent).toBe("Verify dates");
  expect(v.queryByText("Both roles shown")).toBeNull();
});
