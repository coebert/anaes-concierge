import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { formatDateGB } from "@/lib/utils";
import { addDaysIso } from "@/features/leave/leave-count";
import { dutyName, slotNames } from "@/features/duties/display";
import type { MatrixDuty, MatrixPerson, MatrixLeave } from "./matrix";
import CoverFinder from "./CoverFinder";
import { Button } from "@/components/ui/button";

type Props = {
  people: MatrixPerson[];
  personId: string;
  onChange: (id: string) => void;
  duties: MatrixDuty[];
  start: string;
  end: string;
  uncertain: boolean;
  commitments: ReadonlyMap<string, MatrixDuty[]>;
  leave: ReadonlyMap<string, MatrixLeave[]>;
  verify: (date: string) => boolean;
  today: string;
};

export default function NamedAbsence({
  people,
  personId,
  onChange,
  duties,
  start,
  end,
  uncertain,
  commitments,
  leave,
  verify,
  today,
}: Props) {
  const [selected, setSelected] = useState("");
  const original = people.find((p) => p.id === personId);
  const affected = (
    commitments.get(personId) ?? duties.filter((d) => d.staff_id === personId)
  ).filter(
    (d) =>
      (d.session_date >= start && d.session_date <= end) ||
      (d.session === "night" && d.session_date === addDaysIso(start, -1)),
  );
  const target = affected.find((d) => d.id === selected && d.staff_id === personId);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div>
        <h2 className="font-semibold">Named absence · affected duties</h2>
        <p className="text-sm text-muted-foreground">
          Select a member of staff to review duties in this date range. This is a hypothetical
          review; nothing is changed.
        </p>
      </div>
      <label className="block text-sm font-medium" htmlFor="absence-person">
        Staff member
      </label>
      <select
        id="absence-person"
        className="min-h-11 w-full rounded-md border bg-background px-2 text-sm sm:max-w-md"
        value={personId}
        onChange={(event) => {
          onChange(event.target.value);
          setSelected("");
        }}
      >
        <option value="">Choose a staff member</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.full_name || "Name unavailable"} · {p.grade}
          </option>
        ))}
      </select>
      {personId && (
        <div className="space-y-2">
          <p className="text-sm font-medium">
            {affected.length} recorded duty {affected.length === 1 ? "entry" : "entries"} in range
          </p>
          {uncertain && (
            <p role="status" className="rounded bg-warning-muted p-2 text-sm">
              Import or publication evidence requires verification. The list may be incomplete;
              confirm in CLWRota.
            </p>
          )}
          {affected.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No duty entries recorded for this range. This is not confirmation of no commitments or
              availability.
            </p>
          )}
          <ul className="divide-y">
            {affected.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
              >
                <span>
                  {formatDateGB(d.session_date)} · {slotNames[d.session]} · {dutyName(d.duty_type)}
                  {d.session_date < start && " · ends on first day"}
                  {d.staff_id !== personId && " · linked as supervising/attending (manual review)"}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {d.staff_id === personId && (
                    <Button
                      type="button"
                      size="sm"
                      variant={selected === d.id ? "default" : "outline"}
                      aria-pressed={selected === d.id}
                      onClick={() => setSelected(d.id)}
                    >
                      Compare cover
                    </Button>
                  )}
                  <Link
                    className="font-medium text-primary underline"
                    to="/calendar"
                    search={{
                      date: d.session_date,
                      view: "day",
                      late: d.session === "night" || d.session === "eve" || undefined,
                    }}
                  >
                    Open date
                  </Link>
                </div>
              </li>
            ))}
          </ul>
          {target && original && (
            <CoverFinder
              key={target.id}
              target={target}
              original={original}
              people={people}
              commitments={commitments}
              leave={leave}
              verify={verify}
              start={start}
              end={end}
              today={today}
            />
          )}
          {!target && (
            <p className="text-sm text-muted-foreground">
              Select Compare cover on a primary duty to review the recorded evidence for possible
              replacements. Linked supervisor/attending roles need individual confirmation.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
