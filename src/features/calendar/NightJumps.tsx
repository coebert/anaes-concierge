import { type RefObject } from "react";
import { Moon } from "lucide-react";
import { formatDateWithWeekdayGB } from "@/lib/utils";
import type { NightReport } from "@/features/duties/night-roles";

export function NightJumps({
  nights,
  grid,
}: {
  nights: NightReport[];
  grid: RefObject<HTMLDivElement | null>;
}) {
  const issues = nights.filter((n) => n.concerns.length);
  if (nights.length <= 1) return null;
  function focus(date: string) {
    const cell = grid.current?.querySelector<HTMLElement>('td[data-night="' + date + '"]');
    if (!cell) return;
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block: "center", inline: "center" });
  }
  if (!issues.length)
    return (
      <p className="rounded-lg bg-muted px-3 py-2 text-sm">
        Separate SHO and SpR entries on all {nights.length} nights shown. Check week status, timings
        and leave separately.
      </p>
    );
  return (
    <details className="rounded-lg border border-warning/50 bg-warning-muted text-sm">
      <summary className="min-h-11 cursor-pointer px-3 py-3 font-semibold">
        <Moon aria-hidden className="mx-1 inline size-4" />
        {issues.length} of {nights.length} {issues.length === 1 ? "night needs" : "nights need"} a
        role check
      </summary>
      <div className="space-y-2 px-3 pb-3">
        <p className="text-xs">
          Checks SHO and SpR entries across all visible dates, regardless of search. Check week
          status, timings and leave separately. Choose a date to go to its night cell.
        </p>
        <div className="grid max-h-60 gap-1 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
          {issues.map((n) => (
            <button
              key={n.date}
              type="button"
              onClick={() => focus(n.date)}
              className="min-h-11 rounded-md border bg-background px-3 py-2 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="block font-semibold text-primary underline">
                {formatDateWithWeekdayGB(n.date)}
              </span>
              <span className="block text-xs">{n.concerns.join(" · ")}</span>
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
