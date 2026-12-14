import { addDays, daysBetween, localMs, plainDate } from "./time.js";

// A draft deliberately includes the preceding night for early-morning cover.
// Only use the export's period when both independent date records agree and
// every mapped duty intersects that period. Unrecognised workbooks keep the
// full observed range. Never change the actual firstDate used for rest checks.
export function draftPeriod(book, imported) {
  if (
    !imported ||
    imported.sheets?.length !== 1 ||
    imported.sheet !== "Generated rota" ||
    book.metadata?.formulaCount !== 0 ||
    !imported.shifts.length ||
    imported.issues.length ||
    imported.unknownCells.length
  )
    return null;
  const grid = (name) => book.sheets.find((s) => s.name === name)?.grid;
  const rota = grid("Generated rota"),
    settings = grid("Settings"),
    readme = grid("Read me");
  if (
    readme?.[0]?.[0] !== "Draft rota" ||
    settings?.[0]?.[0] !== "Setting" ||
    rota?.[0]?.[0] !== "Doctor" ||
    rota[0][10] !== "Service cover" ||
    rota.length !== imported.shifts.length + 1
  )
    return null;
  const one = (rows, key) => {
    const matches = rows.filter((row) => row?.[0] === key);
    return matches.length === 1 ? matches[0][1] : null;
  };
  try {
    const start = plainDate(one(settings, "startDate")),
      end = plainDate(one(settings, "endDate"));
    if (
      end < start ||
      daysBetween(start, end) >= 182 ||
      one(readme, "Period") !== start + " to " + end
    )
      return null;
    const from = localMs(start, "00:00"),
      until = localMs(addDays(end, 1), "00:00");
    if (!imported.shifts.every((s) => s.endMs > from && s.startMs < until)) return null;
    return { start, end };
  } catch {
    return null;
  }
}

// Retain explicit date changes. Adding a second worksheet restores automatic
// boundaries to the full range of the combined data.
export function initialCheckDates(next, previous, options = {}) {
  const defaults = (value) => ({
    windowStart: value?.draftPeriod?.start ?? value?.firstDate ?? "",
    windowEnd: value?.draftPeriod?.end ?? value?.lastDate ?? "",
  });
  const old = defaults(previous),
    result = defaults(next);
  for (const key of ["windowStart", "windowEnd"]) {
    if (previous && options[key] && options[key] !== old[key]) result[key] = options[key];
  }
  return result;
}
