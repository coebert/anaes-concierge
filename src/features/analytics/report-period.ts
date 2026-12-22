import { addDaysIso, addYearsIso, isValidIsoDate } from "@/features/leave/leave-count";
import { formatDateGB, londonHourOfDay } from "@/lib/utils";

export type Period = "year" | "twoYears" | "twelveWeeks" | "ninetyDays";

// London is on GMT or BST throughout these reports. At 00:00 UTC the
// local hour is the offset at the start of that day, including clock changes.
function midnight(day: string) {
  const utc = new Date(day + "T00:00:00Z");
  utc.setUTCHours(-londonHourOfDay(utc));
  return utc.toISOString();
}

export function reportPeriod(end: string, kind: Period) {
  if (!isValidIsoDate(end)) throw new RangeError("Invalid report date");
  const start =
    kind === "ninetyDays"
      ? addDaysIso(end, -89)
      : kind === "twelveWeeks"
        ? addDaysIso(end, -83)
        : addDaysIso(addYearsIso(end, kind === "year" ? -1 : -2), 1);
  return {
    start,
    end,
    from: midnight(start),
    until: midnight(addDaysIso(end, 1)),
    label: formatDateGB(start) + " to " + formatDateGB(end),
  };
}

export function clipToPeriod<
  T extends {
    start_date: string;
    end_date: string;
    half_day_start?: string | null;
    half_day_end?: string | null;
  },
>(spans: T[], period: Pick<ReturnType<typeof reportPeriod>, "start" | "end">) {
  return spans.flatMap((span) => {
    const start_date = span.start_date < period.start ? period.start : span.start_date;
    const end_date = span.end_date > period.end ? period.end : span.end_date;
    return start_date <= end_date
      ? [
          {
            ...span,
            start_date,
            end_date,
            ...(start_date === span.start_date ? {} : { half_day_start: null }),
            ...(end_date === span.end_date ? {} : { half_day_end: null }),
          },
        ]
      : [];
  });
}
