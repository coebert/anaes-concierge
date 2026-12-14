import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRota, peakRollingHours } from "../../src/features/rota-checker/engine.js";
import { shiftTimes, addDays, localMs, weekendKeys } from "../../src/features/rota-checker/time.js";
const shift = (date, start = "08:00", end = "16:00", extra = {}) => ({
  id: date + "|" + start + "|" + (extra.personId ?? "a"),
  personId: "a",
  personName: "Doctor A",
  kind: "resident",
  refs: [{ sheet: "Rota", address: "A1" }],
  ...shiftTimes({ date, start, end }),
  ...extra,
});
function input(shifts, extra = {}) {
  const dates = shifts.map((p) => p.date).sort();
  return {
    shifts,
    people: [{ id: "a", name: "Doctor A", grade: null }],
    issues: [],
    unknownCells: [],
    unavailable: [],
    off: [],
    firstDate: dates[0],
    lastDate: dates.at(-1),
    ...extra,
  };
}
const has = (result, rule) => result.issues.some((p) => p.rule === rule && p.severity === "error");
test("night straight into a day flags zero daily rest and absent 46-hour recovery", () => {
  const r = analyzeRota(
    input([shift("2026-12-14", "20:00", "08:00"), shift("2026-12-15", "08:00", "17:00")]),
  );
  assert.ok(has(r, "daily_rest"));
  assert.ok(has(r, "night_rest"));
  assert.equal(r.issues.find((p) => p.rule === "night_rest").requiredHours, 46);
});
test("an overlapping day and night are flagged, including the required recovery", () => {
  const r = analyzeRota(
    input([shift("2026-12-14", "20:00", "08:00"), shift("2026-12-15", "07:00", "17:00")]),
  );
  assert.ok(has(r, "overlap"));
  assert.ok(has(r, "night_rest"));
});
test("13 hours is permitted; a resident duty above13 is flagged", () => {
  assert.ok(!has(analyzeRota(input([shift("2026-12-14", "08:00", "21:00")])), "shift_length"));
  assert.ok(has(analyzeRota(input([shift("2026-12-14", "08:00", "21:01")])), "shift_length"));
});
test("rolling72h uses elapsed168h and partial shifts rather than Monday-to-Sunday totals", () => {
  const rows = Array.from({ length: 6 }, (_, i) =>
    shift(addDays("2026-12-11", i), "08:00", "21:00"),
  );
  const peak = peakRollingHours(rows);
  assert.equal(peak.hours, 78);
  assert.ok(has(analyzeRota(input(rows)), "rolling_hours"));
  const duplicate = [...rows, rows[0]];
  assert.equal(peakRollingHours(duplicate).hours, 78);
});
test("four nights still need46h after the run; a single night needs the same recovery", () => {
  const nights = Array.from({ length: 4 }, (_, i) =>
    shift(addDays("2026-12-14", i), "20:00", "08:00"),
  );
  const ok = analyzeRota(input([...nights, shift("2026-12-20", "06:00", "14:00")]));
  assert.ok(!has(ok, "night_run"));
  assert.ok(!has(ok, "night_rest"));
  assert.ok(!has(ok, "long_rest"));
  const bad = analyzeRota(input([...nights, shift("2026-12-20", "05:59", "13:59")]));
  assert.ok(has(bad, "night_rest"));
  assert.ok(
    has(analyzeRota(input([nights[0], shift("2026-12-16", "08:00", "16:00")])), "night_rest"),
  );
});
test("five nights cannot be authorized by a five-long-shift agreement", () => {
  const nights = Array.from({ length: 5 }, (_, i) =>
    shift(addDays("2026-12-14", i), "20:00", "08:00"),
  );
  const agreement = {
    declared: true,
    reference: "Local agreement",
    reviewedOn: "2026-12-01",
    validUntil: "2027-11-30",
  };
  assert.ok(has(analyzeRota(input(nights), { fiveLongAgreement: agreement }), "night_run"));
});
test("exactly10h is not a long shift; documented agreement is needed to extend4to5", () => {
  const rows = Array.from({ length: 5 }, (_, i) =>
    shift(addDays("2026-12-14", i), "08:00", "18:00"),
  );
  assert.ok(!has(analyzeRota(input(rows)), "long_run"));
  const longer = rows.map((s) => ({ ...s, endMs: s.endMs + 60000 }));
  assert.ok(has(analyzeRota(input(longer)), "long_run"));
  assert.ok(
    !has(
      analyzeRota(input(longer), {
        fiveLongAgreement: {
          declared: true,
          reference: "Agreement",
          reviewedOn: "2026-12-01",
          validUntil: "2027-11-30",
        },
      }),
      "long_run",
    ),
  );
  assert.ok(
    has(
      analyzeRota(input(longer), {
        fiveLongAgreement: {
          declared: true,
          reference: "Expired",
          reviewedOn: "2025-01-01",
          validUntil: "2025-12-31",
        },
      }),
      "long_run",
    ),
  );
});
test("cross-midnight work counts on both days, and seven consecutive days require48h recovery", () => {
  const rows = Array.from({ length: 7 }, (_, i) => shift(addDays("2026-12-14", i)));
  assert.ok(!has(analyzeRota(input(rows)), "working_days"));
  const next = shift("2026-12-21");
  const r = analyzeRota(input([...rows, next]));
  assert.ok(has(r, "working_days"));
  assert.ok(has(r, "run_rest"));
  const nights = Array.from({ length: 7 }, (_, i) =>
    shift(addDays("2026-12-14", i), "20:00", "08:00"),
  );
  assert.ok(has(analyzeRota(input(nights)), "working_days"));
});
test("missing recovery after the last night remains unassessed, never a clean pass", () => {
  const r = analyzeRota(input([shift("2026-12-14", "20:00", "08:00")]));
  assert.ok(r.coverage.some((p) => p.rule === "night_rest" && p.status === "not_assessed"));
  assert.notEqual(r.overall, "no_issues_in_checked_rules");
});
test("London spring and autumn night durations reflect clock changes", () => {
  assert.equal(
    (shift("2026-03-28", "20:00", "08:00").endMs - shift("2026-03-28", "20:00", "08:00").startMs) /
      3600000,
    11,
  );
  assert.equal(
    (shift("2026-10-24", "20:00", "08:00").endMs - shift("2026-10-24", "20:00", "08:00").startMs) /
      3600000,
    13,
  );
  assert.throws(() => localMs("2026-03-29", "01:30"));
  assert.throws(() => localMs("2026-10-25", "01:30"));
});
test("Friday nights count towards whole-cycle weekend safety, and a partial cycle stays unassessed", () => {
  const rows = [shift("2026-12-04", "20:00", "08:00"), shift("2026-12-11", "20:00", "08:00")],
    data = input(rows, { firstDate: "2026-11-30", lastDate: "2026-12-13" });
  assert.ok(has(analyzeRota(data, { fullCycle: true, completeWindow: true }), "weekend"));
  assert.ok(
    analyzeRota(data).coverage.some((p) => p.rule === "weekend" && p.status === "not_assessed"),
  );
});
test("a generic8week average deducts6leave days as1.2weeks, not6/7weeks", () => {
  const rows = [];
  for (let i = 0; i < 56 && rows.length < 34; i++) {
    const date = addDays("2026-11-02", i),
      day = new Date(date).getUTCDay();
    if (day !== 0 && day !== 6) rows.push(shift(date));
  }
  const data = input(rows, { firstDate: "2026-11-02", lastDate: "2026-12-27" }),
    r = analyzeRota(data, {
      completeWindow: true,
      fullCycle: true,
      referenceConfirmed: true,
      averagingMode: "generic",
      leaveAdjustmentDays: 6,
    });
  assert.equal(r.stats[0].totalHours, 272);
  assert.equal(r.stats[0].adjustedAverage, 40);
});
test("paid break entitlement has strict5/9h thresholds and a third break on a12h qualifying night", () => {
  assert.ok(
    !has(
      analyzeRota(input([shift("2026-12-14", "08:00", "17:00", { breakMinutes: 30 })])),
      "breaks",
    ),
  );
  assert.ok(
    has(
      analyzeRota(input([shift("2026-12-14", "08:00", "17:01", { breakMinutes: 30 })])),
      "breaks",
    ),
  );
  const r = analyzeRota(input([shift("2026-12-14", "20:00", "08:00", { breakMinutes: 60 })]));
  assert.ok(has(r, "breaks"));
  assert.equal(r.issues.find((p) => p.rule === "breaks").requiredMinutes, 90);
});
test("NROC availability is not counted as24h work and missing rest data stays unknown", () => {
  const r = analyzeRota(
    input([
      shift("2026-12-14", "09:00", "09:00", {
        kind: "nroc",
        expectedWorkHours: 3,
        unpredictableHours: 0.5,
      }),
    ]),
  );
  assert.equal(r.stats[0].totalHours, 3);
  assert.ok(r.coverage.some((p) => p.rule === "nroc_rest" && p.status === "not_assessed"));
});
test("disrupted NROC rest triggers the stricter5h next-day limit", () => {
  const r = analyzeRota(
    input([
      shift("2026-12-14", "09:00", "09:00", {
        kind: "nroc",
        expectedWorkHours: 10,
        unpredictableHours: 1,
        totalRestHours: 6,
        continuousNightRestHours: 4,
      }),
      shift("2026-12-15", "09:00", "15:00"),
    ]),
  );
  assert.ok(has(r, "nroc_following"));
  assert.equal(r.issues.find((p) => p.rule === "nroc_following").limitHours, 5);
});
test("explicit continuous-duty IDs merge adjacent parts without hiding disjoint or overlapping parts", () => {
  const rows = [
      shift("2026-12-14", "08:00", "13:00", { group: "A" }),
      shift("2026-12-14", "13:00", "18:00", { group: "A" }),
    ],
    r = analyzeRota(input(rows));
  assert.equal(r.shifts.length, 1);
  assert.ok(!has(r, "daily_rest"));
  const bad = analyzeRota(input([rows[0], { ...rows[1], startMs: rows[1].startMs + 3600000 }]));
  assert.ok(bad.issues.some((p) => p.rule === "import"));
});
test("five-long-day agreements do not relax the four late/evening duty limit", () => {
  const rows = Array.from({ length: 5 }, (_, i) =>
    shift(addDays("2026-12-14", i), "13:00", "00:00"),
  );
  const r = analyzeRota(input(rows), {
    fiveLongAgreement: {
      declared: true,
      reference: "Agreement",
      reviewedOn: "2026-12-01",
      validUntil: "2027-11-30",
    },
  });
  assert.ok(has(r, "late_long_run"));
  assert.ok(has(r, "late_long_rest"));
});
test("even an approved extended NROC pattern cannot exceed seven consecutive periods", () => {
  const rows = Array.from({ length: 8 }, (_, i) =>
    shift(addDays("2026-12-14", i), "09:00", "09:00", {
      kind: "nroc",
      expectedWorkHours: 2,
      totalRestHours: 10,
      continuousNightRestHours: 6,
    }),
  );
  assert.ok(
    has(
      analyzeRota(input(rows), {
        nrocAgreement: {
          declared: true,
          reference: "Local agreement",
          reviewedOn: "2026-12-01",
          validUntil: "2027-11-30",
        },
      }),
      "nroc_run",
    ),
  );
});
test("the last Sunday minute counts as weekend work", () => {
  assert.equal(
    weekendKeys(localMs("2026-12-20", "23:59"), localMs("2026-12-21", "00:01")).length,
    1,
  );
});
test("a repeating cycle catches an unsafe night-to-day join across its final/first dates", () => {
  const data = input(
      [shift("2026-12-14", "08:00", "16:00"), shift("2026-12-20", "20:00", "08:00")],
      { firstDate: "2026-12-14", lastDate: "2026-12-20" },
    ),
    r = analyzeRota(data, { completeWindow: true, fullCycle: true, repeats: true });
  assert.ok(has(r, "night_rest"));
  assert.ok(r.coverage.some((p) => p.rule === "boundaries" && p.status === "checked"));
});
