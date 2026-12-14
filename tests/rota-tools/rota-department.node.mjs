import test from "node:test";
import assert from "node:assert/strict";
import {
  detectMapping,
  discoverCodes,
  normalizeRota,
} from "../../src/features/rota-checker/import-model.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import { reviewDepartment } from "../../src/features/rota-checker/department.js";
import { canSwapDoctors, suggestRotaChanges } from "../../src/features/rota-checker/solver.js";
import { templateValue } from "../../src/features/rota-generator/workbook.js";
import { shiftTimes, localMs } from "../../src/features/rota-checker/time.js";
const date = "2026-12-25",
  flags = {
    completeWindow: true,
    windowStart: date,
    windowEnd: date,
    checkCover: true,
    bankHolidays: date,
    holidaysConfirmed: true,
  };
const header = ["Doctor", "Rota group", "Date", "Start", "Finish", "Duty type", "Service cover"];
const grid = [
  header,
  ...["SHO", "Registrar"].flatMap((g) => [
    [g + "1", g, "2026-12-24", "20:00", "08:30", "resident", "yes"],
    [g + "2", g, date, "08:00", "20:30", "resident", "yes"],
    [g + "3", g, date, "20:00", "08:30", "resident", "yes"],
  ]),
];
const parse = (rows) => {
  const cfg = detectMapping(rows);
  return normalizeRota(rows, cfg, discoverCodes(rows, cfg), { sheet: "Example" });
};
const check = (rows, opts = flags) => {
  const imp = parse(rows);
  return reviewDepartment(imp, analyzeRota(imp, opts), opts);
};
test("holiday daytime cover is continuous, timed and grade specific even if the other group overlaps", () => {
  assert.equal(check(grid).department.status, "checked");
  const rows = structuredClone(grid);
  rows[5][3] = "08:31";
  const r = check(rows);
  assert.equal(r.department.gaps.length, 1);
  assert.equal(r.department.gaps[0].endMs - r.department.gaps[0].startMs, 60000);
  assert.equal(r.department.gaps[0].cohort, "registrar");
  assert.equal(r.issues[0].rule, "service_cover");
  assert.equal(check(rows, { ...flags, bankHolidays: "" }).department.gaps.length, 0);
});
test("unconfirmed holidays, unclassified coverage and incomplete sheets cannot pass", () => {
  assert.equal(
    check(grid, { ...flags, holidaysConfirmed: false }).department.status,
    "not_assessed",
  );
  assert.equal(check(grid, { ...flags, completeWindow: false }).department.status, "not_assessed");
  const bare = grid.map((row) => row.slice(0, -1));
  assert.equal(check(bare).department.status, "not_assessed");
  assert.equal(check(bare, { ...flags, allClinicalCover: true }).department.status, "checked");
});
test("study, NROC and non-cover duties do not fill a clinical gap", () => {
  for (const kind of ["study_leave", "nroc", "resident"]) {
    const rows = structuredClone(grid);
    rows[2][5] = kind;
    rows[2][6] = "no";
    assert.equal(check(rows).department.gaps[0].cohort, "sho");
  }
});
test("declared overrides cannot turn a registrar into an SHO, truncated checks cannot recommend any swap", () => {
  const imp = parse(grid),
    report = analyzeRota(imp, flags);
  assert.equal(
    canSwapDoctors(imp.people[0], imp.people[3], {
      profiles: { [imp.people[3].id]: { rotaCohort: "sho" } },
    }),
    false,
  );
  report.summary.truncated = true;
  assert.equal(suggestRotaChanges(imp, report, flags).requiresCompleteInput, true);
});
test("native Excel date/time cells, midnight and serial dates retain their intended meanings", () => {
  assert.equal(templateValue("nightStart", new Date("1899-12-31T20:00:00Z")), "20:00");
  assert.equal(templateValue("end", 8.5 / 24), "08:30");
  assert.equal(templateValue("end", 0), "00:00");
  assert.equal(templateValue("startDate", 46380), "2026-12-24");
  assert.equal(templateValue("from", new Date("2026-12-24T00:00Z")), "2026-12-24");
  const start = new Date(date + "T08:00:00Z"),
    end = new Date("2026-12-26T10:00:00Z");
  assert.equal(shiftTimes({ date, start, end }).endMs, localMs("2026-12-26", "10:00"));
  assert.throws(() => shiftTimes({ date: "2026-12-27", start, end }), /disagree/);
});
test("a half-entered time never falls back to the shift code", () => {
  const rows = [
    ["Doctor", "Date", "Start", "Finish", "Shift code"],
    ["A", date, "19:00", null, "N"],
  ];
  const cfg = detectMapping(rows),
    r = normalizeRota(rows, cfg, [
      { code: "N", kind: "resident", start: "20:00", end: "08:30", confirmed: true },
    ]);
  assert.equal(r.shifts.length, 0);
  assert.match(r.issues[0].message, /missing/);
});
test("recognises rota group, staff ID and working pattern on staff-by-date sheets", () => {
  const r = parse([
    ["Doctor ID", "Doctor", "Rota group", "FTE", date, "2026-12-26"],
    ["a", "A", "Registrar", 0.7, "AL", "OFF"],
  ]);
  assert.equal(r.people[0].id, "a");
  assert.equal(r.people[0].rotaCohort, "registrar");
  assert.equal(r.people[0].fte, 0.7);
});
