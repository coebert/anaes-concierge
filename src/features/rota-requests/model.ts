import { z } from "zod";
import { plainDate, clock, localDate } from "../rota-checker/time.js";

export const types = {
  annual_leave: "Annual leave",
  study_leave: "Study leave",
  not_on_call: "Not on call",
} as const;
export type Kind = keyof typeof types;
export const londonToday = (): string => localDate(Date.now());
const date = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine((d) => {
    try {
      return plainDate(d) === d;
    } catch {
      return false;
    }
  });
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .nullable();
const row = z
  .object({
    kind: z.enum(["annual_leave", "study_leave", "not_on_call"]),
    start_date: date,
    end_date: date,
    study_start: time,
    study_end: time,
  })
  .strict();
export type Entry = z.infer<typeof row>;
export const submission = z
  .object({ staffId: z.string().uuid(), entries: z.array(row).min(1).max(50) })
  .strict();
export const emptyEntry = (): Entry => ({
  kind: "annual_leave",
  start_date: "",
  end_date: "",
  study_start: null,
  study_end: null,
});
export function problem(entries: Entry[], today: string, existing: Entry[] = []): string {
  if (entries.length < 1 || entries.length > 50)
    return "Submit between 1 and 50 requests at a time.";
  for (const [i, r] of entries.entries()) {
    const label = "Row " + (i + 1) + " · ";
    if (!row.safeParse(r).success) return label + "Choose valid dates and times.";
    if (r.start_date < today) return label + "Choose today or a future date.";
    if (
      r.end_date < r.start_date ||
      (Date.parse(r.end_date) - Date.parse(r.start_date)) / 86400000 > 365
    )
      return label + "Use 1–366 consecutive days, with the end on or after the start.";
    if (
      (r.study_start !== null || r.study_end !== null) &&
      (r.kind !== "study_leave" || !r.study_start || !r.study_end || r.study_start >= r.study_end)
    )
      return label + "Set both study times with the finish after the start, or leave both blank.";
    if (
      [...entries.slice(0, i), ...existing].some(
        (o) =>
          o.start_date <= r.end_date &&
          o.end_date >= r.start_date &&
          (o.kind === r.kind || (o.kind !== "not_on_call" && r.kind !== "not_on_call")),
      )
    )
      return (
        label +
        "Overlaps another leave request or repeats a preference. Check the dates or withdraw the earlier request."
      );
  }
  return "";
}
export function parseList(value: string): Entry[] {
  const rows = value.split(/\r?\n/).filter((x) => x.trim());
  if (rows.length > 51 || value.length > 12000) throw Error("Paste up to 50 rows.");
  if (/^(type|kind|request)\s*[\t,]/i.test(rows[0] ?? "")) rows.shift();
  if (!rows.length) throw Error("Paste at least one request.");
  return rows.map((line, i) => {
    const cells = line.split(line.includes("\t") ? "\t" : ",").map((x) => x.trim());
    const [name = "", start, end, a, b] = cells;
    const sets: Record<Kind, string[]> = {
      annual_leave: ["annualleave", "annual", "al"],
      study_leave: ["studyleave", "study", "sl"],
      not_on_call: ["notoncall", "noc", "nooncall"],
    };
    const kind = (Object.keys(sets) as Kind[]).find((k) =>
      sets[k].includes(name.toLowerCase().replace(/[\s_-]/g, "")),
    );
    try {
      if (!kind || cells.length > 5 || !start) throw Error();
      return {
        kind,
        start_date: plainDate(start),
        end_date: plainDate(end || start),
        study_start: a ? clock(a) : null,
        study_end: b ? clock(b) : null,
      };
    } catch {
      throw Error(
        "Pasted row " +
          (i + 1) +
          " could not be read. Use type, start date, end date and optional study times. Include four-digit years.",
      );
    }
  });
}
