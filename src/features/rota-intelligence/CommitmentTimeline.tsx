import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import { slotNames } from "@/features/duties/display";
import { SLOTS, type DayReview } from "./model";

export default function CommitmentTimeline({
  days,
  verified,
}: {
  days: readonly DayReview[];
  verified: (date: string) => boolean;
}) {
  const [range, setRange] = useState(14),
    [onlyConcerns, setOnlyConcerns] = useState(false);
  const selected = days.slice(0, range);
  const visible = selected.filter(
    (d) => !onlyConcerns || d.concerns.length > 0 || !verified(d.date),
  );
  return (
    <section className="rounded-xl border bg-card p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <h2 className="font-semibold">Upcoming commitments</h2>
          <p className="text-xs text-muted-foreground">
            Recorded primary, attending and supervisory references; not actual attendance or
            availability.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[7, 14, 28].map((n) => (
            <Button
              key={n}
              variant={range === n ? "default" : "outline"}
              size="sm"
              className="min-h-11 sm:min-h-8"
              aria-pressed={range === n}
              onClick={() => setRange(n)}
            >
              {n} days
            </Button>
          ))}
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="min-h-11 h-auto whitespace-normal text-left sm:min-h-8"
        aria-pressed={onlyConcerns}
        onClick={() => setOnlyConcerns((v) => !v)}
      >
        {onlyConcerns ? "Show all dates" : "Show dates needing attention"}
      </Button>
      {!visible.length ? (
        <p className="text-sm">
          No matching recorded concerns or unverified dates within this display window. This is not
          a compliance determination.
        </p>
      ) : (
        <div className="divide-y rounded-lg border px-3">
          {visible.map((d) => (
            <article key={d.date} className="py-3 space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <Link
                  to="/me"
                  search={{ date: d.date }}
                  className="font-medium text-primary underline"
                >
                  {formatDateGB(d.date)}
                </Link>
                {!verified(d.date) && (
                  <span className="text-xs rounded bg-warning-muted px-2 py-1">Verify source</span>
                )}
              </div>
              {d.nightEnding && (
                <p className="text-xs font-medium">Night duty ending (started previous date)</p>
              )}
              {SLOTS.some((s) => d.slots[s].length) ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {SLOTS.filter((s) => d.slots[s].length).map((s) => (
                    <div key={s} className="rounded-md bg-muted/40 p-2 text-sm">
                      <p className="font-medium">{slotNames[s]}</p>
                      {d.slots[s].map((r, i) => (
                        <p className="text-xs mt-1 break-words" key={i}>
                          {r.label} · {r.relationship}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No duty entries recorded. Not confirmation of time off.
                </p>
              )}
              {(d.approvedHalves.length > 0 || d.pendingHalves.length > 0) && (
                <p className="text-xs">
                  {d.approvedHalves.length > 0 &&
                    "Approved leave · " +
                      d.approvedHalves.map((s) => s.toUpperCase()).join("/")}{" "}
                  {d.pendingHalves.length > 0 &&
                    "Pending leave · " + d.pendingHalves.map((s) => s.toUpperCase()).join("/")}
                </p>
              )}
              {d.concerns.length > 0 && (
                <ul className="space-y-1 rounded-md bg-warning-muted border border-warning/40 p-2 text-xs">
                  {d.concerns.map((c) => (
                    <li key={c.slot + "|" + c.kind}>
                      <strong>{slotNames[c.slot]}:</strong> {c.text}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
