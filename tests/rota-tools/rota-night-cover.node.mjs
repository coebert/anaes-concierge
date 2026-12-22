import test from "node:test";
import assert from "node:assert/strict";
import write from "write-excel-file/universal";
import { readRotaWorkbook, exportRotaReport } from "../../src/features/rota-checker/xlsx.js";
import {
  detectRotaGrids,
  mapDetectedGrids,
} from "../../src/features/rota-checker/workbook-grids.js";
import { combineRotaSheets } from "../../src/features/rota-checker/combine.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import { reviewDepartment } from "../../src/features/rota-checker/department.js";
import { localMs, addDays } from "../../src/features/rota-checker/time.js";

const red = { value: "Night", type: String, textColor: "#FF0000" };
async function grids(days) {
  const sheets = ["CT", "SPR"].map((sheet, i) => ({
    sheet,
    data: [
      [null, null, "Date", "Day", "Bank Hol?", i ? "S" : "C", i ? "R" : "B", null],
      ...days.map(([date, ct, spr]) => [null, null, date, "day", null, ...(i ? spr : ct)]),
      [null, null, "Totals", null, null, 0, 0],
    ],
  }));
  const book = await readRotaWorkbook(await write(sheets, { worker: false }).toArrayBuffer());
  const d = detectRotaGrids(book);
  const parts = mapDetectedGrids(book, d, d.summary);
  const data = combineRotaSheets([...parts.values()].map((p) => p.imported));
  return { book, data };
}
const check = (data, options = {}) => reviewDepartment(data, analyzeRota(data, options), options);

test("red senior duty fills only the SHO slot and the corresponding note adds neither work nor a second person", async () => {
  const { book, data } = await grids([
    ["2027-03-27", ["Off", null, "Sam (Night)"], [red, "Night"]],
    ["2027-03-28", ["Off", null, "Sam (Night)"], [red, "Off"]],
    ["2027-03-29", ["Off", null, "Reminder (Night)"], ["Off", "Night"]],
    ["2027-03-30", ["Night", null], ["Off", "Night", "Reminder (Night)"]],
  ]);
  const report = check(data, { checkCover: false });
  assert.equal(data.shifts.length, 6);
  assert.equal(data.shifts.filter((s) => s.shoCover && s.locked).length, 2);
  assert.equal(data.nightNotes.length, 4);
  assert.equal(report.nightCover.cross, 2);
  assert.deepEqual(
    report.nightCover.rows.map((r) => r.missing),
    [[], ["SpR"], ["SHO"], []],
  );
  assert.deepEqual(report.nightCover.rows[0].refs.map((r) => r.sheet + "!" + r.address).sort(), [
    "CT!H2",
    "SPR!F2",
    "SPR!G2",
  ]);
  assert.equal(report.issues.filter((i) => i.rule === "night_cover").length, 2);
  const exported = await readRotaWorkbook(await exportRotaReport({ report, grids: book.sheets }));
  const nights = exported.sheets.find((s) => s.name === "Night cover").grid;
  assert.equal(nights.length, 5);
  assert.match(nights[1][2], /covering SHO/);
  assert.equal(nights[2][1], "Check SpR");
  assert.equal(exported.metadata.formulaCount, 0);
});

test("a missing calendar date, an empty final night and late arrival cannot disappear behind a narrowed hours check", async () => {
  const { data } = await grids([
    ["2027-10-30", ["Night", "Off"], ["Night", "Off"]],
    ["2027-11-01", ["Night", "Off"], ["Night", "Off"]],
    ["2027-11-02", ["Off", "Off"], ["Off", "Off"]],
  ]);
  data.shifts.find((s) => s.sheetCohort === "sho" && s.date === "2027-11-01").startMs += 60000;
  const r = check(data, { windowStart: "2027-11-01", windowEnd: "2027-11-01" });
  assert.deepEqual(
    r.nightCover.rows.map((r) => r.missing),
    [[], ["SHO", "SpR"], ["SHO"], ["SHO", "SpR"]],
  );
  assert.match(r.nightCover.rows[2].detail, /20:00–20:01/);
});
test("leave, non-cover, shadow, NROC, conflicting roles, requests and unknown group cannot produce a full night", async () => {
  const { data } = await grids([
    ["2027-04-04", ["Night", "Off"], ["Night", "Off"]],
    ["2027-04-05", ["Off", "Off"], ["Off", "Off"]],
  ]);
  assert.deepEqual(check(data).nightCover.rows[0].missing, []);
  for (const change of [
    { kind: "nroc" },
    { covers: false },
    { studyAttendance: true },
    { code: "Night (Shadow)" },
    { sheetCohort: null },
    { endMs: localMs("2027-04-05", "08:29") },
  ]) {
    const copy = structuredClone(data);
    Object.assign(copy.shifts[0], change);
    assert.deepEqual(check(copy).nightCover.rows[0].missing, ["SHO"]);
  }
  for (const key of ["unavailable", "notOnCall"]) {
    const copy = structuredClone(data);
    copy[key].push({ personId: data.shifts[0].personId, date: "2027-04-05", refs: [] });
    assert.deepEqual(check(copy).nightCover.rows[0].missing, ["SHO"]);
  }
  data.shifts[1].personId = data.shifts[0].personId;
  assert.deepEqual(check(data).nightCover.rows[0].missing, ["SHO", "SpR"]);
});
test("night-by-night coverage spans 26 weeks, including the clock change and the morning beyond the final date", async () => {
  const days = Array.from({ length: 182 }, (_, i) => [
    addDays("2027-02-03", i),
    i % 7 === 0 ? ["Off", null, "Sam (Night)"] : ["Night", null],
    i % 7 === 0 || i === 1 ? [red, "Night"] : ["Off", "Night"],
  ]);
  const { data } = await grids(days);
  const { nightCover } = check(data);
  assert.equal(nightCover.rows.length, 182);
  assert.equal(nightCover.cross, 27);
  assert.equal(nightCover.missing, 0);
  assert.equal(nightCover.rows.at(-1).date, "2027-08-03");
});

test("a narrow personal hours range keeps every night restriction on the full calendar", async () => {
  const { data } = await grids([
    ["2027-02-03", ["Off", "Off", "Sam (Night)"], [red, "Night"]],
    ["2027-03-01", ["Night", "Off"], ["Off", "Night"]],
    ["2027-04-12", ["Night", "Off"], ["Off", "Night"]],
  ]);
  const short = { windowStart: "2027-03-01", windowEnd: "2027-03-01" };
  const early = data.shifts.find((s) => s.shoCover);
  const late = data.shifts.find((s) => s.sheetCohort === "registrar" && s.date === "2027-04-12");
  const select = (source, options) =>
    check(source, options).nightCover.rows.filter((r) =>
      [data.firstDate, "2027-03-01", data.lastDate].includes(r.date),
    );
  const clean = [[], [], []];
  assert.deepEqual(
    select(data, short).map((row) => row.missing),
    clean,
  );
  for (const date of ["2027-02-03", "2027-02-04"]) {
    const request = { personId: early.personId, date, refs: [{ sheet: "Request", address: "A1" }] };
    const busy = { ...data, notOnCall: [request] };
    const rows = select(busy, short);
    assert.deepEqual(
      rows.map((r) => r.missing),
      [["SHO"], [], []],
    );
    assert.deepEqual(
      rows.map((r) => r.missing),
      select(busy, {}).map((r) => r.missing),
    );
    assert.match(rows[0].detail, /not.on.call request/i);
    assert.ok(rows[0].refs.some((r) => r.sheet === "Request"));
  }
  const overlap = {
    ...late,
    id: "clash",
    startMs: late.startMs - 60000,
    endMs: late.endMs - 60000,
  };
  const double = { ...data, shifts: [...data.shifts, overlap] };
  assert.deepEqual(
    select(double, short).map((row) => row.missing),
    [[], [], ["SpR"]],
  );
  assert.deepEqual(
    select(double, short).map((r) => r.missing),
    select(double, {}).map((r) => r.missing),
  );
  assert.deepEqual(
    select(data, short).map((row) => row.missing),
    clean,
  );
});
