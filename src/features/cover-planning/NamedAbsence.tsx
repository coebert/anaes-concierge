import { Link } from "@tanstack/react-router";
import { formatDateGB } from "@/lib/utils";
import { addDaysIso } from "@/features/leave/leave-count";
import { dutyName, slotNames } from "@/features/duties/display";
import type { MatrixDuty, MatrixPerson } from "./matrix";

type Props = {
  people: MatrixPerson[];
  personId: string;
  onChange: (id: string) => void;
  duties: MatrixDuty[];
  start: string;
  end: string;
  uncertain: boolean;
};

export default function NamedAbsence({
  people,
  personId,
  onChange,
  duties,
  start,
  end,
  uncertain,
}: Props) {
  const affected = duties.filter(
    (d) =>
      d.staff_id === personId &&
      ((d.session_date >= start && d.session_date <= end) ||
        (d.session === "night" && d.session_date === addDaysIso(start, -1))),
  );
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
        onChange={(event) => onChange(event.target.value)}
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
                </span>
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
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Use the matrix to compare recorded commitments. No person is assessed as eligible or
            recommended: confirm explicit specialty competency, working hours, rest, consent and
            actual availability with the rota team.
          </p>
        </div>
      )}
    </section>
  );
}
