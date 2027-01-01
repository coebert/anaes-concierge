import { Button } from "@/components/ui/button";
import { compareBySurname } from "@/lib/name-sort";
import { exposureFor, type Exposure } from "./model";
import { useState } from "react";

export default function CohortPanel({
  rows,
  specialtyId,
  specialtyName,
  selected,
  select,
}: {
  rows: readonly Exposure[];
  specialtyId: string;
  specialtyName: string;
  selected: string;
  select: (id: string) => void;
}) {
  const [level, setLevel] = useState("all");
  const levels = [
    ...new Set(rows.map((r) => r.person.training_level).filter((s): s is string => !!s)),
  ].sort();
  const items = rows
    .filter((r) => level === "all" || r.person.training_level === level)
    .map((row) => ({ row, e: exposureFor(row, specialtyId) }))
    .sort(
      (a, b) =>
        compareBySurname(a.row.person.full_name, b.row.person.full_name) ||
        a.row.person.id.localeCompare(b.row.person.id),
    );
  const largest = Math.max(1, ...items.map((i) => i.e.count));
  return (
    <section className="rounded-xl border bg-card p-3 sm:p-4 space-y-3">
      <div className="flex justify-between flex-wrap items-end gap-2">
        <div>
          <h2 className="font-semibold">Cohort view · {specialtyName}</h2>
          <p className="text-xs text-muted-foreground">
            Recorded half-day counts, not adjusted for LTFT, leave, rotation length or prior
            experience.
          </p>
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Training level
          <select
            className="min-h-10 px-2 border rounded-md bg-background"
            value={level}
            onChange={(e) => setLevel(e.target.value)}
          >
            <option value="all">All levels</option>
            {levels.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
      </div>
      {!items.length && <p className="text-sm">No matching current trainees.</p>}
      <div className="divide-y">
        {items.map(({ row, e }) => (
          <div
            key={row.person.id}
            className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center py-2"
          >
            <div>
              <p className="font-medium text-sm">{row.person.full_name || "Name unavailable"}</p>
              <p className="text-xs text-muted-foreground">
                {row.person.training_level || "Level unknown"}
                {e.provisional ? " · partial evidence" : ""}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs">
                {e.count
                  ? e.count + " recorded (" + e.supervised + " supervised role)"
                  : e.provisional
                    ? "No linked entries · uncertain"
                    : "No linked entries recorded"}
              </p>
              <div
                className="h-2 rounded-full bg-muted overflow-hidden"
                role="img"
                aria-label={e.count + " recorded on scale to " + largest}
              >
                <div
                  className="bg-primary h-full rounded-full"
                  style={{ width: (100 * e.count) / largest + "%" }}
                />
              </div>
            </div>
            <Button
              size="sm"
              variant={selected === row.person.id ? "secondary" : "outline"}
              onClick={() => select(row.person.id)}
            >
              {selected === row.person.id ? "Selected" : "Review trainee"}
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
