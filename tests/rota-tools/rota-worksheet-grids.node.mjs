import test from "node:test";
import assert from "node:assert/strict";
import write from "write-excel-file/universal";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readRotaWorkbook, exportRotaReport } from "../../src/features/rota-checker/xlsx.js";
import {
  detectRotaGrids,
  mapDetectedGrids,
} from "../../src/features/rota-checker/workbook-grids.js";
import { detectMapping, normalizeRota } from "../../src/features/rota-checker/import-model.js";
import { combineRotaSheets } from "../../src/features/rota-checker/combine.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import { presentFindings, inputGroups, isInput } from "../../src/features/rota-checker/findings.js";
import { suggestRotaChanges } from "../../src/features/rota-checker/solver.js";
const colour = (value, backgroundColor, extra = {}) => ({
  type: String,
  value,
  backgroundColor,
  ...extra,
});
const grey = "#CCCCCC",
  purple = "#F5D4FC";
async function sample() {
  const data = [
    [null, null, "Date", "Day", "Bank Hol?", "A (0.5)", "A (0.5)", "B (1.0)", null],
    [
      "Start Date",
      "2027-03-27",
      "2027-03-27",
      "Sat",
      "x",
      "Education",
      "NIght",
      "Long Day",
      "Cover (LD)",
    ],
    ["End Date", "2027-03-30", "2027-03-28", "Sun", "x", "Late", "NOC", "Long Day", null],
    [
      null,
      null,
      "2027-03-29",
      "Mon",
      "x",
      colour("Day", grey, { fontWeight: "bold" }),
      colour("Day", purple),
      "Day",
      colour("Day = 08:00-17:00", grey),
    ],
    [
      null,
      null,
      "2027-03-30",
      "Tue",
      "x",
      "Off",
      null,
      "LD (Shadow)",
      colour("Day = 08:00-18:00", purple),
    ],
    [null, null, "Rota", null, null, "Day"],
    [null, null, "Totals", null, null, 123],
  ];
  const bytes = await write(
    [
      {
        sheet: "Dates",
        data: [
          ["Start Date", "2027-03-27"],
          ["End Date", "2027-03-30"],
          ["Bank Holidays", "2027-03-29"],
        ],
      },
      { sheet: "CT", data },
      { sheet: "SPR", data },
      { sheet: "Sheet1", data: [[null]] },
    ],
    { worker: false },
  ).toArrayBuffer();
  const files = unzipSync(new Uint8Array(bytes));
  const file = "xl/worksheets/sheet2.xml";
  const xml = strFromU8(files[file])
    .replace(/<c r="D2"[^>]*>.*?<\/c>/, '<c r="D2"><f>TEXT(C2,"dddd")</f></c>')
    .replace(/<c r="E2"[^>]*>.*?<\/c>/, '<c r="E2" t="e"><f>NA()</f><v>#N/A</v></c>')
    .replace(/<c r="F2"[^>]*>.*?<\/c>/, '<c r="F2" t="str"><f>"Education"</f><v>Education</v></c>');
  files[file] = strToU8(xml);
  return files;
}
function load(book, options = {}) {
  const detected = detectRotaGrids(book);
  const parts = mapDetectedGrids(book, detected, { ...detected.summary, ...options });
  return { detected, imported: combineRotaSheets([...parts.values()].map((p) => p.imported)) };
}
test("Calendar workbooks keep dates, keyed hours and separate identities, ignoring helper errors and totals", async () => {
  const book = await readRotaWorkbook(zipSync(await sample()));
  const { detected, imported } = load(book);
  assert.equal(book.metadata.formulaCount, 3);
  assert.deepEqual(
    detected.summary.sheets.map((s) => [
      s.name,
      s.range,
      s.staff,
      s.colourDays,
      s.notes,
      s.undated,
    ]),
    [
      ["CT", "F2:H5", 3, 2, 1, 1],
      ["SPR", "F2:H5", 3, 2, 1, 1],
    ],
  );
  assert.deepEqual(detected.summary.holidays, ["2027-03-29"]);
  assert.equal(imported.people.length, 6);
  assert.equal(imported.shifts.length, 18);
  assert.equal(imported.firstDate, "2027-03-27");
  assert.equal(imported.lastDate, "2027-03-30");
  assert.ok(imported.people.every((p) => !p.rotaCohort));
  assert.ok(imported.issues.every((i) => i.needsReview && i.severity === "warning"));
  assert.equal(imported.unknownCells.length, 2);
  assert.equal(imported.notOnCall.length, 2);
  assert.equal(imported.off.length, 2);
  const at = (address) => imported.shifts.find((s) => s.refs[0].address === address);
  assert.notEqual(at("F4").personId, at("G4").personId);
  const hours = (address) => (at(address).endMs - at(address).startMs) / 3600000;
  assert.deepEqual(["F2", "F3", "F4", "G4", "H4", "H5"].map(hours), [8, 7.5, 9, 10, 10, 12.5]);
  assert.ok(at("H5").locked && at("H5").covers === false && at("F2").covers === false);
  assert.equal(at("G2").onCall, true);
  assert.equal(at("G3"), undefined);
  const report = analyzeRota(imported);
  assert.ok(suggestRotaChanges(imported, report, { completeWindow: true }).requiresCompleteInput);
  assert.equal(report.issues.filter((p) => p.rule === "not_on_call").length, 2);
  const findings = presentFindings(report);
  const rest = findings.find((p) => p.rule === "daily_rest");
  assert.equal(rest.actualHours, 10.5);
  assert.match(rest.explanation, /30 min/);
  assert.match(rest.when, /27 Mar 2027/);
  assert.match(rest.action, /08:30/);
  assert.deepEqual(
    rest.refs.map((r) => r.address),
    ["H2", "H3"],
  );
  assert.equal(inputGroups(findings, report.unknownCells).length, 8);
  const out = await readRotaWorkbook(
    await exportRotaReport({ grids: book.sheets.slice(1, 3), report }),
  );
  const issues = out.sheets.find((s) => s.name === "Issues").grid;
  assert.ok(
    issues.some(
      (row) => row.includes(rest.action) && row.includes(rest.when) && row.includes("CT!H2, CT!H3"),
    ),
  );
  assert.equal(out.metadata.formulaCount, 0);
  const confirmed = load(book, {
    confirmGroups: true,
    blankMeansRest: true,
    separateConfirmed: true,
    notesConfirmed: true,
  }).imported;
  assert.equal(confirmed.issues.length + confirmed.unknownCells.length, 0);
  assert.deepEqual([...new Set(confirmed.people.map((p) => p.rotaCohort))], ["sho", "registrar"]);
});
test("Failed and unsaved duty formulas stay unresolved even with blanks declared as rest", async () => {
  const files = await sample(),
    path = "xl/worksheets/sheet2.xml";
  files[path] = strToU8(
    strFromU8(files[path])
      .replace(/<c r="H2"[^>]*>.*?<\/c>/, '<c r="H2" t="e"><f>NA()</f><v>#N/A</v></c>')
      .replace(/<c r="H3"[^>]*>.*?<\/c>/, '<c r="H3"><f>AB1</f></c>'),
  );
  const book = await readRotaWorkbook(zipSync(files)),
    { imported } = load(book, { blankMeansRest: true });
  assert.deepEqual(
    imported.issues
      .filter((i) => i.severity === "error")
      .map((i) => i.refs[0].address)
      .sort(),
    ["H2", "H3"],
  );
  assert.ok(
    ![...imported.off, ...imported.shifts].some((s) =>
      s.refs.some((r) => r.sheet === "CT" && ["H2", "H3"].includes(r.address)),
    ),
  );
});
test("NOC does not block ordinary duties or count as rest, and protects a request against overnight duties", () => {
  const rows = [
    ["Doctor", "Date", "Code"],
    ["Example", "2027-04-04", "NOC"],
    ["Example", "2027-04-04", "Day"],
  ];
  const config = detectMapping(rows),
    defs = [
      { code: "NOC", kind: "not_on_call" },
      { code: "Day", kind: "resident", confirmed: true, start: "08:00", end: "18:00" },
    ];
  const data = normalizeRota(rows, config, defs);
  assert.equal(data.shifts.length, 1);
  assert.equal(data.notOnCall.length, 1);
  assert.equal(data.off.length + data.unavailable.length, 0);
  assert.equal(analyzeRota(data).issues.length, 0);
  data.shifts[0].onCall = true;
  const conflict = analyzeRota(data).issues.find((p) => p.rule === "not_on_call");
  assert.equal(conflict.severity, "warning");
  assert.deepEqual(
    conflict.refs.map((r) => r.address),
    ["C3", "C2"],
  );
});
test("The browser worker selects the duty sheet, checks both groups and can clear the workbook", async () => {
  const messages = [];
  globalThis.self = { postMessage: (m) => messages.push(m) };
  try {
    await import("../../src/workers/rota-checker.worker.js");
    const call = async (kind, payload = {}) => {
      await self.onmessage({ data: { id: 1, kind, payload } });
      const msg = messages.pop();
      assert.ok(msg.ok, msg.error);
      return msg.result;
    };
    const model = await call("load", { buffer: zipSync(await sample()).buffer });
    assert.equal(model.sheetName, "CT");
    const { imported } = await call("preview-grids", model.detected);
    assert.deepEqual(imported.sheets, ["CT", "SPR"]);
    const { report } = await call("analyze", { sheetName: "CT", options: {} });
    assert.equal(report.issues.filter((p) => !isInput(p) && p.rule === "daily_rest").length, 2);
    assert.ok((await call("export")).buffer.byteLength);
    await call("clear");
  } finally {
    delete globalThis.self;
  }
});
