import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRota, peakRollingHours } from "../../src/features/rota-checker/engine.js";
import { addDays, localMs, shiftTimes } from "../../src/features/rota-checker/time.js";
import { missingChecks, presentFindings } from "../../src/features/rota-checker/findings.js";
import { readRotaWorkbook, exportRotaReport } from "../../src/features/rota-checker/xlsx.js";

const staff = { id: "x", name: "Example" };
const duty = (date, start, end, row = 1) => ({
  ...shiftTimes({ date, start, end }),
  kind: "resident",
  id: date,
  personId: staff.id,
  personName: staff.name,
  code: "Day",
  refs: [{ sheet: "Example", address: "B" + row }],
});
const block = (date, n = 3) =>
  Array.from({ length: 7 }, (_, i) =>
    duty(addDays(date, i), "08:00", i < n ? "20:30" : "18:00", i + 1),
  );
const rota = (shifts) => ({
  people: [staff],
  shifts,
  firstDate: shifts[0].date,
  lastDate: shifts.at(-1).date,
});
const excesses = (r) => r.issues.filter((i) => i.rule === "rolling_hours");
test("three isolated excessive weeks for the same doctor all have evidence and a single peak statistic", () => {
  const rows = [...block("2027-01-02", 2), ...block("2027-02-19", 3), ...block("2027-04-15", 1)];
  const r = analyzeRota(rota(rows));
  const flags = excesses(r);
  assert.deepEqual(
    flags.map((i) => i.actualHours),
    [75, 77.5, 72.5],
  );
  assert.equal(r.stats[0].peak168, 77.5);
  assert.equal(flags.flatMap((i) => i.shiftIds).length, 21);
  assert.equal(new Set(flags.flatMap((i) => i.shiftIds)).size, 21);
  const shown = presentFindings(r).filter((x) => x.rule === "rolling_hours");
  assert.match(shown[0].action, /3 h/);
  assert.match(shown[1].action, /5 h 30 min/);
  assert.match(shown[2].action, /30 min/);
});
test("one continuous excess gives one finding, with the strongest window and no duplicate dates", () => {
  const s = Array.from({ length: 11 }, (_, i) =>
    duty(addDays("2027-05-01", i), "08:00", i < 3 ? "19:00" : "20:00"),
  );
  const r = analyzeRota(rota(s));
  assert.deepEqual(
    excesses(r).map((e) => e.actualHours),
    [84],
  );
  assert.equal(r.stats[0].peak168, 84);
});
test("72 hours is allowed and an extra minute is visible, even when most of the week is after the selected date", () => {
  const s = block("2027-05-01", 0);
  s[0] = duty(s[0].date, "08:00", "20:00");
  const options = { windowStart: s[0].date, windowEnd: s[0].date };
  assert.equal(excesses(analyzeRota(rota(s), options)).length, 0);
  s[0] = duty(s[0].date, "08:00", "20:01");
  const report = analyzeRota(rota(s), options);
  assert.equal(excesses(report).length, 1);
  assert.match(presentFindings(report).find((i) => i.rule === "rolling_hours").action, /1 min/);
  assert.equal(report.stats[0].shifts, 1);
});
test("independent half-hour occupancy across both clock changes agrees with rolling highlights", () => {
  for (const date of ["2027-03-19", "2027-10-22"]) {
    const shifts = Array.from({ length: 16 }, (_, i) =>
      duty(addDays(date, i), "20:00", "08:30"),
    ).filter((_, i) => i !== 7 && i !== 8);
    const half = 1800000;
    const a = localMs(addDays(date, -7), "00:00");
    const slots = new Array(31 * 48).fill(0);
    for (const s of shifts) slots.fill(1, (s.startMs - a) / half, (s.endMs - a) / half);
    let peak = 0,
      above = 0,
      previous = 0;
    for (let start = 0; start <= slots.length - 336; start++) {
      const h = slots.slice(start, start + 336).reduce((x, y) => x + y, 0) / 2;
      if (h > 72 && previous <= 72) above++;
      previous = h;
      peak = Math.max(peak, h);
    }
    const r = analyzeRota(rota(shifts));
    assert.equal(r.stats[0].peak168, peak);
    assert.equal(peakRollingHours(shifts).hours, peak);
    assert.equal(excesses(r).length, above);
  }
});
test("export keeps numeric hours, red SHO duties, peak hours and a grouped explanation of unknowns", async () => {
  const s = block("2027-02-01");
  s[0].shoCover = true;
  const r = analyzeRota(rota(s));
  const missing = missingChecks(r.coverage);
  assert.ok(missing.length > 0);
  assert.equal(missingChecks([...r.coverage, ...r.coverage]).length, missing.length);
  const out = await readRotaWorkbook(
    await exportRotaReport({ report: r, grid: s.map((x) => [x.date, "LD"]), sheetName: "Example" }),
  );
  const hours = out.sheets.find((s) => s.name === "Hours summary").grid;
  assert.deepEqual(hours[1].slice(0, 3), ["Example", 7, 77.5]);
  assert.equal(hours[1][5], 77.5);
  assert.equal(out.metadata.redByCell["Rota 1"].B1, true);
  assert.equal(out.metadata.formulaCount, 0);
  assert.ok(
    out.sheets
      .find((s) => s.name === "About")
      .grid.some((r) => r[0] === "Checks needing information"),
  );
});

test("recovery still to confirm shows exact local times even when a column stops early", async () => {
  const night = (name, date) => ({
    ...duty(date, "20:00", "08:30"),
    personId: name,
    personName: name,
    id: name + date,
    code: "Night",
  });
  const report = analyzeRota({
    people: ["A", "B", "C"].map((name) => ({ name, id: name })),
    shifts: [night("A", "2027-05-02"), night("B", "2027-08-03"), night("C", "2027-05-02")],
    firstDate: "2027-05-01",
    lastDate: "2027-08-03",
  });
  const groups = missingChecks(report.coverage).filter((g) => g.rule === "night_rest");
  assert.equal(groups.length, 1);
  const group = groups[0];
  assert.equal(group.windows.length, 2);
  assert.deepEqual(group.windows[0].names, ["A", "C"]);
  assert.doesNotMatch(group.detail, /file ends/i);
  assert.match(group.windows[0].period, /03 May 2027, 08:30 BST to .*05 May 2027, 06:30 BST/);
  assert.match(group.windows[1].period, /04 Aug 2027, 08:30 BST to .*06 Aug 2027, 06:30 BST/);
  const exported = await readRotaWorkbook(
    await exportRotaReport({ report, grid: [["Example"]], sheetName: "Example" }),
  );
  const checks = exported.sheets.find((s) => s.name === "Rule coverage").grid;
  for (const { names, period } of group.windows)
    for (const name of names) assert.ok(checks.some((r) => r[0] === name && r[3].includes(period)));
});
