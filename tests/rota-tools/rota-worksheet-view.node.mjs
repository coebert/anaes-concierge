import test from "node:test";
import assert from "node:assert/strict";
import write from "write-excel-file/universal";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import { readRotaWorkbook, exportRotaReport } from "../../src/features/rota-checker/xlsx.js";
import {
  detectRotaGrids,
  mapDetectedGrids,
} from "../../src/features/rota-checker/workbook-grids.js";
import { combineRotaSheets } from "../../src/features/rota-checker/combine.js";
import { presentFindings } from "../../src/features/rota-checker/findings.js";
import { reviewDepartment } from "../../src/features/rota-checker/department.js";
import {
  cellMark,
  indexWorkbook,
  refAt,
  sheetInfo,
  sheetTarget,
  sheetWindow,
  targets,
} from "../../src/features/rota-checker/worksheet.js";
import { addDays } from "../../src/features/rota-checker/time.js";

async function workbook() {
  const colour = (value, backgroundColor) => ({ value, backgroundColor, type: String });
  const sheets = ["CT", "SPR"].map((sheet) => ({
    sheet,
    data: [
      [null, null, "Date", "Day", "Bank Hol?", "A", "B", "C", null],
      ...Array.from({ length: 9 }, (_, i) => [
        null,
        null,
        addDays("2027-01-01", i),
        "Weekday",
        null,
        sheet === "CT" ? (i === 8 ? "Off" : i < 2 ? "LD" : "Day") : i === 0 ? "Night" : "Off",
        sheet === "CT" && i === 0 ? colour("Day", "#CCCDEF") : null,
        i === 0 ? "Off" : null,
        i === 0 ? colour("Day = 08:00-17:00", "#CCCDEF") : null,
      ]),
      [null, null, "Totals"],
    ],
  }));
  const book = await readRotaWorkbook(await write(sheets, { worker: false }).toArrayBuffer());
  const detected = detectRotaGrids(book);
  const imports = mapDetectedGrids(book, detected, detected.summary);
  const data = combineRotaSheets([...imports.values()].map((p) => p.imported));
  const report = reviewDepartment(data, analyzeRota(data), {});
  const sources = book.sheets.map((s) => ({
    ...s,
    view: {
      ...imports.get(s.name).config,
      palette: book.metadata.palette,
      fills: book.metadata.fillByCell[s.name],
    },
  }));
  const findings = presentFindings(report);
  return { report, sources, findings, index: indexWorkbook(sources, report, findings) };
}

test("overlapping findings and identical addresses on other sheets remain distinct", async () => {
  const { index } = await workbook();
  const c = index.cells.get("CT!F2");
  assert.equal(cellMark(c), "error");
  assert.deepEqual(c.items.map((i) => i.rule).sort(), [
    "rolling_hours",
    "run_rest",
    "working_days",
  ]);
  assert.equal(index.cells.get("SPR!F2").items.length, 0);
  assert.equal(index.cells.get("CT!G2").duties[0].hours, 9);
  assert.equal(cellMark(index.cells.get("CT!G3")), "blank");
  const a = sheetTarget(index, index.sheets[1], "2027-01-01");
  assert.equal(a.address, "C2");
  assert.equal(a.sheet, "SPR");
});
test("missing SHO cover highlights date anchors without marking an available SpR as at fault", async () => {
  const { report, sources, findings } = await workbook();
  const gap = findings.find((f) => f.rule === "night_cover" && f.date === "2027-01-01");
  assert.equal(gap.group, "SHO");
  assert.ok(gap.refs.some((r) => r.address === "F2" && r.sheet === "SPR"));
  assert.deepEqual(
    targets(gap)
      .map((r) => r.sheet + "!" + r.address)
      .sort(),
    ["CT!C2", "SPR!C2"],
  );
  const out = await readRotaWorkbook(await exportRotaReport({ report, grids: sources }));
  const colour = (sheet, address) => out.metadata.palette[out.metadata.fillByCell[sheet][address]];
  assert.equal(colour("Rota 2", "C2"), "#FECACA");
  assert.notEqual(colour("Rota 2", "F2"), "#FECACA");
  assert.equal(colour("Rota 1", "G2"), "#CCCDEF");
  assert.equal(out.metadata.formulaCount, 0);
});
test("hours summary keeps doctors without recorded duties separate from a measured zero", async () => {
  const { report, sources } = await workbook();
  assert.equal(report.stats.length, report.people.length);
  const empty = report.stats.find((p) => p.shifts === 0);
  assert.ok(empty);
  assert.equal(empty.peak168, null);
  const out = await readRotaWorkbook(await exportRotaReport({ report, grids: sources }));
  const row = out.sheets
    .find((s) => s.name === "Hours summary")
    .grid.find((r) => r[0] === empty.name);
  assert.deepEqual(row.slice(1, 4), [0, "Not assessed", "Not assessed"]);
});
test("a large worksheet navigates to the final reference without rendering all rows or losing the pinned column", () => {
  const sheet = sheetInfo({
    name: "Wide",
    view: { layout: "staff-rows", headerRow: 1, personColumn: 0 },
    grid: Array.from({ length: 500 }, () => Array(180).fill(null)),
  });
  const marks = { rows: new Set([81, 499]) },
    focus = refAt(sheet.name, 499, 179);
  const page = sheetWindow(sheet, marks, focus, {});
  assert.equal(page.visible.at(-1), 499);
  assert.equal(page.cols.at(-1), 179);
  assert.equal(page.cols[0], 0);
  assert.ok(page.visible.length * page.cols.length < 7000);
  assert.deepEqual(sheetWindow(sheet, marks, focus, { only: true }).visible, [81, 499]);
});
test("notes outside the condensed duty area remain reachable", async () => {
  const { index } = await workbook();
  const sheet = index.sheets[0],
    flags = index.bySheet.get(sheet.name);
  assert.deepEqual(sheetWindow(sheet, flags, refAt(sheet.name, 1, 5), {}).cols, [2, 5, 6, 7]);
  assert.ok(sheetWindow(sheet, flags, refAt(sheet.name, 1, 8), {}).cols.includes(8));
});
