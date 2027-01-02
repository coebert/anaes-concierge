import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import { addDaysIso } from "@/features/leave/leave-count";
import { onCallPattern, type OnCallPattern } from "./on-call-pattern";
import type { WorkloadRow } from "./model";

const WEEK_STYLES = [
  "bg-muted text-muted-foreground",
  "bg-primary/15 text-foreground",
  "bg-primary/35 text-foreground",
  "bg-primary/65 text-foreground",
];

export function OnCallPatternMetrics({
  pattern: p,
  consultant,
}: {
  pattern: OnCallPattern;
  consultant: boolean;
}) {
  const n = (count: number | null) => (p.hasRecords && count !== null ? count : "—");
  const roleMetrics =
    consultant || p.general > 0 || p.icu > 0
      ? [
          ["General", n(p.general)],
          ["ICU", n(p.icu)],
          ["Other", n(p.other)],
        ]
      : [];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {[
        ["Planned calls", n(p.planned)],
        ...roleMetrics,
        ["Additional consultant calls", n(p.additional)],
        ["Weekend starts¹", n(p.weekend)],
        ["Max in 7 days¹", n(p.peakSeven)],
        ["Adjusted planned rate", p.rate === null ? "—" : p.rate.toFixed(1)],
      ].map(([label, value]) => (
        <div className="min-w-0 rounded-md border bg-card p-2" key={label}>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-semibold tabular-nums">{value}</p>
        </div>
      ))}
    </div>
  );
}

export default function OnCallPatterns({
  rows,
  invalidRows,
  verify,
}: {
  rows: readonly WorkloadRow[];
  invalidRows: number;
  verify: (date: string) => boolean;
}) {
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState("");
  const patterns = useMemo(
    () => rows.map((row) => ({ row, pattern: onCallPattern(row, invalidRows, verify) })),
    [rows, invalidRows, verify],
  );
  const size = 12;
  const last = Math.max(0, Math.ceil(patterns.length / size) - 1);
  const shown = Math.min(page, last);
  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-3 sm:p-4"
      aria-label="On-call distribution"
    >
      <div>
        <h2 className="font-semibold">On-call distribution and clustering</h2>
        <p className="text-sm text-muted-foreground">
          Compare the timing of rostered on-call starts, not just totals. Staff remain in surname
          order; the display is not a judgement of fairness, contractual obligations or actual
          hours.
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        Planned calls follow the existing workload classification. Additional calls include explicit
        ICU/general consultant evening or night entries marked as additional work. Role totals can
        overlap on a date; ¹weekend (Saturday/Sunday starts) and rolling 7-day maximum count
        distinct planned or explicit additional start dates together. Adjusted planned rates use the
        same dated contract basis as workload equity, per 28 equivalent calendar days.
      </p>
      {patterns.length === 0 ? (
        <p className="text-sm text-muted-foreground">No staff in this view.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {patterns.slice(shown * size, (shown + 1) * size).map(({ row, pattern: p }) => (
            <li key={row.person.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link
                    to="/calendar/staff/$staffId"
                    params={{ staffId: row.person.id }}
                    search={{ date: row.window.start, view: "week" }}
                    className="font-medium text-primary underline"
                  >
                    {row.person.full_name || "Name unavailable"}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {formatDateGB(row.window.start)} – {formatDateGB(row.window.end)}
                    {p.provisional && " · incomplete/uncertain record"}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={expanded === row.person.id}
                  onClick={() => setExpanded(expanded === row.person.id ? "" : row.person.id)}
                >
                  {expanded === row.person.id ? "Hide weeks" : "View weeks"}
                </Button>
              </div>
              <OnCallPatternMetrics pattern={p} consultant={row.person.grade === "consultant"} />
              {p.provisional && (
                <p className="text-xs text-muted-foreground">
                  Observed counts only; missing records are not zero workload. Adjusted rate
                  unavailable.
                </p>
              )}
              {!p.provisional && p.rate === null && (
                <p className="text-xs text-muted-foreground">
                  Adjusted rate unavailable: review the dated job-plan basis.
                </p>
              )}
              {p.hasRecords && (
                <p className="text-xs text-muted-foreground">
                  Latest recorded start {p.latest ? formatDateGB(p.latest) : "—"} · shortest
                  interval between recorded start dates{" "}
                  {p.shortestGap === null ? "—" : p.shortestGap + " calendar day(s)"}. This is not
                  an estimate of rest hours.
                </p>
              )}
              {expanded === row.person.id && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Week of Monday · number of distinct recorded call start dates. Darker = more;
                    dashed = source needs verification; partial = only dates inside the selected
                    in-post period. Select a week to check the underlying staff calendar.
                  </p>
                  <div className="grid grid-cols-3 gap-1 sm:grid-cols-6 lg:grid-cols-9">
                    {p.weeks.map((w) => (
                      <Link
                        key={w.start}
                        to="/calendar/staff/$staffId"
                        params={{ staffId: row.person.id }}
                        search={{ date: w.from, view: "week" }}
                        className={
                          "min-w-0 rounded border p-2 text-center text-xs focus-visible:ring-2 focus-visible:ring-ring " +
                          (w.verify
                            ? "border-dashed border-warning/70 bg-warning-muted"
                            : WEEK_STYLES[Math.min(w.distinct, 3)])
                        }
                        aria-label={
                          formatDateGB(w.start) +
                          ": " +
                          w.distinct +
                          " distinct recorded call start dates" +
                          (w.verify ? "; source needs verification" : "") +
                          (w.from !== w.start || w.to !== addDaysIso(w.start, 6)
                            ? "; partial week"
                            : "")
                        }
                      >
                        <span className="block truncate">{formatDateGB(w.start).slice(0, 5)}</span>
                        <span className="block text-base font-semibold tabular-nums">
                          {p.hasRecords ? w.distinct : "—"}
                        </span>
                        <span className="block">
                          {w.verify
                            ? "Verify"
                            : w.from !== w.start || w.to !== addDaysIso(w.start, 6)
                              ? "Partial"
                              : "starts"}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {last > 0 && (
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={shown === 0}
            onClick={() => {
              setPage(shown - 1);
              setExpanded("");
            }}
          >
            Previous
          </Button>
          <span role="status" className="text-xs text-muted-foreground">
            {shown + 1} of {last + 1}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={shown === last}
            onClick={() => {
              setPage(shown + 1);
              setExpanded("");
            }}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
