import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import type { CoverSpecialty } from "@/features/cover-planning/cover-evidence";
import { exposureFor, targetFor, type Exposure, type TrainingTarget } from "./model";

export default function ExposurePanel({
  row,
  specialties,
  targets,
  selectSpecialty,
}: {
  row: Exposure;
  specialties: readonly CoverSpecialty[];
  targets: readonly TrainingTarget[];
  selectSpecialty: (id: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [sort, setSort] = useState("low");
  const items = specialties
    .map((s) => ({ s, e: exposureFor(row, s.id), t: targetFor(targets, row.person, s.id) }))
    .sort((a, b) =>
      sort === "low"
        ? a.e.count - b.e.count || a.s.name.localeCompare(b.s.name)
        : a.s.name.localeCompare(b.s.name),
    );
  const visible = showAll
    ? items
    : items.filter(
        (i) =>
          i.e.count > 0 ||
          (i.t &&
            (i.t.required_sessions > 0 || i.t.required_supervised > 0 || i.t.required_solo > 0)),
      );
  return (
    <section className="space-y-3 rounded-xl border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">Specialty exposure</h2>
          <p className="text-xs text-muted-foreground">
            {row.start <= row.end
              ? formatDateGB(row.start) + " – " + formatDateGB(row.end)
              : "No overlap with recorded placement dates"}{" "}
            · {row.slots.length} linked half-day slots ·{" "}
            {new Set(row.slots.map((s) => s.specialtyId)).size} specialties
          </p>
          <p className="text-xs text-muted-foreground">
            Counts reflect the roster, not attendance or case logs. Current training level only.
          </p>
        </div>
        <Link
          to="/calendar/staff/$staffId"
          params={{ staffId: row.person.id }}
          search={{ date: row.start, view: "week" }}
          className="text-sm text-primary underline"
        >
          Staff calendar
        </Link>
      </div>
      {(!row.datesKnown || row.sourceDays > 0 || row.unresolved > 0 || row.excludedOutside > 0) && (
        <div className="rounded-md border border-warning/40 bg-warning-muted p-2 text-sm">
          Partial evidence: {!row.datesKnown && "placement dates incomplete or outside range; "}
          {row.sourceDays > 0 && row.sourceDays + " source dates to check; "}
          {row.unresolved > 0 && row.unresolved + " unresolved theatre slot(s); "}
          {row.excludedOutside > 0 && row.excludedOutside + " entries outside recorded placement; "}
          low/missing counts do not establish a training gap.
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Sort
          <select
            className="rounded-md border bg-background px-2 min-h-10"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="low">Least recorded first</option>
            <option value="name">Specialty name</option>
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          aria-pressed={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show recorded / targets" : "Include all specialties"}
        </Button>
      </div>
      {!visible.length ? (
        <p className="text-sm text-muted-foreground">
          No linked specialty slots or level targets in this view. Include all specialties to
          explore upcoming lists.
        </p>
      ) : (
        <div className="divide-y rounded-lg border">
          {visible.map(({ s, e, t }) => (
            <div key={s.id} className="p-3 space-y-2">
              <div className="flex flex-wrap justify-between gap-2 items-start">
                <div className="min-w-0">
                  <h3 className="font-medium break-words">{s.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {e.count === 0
                      ? e.provisional
                        ? "No linked slots · evidence incomplete"
                        : "No linked slots recorded"
                      : e.count +
                        " recorded · " +
                        e.supervised +
                        " supervised role · " +
                        e.solo +
                        " solo role"}
                  </p>
                  {e.last && (
                    <p className="text-xs text-muted-foreground">
                      Last linked: {formatDateGB(e.last)} · {e.namedSenior} with named senior
                      reference
                    </p>
                  )}
                  {t &&
                    (t.required_sessions > 0 ||
                      t.required_supervised > 0 ||
                      t.required_solo > 0) && (
                      <p className="text-xs text-muted-foreground">
                        Stored level reference (not period-adjusted): {t.required_sessions} total ·{" "}
                        {t.required_supervised} supervised · {t.required_solo} solo
                      </p>
                    )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {e.count > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-expanded={expanded === s.id}
                      onClick={() => setExpanded(expanded === s.id ? "" : s.id)}
                    >
                      {expanded === s.id ? "Hide slots" : "View slots"}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => selectSpecialty(s.id)}>
                    Find lists
                  </Button>
                </div>
              </div>
              {e.count > 0 && (
                <div
                  className="h-2 rounded-full bg-muted overflow-hidden"
                  role="img"
                  aria-label={
                    e.count + " of " + row.slots.length + " linked slots for this trainee"
                  }
                >
                  <div
                    className="rounded-full bg-primary h-full"
                    style={{ width: (100 * e.count) / row.slots.length + "%" }}
                  />
                </div>
              )}
              {expanded === s.id && <ExposureRecordList key={s.id} slots={e.slots} />}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ExposureRecordList({ slots }: { slots: ReturnType<typeof exposureFor>["slots"] }) {
  const [limit, setLimit] = useState(12);
  return (
    <div className="space-y-2">
      <ul className="divide-y border rounded-md px-2">
        {slots
          .slice()
          .reverse()
          .slice(0, limit)
          .map((s) => (
            <li className="py-2 text-xs flex flex-wrap gap-x-2" key={s.id}>
              <Link
                to="/calendar"
                search={{ date: s.date, view: "day" }}
                className="text-primary underline font-medium"
              >
                {formatDateGB(s.date)} · {s.slot.toUpperCase()}
              </Link>
              <span>{s.role === "other" ? "Role not uniquely classified" : s.role + " role"}</span>
              <span>{s.namedSenior ? "Named senior reference" : "No mapped senior reference"}</span>
              {s.verify && <span className="font-medium">Verify source</span>}
            </li>
          ))}
      </ul>
      {limit < slots.length && (
        <Button variant="outline" size="sm" onClick={() => setLimit(limit + 24)}>
          More slots ({slots.length - limit})
        </Button>
      )}
    </div>
  );
}
