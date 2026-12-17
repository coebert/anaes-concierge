import { Temporal } from "@js-temporal/polyfill";
export const ZONE = "Europe/London";
// The solver revisits the same instants and calendar boundaries for each
// candidate. Cache only scalar calendar conversions, never people, duties
// or result arrays. Keep Temporal as the authority for UK clock changes.
function cachedConversion(convert) {
  const values = new Map();
  return (first, second) => {
    if (typeof first !== "number" && (typeof first !== "string" || first.length > 24))
      return convert(first, second);
    if (
      second !== undefined &&
      typeof second !== "number" &&
      (typeof second !== "string" || second.length > 24)
    )
      return convert(first, second);
    const key = second === undefined ? first : JSON.stringify([first, second]);
    if (values.has(key)) return values.get(key);
    const value = convert(first, second);
    if (values.size >= 4096) values.clear();
    values.set(key, value);
    return value;
  };
}

export function plainDate(value) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw Error("Invalid Excel date");
    value = value.toISOString().slice(0, 10);
  }
  if (typeof value !== "string") throw Error("Use an ISO or British calendar date.");
  const text = value.trim();
  const uk = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = uk ? uk[3] + "-" + uk[2].padStart(2, "0") + "-" + uk[1].padStart(2, "0") : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso))
    throw Error("Dates must include the year, e.g. 14/12/2026.");
  const date = Temporal.PlainDate.from(iso, { overflow: "reject" });
  if (date.year < 2000 || date.year > 2100)
    throw Error("Rota dates must be between 2000 and 2100.");
  return date.toString();
}
export const addDays = cachedConversion((date, days) =>
  Temporal.PlainDate.from(date).add({ days }).toString(),
);
export const dayNumber = cachedConversion((date) => Temporal.PlainDate.from(date).dayOfWeek);
export const daysBetween = cachedConversion(
  (a, b) =>
    Temporal.PlainDate.from(a).until(Temporal.PlainDate.from(b), { largestUnit: "days" }).days,
);
export function clock(value) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime()) || value.getUTCSeconds() || value.getUTCMilliseconds())
      throw Error("Use whole minutes for Excel duty times.");
    return value.toISOString().slice(11, 16);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || value >= 1)
      throw Error("Excel times must be fractions of one day.");
    const minutes = Math.round(value * 1440);
    if (minutes >= 1440 || Math.abs(minutes - value * 1440) > 0.00001)
      throw Error("Use whole minutes for Excel duty times.");
    return (
      String(Math.floor(minutes / 60)).padStart(2, "0") +
      ":" +
      String(minutes % 60).padStart(2, "0")
    );
  }
  if (typeof value !== "string") throw Error("A start and finish time are required.");
  const match = /^(\d{1,2}):(\d{2})(?::00)?$/.exec(value.trim());
  if (!match || +match[1] > 23 || +match[2] > 59) throw Error("Use a 24-hour time such as 08:00.");
  return match[1].padStart(2, "0") + ":" + match[2];
}
export const localMs = cachedConversion((date, time) => {
  const d = Temporal.PlainDate.from(date),
    t = Temporal.PlainTime.from(clock(time));
  try {
    return Temporal.ZonedDateTime.from(
      { timeZone: ZONE, year: d.year, month: d.month, day: d.day, hour: t.hour, minute: t.minute },
      { disambiguation: "reject" },
    ).epochMilliseconds;
  } catch {
    throw Error(
      "This local time is ambiguous or does not exist when UK clocks change. Use an explicit-offset timestamp.",
    );
  }
});
export function timestamp(date, time) {
  if (
    typeof time === "string" &&
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})(?:\[Europe\/London\])?$/.test(time.trim())
  ) {
    const instant = Temporal.Instant.from(time.trim().replace("[Europe/London]", ""));
    if (instant.toZonedDateTimeISO(ZONE).toPlainDate().toString() !== date)
      throw Error("The timestamp and date column disagree.");
    return instant.epochMilliseconds;
  }
  return localMs(date, time);
}
export function shiftTimes({ date, start, end, endDate }) {
  const first = plainDate(date);
  // Excel emits time-only values against 1899 or 1904. Honour real dated
  // timestamps and never silently trim an explicit next-day finish.
  const dated = (v) => (v instanceof Date && v.getUTCFullYear() >= 2000 ? plainDate(v) : null);
  const startDay = dated(start),
    finishDay = dated(end);
  if (
    (startDay && startDay !== first) ||
    (finishDay && endDate && finishDay !== plainDate(endDate))
  )
    throw Error("The Excel timestamp and date column disagree.");
  const startMs = timestamp(first, start);
  let last = endDate ? plainDate(endDate) : (finishDay ?? first);
  if (!endDate && typeof end === "string" && /^\d{4}-\d{2}-\d{2}T/.test(end))
    last = plainDate(
      Temporal.Instant.from(end.replace("[Europe/London]", ""))
        .toZonedDateTimeISO(ZONE)
        .toPlainDate()
        .toString(),
    );
  let endMs = timestamp(last, end);
  if (!endDate && !finishDay && endMs <= startMs && !/^\d{4}-\d{2}-\d{2}T/.test(String(end)))
    endMs = timestamp(addDays(first, 1), end);
  if (endMs <= startMs || endMs - startMs > 48 * 3600000)
    throw Error("Finish must follow start, with a duty period of no more than 48 hours.");
  return { startMs, endMs, date: first };
}
export const localDate = cachedConversion((ms) =>
  Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(ZONE).toPlainDate().toString(),
);
export const localTime = cachedConversion((ms) =>
  Temporal.Instant.fromEpochMilliseconds(ms)
    .toZonedDateTimeISO(ZONE)
    .toPlainTime()
    .toString({ smallestUnit: "minute" }),
);
const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});
export const formatTime = (ms) => formatter.format(new Date(ms));
export function datesTouched(start, end) {
  const dates = [];
  for (let date = localDate(start); localMs(date, "00:00") < end; date = addDays(date, 1)) {
    if (localMs(addDays(date, 1), "00:00") > start) dates.push(date);
    if (dates.length > 367) throw Error("Date range is too large.");
  }
  return dates;
}
export function nightHours(start, end) {
  let total = 0;
  for (
    let date = addDays(localDate(start), -1);
    localMs(date, "00:00") < end;
    date = addDays(date, 1)
  ) {
    const a = localMs(date, "23:00"),
      b = localMs(addDays(date, 1), "06:00");
    total += Math.max(0, Math.min(end, b) - Math.max(start, a));
  }
  return total / 3600000;
}
export function weekendKeys(start, end) {
  const keys = new Set();
  for (const date of datesTouched(start, end)) {
    const day = dayNumber(date);
    if (day === 6 || day === 7) {
      const saturday = day === 6 ? date : addDays(date, -1),
        a = localMs(saturday, "00:01"),
        b = localMs(addDays(saturday, 2), "00:00");
      if (start < b && end > a) keys.add(saturday);
    }
  }
  return [...keys];
}
export function unionIntervals(intervals) {
  const sorted = intervals
      .filter((p) => p[1] > p[0])
      .map((p) => [...p])
      .sort((a, b) => a[0] - b[0]),
    out = [];
  for (const current of sorted) {
    const last = out.at(-1);
    if (last && current[0] <= last[1]) last[1] = Math.max(last[1], current[1]);
    else out.push(current);
  }
  return out;
}
