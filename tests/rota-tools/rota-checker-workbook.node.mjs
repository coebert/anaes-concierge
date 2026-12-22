import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import {
  inspectXlsxArchive,
  readRotaWorkbook,
  templateWorkbook,
  exportRotaReport,
} from "../../src/features/rota-checker/xlsx.js";
import { detectMapping, normalizeRota } from "../../src/features/rota-checker/import-model.js";
import { combineRotaSheets } from "../../src/features/rota-checker/combine.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import { suggestRotaChanges } from "../../src/features/rota-checker/solver.js";
const parse = (name, rows) => normalizeRota(rows, detectMapping(rows), [], { sheet: name }),
  head = ["Doctor", "Date", "Start", "Finish", "Rota group"];
test("real xlsx template round-trips, normalizes ten duties and exports highlighted source sheets", async () => {
  const book = await readRotaWorkbook(await templateWorkbook()),
    source = book.sheets[0],
    imported = parse(source.name, source.grid);
  assert.equal(imported.shifts.length, 10);
  assert.equal(imported.people.length, 2);
  assert.equal(imported.issues.length, 0);
  const report = analyzeRota(imported),
    proposals = suggestRotaChanges(imported, report),
    out = await exportRotaReport({
      grids: [source, { name: "Second rota", grid: [["=not-a-formula"]] }],
      report,
      suggestions: proposals.suggestions,
    }),
    read = await readRotaWorkbook(out);
  assert.equal(read.sheets.length, 7);
  assert.equal(read.sheets.find((s) => s.name === "Hours summary").grid.length, 3);
  assert.equal(read.sheets[1].grid[0][0], "=not-a-formula");
  assert.equal(read.metadata.formulaCount, 0);
});
test("SHO and registrar worksheets combine for timing while identity conflicts block proposals", () => {
  const sho = parse("SHO", [head, ["A", "2026-12-14", "20:00", "08:00", "SHO"]]),
    reg = parse("Registrar", [head, ["A", "2026-12-15", "08:00", "17:00", "Registrar"]]),
    input = combineRotaSheets([sho, reg]),
    report = analyzeRota(input);
  assert.equal(input.people.length, 1);
  assert.ok(input.issues.some((p) => p.id.startsWith("cohort-conflict:")));
  assert.ok(report.issues.some((p) => p.rule === "night_rest"));
  assert.ok(suggestRotaChanges(input, report, { completeWindow: true }).requiresCompleteInput);
});
test("xlsx archive guards reject expanded-size abuse, macros, entities and excessive dimensions", async () => {
  const buffer = await templateWorkbook(),
    original = unzipSync(new Uint8Array(buffer)),
    mutate = (fn) => {
      const files = { ...original };
      fn(files);
      return zipSync(files);
    };
  assert.throws(() => inspectXlsxArchive(buffer, { maxTotal: 10 }), /safe processing limit/);
  assert.throws(
    () =>
      inspectXlsxArchive(
        mutate((f) => {
          f["xl/vbaProject.bin"] = new Uint8Array([1]);
        }),
      ),
    /unsafe archive/,
  );
  assert.throws(
    () =>
      inspectXlsxArchive(
        mutate((f) => {
          f["xl/worksheets/sheet1.xml"] = strToU8('<!DOCTYPE x [<!ENTITY x "bad">]><worksheet/>');
        }),
      ),
    /entity declarations/,
  );
  assert.throws(
    () =>
      inspectXlsxArchive(
        mutate((f) => {
          f["xl/worksheets/sheet1.xml"] = strToU8(
            '<worksheet><sheetData><row r="20002"><c r="A20002"><v>1</v></c></row></sheetData></worksheet>',
          );
        }),
      ),
    /20,001/,
  );
  assert.throws(() => inspectXlsxArchive(new Uint8Array([1, 2, 3, 4])), /not an unencrypted/);
});
test("uncached formulas remain flagged when worksheet names use numeric XML entities", async () => {
  const files = unzipSync(new Uint8Array(await templateWorkbook()));
  files["xl/workbook.xml"] = strToU8(
    strFromU8(files["xl/workbook.xml"]).replace('name="Rota"', 'name="Rot&#97;"'),
  );
  files["xl/worksheets/sheet1.xml"] = strToU8(
    strFromU8(files["xl/worksheets/sheet1.xml"]).replace(
      /<c r="C2"[^>]*>.*?<\/c>/,
      '<c r="C2"><f>TIME(8,0,0)</f></c>',
    ),
  );
  const meta = inspectXlsxArchive(zipSync(files));
  assert.equal(meta.formulaCount, 1);
  assert.deepEqual(meta.uncachedFormulas.Rota, ["C2"]);
});
test("worker protocol loads, maps, checks and exports without server calls; clearing discards workbook", async () => {
  const messages = [];
  globalThis.self = { postMessage: (value) => messages.push(value) };
  await import("../../src/workers/rota-checker.worker.js");
  let id = 0;
  const send = async (kind, payload = {}) => {
    await self.onmessage({ data: { id: ++id, kind, payload } });
    const msg = messages.pop();
    assert.equal(msg.id, id);
    return msg;
  };
  const demo = (await send("demo", { today: "2026-12-13" })).result;
  assert.equal(demo.sheetName, "Demonstration rota");
  const preview = (
    await send("preview", {
      sheetName: demo.sheetName,
      config: demo.config,
      definitions: demo.definitions,
    })
  ).result;
  assert.equal(preview.imported.people.length, 3);
  const checked = await send("analyze", {
    sheetName: demo.sheetName,
    options: { completeWindow: true },
  });
  assert.equal(checked.ok, true);
  assert.ok(checked.result.report.issues.some((p) => p.rule === "night_rest"));
  for (const proposal of checked.result.proposals.suggestions.filter((p) => p.timingChecked)) {
    assert.equal(proposal.cohort, "sho");
    assert.ok(!proposal.description.includes("Registrar C"));
  }
  const output = await readRotaWorkbook((await send("export")).result.buffer);
  assert.equal(output.sheets.length, 7);
  assert.equal(output.sheets.find((s) => s.name === "Night cover").grid.length, 15);
  await send("clear");
  assert.equal((await send("export")).ok, false);
  delete globalThis.self;
});
