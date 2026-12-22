import {
  cellAddress,
  columnLabel,
  detectMapping,
  discoverCodes,
  doctorKey,
  dutyColumns,
  excelDate,
  normalizeRota,
} from "./import-model.js";
import { DEFAULTS } from "../rota-generator/config.js";

// A printed key can distinguish duties with the same text by fill colour.
// Only use explicit "code = hh:mm-hh:mm" labels outside the duty area.
// A missing or ambiguous fill must never be matched by colour alone.
function readKey(grid, config, fills) {
  const keys = new Map(),
    legends = new Set();
  for (const [r, row] of grid.entries())
    for (const [c, value] of row.entries()) {
      if (c <= config.lastStaffColumn || typeof value !== "string") continue;
      const match =
        /^\s*([A-Za-z ]{1,30}?)\s*=\s*((?:[01]\d|2[0-3]):[0-5]\d)\s*[-–]\s*((?:[01]\d|2[0-3]):[0-5]\d)\s*$/.exec(
          value,
        );
      if (!match) continue;
      const address = cellAddress(r, c),
        fill = fills[address];
      legends.add(address);
      if (!fill) continue;
      const [, code, start, end] = match,
        id = doctorKey(code) + "|" + fill;
      const label = code + " " + start + "–" + end;
      if (!keys.has(id)) keys.set(id, label);
      else if (keys.get(id) !== label) keys.set(id, null);
    }
  const cellCodes = {};
  for (let r = config.firstDataRow - 1; r < config.lastDataRow; r++) {
    for (let c = config.firstStaffColumn; c <= config.lastStaffColumn; c++) {
      const address = cellAddress(r, c);
      const label = keys.get(doctorKey(grid[r]?.[c]) + "|" + fills[address]);
      if (label) cellCodes[address] = label;
    }
  }
  return { legends, cellCodes };
}

const defaultsFor = (definition) => {
  const code = doctorKey(definition.code),
    shadow = /\(shadow\)$/.test(code),
    long = /^(?:ld|long day)(?: \(shadow\))?$/.test(code);
  const prefix = long ? "day" : code === "night" ? "night" : code === "day" ? "normal" : null;
  // The hospital workbook has longer normal days than the generator's
  // example template. Keep these settings local to the checker.
  const localHours = {
    day: ["08:00", "18:00"],
    education: ["09:00", "17:00"],
    late: ["13:00", "20:30"],
  };
  const times = Object.hasOwn(localHours, code) ? localHours[code] : null;
  const training = code === "education" || shadow;
  return {
    ...definition,
    ...(prefix ? { start: DEFAULTS[prefix + "Start"], end: DEFAULTS[prefix + "End"] } : {}),
    ...(times ? { start: times[0], end: times[1] } : {}),
    ...(training ? { nonCover: true, fixed: true } : {}),
    onCall: !shadow && (long || code === "night"),
  };
};
export function gridConfig(sheet, metadata) {
  const { grid, name } = sheet;
  const config = { ...detectMapping(grid, metadata.date1904), date1904: metadata.date1904 };
  if (config.layout !== "date-rows" || config.firstStaffColumn == null) return config;
  const { legends, cellCodes } = readKey(grid, config, metadata.fillByCell?.[name] ?? {});
  config.cellCodes = cellCodes;
  const columns = dutyColumns(grid, config);
  config.byColumn = columns.every((p) => /^[a-z](?:\s*\([0-9.]+\))?$/i.test(p.name));
  // Do not import notes or undated entries as duties. Surface them together,
  // with the source cells intact, so that secondary cover is never lost silently.
  const notes = [],
    undated = [];
  for (let r = config.firstDataRow - 1; r < (config.footerRow ?? config.lastDataRow + 1) - 1; r++) {
    for (
      let c = r >= config.lastDataRow ? config.firstStaffColumn : config.lastStaffColumn + 1;
      c < (grid[r]?.length ?? 0);
      c++
    ) {
      const address = cellAddress(r, c),
        value = grid[r][c];
      if (!doctorKey(value) || legends.has(address) || /^novices?$/i.test(doctorKey(value)))
        continue;
      (r >= config.lastDataRow ? undated : notes).push({ sheet: name, row: r, column: c, address });
    }
  }
  config.notes = notes;
  config.undated = undated;
  return config;
}
export function sheetCodes(grid, config) {
  const defs = discoverCodes(grid, config);
  return config.layout === "date-rows" && config.firstStaffColumn != null
    ? defs.map(defaultsFor)
    : defs;
}
function rotaSheetGroup(name) {
  if (/^(?:ct|sho)(?:\s+rota)?$/i.test(name.trim())) return "sho";
  if (/^(?:spr|registrar|reg)(?:\s+rota)?$/i.test(name.trim())) return "registrar";
  return null;
}
export function readMappedSheet(sheet, metadata, config, definitions) {
  const name = sheet.name;
  const data = normalizeRota(sheet.grid, config, definitions, {
    sheet: name,
    formulaErrors: metadata.uncachedFormulas?.[name] ?? [],
    excelErrors: metadata.excelErrors?.[name] ?? [],
  });
  const group = rotaSheetGroup(name);
  const senior = group === "registrar" || /^(?:sas|staff grades?)(?:\s+rota)?$/i.test(name.trim());
  for (const s of data.shifts) {
    if (group) s.sheetCohort = group;
    if (
      (senior || s.rotaCohort === "registrar") &&
      s.kind === "resident" &&
      s.covers !== false &&
      s.refs.some((r) => metadata.redByCell?.[name]?.[r.address]) &&
      (s.onCall || /^(?:night|n|ld|long day)$/i.test(s.code))
    ) {
      s.shoCover = true;
      // The slot changes, never the doctor's own group or hour attribution.
      s.locked = true;
    }
  }
  data.nightNotes = [];
  data.calendarRefs = [];
  if (config.layout === "date-rows" && (group || senior)) {
    const invalid = new Set([
      ...(metadata.uncachedFormulas?.[name] ?? []),
      ...(metadata.excelErrors?.[name] ?? []),
    ]);
    const dates = new Map();
    for (let r = config.firstDataRow - 1; r < config.lastDataRow; r++) {
      const address = cellAddress(r, config.dateColumn);
      if (invalid.has(address)) continue;
      try {
        const date = excelDate(sheet.grid[r]?.[config.dateColumn], config.date1904);
        dates.set(r, date);
        data.calendarRefs.push({
          date,
          ref: { sheet: name, address, row: r, column: config.dateColumn },
        });
      } catch {
        /* Invalid dates are reported by the importer. */
      }
    }
    for (const ref of config.notes ?? []) {
      const date = dates.get(ref.row);
      const match = /^\s*([\p{L}][\p{L} .’'\-]{0,99}?)\s*\(\s*night\s*\)\s*$/iu.exec(
        sheet.grid[ref.row]?.[ref.column],
      );
      if (date && match && !invalid.has(ref.address))
        data.nightNotes.push({ date, ref, name: match[1].trim() });
    }
  }
  if (config.layout === "date-rows" && !config.notesConfirmed) {
    for (const [kind, message] of [
      [
        "notes",
        "Check entries beside the grid against the staff columns. Named (Night) entries indicate SHO cover. They do not add extra hours to a doctor’s record.",
      ],
      [
        "undated",
        "Entries below the calendar have no duty date. Check whether they belong to this period. They are excluded from working hours.",
      ],
    ]) {
      const refs = config[kind];
      if (refs?.length)
        data.issues.push({
          id: "review:" + name + ":" + kind,
          rule: "import",
          severity: "warning",
          needsReview: true,
          personId: null,
          shiftIds: [],
          refs,
          message,
        });
    }
  }
  return { config, definitions, imported: data };
}
function holidaysFromDates(book) {
  const rows = book.sheets.find((s) => doctorKey(s.name) === "dates")?.grid ?? [];
  const first = rows.findIndex((row) => /^bank holidays?$/.test(doctorKey(row[0])));
  const days = [];
  if (first >= 0)
    for (const row of rows.slice(first)) {
      if (!row[1]) break;
      try {
        days.push(excelDate(row[1], book.metadata.date1904));
      } catch {
        break;
      }
    }
  return [...new Set(days)].sort();
}
// Only offer a combined check for explicitly labelled rota tabs with calendar
// helpers. Other formats keep the established single-sheet mapping workflow.
export function detectRotaGrids(book) {
  const grids = [],
    codes = new Map();
  for (const sheet of book.sheets) {
    const { name, grid } = sheet;
    if (!rotaSheetGroup(name)) continue;
    const config = gridConfig(sheet, book.metadata);
    if (config.firstStaffColumn == null) continue;
    const columns = dutyColumns(grid, config);
    if (!columns.length) continue;
    const definitions = sheetCodes(grid, config);
    const counts = new Map();
    let blanks = 0;
    for (let r = config.firstDataRow - 1; r < config.lastDataRow; r++) {
      for (const { c } of columns) {
        const code = doctorKey(config.cellCodes[cellAddress(r, c)] ?? grid[r]?.[c]);
        if (!code) blanks++;
        else counts.set(code, (counts.get(code) ?? 0) + 1);
      }
    }
    for (const d of definitions) {
      const key = doctorKey(d.code);
      const def = codes.get(key) ?? { ...d, count: 0 };
      def.count += counts.get(key) ?? 0;
      codes.set(key, def);
    }
    const duplicates = columns.filter((p) =>
      columns.some((q) => p.c !== q.c && doctorKey(p.name) === doctorKey(q.name)),
    );
    grids.push({
      name,
      config,
      definitions,
      summary: {
        name,
        staff: columns.length,
        range:
          columnLabel(config.firstStaffColumn) +
          config.firstDataRow +
          ":" +
          columnLabel(config.lastStaffColumn) +
          config.lastDataRow,
        dates: config.lastDataRow - config.firstDataRow + 1,
        blanks,
        notes: config.notes.length,
        undated: config.undated.length,
        repeated: duplicates.map((p) => columnLabel(p.c)),
        colourDays: Object.keys(config.cellCodes).length,
        group: rotaSheetGroup(name),
      },
    });
  }
  if (!grids.length) return null;
  const holidays = holidaysFromDates(book);
  return {
    grids,
    summary: { sheets: grids.map((p) => p.summary), definitions: [...codes.values()], holidays },
  };
}
export function mapDetectedGrids(book, detected, choices) {
  if (!detected) throw Error("Choose a rota workbook first.");
  const selected = new Map();
  const byCode = new Map(choices.definitions.map((d) => [doctorKey(d.code), d]));
  for (const { name, config, definitions, summary } of detected.grids) {
    const mapped = definitions.map((d) => {
      const user = byCode.get(doctorKey(d.code));
      if (!user) return d;
      return {
        ...d,
        kind: user.kind,
        start: user.start,
        end: user.end,
        confirmed:
          !!(user.start && user.end) || !["resident", "study_leave", "nroc"].includes(user.kind),
      };
    });
    const sheet = book.sheets.find((s) => s.name === name);
    selected.set(
      name,
      readMappedSheet(
        sheet,
        book.metadata,
        {
          ...config,
          blankMeansRest: !!choices.blankMeansRest,
          separateConfirmed: !!choices.separateConfirmed,
          notesConfirmed: !!choices.notesConfirmed,
          rotaCohort: choices.confirmGroups ? summary.group : null,
        },
        mapped,
      ),
    );
  }
  return selected;
}
