// Parsing already runs in the dedicated app worker; avoid nested workers for ZIP/XML.
import readXlsxFile from "read-excel-file/universal-single-thread";
import writeXlsxFile from "write-excel-file/universal";
import { Unzip, UnzipInflate, strFromU8 } from "fflate";
import { cellAddress } from "./import-model.js";
import { presentFindings, isInput, displayDate, missingChecks } from "./findings.js";
import { RULESET, RULES, MAX_SHIFTS } from "./rules.js";
import { formatTime, addDays } from "./time.js";
const MAX_FILE = 5 * 1024 * 1024,
  MAX_TOTAL = 30 * 1024 * 1024,
  MAX_ENTRY = 10 * 1024 * 1024,
  MAX_CELLS = 100000,
  DRAFT_COLUMNS = 15,
  MAX_DRAFT_CELLS = (MAX_SHIFTS + 1) * DRAFT_COLUMNS;
const decodeXml = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|quot|apos|lt|gt|amp);/gi, (entity, key) => {
    if (key[0] !== "#") return { quot: '"', apos: "'", lt: "<", gt: ">", amp: "&" }[key] ?? entity;
    const code = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    if (code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
      throw Error("Invalid XML character reference.");
    return String.fromCodePoint(code);
  });
const attrs = (text) =>
  Object.fromEntries(
    [...text.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(["'])(.*?)\2/g)].map((m) => [
      m[1],
      decodeXml(m[3]),
    ]),
  );
// Preserve solid colours for the browser and the values-only export. The
// duty parser continues to match the key by fill ID, never by a display tint.
function fillPalette(styles, theme) {
  const scheme =
    /<(?:\w+:)?clrScheme\b[^>]*>([\s\S]*?)<\/(?:\w+:)?clrScheme>/.exec(theme)?.[1] ?? "";
  const colours = [
    "lt1",
    "dk1",
    "lt2",
    "dk2",
    "accent1",
    "accent2",
    "accent3",
    "accent4",
    "accent5",
    "accent6",
    "hlink",
    "folHlink",
  ].map((key) => {
    const tag = new RegExp(
      "<(?:\\w+:)?" + key + "\\b[^>]*>\\s*<(?:\\w+:)?(?:srgbClr|sysClr)\\b([^>]*)>",
    ).exec(scheme);
    const value = attrs(tag?.[1] ?? "");
    return value.lastClr || value.val;
  });
  const fills = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(styles)?.[1] ?? "";
  return [...fills.matchAll(/<fill\b[^>]*?(?:\/>|>([\s\S]*?)<\/fill>)/g)].map((m) => {
    const raw = m[1] ?? "";
    if (!/patternType=["']solid["']/.test(raw)) return null;
    const fg = attrs(/<fgColor\b([^>]*)>/.exec(raw)?.[1] ?? "");
    const rgb = /^(?:[\da-f]{2})?([\da-f]{6})$/i.exec(
      fg.rgb ?? colours[Number(fg.theme)] ?? "",
    )?.[1];
    if (!rgb) return null;
    const tint = Math.min(1, Math.max(-1, Number(fg.tint) || 0));
    return (
      "#" +
      rgb
        .replace(/../g, (hex) => {
          const v = parseInt(hex, 16);
          return Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint)
            .toString(16)
            .padStart(2, "0");
        })
        .toUpperCase()
    );
  });
}
function columnIndex(name) {
  let n = 0;
  for (const c of name) n = n * 26 + c.charCodeAt(0) - 64;
  return n;
}
export function inspectXlsxArchive(input, { maxTotal = MAX_TOTAL, maxEntry = MAX_ENTRY } = {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > MAX_FILE) throw Error("Use an .xlsx file no larger than 5 MB.");
  if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4)
    throw Error(
      "This is not an unencrypted .xlsx workbook. Save .xls or password-protected files as an unencrypted .xlsx copy first.",
    );
  let total = 0,
    entries = 0,
    failure = null;
  const xml = new Map(),
    names = new Set(),
    active = [];
  const unzip = new Unzip((file) => {
    entries++;
    if (
      entries > 2000 ||
      file.name.includes("\\") ||
      file.name.startsWith("/") ||
      file.name.split("/").includes("..") ||
      /vbaProject\.bin$/i.test(file.name)
    ) {
      failure = Error("This workbook contains unsupported or unsafe archive entries.");
      return;
    }
    names.add(file.name);
    let size = 0;
    const chunks = [],
      collect =
        file.name === "xl/workbook.xml" ||
        file.name === "xl/styles.xml" ||
        file.name === "xl/theme/theme1.xml" ||
        file.name === "xl/_rels/workbook.xml.rels" ||
        file.name === "[Content_Types].xml" ||
        /^xl\/worksheets\/[^/]+\.xml$/.test(file.name);
    file.ondata = (error, data, final) => {
      if (error) {
        failure = error;
        return;
      }
      size += data.length;
      total += data.length;
      if (size > maxEntry || total > maxTotal) {
        failure = Error(
          "The expanded workbook exceeds its safe processing limit. Save just the rota sheet in a smaller workbook.",
        );
        for (const f of active) f.terminate();
        return;
      }
      if (collect) chunks.push(data);
      if (final && collect) {
        const all = new Uint8Array(size);
        let offset = 0;
        for (const c of chunks) {
          all.set(c, offset);
          offset += c.length;
        }
        const text = strFromU8(all);
        if (/<!DOCTYPE|<!ENTITY/i.test(text))
          failure = Error("XML entity declarations are not supported in rota workbooks.");
        else xml.set(file.name, text);
      }
    };
    active.push(file);
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    for (let i = 0; i < bytes.length && !failure; i += 4096)
      unzip.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  } catch (error) {
    failure = error;
  }
  if (failure) throw Error(failure.message ?? "The workbook archive could not be read.");
  if (!names.has("xl/workbook.xml") || !names.has("[Content_Types].xml"))
    throw Error("An Excel workbook structure was not found.");
  // SheetJS emits this unused .bin default even for plain XML workbooks.
  // It is inert only if no binary part exists. Keep rejecting all actual
  // macro declarations, overrides and VBA entries.
  const contentTypes = xml.get("[Content_Types].xml") ?? "";
  const unusedBinaryType =
    '<Default Extension="bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/>';
  const types = [...names].some((name) => /\.bin$/i.test(name))
    ? contentTypes
    : contentTypes.replace(unusedBinaryType, "");
  if (/macroEnabled|vbaProject/i.test(types))
    throw Error("Macro-enabled workbooks are not supported. Save a plain .xlsx copy.");
  const workbook = xml.get("xl/workbook.xml") ?? "",
    relationships = new Map(
      [
        ...(xml.get("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b([^>]*?)\/?>/g),
      ].map((m) => {
        const a = attrs(m[1]);
        return [a.Id, a.Target?.startsWith("/") ? a.Target.slice(1) : "xl/" + a.Target];
      }),
    );
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)].map((m) => {
    const a = attrs(m[1]);
    return { name: a.name, path: relationships.get(a["r:id"]) };
  });
  if (new Set(sheets.map((s) => s.name?.toLowerCase())).size !== sheets.length)
    throw Error("Worksheet names must be unique, including case differences.");
  if (!sheets.length || sheets.length > 20)
    throw Error("Use a workbook with no more than 20 sheets.");
  // Keep the general workbook limit. Only a single, narrow, values-only
  // generator duty sheet can use a separate allowance. Still enforce ZIP
  // byte limits, dimensions and the usual cap on all accompanying sheets.
  const draftLayout = [
    "Generated rota",
    "Settings",
    "Staff",
    "Requests",
    "Fixed duties",
    "Bank holidays",
    "Read me",
  ].every((name) => sheets.some((sheet) => sheet.name === name));
  let rectangles = 0,
    dutyCells = 0,
    formulaCount = 0;
  // Use the underlying fill, not the style number. Borders and number
  // formats can give two identical colours different style numbers.
  const styles = xml.get("xl/styles.xml") ?? "";
  const cellFormats = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
  // Red text in a senior rota indicates a duty covering the SHO slot.
  // Inspect the actual font rather than assuming a workbook-specific style ID.
  const fonts = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(styles)?.[1] ?? "";
  const redFonts = [...fonts.matchAll(/<font\b[^>]*?(?:\/>|>([\s\S]*?)<\/font>)/g)].map((m) => {
    const color = attrs(/<color\b([^>]*)>/.exec(m[1] ?? "")?.[1] ?? "");
    return (
      /^(?:[0-9a-f]{2})?(?:ff0000|c00000)$/i.test(color.rgb ?? "") ||
      ["2", "10"].includes(color.indexed)
    );
  });
  const redStyles = new Set();
  const fills = [...cellFormats.matchAll(/<xf\b([^>]*)>/g)].map((m, index) => {
    const xf = attrs(m[1]);
    if (xf.applyFont !== "0" && redFonts[Number(xf.fontId ?? 0)]) redStyles.add(index);
    return xf.applyFill === "0" ? 0 : Number(xf.fillId) || 0;
  });
  const uncachedFormulas = Object.create(null),
    excelErrors = Object.create(null),
    redByCell = Object.create(null),
    fillByCell = Object.create(null);
  for (const sheet of sheets) {
    const draft = draftLayout && sheet.name === "Generated rota";
    const text = xml.get(sheet.path);
    if (text === undefined) throw Error("A worksheet could not be verified.");
    let rowMax = 0,
      colMax = 0,
      cells = 0,
      pos = 0;
    uncachedFormulas[sheet.name] = [];
    excelErrors[sheet.name] = [];
    fillByCell[sheet.name] = {};
    redByCell[sheet.name] = {};
    for (const match of text.matchAll(/<row\b([^>]*?)>/g)) {
      const r = Number(attrs(match[1]).r);
      if (r > 20001)
        throw Error(
          "The worksheet has formatting or data beyond row 20,001. Trim the unused rows.",
        );
    }
    while ((pos = text.indexOf("<c", pos)) >= 0) {
      const next = text[pos + 2];
      if (next !== ">" && !/\s/.test(next ?? "")) {
        pos += 2;
        continue;
      }
      const openEnd = text.indexOf(">", pos);
      if (openEnd < 0) throw Error("Invalid worksheet XML.");
      const a = attrs(text.slice(pos + 2, openEnd)),
        m = /^([A-Z]+)([1-9]\d*)$/.exec(a.r ?? "");
      if (!m) throw Error("A worksheet cell address is invalid.");
      const r = +m[2],
        c = columnIndex(m[1]);
      if (r > 20001 || c > 370)
        throw Error("Use no more than 20,001 rows and 370 columns; remove unused formatting.");
      rowMax = Math.max(rowMax, r);
      colMax = Math.max(colMax, c);
      cells++;
      if (cells > (draft ? MAX_DRAFT_CELLS : MAX_CELLS))
        throw Error("There are too many cells in this workbook.");
      const style = Number(a.s ?? 0);
      if (redStyles.has(style)) redByCell[sheet.name][a.r] = true;
      if (fills[style]) fillByCell[sheet.name][a.r] = fills[style];
      if (text[openEnd - 1] === "/") {
        pos = openEnd + 1;
        continue;
      }
      const close = text.indexOf("</c>", openEnd);
      if (close < 0) throw Error("A worksheet cell is incomplete.");
      const body = text.slice(openEnd + 1, close);
      // Excel may cache an error such as #N/A. Never count it as time off.
      if (a.t === "e") excelErrors[sheet.name].push(a.r);
      if (/<f(?:\s|>|\/)/.test(body)) {
        formulaCount++;
        if (!/<v(?:\s[^>]*)?>[^<]+<\/v>/.test(body)) uncachedFormulas[sheet.name].push(a.r);
      }
      pos = close + 4;
    }
    if (draft && colMax === DRAFT_COLUMNS && rowMax <= MAX_SHIFTS + 1)
      dutyCells = Math.max(cells, rowMax * colMax);
    else rectangles += Math.max(cells, rowMax * colMax);
  }
  if (rectangles + (formulaCount ? dutyCells : 0) > MAX_CELLS)
    throw Error(
      "The workbook's used areas exceed 100,000 cells. Save only the rota and its shift key.",
    );
  return {
    draftCellAllowance: formulaCount ? 0 : dutyCells,
    uncompressedBytes: total,
    date1904: /<workbookPr\b[^>]*date1904=["'](?:1|true)["']/.test(workbook),
    formulaCount,
    uncachedFormulas,
    excelErrors,
    fillByCell,
    palette: fillPalette(styles, xml.get("xl/theme/theme1.xml") ?? ""),
    redByCell,
    sheets: sheets.map((s) => s.name),
  };
}
export async function readRotaWorkbook(buffer) {
  const metadata = inspectXlsxArchive(buffer),
    sheets = await readXlsxFile(buffer, { trim: false, worker: false });
  if (sheets.length !== metadata.sheets.length)
    throw Error("The workbook sheet list changed while reading.");
  let cells = 0;
  for (const s of sheets) {
    const draft = s.sheet === "Generated rota" && metadata.draftCellAllowance > 0;
    let dutyCells = 0;
    if (!Array.isArray(s.data) || s.data.length > 20001) throw Error("A worksheet is too large.");
    for (const row of s.data) {
      if (draft) dutyCells += row.length;
      else cells += row.length;
      if (draft && (row.length > DRAFT_COLUMNS || dutyCells > metadata.draftCellAllowance))
        throw Error("The generated duty table exceeds its verified dimensions.");
      if (row.length > 370 || cells > MAX_CELLS)
        throw Error("Use a smaller workbook with at most 100,000 cells.");
      for (const value of row)
        if (typeof value === "string" && value.length > 5000)
          throw Error("A cell contains unusually long text. Save a rota-only copy.");
    }
  }
  return { metadata, sheets: sheets.map((s) => ({ name: s.sheet, grid: s.data })) };
}
const header = (values) =>
  values.map((value) => ({
    value: String(value),
    type: String,
    fontWeight: "bold",
    backgroundColor: "#17435B",
    textColor: "#FFFFFF",
    wrap: true,
  }));
const textCell = (value) => ({ value: String(value ?? ""), type: String, wrap: true });
export async function exportRotaReport({ grid, sheetName, grids, report, suggestions = [] }) {
  const sources = grids ?? [{ name: sheetName, grid }];
  const redDuties = new Set(
    (report.shifts ?? [])
      .filter((s) => s.shoCover)
      .flatMap((s) => (s.refs ?? []).map((r) => r.sheet + "!" + r.address)),
  );
  const originalSheets = sources.map((source, index) => {
    const grid = source.grid,
      sheetName = source.name;
    const marks = new Map();
    for (const issue of report.issues)
      for (const ref of issue.highlightRefs ?? issue.refs ?? [])
        if (ref.sheet === sheetName) {
          const prior = marks.get(ref.address);
          if (!prior || issue.severity === "error") marks.set(ref.address, issue.severity);
        }
    for (const cell of report.unknownCells ?? [])
      if (cell.sheet === sheetName && !marks.has(cell.address)) marks.set(cell.address, "unknown");
    const original = grid.map((row, r) =>
      row.map((value, c) => {
        const address = cellAddress(r, c),
          fill = source.view?.palette?.[source.view?.fills?.[address]],
          severity = marks.get(address),
          cell =
            value instanceof Date
              ? {
                  value,
                  type: Date,
                  format: value.toISOString().endsWith("T00:00:00.000Z")
                    ? "dd/mm/yyyy"
                    : "dd/mm/yyyy hh:mm",
                }
              : typeof value === "number"
                ? { value, type: Number }
                : typeof value === "boolean"
                  ? { value, type: Boolean }
                  : textCell(value);
        return {
          ...cell,
          ...(fill ? { backgroundColor: fill } : {}),
          ...(redDuties.has(sheetName + "!" + address) ? { textColor: "#FF0000" } : {}),
          ...(severity
            ? {
                backgroundColor:
                  severity === "error" ? "#FECACA" : severity === "warning" ? "#FDE68A" : "#DBEAFE",
              }
            : {}),
        };
      }),
    );
    const view = source.view,
      dateRows = view?.layout === "date-rows";
    return {
      sheet: "Rota " + (index + 1),
      data: original,
      stickyRowsCount: view?.headerRow === 1 ? 1 : 0,
      stickyColumnsCount: dateRows && view.dateColumn <= 3 ? view.dateColumn + 1 : 0,
      columns: Array.from({ length: Math.max(0, ...grid.map((row) => row.length)) }, (_, i) => ({
        width: dateRows && i >= view.firstStaffColumn && i <= view.lastStaffColumn ? 16 : 22,
      })),
    };
  });
  const findings = presentFindings(report);
  const issues = [
    header([
      "Doctor",
      "Severity",
      "Check",
      "Issue",
      "Source cells",
      "Rule reference",
      "Earliest next start",
      "Date or window",
      "Next step",
      "Duties reviewed",
    ]),
    ...findings.map((p) =>
      [
        p.personName,
        isInput(p)
          ? "Workbook review"
          : p.rule === "night_cover"
            ? "Check night cover"
            : p.severity === "error"
              ? "Potential breach"
              : "Warning",
        p.title,
        p.explanation,
        (p.refs ?? []).map((r) => r.sheet + "!" + r.address).join(", "),
        p.source ?? "",
        p.earliestStartMs ? formatTime(p.earliestStartMs) : "",
        p.when,
        p.action,
        p.dutyLabels.join("\n"),
      ].map(textCell),
    ),
  ];
  const incomplete = missingChecks(report.coverage);
  const hours = [
    header([
      "Doctor or rota column",
      "Duties",
      "Hours in period",
      "Hours per week (observed)",
      "Adjusted average",
      "Peak hours in 168 h",
      "Weekends worked",
      "Individual findings",
    ]),
    ...(report.stats ?? []).map((s) => [
      textCell(s.name),
      ...[
        s.shifts,
        s.totalHours,
        s.observedAverage,
        s.adjustedAverage,
        s.peak168,
        s.workedWeekends,
        findings.filter((f) => f.personId === s.personId && !isInput(f)).length,
      ].map((n, j) =>
        n == null
          ? textCell("Not assessed")
          : {
              type: Number,
              value: n,
              ...(j === 4 && n > 72 ? { backgroundColor: "#FECACA" } : {}),
            },
      ),
    ]),
  ];
  const coverage = [
    header(["Doctor", "Check", "Status", "Detail", "Rule reference"]),
    ...report.coverage.map((p) =>
      [
        p.personName,
        RULES[p.rule]?.label ?? p.rule,
        p.status.replaceAll("_", " "),
        [p.detail, p.recoveryWindow].filter(Boolean).join(" "),
        p.source,
      ].map(textCell),
    ),
  ];
  const fixes = [
    header(["Proposal", "Timing recheck", "Coverage", "Remaining review"]),
    ...suggestions.map((p) =>
      [
        p.description,
        p.timingChecked
          ? "No new hard timing breaches in the supplied data"
          : "Manual amendment needed",
        p.coveragePreserved ? "Duty slots preserved" : "Coverage must be re-established",
        p.review ?? "",
      ].map(textCell),
    ),
  ];
  const about = [
    header(["Rota checker report", "Value"]),
    ...Object.entries({
      sourceSheets: sources.map((p, i) => "Rota " + (i + 1) + " = " + p.name).join("; "),
      rules: RULESET.version,
      source: RULESET.url,
      checkedPeriod: report.window
        ? report.window.start + " to " + report.window.end
        : "No valid dated duties",
      result: report.overall.replaceAll("_", " "),
      rotaFindings: findings.filter((p) => !isInput(p)).length,
      workbookReview: findings.filter(isInput).length + " entries to review",
      blanks: (report.unknownCells ?? []).length + " unresolved cells shown in blue",
      period: report.window
        ? displayDate(report.window.start) + " to " + displayDate(report.window.end)
        : "Unconfirmed",
      reportTruncated: report.summary?.truncated ? "Yes — split and recheck" : "No",
      nightCover: report.nightCover?.detail ?? "Night cover was not assessed",
      outOfHours: report.department?.detail ?? "Additional out-of-hours check was not requested",
      bankHolidays: report.department?.holidays.join(", ") ?? "Unconfirmed",
      basis: report.basis,
      "Hours in period":
        "Hours stop at midnight after the final date. The night cover check continues to 08:30. Observed weekly averages are descriptive.",
      "Checks needing information":
        incomplete.length +
        " groups covering " +
        report.summary.notAssessed +
        " individual assessments. These are separate from the findings.",
      legend:
        "Red text marks senior staff covering an SHO slot. Pink shading marks a finding, amber a warning and blue a blank cell. This copy contains only values.",
      publication: "This report does not alter or publish the operational rota.",
    }).map(([k, v]) => [textCell(k), textCell(v)]),
    ...incomplete.map((g) => [
      textCell(g.label),
      textCell(g.names.length + " entries. " + g.detail),
    ]),
  ];
  return writeXlsxFile(
    [
      ...originalSheets,
      {
        sheet: "Issues",
        data: issues,
        columns: [
          { width: 24 },
          { width: 24 },
          { width: 35 },
          { width: 80 },
          { width: 35 },
          { width: 35 },
          { width: 28 },
          { width: 38 },
          { width: 65 },
          { width: 54 },
        ],
      },
      ...(report.nightCover
        ? [
            {
              sheet: "Night cover",
              data: [
                header([
                  "Night starting",
                  "20:00 to 08:30 next day",
                  "SHO slot",
                  "SpR slot",
                  "Staffing check",
                  "Source cells",
                ]),
                ...report.nightCover.rows.map((r) =>
                  [
                    displayDate(r.date),
                    r.missing.length ? "Check " + r.missing.join(" and ") : "Both roles shown",
                    r.sho,
                    r.registrar,
                    r.detail,
                    r.refs.map((ref) => ref.sheet + "!" + ref.address).join(", "),
                  ].map((v, i) => ({
                    ...textCell(v),
                    ...(i === 1
                      ? {
                          backgroundColor: r.missing.length
                            ? "#FECACA"
                            : r.cross
                              ? "#DBEAFE"
                              : "#DCFCE7",
                        }
                      : {}),
                  })),
                ),
              ],
              columns: [
                { width: 22 },
                { width: 30 },
                { width: 39 },
                { width: 36 },
                { width: 65 },
                { width: 52 },
              ],
            },
          ]
        : []),
      {
        sheet: "Hours summary",
        data: hours,
        columns: [32, 14, 20, 22, 22, 20, 18, 19].map((width) => ({ width })),
      },
      {
        sheet: "Rule coverage",
        data: coverage,
        columns: [{ width: 24 }, { width: 40 }, { width: 20 }, { width: 100 }, { width: 40 }],
      },
      {
        sheet: "Suggested changes",
        data: fixes,
        columns: [{ width: 100 }, { width: 60 }, { width: 35 }, { width: 90 }],
      },
      { sheet: "About", data: about, columns: [{ width: 30 }, { width: 120 }] },
    ],
    { worker: false },
  ).toArrayBuffer();
}
export async function templateWorkbook(startDate = "2026-12-14") {
  const rows = [
    header([
      "Doctor",
      "Date",
      "Start",
      "Finish",
      "Shift code",
      "Rota group",
      "Training grade",
      "Paid break minutes",
    ]),
  ];
  for (let i = 0; i < 5; i++)
    for (const person of ["Doctor A", "Doctor B"])
      rows.push([person, addDays(startDate, i), "08:00", "17:00", "D", "SHO", "CT1", 30]);
  const key = [
    header(["Code", "Meaning", "Start", "Finish", "Kind"]),
    ["D", "Example day duty: confirm your local timings", "08:00", "17:00", "resident"],
    ["N", "Example night duty: confirm your local timings", "20:00", "08:00", "resident"],
    ["OFF", "Rest day", "", "", "off"],
    ["AL", "Annual leave", "", "", "annual_leave"],
  ];
  return writeXlsxFile(
    [
      { sheet: "Rota", data: rows },
      { sheet: "Shift key", data: key },
    ],
    { worker: false },
  ).toArrayBuffer();
}
