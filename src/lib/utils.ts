import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/* ----------------------------------------------------------------------------
 * Date normalisation
 *
 * The app stores rota / leave / job-plan dates as plain `YYYY-MM-DD` strings.
 * `new Date("YYYY-MM-DD")` parses as UTC midnight, which shifts the displayed
 * day in any non-UTC timezone. Likewise, `new Date().toISOString().slice(0,10)`
 * returns the UTC date, not the user's local date.
 *
 * Always use the helpers below for parsing, comparing, and formatting these
 * plain date values so they render consistently regardless of timezone.
 * -------------------------------------------------------------------------- */

const PLAIN_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse a plain `YYYY-MM-DD` string (or full ISO timestamp, or Date) into a
 * `Date` anchored at LOCAL midnight. Returns `null` for invalid/empty input.
 *
 * Use this whenever you need a `Date` object from a database date column.
 */
export function parseDateLocal(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (PLAIN_DATE_RE.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  // Full ISO timestamp (with time/zone) — let the runtime parse it.
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Convert a `Date` to a `YYYY-MM-DD` string using LOCAL calendar fields.
 * Use this instead of `date.toISOString().slice(0, 10)` for plain dates.
 */
export function toISODateLocal(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** Today as a local `YYYY-MM-DD` string. */
export function todayISO(): string {
  return toISODateLocal(new Date());
}

/** Today + `days` as a local `YYYY-MM-DD` string. */
export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toISODateLocal(d);
}

/**
 * Format a date (Date or `YYYY-MM-DD` / ISO string) as `DD/MM/YYYY` (British).
 * Returns `"—"` for null/undefined/invalid input. Timezone-safe.
 */
export function formatDateGB(value: Date | string | null | undefined): string {
  const d = parseDateLocal(value);
  if (!d) return "—";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Format a date as a long British label with the numeric date always in
 * DD/MM/YYYY, e.g. "Monday, 26/05/2026". Returns `"—"` for invalid input.
 * Timezone-safe.
 */
export function formatDateLongGB(value: Date | string | null | undefined): string {
  const d = parseDateLocal(value);
  if (!d) return "—";
  const wd = d.toLocaleDateString("en-GB", { weekday: "long" });
  return `${wd}, ${formatDateGB(d)}`;
}

/**
 * Format a date as a short weekday + DD/MM/YYYY, e.g. "Mon 26/05/2026".
 */
export function formatDateWithWeekdayGB(value: Date | string | null | undefined): string {
  const d = parseDateLocal(value);
  if (!d) return "—";
  const wd = d.toLocaleDateString("en-GB", { weekday: "short" });
  return `${wd} ${formatDateGB(d)}`;
}

/**
 * Format a timestamp (Date or ISO string) as `DD/MM/YYYY, HH:mm` (British).
 * Returns `"—"` for invalid input. Uses the user's local timezone for the
 * time portion; the date portion is timezone-safe via `parseDateLocal` for
 * plain-date input and via en-GB locale rules for ISO timestamps.
 */
export function formatDateTimeGB(value: Date | string | null | undefined): string {
  if (value == null || value === "") return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Month + year label, e.g. "May 2026" (no day, so no DD/MM ambiguity).
 * Pass `timeZone` to pin the calendar used (e.g. "UTC" for YYYY-MM keys).
 */
export function formatMonthYearGB(value: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone }).format(
    value,
  );
}

/** Short day label for a `YYYY-MM-DD` date, e.g. "Mon 2 Nov" (UTC-pinned). */
export function formatShortDayMonthGB(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`));
}

let londonDayFormatter: Intl.DateTimeFormat | undefined;
let londonHourFormatter: Intl.DateTimeFormat | undefined;
/** Calendar date in Europe/London as `YYYY-MM-DD` (not a display string). */
export function londonDateISO(now: Date = new Date()): string {
  return (londonDayFormatter ??= new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })).format(now);
}
/** Current hour 0–23 in Europe/London. */
export function londonHourOfDay(now: Date = new Date()): number {
  return (
    Number(
      (londonHourFormatter ??= new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        hour: "2-digit",
        hour12: false,
      })).format(now),
    ) % 24
  );
}

/* ----------------------------------------------------------------------------
 * Name parsing
 * -------------------------------------------------------------------------- */

const TITLE_TOKENS = new Set([
  "dr",
  "dr.",
  "mr",
  "mr.",
  "mrs",
  "mrs.",
  "ms",
  "ms.",
  "miss",
  "prof",
  "prof.",
  "professor",
  "mx",
  "mx.",
  "sir",
  "dame",
]);

/** Split a single "full name" string into title / first name / surname. */
export function splitName(full: string | null | undefined): {
  title: string;
  firstName: string;
  surname: string;
} {
  const raw = (full ?? "").trim();
  if (!raw) return { title: "", firstName: "", surname: "" };
  if (raw.includes(",")) {
    const [last, rest] = raw.split(",", 2).map((s) => s.trim());
    const parts = (rest ?? "").split(/\s+/).filter(Boolean);
    let title = "";
    if (parts.length && TITLE_TOKENS.has(parts[0].toLowerCase())) {
      title = parts.shift()!;
    }
    return { title, firstName: parts.join(" "), surname: last };
  }
  const parts = raw.split(/\s+/);
  let title = "";
  if (parts.length > 1 && TITLE_TOKENS.has(parts[0].toLowerCase())) {
    title = parts.shift()!;
  }
  if (parts.length === 0) return { title, firstName: "", surname: "" };
  if (parts.length === 1) return { title, firstName: "", surname: parts[0] };
  const surname = parts.pop()!;
  return { title, firstName: parts.join(" "), surname };
}

/** Compose title / first / surname back into a single full-name string. */
export function composeName(parts: {
  title?: string;
  firstName?: string;
  surname?: string;
}): string {
  return [parts.title, parts.firstName, parts.surname]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/** Extract surname (last word) from a full name. */
export function getSurname(fullName: string | null | undefined): string {
  if (!fullName) return "";
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1] || fullName;
}

/**
 * Compare two full-name strings alphabetically by surname (A→Z).
 * Falls back to the full name for stable ordering when surnames tie.
 * Use this everywhere staff names are listed in the UI.
 */
export function compareBySurnameAsc(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  const aSurname = getSurname(a).toLowerCase();
  const bSurname = getSurname(b).toLowerCase();
  const bySurname = aSurname.localeCompare(bSurname);
  if (bySurname !== 0) return bySurname;
  return (a ?? "").toLowerCase().localeCompare((b ?? "").toLowerCase());
}
