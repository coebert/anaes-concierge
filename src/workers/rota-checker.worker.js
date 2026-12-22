import {
  readRotaWorkbook,
  exportRotaReport,
  templateWorkbook,
} from "../features/rota-checker/xlsx.js";
import {
  detectRotaGrids,
  gridConfig,
  sheetCodes,
  mapDetectedGrids,
  readMappedSheet,
} from "../features/rota-checker/workbook-grids.js";
import { reviewDepartment } from "../features/rota-checker/department.js";
import { analyzeRota } from "../features/rota-checker/engine.js";
import { suggestRotaChanges } from "../features/rota-checker/solver.js";
import { addDays, dayNumber } from "../features/rota-checker/time.js";
import { attachDraftConstraints } from "../features/rota-checker/draft-constraints.js";
import { draftPeriod } from "../features/rota-checker/draft-period.js";
import { combineRotaSheets } from "../features/rota-checker/combine.js";
let book = null,
  detected = null,
  last = null;
const included = new Map();
const combined = () => {
  const data = combineRotaSheets([...included.values()].map((p) => p.imported));
  if (data) {
    data.draftPeriod = draftPeriod(book, data);
    attachDraftConstraints(book, data);
  }
  return data;
};
const sourceGrids = () =>
  [...included.entries()].map(([name, { config }]) => {
    const {
      layout,
      headerRow,
      dateColumn,
      firstDataRow,
      lastDataRow,
      firstStaffColumn,
      lastStaffColumn,
      personColumn,
      fields,
      date1904,
    } = config;
    const { redByCell, fillByCell, palette } = book.metadata;
    return {
      name,
      grid: selected(name).grid,
      view: {
        layout,
        headerRow,
        firstDataRow,
        lastDataRow,
        firstStaffColumn,
        lastStaffColumn,
        personColumn,
        date1904,
        dateColumn: layout === "records" ? fields?.date : dateColumn,
        red: redByCell?.[name],
        fills: fillByCell?.[name],
        palette,
      },
    };
  });
const selected = (name) => {
  const sheet = book?.sheets.find((s) => s.name === name);
  if (!sheet) throw Error("Choose a worksheet.");
  return sheet;
};
function sheetReply(name, workbook = book, mappings = included) {
  const sheet = workbook?.sheets.find((s) => s.name === name);
  if (!sheet) throw Error("Choose a worksheet.");
  const config = mappings.get(name)?.config ?? gridConfig(sheet, workbook.metadata);
  return {
    sheetNames: workbook.sheets.map((s) => s.name),
    metadata: {
      formulaCount: workbook.metadata.formulaCount,
      date1904: workbook.metadata.date1904,
    },
    sheetName: name,
    grid: sheet.grid,
    config,
    definitions: mappings.get(name)?.definitions ?? sheetCodes(sheet.grid, config),
  };
}
self.onmessage = async (event) => {
  const { id, kind, payload = {} } = event.data;
  try {
    let result;
    if (kind === "load") {
      // Stage parsing and mapping first. A failed replacement must keep the
      // original workbook, included sheets and exportable report together.
      const candidate = await readRotaWorkbook(payload.buffer);
      const grids = detectRotaGrids(candidate);
      result = sheetReply(
        grids?.grids[0]?.name ??
          candidate.sheets.find((s) => /rota/i.test(s.name))?.name ??
          candidate.sheets[0]?.name,
        candidate,
        new Map(),
      );
      detected = grids;
      result.detected = grids?.summary;
      book = candidate;
      last = null;
      included.clear();
    } else if (kind === "preview-grids") {
      const staged = mapDetectedGrids(book, detected, payload);
      included.clear();
      for (const [name, data] of staged) included.set(name, data);
      last = null;
      const imported = combined();
      result = { imported, sources: sourceGrids(), model: sheetReply(detected.grids[0].name) };
    } else if (kind === "demo") {
      detected = null;
      const monday = addDays(payload.today, (8 - dayNumber(payload.today)) % 7),
        people = [
          ["SHO A", "SHO"],
          ["SHO B", "SHO"],
          ["Registrar C", "Registrar"],
        ],
        grid = [
          ["Doctor", "Date", "Start", "Finish", "Rota group", "Duty type", "Paid break minutes"],
        ];
      for (const [name, group] of people)
        for (let day = 0; day < 14; day++) {
          const date = addDays(monday, day),
            night = name === "SHO A" && day === 0,
            work =
              night ||
              (name === "SHO A" && day === 1) ||
              (name === "SHO B" && day === 4) ||
              (name === "Registrar C" && day === 1);
          grid.push([
            name,
            date,
            work ? (night ? "20:00" : "08:00") : null,
            work ? (night ? "08:00" : "17:00") : null,
            group,
            work ? "resident" : "off",
            work ? (night ? 90 : 30) : null,
          ]);
        }
      book = {
        metadata: {
          date1904: false,
          formulaCount: 0,
          uncachedFormulas: { "Demonstration rota": [] },
        },
        sheets: [{ name: "Demonstration rota", grid }],
      };
      last = null;
      included.clear();
      result = sheetReply("Demonstration rota");
    } else if (kind === "sheet") {
      last = null;
      result = sheetReply(payload.name);
    } else if (kind === "remove-sheet") {
      included.delete(payload.name);
      last = null;
      result = { imported: combined(), sources: sourceGrids() };
    } else if (kind === "codes") {
      result = { definitions: sheetCodes(selected(payload.sheetName).grid, payload.config) };
    } else if (kind === "preview" || kind === "analyze") {
      const sheet = selected(payload.sheetName);
      if (kind === "preview") {
        const mapping = readMappedSheet(sheet, book.metadata, payload.config, payload.definitions);
        last = null;
        included.set(sheet.name, mapping);
      }
      const imported = combined(),
        sources = sourceGrids();
      if (!imported) throw Error("Add at least one worksheet to the analysis first.");
      if (kind === "preview") result = { imported, sources };
      else {
        const report = reviewDepartment(
            imported,
            analyzeRota(imported, payload.options),
            payload.options,
          ),
          proposals = suggestRotaChanges(imported, report, payload.options);
        last = {
          grid: sheet.grid,
          sheetName: sheet.name,
          grids: sources,
          report,
          suggestions: proposals.suggestions,
        };
        result = { imported, sources, report, proposals };
      }
    } else if (kind === "export") {
      if (!last) throw Error("Run the analysis before exporting.");
      result = { buffer: await exportRotaReport(last), filename: "rota-checker-report.xlsx" };
    } else if (kind === "template")
      result = {
        buffer: await templateWorkbook(addDays(payload.today, (8 - dayNumber(payload.today)) % 7)),
        filename: "rota-checker-template.xlsx",
      };
    else if (kind === "clear") {
      book = null;
      detected = null;
      last = null;
      included.clear();
      result = { cleared: true };
    } else throw Error("Unknown processing action.");
    const transfer = result?.buffer instanceof ArrayBuffer ? [result.buffer] : [];
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: error?.message ?? "The workbook could not be processed.",
    });
  }
};
