import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import { buildChangeTimeline, type ChangeBucket } from "./change-timeline";
import type { LastMinuteChangeRow } from "./last-minute-changes.functions";

const PAGE_SIZE = 12;
const categories = [
  { key: "added", label: "Added", color: "bg-emerald-600 dark:bg-emerald-500" },
  { key: "updated", label: "Updated", color: "bg-amber-500 dark:bg-amber-400" },
  { key: "removed", label: "Removed", color: "bg-rose-600 dark:bg-rose-500" },
  { key: "other", label: "Other", color: "bg-slate-500" },
] as const;

export function ChangeTimeline({
  rows,
  start,
  end,
  onSelect,
}: {
  rows: readonly LastMinuteChangeRow[];
  start: string;
  end: string;
  onSelect: (bucket: ChangeBucket) => void;
}) {
  const timeline = useMemo(() => buildChangeTimeline(rows, start, end), [rows, start, end]);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil((timeline?.buckets.length ?? 0) / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = timeline?.buckets.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE) ?? [];
  return (
    <Card role="region" aria-labelledby="change-timeline-heading">
      <CardHeader>
        <CardTitle id="change-timeline-heading" role="heading" aria-level={2} className="text-base">
          Change timeline
        </CardTitle>
        <CardDescription>
          Recorded changes by affected session date. Only events captured by the 24/48-hour audit
          are included; a blank period does not prove there were no rota changes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!timeline ? (
          <p role="alert" className="text-sm text-destructive">
            The timeline could not be reconciled with the selected range.
          </p>
        ) : timeline.buckets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No audit events returned for this selection.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <strong>{timeline.total}</strong> recorded events · grouped by{" "}
                {timeline.granularity}
              </span>
              <span className="text-muted-foreground">Select a row for event details</span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {categories.map((category) => (
                <span className="inline-flex items-center gap-1.5" key={category.key}>
                  <span className={"h-2.5 w-2.5 rounded-sm " + category.color} aria-hidden="true" />
                  {category.label}
                </span>
              ))}
            </div>
            <ul className="space-y-2">
              {visible.map((bucket) => (
                <li key={bucket.start}>
                  <button
                    type="button"
                    className="w-full rounded-lg border px-3 py-3 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => onSelect(bucket)}
                  >
                    <span className="flex flex-wrap justify-between gap-2 text-sm font-medium">
                      <span>
                        {formatDateGB(bucket.start)}
                        {bucket.end !== bucket.start && " – " + formatDateGB(bucket.end)}
                      </span>
                      <span className="tabular-nums">
                        {bucket.total} event{bucket.total === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span
                      className="mt-2 flex h-3 w-full overflow-hidden rounded bg-muted"
                      aria-hidden="true"
                    >
                      {categories.map((category) =>
                        bucket[category.key] > 0 ? (
                          <span
                            key={category.key}
                            className={category.color}
                            style={{ width: (100 * bucket[category.key]) / timeline.peak + "%" }}
                          />
                        ) : null,
                      )}
                    </span>
                    <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {categories.map((category) => (
                        <span key={category.key}>
                          {category.label}:{" "}
                          <span className="tabular-nums">{bucket[category.key]}</span>
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  Previous
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  Page {current + 1} of {pages}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  disabled={current === pages - 1}
                  onClick={() => setPage(current + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
