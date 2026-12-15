import { isValidIsoDate } from "@/features/leave/leave-count";
import { londonDateISO, parseDateLocal } from "@/lib/utils";

export type ViewMode = "day" | "week" | "month";

export function calendarDate(raw: unknown) {
  // Leave headroom for a week spilling into the adjacent year.
  return isValidIsoDate(raw) && raw >= "1001-01-01" && raw <= "9998-12-31" ? raw : undefined;
}

export function calendarSearch(raw: Record<string, unknown>): {
  date?: string;
  view?: ViewMode;
  late?: boolean;
} {
  const view = raw.view;
  return {
    date: calendarDate(raw.date),
    late: raw.late === true ? true : undefined,
    view: view === "week" || view === "month" || view === "day" ? view : undefined,
  };
}

export function rotaDay(date?: string) {
  return parseDateLocal(calendarDate(date) ?? londonDateISO())!;
}
