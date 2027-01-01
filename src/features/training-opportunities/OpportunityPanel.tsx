import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import type { Opportunity, OpportunityState } from "./model";

const labels: Record<OpportunityState, string> = {
  discuss: "For discussion",
  check: "Check first",
  rostered: "Already rostered",
  conflict: "Recorded conflict",
};
const tones: Record<OpportunityState, string> = {
  discuss: "bg-primary/10 text-primary",
  check: "bg-warning-muted",
  rostered: "bg-muted",
  conflict: "bg-destructive/10 text-destructive",
};
export default function OpportunityPanel({
  rows,
  specialty,
}: {
  rows: readonly Opportunity[];
  specialty: string;
}) {
  const [filter, setFilter] = useState<OpportunityState | "all">("all");
  const [limit, setLimit] = useState(12);
  const filtered = rows.filter((r) => filter === "all" || r.state === filter);
  return (
    <section
      id="upcoming-training-lists"
      className="rounded-xl border bg-card p-3 sm:p-4 space-y-3 scroll-mt-24"
    >
      <div>
        <h2 className="font-semibold">Upcoming lists · {specialty}</h2>
        <p className="text-xs text-muted-foreground">
          Discussion prompts only. Confirm educational suitability, consent, credentials, rest,
          staffing and supervision before any change. A named senior is not a confirmed supervisor.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filter upcoming lists">
        {(["all", "discuss", "check", "rostered", "conflict"] as const).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={filter === k ? "default" : "outline"}
            aria-pressed={filter === k}
            onClick={() => {
              setFilter(k);
              setLimit(12);
            }}
          >
            {k === "all" ? "All lists" : labels[k]} ·{" "}
            {k === "all" ? rows.length : rows.filter((r) => r.state === k).length}
          </Button>
        ))}
      </div>
      {!filtered.length ? (
        <p className="text-sm text-muted-foreground">
          No matching recorded lists. Check source coverage and filters; this does not prove no
          opportunity exists.
        </p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {filtered.slice(0, limit).map((r) => (
            <article key={r.session.id} className="rounded-lg border p-3 space-y-2">
              <div className="flex flex-wrap gap-1 justify-between items-center">
                <Link
                  to="/calendar"
                  search={{ date: r.session.session_date, view: "day" }}
                  className="font-medium text-primary text-sm underline"
                >
                  {formatDateGB(r.session.session_date)} · {r.session.session.toUpperCase()}
                </Link>
                <span className={"rounded-md px-2 py-1 text-xs font-medium " + tones[r.state]}>
                  {labels[r.state]}
                </span>
              </div>
              <p className="text-sm font-medium">
                {r.specialty} · {r.theatre}
              </p>
              <p className="text-xs">
                Named consultant/SAS: {r.seniors.length ? r.seniors.join(", ") : "None mapped"}
              </p>
              {r.otherTrainees.length > 0 && (
                <p className="text-xs">Other linked trainees: {r.otherTrainees.join(", ")}</p>
              )}
              <ul className="text-xs text-muted-foreground list-disc list-inside space-y-1">
                {r.reasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
      {filtered.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + 24)}>
          Show more ({filtered.length - limit} remaining)
        </Button>
      )}
    </section>
  );
}
