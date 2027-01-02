import { describe, expect, it } from "vitest";
import { buildHeadroomHeatmap } from "../headroom-heatmap";
import type { DayCapacity, HalfDayCapacity } from "../robustness";
const half = (headroom = 2, risk: HalfDayCapacity["risk"] = "ok"): HalfDayCapacity => ({
  required: 5,
  soloCapable: 3,
  consultantsAvailable: 2,
  seniorTraineesAvailable: 1,
  juniorTraineesAvailable: 0,
  sasAvailable: 0,
  consultantsOnSpa: 1,
  onLeave: 0,
  onOtherDuty: 0,
  headroom,
  headroomWithSpa: headroom + 1,
  risk,
  unfilled: 1,
});
const day = (date: string, am = half(), pm = half()): DayCapacity => ({
  date,
  dow: new Date(date + "T00:00:00Z").getUTCDay(),
  am,
  pm,
});
describe("source-aware staffing headroom heatmap", () => {
  it("uses Monday–Friday rows across calendar boundaries and preserves partial weeks", () => {
    const days = [day("2026-12-31"), day("2027-01-01"), day("2027-01-04")];
    const rows = buildHeadroomHeatmap(days, "2026-12-31", "2027-01-04", () => true)!;
    expect(rows.map((r) => r.start)).toEqual(["2026-12-28", "2027-01-04"]);
    expect(rows[0].weekdays.map((d) => d?.date ?? null)).toEqual([
      null,
      null,
      null,
      "2026-12-31",
      "2027-01-01",
    ]);
    expect(rows[1].weekdays.map((d) => d?.date ?? null)).toEqual([
      "2027-01-04",
      null,
      null,
      null,
      null,
    ]);
  });

  it("uses shared computed headroom without including SPA and preserves actual risk", () => {
    const rows = buildHeadroomHeatmap(
      [day("2027-01-04", half(-1, "spa_required"), half(-2, "shortfall"))],
      "2027-01-04",
      "2027-01-04",
      () => true,
    )!;
    expect(rows[0].weekdays[0]?.am).toEqual({
      state: "estimated",
      headroom: -1,
      risk: "spa_required",
    });
    expect(rows[0].weekdays[0]?.pm).toEqual({
      state: "estimated",
      headroom: -2,
      risk: "shortfall",
    });
  });

  it("withholds AM when prior-night evidence is uncertain and both halves when the date is uncertain", () => {
    const days = [day("2027-01-04"), day("2027-01-05")];
    const rows = buildHeadroomHeatmap(
      days,
      "2027-01-04",
      "2027-01-05",
      (date) => date === "2027-01-04",
    )!;
    expect(rows[0].weekdays[0]?.am).toEqual({ state: "verify" });
    expect(rows[0].weekdays[0]?.pm.state).toBe("estimated");
    expect(rows[0].weekdays[1]?.am).toEqual({ state: "verify" });
    expect(rows[0].weekdays[1]?.pm).toEqual({ state: "verify" });
  });

  it("does not invent estimates for missing weekdays or weekends", () => {
    const rows = buildHeadroomHeatmap([], "2027-01-01", "2027-01-04", () => true)!;
    expect(rows[0].weekdays[4]?.am).toEqual({ state: "not-assessed" });
    expect(rows[1].weekdays[0]?.pm).toEqual({ state: "not-assessed" });
    expect(buildHeadroomHeatmap([], "2027-01-02", "2027-01-03", () => true)).toEqual([]);
  });

  it("rejects duplicate and out-of-range data and withholds invalid numeric estimates", () => {
    expect(
      buildHeadroomHeatmap(
        [day("2027-01-04"), day("2027-01-04")],
        "2027-01-04",
        "2027-01-05",
        () => true,
      ),
    ).toBeNull();
    expect(
      buildHeadroomHeatmap([day("2027-01-06")], "2027-01-04", "2027-01-05", () => true),
    ).toBeNull();
    expect(
      buildHeadroomHeatmap(
        [day("2027-01-04", half(NaN))],
        "2027-01-04",
        "2027-01-04",
        () => true,
      )![0].weekdays[0]?.am,
    ).toEqual({ state: "not-assessed" });
  });

  it("bounds the visual to the existing twelve-week horizon and rejects an invalid range", () => {
    expect(buildHeadroomHeatmap([], "2027-01-04", "2027-03-28", () => false)).toHaveLength(12);
    expect(buildHeadroomHeatmap([], "2027-01-04", "2028-01-04", () => false)).toBeNull();
    expect(buildHeadroomHeatmap([], "2027-01-05", "2027-01-04", () => false)).toBeNull();
  });
});
