import test from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../../src/features/rota-checker/time.js";
import { detectMapping, normalizeRota } from "../../src/features/rota-checker/import-model.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
const header = ["Doctor", "Date", "Start", "End", "Rota group", "Fixed days off"];
const parse = (rows) => normalizeRota(rows, detectMapping(rows), [], { sheet: "Window" });
test("a more severe 168-hour breach in adjacent context cannot mask a second breach in the selected week", () => {
  const rows = [header];
  for (const [date, end] of [
    ["2027-01-01", "21:00"],
    ["2027-01-15", "20:30"],
  ]) {
    for (let i = 0; i < 6; i++)
      rows.push(["Example", addDays(date, i), "08:00", end, "SHO", "none"]);
  }
  const report = analyzeRota(parse(rows), {
    windowStart: "2027-01-15",
    windowEnd: "2027-01-21",
    completeWindow: true,
  });
  assert.equal(report.issues.find((i) => i.rule === "rolling_hours")?.actualHours, 75);
});
test("overnight work carrying into a checked day still needs an LTFT and duty-length check", () => {
  const rows = [header, ["Example", "2027-01-14", "18:00", "08:30", "SHO", "5"]];
  const report = analyzeRota(parse(rows), { windowStart: "2027-01-15", windowEnd: "2027-01-15" });
  assert.ok(report.issues.some((p) => p.rule === "fixed_days"));
  assert.ok(report.issues.some((p) => p.rule === "shift_length"));
  assert.ok(report.coverage.some((p) => p.rule === "boundaries" && p.status === "not_assessed"));
});
