import { describe, expect, it } from "vitest";
import {
  matrixCell,
  validMatrixLeave,
  type MatrixDuty,
  type MatrixLeave,
  type MatrixPerson,
} from "./matrix";
const p: MatrixPerson = {
  id: "a",
  full_name: "Synthetic Doctor",
  grade: "consultant",
  ltft_days_off: [],
  start_date: null,
  rotation_end_date: null,
};
const day = "2027-01-04";
const duty: MatrixDuty = {
  id: "d",
  staff_id: "a",
  session_date: day,
  session: "pm",
  duty_type: "theatre",
};
const leave: MatrixLeave = {
  id: "l",
  staff_id: "a",
  start_date: day,
  end_date: day,
  half_day_start: "pm",
  half_day_end: "pm",
  status: "approved",
};
const current = () => false;
describe("read-only cover review", () => {
  it("never interprets a blank as available and marks stale evidence", () => {
    expect(matrixCell(p, day, "am", [], [], () => true)).toMatchObject({
      state: "unlisted",
      label: "No entry",
      unverified: true,
    });
  });
  it("respects half-day approved leave and lists conflicts without selecting staff", () => {
    expect(matrixCell(p, day, "am", [], [leave], current).state).toBe("unlisted");
    expect(matrixCell(p, day, "pm", [], [leave], current).state).toBe("leave");
    expect(matrixCell(p, day, "pm", [duty], [leave], current).state).toBe("conflict");
  });
  it("reviews pending leave, previous night, next morning overlap and LTFT patterns", () => {
    expect(matrixCell(p, day, "pm", [], [{ ...leave, status: "pending" }], current).state).toBe(
      "review",
    );
    expect(
      matrixCell(
        p,
        day,
        "am",
        [{ ...duty, session: "night", session_date: "2027-01-03" }],
        [],
        current,
      ).label,
    ).toBe("Night ending");
    expect(
      matrixCell(
        p,
        day,
        "night",
        [{ ...duty, session: "night" }],
        [
          {
            ...leave,
            start_date: "2027-01-05",
            end_date: "2027-01-05",
            half_day_start: "am",
            half_day_end: "am",
          },
        ],
        current,
      ).state,
    ).toBe("conflict");
    expect(matrixCell({ ...p, ltft_days_off: [0] }, day, "am", [], [], current).state).toBe(
      "pattern",
    );
  });
  it("marks previous and next source weeks for boundary duties", () => {
    expect(matrixCell(p, day, "am", [], [], (date) => date === "2027-01-03").unverified).toBe(true);
    expect(matrixCell(p, day, "night", [], [], (date) => date === "2027-01-05").unverified).toBe(
      true,
    );
  });
  it("fails closed on contradictory or invalid leave markers", () => {
    expect(validMatrixLeave({ ...leave, half_day_start: "pm", half_day_end: "am" })).toBe(false);
    expect(validMatrixLeave({ ...leave, start_date: "bad" })).toBe(false);
    expect(validMatrixLeave(leave)).toBe(true);
  });
});
