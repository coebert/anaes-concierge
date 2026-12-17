import assert from "node:assert/strict";
import test from "node:test";
import writeXlsxFile from "write-excel-file/universal";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { generateRota } from "../../src/features/rota-generator/generate.js";
import { normalizePlan } from "../../src/features/rota-generator/model.js";
import {
  demonstrationPlan,
  exportGeneratedRota,
  exportGeneratorInputs,
  importGeneratorWorkbook,
} from "../../src/features/rota-generator/workbook.js";
import { readRotaWorkbook, inspectXlsxArchive } from "../../src/features/rota-checker/xlsx.js";
import { addDays, localDate, localMs } from "../../src/features/rota-checker/time.js";
import { checkCandidate } from "../../src/features/rota-checker/solver.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";

const example = () => ({ ...demonstrationPlan("2027-01-04"), fillNormalDays: false });
const grid = (book, name) => book.sheets.find((s) => s.name === name).grid;
const save = (book) =>
  writeXlsxFile(
    book.sheets.map((s) => ({ sheet: s.name, data: s.grid })),
    { worker: false },
  ).toArrayBuffer();
const makeDraft = async (input) => {
  const result = generateRota(input);
  const bytes = await exportGeneratedRota(input, result);
  return { result, bytes, book: await readRotaWorkbook(bytes) };
};
let workerId = 0;
async function worker(filename) {
  let reply;
  globalThis.self = {
    postMessage: (r) => {
      reply = r;
    },
  };
  await import("../../src/workers/" + filename + ".worker.js?test=" + ++workerId);
  return async (kind, payload = {}) => {
    await self.onmessage({ data: { kind, id: 1, payload } });
    assert.equal(reply.ok, true, reply.error);
    return reply.result;
  };
}
const run = async (input, buffer) => {
  const send = await worker("rota-checker");
  const model = await send("load", { buffer });
  const { imported } = await send("preview", model);
  const options = {
    windowStart: input.startDate,
    windowEnd: input.endDate,
    completeWindow: true,
    checkCover: true,
    holidaysConfirmed: true,
    bankHolidays: input.holidays.map((h) => h.date).join(", "),
  };
  return { ...(await send("analyze", { sheetName: model.sheetName, options })), imported, options };
};
test("a 26-week draft completes the normal-day search and preserves all duties and gaps through Excel", async () => {
  const input = example();
  input.endDate = addDays(input.startDate, 181);
  input.fillNormalDays = true;
  const result = generateRota(input);
  assert.equal(result.searchLimited, false);
  assert.equal(result.shifts.filter((s) => s.covers).length, 730);
  assert.ok(result.shifts.some((s) => s.code === "D" && s.date >= addDays(input.endDate, -6)));
  const { imported, report } = await run(input, await exportGeneratedRota(input, result));
  assert.deepEqual(imported.issues, []);
  assert.equal(imported.shifts.length, result.shifts.length);
  assert.deepEqual(report.department.gaps, result.gaps);
  assert.equal(report.summary.errors, 0);
});
test("interrupted searches list every outstanding cover template and mark the Excel summary incomplete", async (t) => {
  const input = example();
  let tick = 0;
  const time = t.mock.method(performance, "now", () => tick++);
  const r = generateRota(input, { budgetMs: 12 });
  time.mock.restore();
  assert.equal(r.searchLimited, true);
  const assigned = r.shifts.filter((s) => s.covers);
  assert.ok(assigned.length > 0 && r.unfilled.length > 1);
  assert.equal(new Set([...assigned, ...r.unfilled].map((s) => s.id)).size, 114);
  assert.ok(r.unfilled.every((s) => Object.keys(s.reasons).length));
  const book = await readRotaWorkbook(await exportGeneratedRota(input, r));
  assert.match(grid(book, "Read me").find((row) => row[0] === "Report incomplete")[1], /^Yes/);
  assert.equal(grid(book, "Unallocated templates").length, r.unfilled.length + 1);
});
test("a night touching newly entered leave cannot provide cover or be proposed to someone on leave", async () => {
  const input = example();
  const { book, result } = await makeDraft(input);
  const night = result.shifts.find(
    (s) => s.personId === "sho-1" && s.code === "N" && s.date >= input.startDate,
  );
  const date = localDate(night.endMs);
  const requests = grid(book, "Requests");
  requests[1][2] = date;
  requests[1][3] = date;
  const { imported, report, options, proposals } = await run(input, await save(book));
  assert.deepEqual(imported.issues, []);
  const row = imported.shifts.find((s) => s.personId === "sho-1" && s.startMs === night.startMs);
  assert.ok(
    report.issues.some(
      (i) =>
        i.rule === "leave_conflict" &&
        i.shiftIds.includes(row.id) &&
        /annual leave/.test(i.message),
    ),
  );
  assert.ok(report.department.gaps.some((g) => g.cohort === "sho" && g.date === date));
  assert.ok(!report.department.gaps.some((g) => g.cohort === "registrar"));
  const change = { shiftId: row.id, fromPersonId: "sho-1", toPersonId: "sho-3" };
  // With no timing conflict this recipient can take the duty, until their
  // own pending not-on-call request overlaps the second calendar day.
  const pair = {
    ...imported,
    people: imported.people.filter((p) => ["sho-1", "sho-3"].includes(p.id)),
    shifts: [
      row,
      ...["sho-1", "sho-3"].map((id) =>
        imported.shifts.find((s) => s.personId === id && s.date >= addDays(date, 5)),
      ),
    ],
  };
  const before = analyzeRota(pair, options);
  assert.ok(checkCandidate(pair, before, [change], options));
  pair.people
    .find((p) => p.id === "sho-3")
    .draftRestrictions.absences.push({
      id: "pending",
      type: "not_on_call",
      from: date,
      to: date,
      active: true,
      status: "pending",
      personId: "sho-3",
    });
  assert.equal(checkCandidate(pair, before, [change], options), null);
  for (const p of proposals.suggestions.filter((p) => p.timingChecked))
    for (const c of p.changes)
      assert.equal(c.fromPersonId.split("-")[0], c.toPersonId.split("-")[0]);
});
test("pending not-on-call excludes overnight work but allows a normal weekday, cancelled requests do neither", async () => {
  const input = example();
  input.fillNormalDays = true;
  const { book, result } = await makeDraft(input);
  const work = result.shifts.find((s) => s.code === "D" && s.personId === "registrar-1");
  const night = result.shifts.find(
    (s) => s.code === "N" && s.personId === "registrar-1" && s.date >= input.startDate,
  );
  const requests = grid(book, "Requests");
  requests[3][2] = work.date;
  requests[3][3] = work.date;
  requests.push(["registrar-1", "not_on_call", night.date, night.date, "pending", null, null]);
  const { report, imported } = await run(input, await save(book));
  const conflicts = report.issues
    .filter((i) => i.rule === "leave_conflict")
    .flatMap((i) => i.shiftIds);
  const rowId = (s) =>
    imported.shifts.find((row) => row.startMs === s.startMs && row.personId === s.personId).id;
  assert.ok(conflicts.includes(rowId(night)));
  assert.ok(!conflicts.includes(rowId(work)));
  requests.at(-1)[4] = "cancelled";
  assert.equal((await run(input, await save(book))).report.summary.errors, 0);
});
test("missing requests, removed study attendance and edited LTFT fields block a clean departmental check", async () => {
  const input = example();
  const { book } = await makeDraft(input);
  for (const modify of [
    (b) => {
      b.sheets = b.sheets.filter((s) => s.name !== "Requests");
    },
    (b) => {
      const rows = grid(b, "Generated rota");
      rows.splice(
        rows.findIndex((r) => r[7] === "study_leave"),
        1,
      );
    },
    (b) => {
      for (const row of grid(b, "Generated rota")) if (row[8] === "sho-1") row[12] = 0.8;
    },
  ]) {
    const b = structuredClone(book);
    modify(b);
    const { report, proposals } = await run(input, await save(b));
    assert.ok(report.issues.some((i) => i.id === "draft-inputs"));
    assert.equal(report.department.status, "not_assessed");
    assert.equal(proposals.requiresCompleteInput, true);
  }
});
test("an autumn transition at the start of the period leaves the extended nights for manual cover", async () => {
  const input = { ...demonstrationPlan("2027-10-30"), fillNormalDays: false };
  const { result, bytes } = await makeDraft(input);
  assert.deepEqual(result.unfilled.map((s) => s.cohort).sort(), ["registrar", "sho"]);
  assert.ok(
    result.unfilled.every(
      (s) => s.date === input.startDate && s.code === "N" && s.reasons.shift_length,
    ),
  );
  assert.deepEqual((await run(input, bytes)).report.department.gaps, result.gaps);
  assert.throws(() => localMs("2027-10-31", "01:30"), /ambiguous/);
  assert.throws(() => localMs("2027-03-28", "01:30"), /does not exist/);
});
test("incorrect or missing settings cannot quietly substitute default shift times", async () => {
  const book = await readRotaWorkbook(await exportGeneratorInputs(example()));
  const rows = grid(book, "Settings"),
    index = rows.findIndex((r) => r[0] === "dayStart");
  rows[index] = ["dayStat", "09:30"];
  await assert.rejects(importGeneratorWorkbook(await save(book)), /Unknown setting.*row/);
  rows.splice(index, 1);
  assert.deepEqual((await importGeneratorWorkbook(await save(book))).missingSettings, ["dayStart"]);
  assert.throws(
    () => normalizePlan({ ...example(), holidays: [{ name: "Example holiday", date: "" }] }),
    /date for bank holiday/,
  );
});
test("declining an incomplete replacement keeps the existing builder export available", async () => {
  const send = await worker("rota-generator");
  const input = example();
  await send("generate", { input });
  const book = await readRotaWorkbook(await exportGeneratorInputs(input));
  book.sheets = book.sheets.filter((s) => s.name !== "Requests");
  const r = await send("load", { buffer: await save(book) });
  assert.deepEqual(r.input.missingSheets, ["Requests"]);
  const old = await readRotaWorkbook((await send("export")).buffer);
  assert.equal(grid(old, "Requests").length, input.absences.length + 1);
});
test("unused binary file type in a plain Excel file is accepted, binary parts and macro declarations are refused", async () => {
  const files = unzipSync(new Uint8Array(await exportGeneratorInputs(example())));
  const name = "[Content_Types].xml";
  const xml = strFromU8(files[name]);
  files[name] = strToU8(
    xml.replace(
      "</Types>",
      '<Default Extension="bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/></Types>',
    ),
  );
  assert.doesNotThrow(() => inspectXlsxArchive(zipSync(files)));
  assert.throws(
    () => inspectXlsxArchive(zipSync({ ...files, "xl/other.bin": new Uint8Array([1]) })),
    /Macro-enabled/,
  );
  files[name] = strToU8(
    xml.replace(
      "</Types>",
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>',
    ),
  );
  assert.throws(() => inspectXlsxArchive(zipSync(files)), /Macro-enabled/);
});
test("a fixed duty on leave remains visible but does not fulfil an eligible cover slot", () => {
  const input = example();
  const date = input.absences[0].from;
  input.fixed = [
    {
      personId: "sho-1",
      code: "LD",
      date,
      start: "08:00",
      end: "20:30",
      covers: "yes",
      onCall: "yes",
      breakMinutes: 60,
    },
  ];
  const result = generateRota(input);
  assert.equal(result.status, "fixed_constraints_invalid");
  assert.equal(result.shifts.filter((s) => s.covers).length, 1);
  assert.ok(result.unfilled.some((s) => s.cohort === "sho" && s.date === date && s.code === "LD"));
  assert.ok(
    result.gaps.some(
      (g) => g.cohort === "sho" && g.date === date && g.startMs === localMs(date, "17:00"),
    ),
  );
});

test("the duty cap returns a labelled partial draft that cannot re-import as a complete rota", async () => {
  const input = { ...example(), fillNormalDays: true };
  const r = generateRota(input, { maxDuties: 120 });
  assert.equal(r.shifts.length, 120);
  assert.equal(r.capacityLimited, true);
  assert.equal(r.searchLimited, false);
  assert.equal(r.status, "review_required");
  assert.equal(r.fullCoverage, true);
  const { report, proposals } = await run(input, await exportGeneratedRota(input, r));
  assert.equal(report.department.status, "not_assessed");
  assert.ok(report.issues.some((i) => i.rule === "import" && /incomplete/.test(i.message)));
  assert.equal(proposals.requiresCompleteInput, true);
});

test("only a bounded values-only generator duty table can exceed the ordinary cell limit", async () => {
  const { bytes } = await makeDraft(example());
  const files = unzipSync(new Uint8Array(bytes));
  const name = "xl/worksheets/sheet1.xml";
  const xml = strFromU8(files[name]);
  const withRow = (column, value) =>
    zipSync({
      ...files,
      [name]: strToU8(
        xml.replace(
          "</sheetData>",
          '<row r="7200"><c r="' + column + '7200">' + value + "</c></row></sheetData>",
        ),
      ),
    });
  assert.equal(inspectXlsxArchive(withRow("O", "<v>1</v>")).draftCellAllowance, 7200 * 15);
  assert.throws(() => inspectXlsxArchive(withRow("O", "<f>1+1</f><v>2</v>")), /100,000/);
  assert.throws(() => inspectXlsxArchive(withRow("P", "<v>1</v>")), /100,000/);
  files["xl/workbook.xml"] = strToU8(
    strFromU8(files["xl/workbook.xml"]).replace("Generated rota", "Other data"),
  );
  assert.throws(() => inspectXlsxArchive(withRow("O", "<v>1</v>")), /100,000/);
});
