import { cellAddress, excelDate } from "./import-model.js";
import { isInput } from "./findings.js";
import { localTime, localDate } from "./time.js";

export const targets = (item) => item.highlightRefs ?? item.refs ?? [];
export const keyFor = (ref) => ref.sheet + "!" + ref.address;
export const refAt = (sheet, row, column) => ({
  sheet,
  row,
  column,
  address: cellAddress(row, column),
});
const day = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
export const shortDay = (date) => day.format(new Date(date + "T12:00:00Z"));
export const showValue = (value) =>
  value instanceof Date
    ? value.toISOString().slice(0, 10).split("-").reverse().join("/") +
      (value.getUTCHours() || value.getUTCMinutes() ? " " + value.toISOString().slice(11, 16) : "")
    : String(value ?? "");

export function sheetInfo({ name, grid, view = {} }) {
  const width = Math.max(1, ...grid.map((r) => r.length));
  const header = Math.max(0, Math.min(grid.length - 1, (view.headerRow ?? 1) - 1));
  const calendar =
    view.layout === "date-rows" &&
    Number.isInteger(view.dateColumn) &&
    Number.isInteger(view.firstStaffColumn) &&
    Number.isInteger(view.lastStaffColumn);
  const dates = new Map(),
    rowsByDate = new Map();
  if (view.layout !== "staff-rows" && Number.isInteger(view.dateColumn)) {
    for (
      let r = (view.firstDataRow ?? header + 2) - 1;
      r < Math.min(grid.length, view.lastDataRow ?? grid.length);
      r++
    ) {
      try {
        const date = excelDate(grid[r]?.[view.dateColumn], view.date1904);
        dates.set(r, date);
        if (!rowsByDate.has(date)) rowsByDate.set(date, r);
      } catch {
        /* The original row remains visible even if its date cannot be read. */
      }
    }
  }
  const pin = calendar
    ? view.dateColumn
    : view.layout === "staff-rows"
      ? view.personColumn
      : undefined;
  const compact = calendar
    ? [
        pin,
        ...Array.from({ length: width }, (_, i) => i).filter(
          (i) => i >= view.firstStaffColumn && i <= view.lastStaffColumn && i !== pin,
        ),
      ]
    : null;
  const all = Array.from({ length: width }, (_, i) => i);
  return { name, grid, view, header, calendar, dates, rowsByDate, pin, compact, all, width };
}
export function indexWorkbook(sources, report, findings) {
  const sheets = sources.map(sheetInfo);
  const cells = new Map(),
    bySheet = new Map(sheets.map((s) => [s.name, { rows: new Set(), flags: new Set() }]));
  function entry(ref) {
    const key = keyFor(ref);
    if (!cells.has(key)) cells.set(key, { ref, items: [], duties: [] });
    return cells.get(key);
  }
  for (const item of findings) {
    const seen = new Set();
    for (const ref of targets(item)) {
      if (seen.has(keyFor(ref))) continue;
      seen.add(keyFor(ref));
      const cell = entry(ref);
      cell.items.push(item);
      if (!isInput(item)) {
        const sheet = bySheet.get(ref.sheet);
        sheet?.rows.add(ref.row);
        sheet?.flags.add(item.id);
      }
    }
  }
  for (const ref of report.unknownCells ?? []) entry(ref).blank = true;
  for (const s of report.shifts ?? []) for (const ref of s.refs ?? []) entry(ref).duties.push(s);
  return {
    sheets,
    bySheet,
    cells,
    nights: new Map((report.nightCover?.rows ?? []).map((n) => [n.date, n])),
  };
}
export function cellMark(cell) {
  if (!cell) return "";
  if (cell.items.some((item) => item.severity === "error")) return "error";
  if (cell.items.length) return "review";
  return cell.blank ? "blank" : "";
}
export const shiftTime = (s) =>
  localTime(s.startMs) +
  "–" +
  localTime(s.endMs) +
  (localDate(s.startMs) !== localDate(s.endMs) ? " next day" : "");
export function sheetTarget(index, sheet, date) {
  const row = sheet.rowsByDate.get(date);
  if (row != null) {
    for (const column of sheet.compact ?? sheet.all) {
      const ref = refAt(sheet.name, row, column);
      if (index.cells.get(keyFor(ref))?.items.some((i) => !isInput(i))) return ref;
    }
    return refAt(sheet.name, row, sheet.view.dateColumn);
  }
  const first = [...index.cells.values()].find(
    (c) => c.ref.sheet === sheet.name && c.items.some((i) => !isInput(i)),
  );
  return (
    first?.ref ??
    refAt(
      sheet.name,
      Math.min(sheet.header + 1, Math.max(0, sheet.grid.length - 1)),
      sheet.pin ?? 0,
    )
  );
}
// Restrict the DOM for very large record lists. A normal six-month clinical
// rota fits on one continuous page, including notes outside the calendar.
export function sheetWindow(sheet, marks, focus, { full, only }) {
  const compact = sheet.compact && !full && (!focus || sheet.compact.includes(focus.column));
  const columns = compact ? sheet.compact : sheet.all;
  const rows = [];
  for (let r = 0; r < sheet.grid.length; r++)
    if (r !== sheet.header && (!only || marks.rows.has(r))) rows.push(r);
  const cap = 28,
    perPage = Math.min(400, Math.floor(6500 / Math.min(cap, columns.length)));
  const start = Math.floor(Math.max(0, rows.indexOf(focus?.row)) / perPage) * perPage;
  const left = Math.floor(Math.max(0, columns.indexOf(focus?.column)) / cap) * cap;
  const cols = columns.slice(left, left + cap);
  if (left && sheet.pin != null && !cols.includes(sheet.pin)) cols.unshift(sheet.pin);
  return {
    compact: !!compact,
    rows,
    columns,
    visible: rows.slice(start, start + perPage),
    cols,
    start,
    left,
    perPage,
    cap,
  };
}
