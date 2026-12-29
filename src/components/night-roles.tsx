import { Link } from "@tanstack/react-router";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import type { NightReport } from "@/features/duties/night-roles";
import { cn, formatDateGB, formatDateWithWeekdayGB, formatShortDayMonthGB } from "@/lib/utils";
import { addDaysIso } from "@/features/leave/leave-count";

export function NightRoleLine({
  night,
  ending = false,
  verify = false,
  weekly = false,
}: {
  night: NightReport;
  ending?: boolean;
  verify?: boolean;
  weekly?: boolean;
}) {
  const issue = night.concerns.length > 0;
  const notes = night.missing.length ? night.concerns.slice(1) : night.concerns;
  const date = night.date;
  const end = addDaysIso(date, 1);
  const label = ending
    ? "End of night · " + formatShortDayMonthGB(date) + " to " + formatShortDayMonthGB(end)
    : weekly
      ? formatDateWithWeekdayGB(date)
      : "Night of " + formatShortDayMonthGB(date);
  return (
    <div
      className={cn(
        "min-w-0 space-y-1 rounded-lg border px-3 py-2 text-sm",
        issue ? "border-warning/60 bg-warning-muted" : "bg-background",
      )}
    >
      <div className="grid min-w-0 items-start gap-x-3 gap-y-1 md:grid-cols-[minmax(9rem,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Link
          to="/calendar"
          search={{ date, view: "day", late: true }}
          aria-label={"Open night starting " + formatDateWithWeekdayGB(date)}
          className="inline-flex min-h-9 items-center gap-1 font-semibold text-primary underline underline-offset-4"
        >
          {label}
          <ArrowUpRight aria-hidden className="size-4 shrink-0" />
        </Link>
        {(["sho", "spr"] as const).map((role) => (
          <div key={role} className="flex min-w-0 items-baseline gap-2 md:py-2">
            <span className="w-9 shrink-0 text-xs font-semibold text-foreground">
              {role === "sho" ? "SHO" : "SpR"}
            </span>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              {!night[role].length && (
                <strong className="inline-flex items-center gap-1">
                  <TriangleAlert aria-hidden className="size-3.5" />
                  Not listed
                </strong>
              )}
              {night[role].map((p) => (
                <div key={p.id}>
                  {p.name ?? (p.id ? "Assigned · name unavailable" : "Name unavailable")}
                  {p.leaveDates.length > 0 && (
                    <span className="block text-xs font-semibold">
                      Leave · {p.leaveDates.map((d) => formatDateGB(d)).join(", ")}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {(notes.length > 0 || verify) && (
        <p className="flex items-start gap-1 text-xs font-semibold">
          <TriangleAlert aria-hidden className="size-4 shrink-0" />
          <span>{[...notes, ...(verify ? ["Verify this week in CLWRota"] : [])].join(" · ")}</span>
        </p>
      )}
    </div>
  );
}

export function DailyNightRoles({ nights, date }: { nights: NightReport[]; date: string }) {
  return (
    <section aria-label="Night roles on the daily rota" className="space-y-1.5">
      {nights.map((n) => (
        <NightRoleLine key={n.date} night={n} ending={n.date !== date} />
      ))}
      <p className="text-xs text-muted-foreground">
        Night entries before search filters. Check timings, leave and any gaps in CLWRota.
      </p>
    </section>
  );
}
