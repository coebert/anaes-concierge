import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { dutyName, slotNames } from "@/features/duties/display";
import { formatDateWithWeekdayGB } from "@/lib/utils";
import { searchCoverDuties, type DutySearchFilter } from "./duty-cover-search";
import type { MatrixDuty, MatrixLeave, MatrixPerson } from "./matrix";
import CoverFinder from "./CoverFinder";

type Props = {
  people: MatrixPerson[];
  duties: MatrixDuty[];
  commitments: ReadonlyMap<string, MatrixDuty[]>;
  leave: ReadonlyMap<string, MatrixLeave[]>;
  start: string;
  end: string;
  today: string;
  verify: (date: string) => boolean;
  uncertain: boolean;
  refreshing: boolean;
};

const initialFilter: DutySearchFilter = {
  role: "icu_consultant_oncall",
  slot: "all",
  date: "",
  person: "",
};

export default function DutyCoverSearch(props: Props) {
  const { people, duties, start, end, uncertain, refreshing } = props;
  const [filter, setFilter] = useState(initialFilter);
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(0);
  const rows = useMemo(
    () => searchCoverDuties(duties, people, start, end, filter),
    [duties, people, start, end, filter],
  );
  const target = rows.find((r) => r.duty.id === selected);
  const roles = useMemo(
    () =>
      [
        ...new Set([
          "icu_consultant_oncall",
          "general_consultant_oncall",
          ...duties.map((d) => d.duty_type),
        ]),
      ]
        .filter(Boolean)
        .sort((a, b) => dutyName(a).localeCompare(dutyName(b), "en-GB")),
    [duties],
  );
  const size = 10;
  const last = Math.max(0, Math.ceil(rows.length / size) - 1);
  const shown = Math.min(last, page);
  const change = (patch: Partial<DutySearchFilter>) => {
    setFilter((old) => ({ ...old, ...patch }));
    setSelected("");
    setPage(0);
  };
  return (
    <section
      className="space-y-3 rounded-xl border bg-card p-4"
      aria-label="Duty-first cover finder"
    >
      <div>
        <h2 className="font-semibold">Find cover for a duty</h2>
        <p className="text-sm text-muted-foreground">
          Start with a recorded shift, rather than a staff member. Compare cover evidence for a
          specific role and date; this does not create or change assignments.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {["icu_consultant_oncall", "general_consultant_oncall", "all"].map((role) => (
          <Button
            key={role}
            variant={filter.role === role ? "default" : "outline"}
            size="sm"
            aria-pressed={filter.role === role}
            onClick={() => change({ role })}
          >
            {role === "all" ? "All duties" : dutyName(role)}
          </Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          Duty role
          <select
            className="min-h-11 w-full rounded-md border bg-background px-2"
            value={filter.role}
            onChange={(e) => change({ role: e.target.value })}
          >
            <option value="all">All duty roles</option>
            {roles.map((role) => (
              <option key={role} value={role}>
                {dutyName(role)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          Date (optional)
          <input
            type="date"
            min={start}
            max={end}
            value={filter.date}
            onChange={(e) => change({ date: e.target.value })}
            className="min-h-11 w-full rounded-md border bg-background px-2"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          Session
          <select
            className="min-h-11 rounded-md border bg-background px-2"
            value={filter.slot}
            onChange={(e) => change({ slot: e.target.value })}
          >
            <option value="all">Any session</option>
            {Object.entries(slotNames).map(([slot, label]) => (
              <option key={slot} value={slot}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          Recorded assignee
          <input
            type="search"
            value={filter.person}
            onChange={(e) => change({ person: e.target.value })}
            placeholder="Any staff member"
            className="min-h-11 w-full rounded-md border bg-background px-2"
          />
        </label>
      </div>
      {uncertain && (
        <p
          role="status"
          className="rounded-md border border-warning/40 bg-warning-muted p-2 text-sm"
        >
          Some source dates need verification. Recorded entries may be incomplete; confirm in
          CLWRota.
        </p>
      )}
      {refreshing ? (
        <p role="status" className="text-sm">
          Refreshing recorded commitments…
        </p>
      ) : (
        <>
          <p role="status" className="text-sm font-medium">
            {rows.length} recorded {rows.length === 1 ? "entry" : "entries"}
          </p>
          {rows.length === 0 ? (
            <p className="rounded-md bg-muted p-3 text-sm">
              No matching entries in the imported data. This is not confirmation of a vacancy or no
              duty.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {rows.slice(shown * size, (shown + 1) * size).map(({ duty, original }) => (
                <li
                  key={duty.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {formatDateWithWeekdayGB(duty.session_date)} · {slotNames[duty.session]} ·{" "}
                      {dutyName(duty.duty_type)}
                    </p>
                    <p className="text-muted-foreground">
                      {original?.full_name || "Assignee not mapped to active staff"}
                      {duty.session === "night" && " · continues next day"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      className="font-medium text-primary underline"
                      to="/calendar"
                      search={{
                        date: duty.session_date,
                        view: "day",
                        late: duty.session === "night" || duty.session === "eve" || undefined,
                      }}
                    >
                      Open date
                    </Link>
                    {original && (
                      <Button
                        size="sm"
                        variant={selected === duty.id ? "default" : "outline"}
                        aria-pressed={selected === duty.id}
                        onClick={() => setSelected(duty.id)}
                      >
                        Compare cover
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {last > 0 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={shown === 0}
                onClick={() => {
                  setPage(shown - 1);
                  setSelected("");
                }}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                {shown + 1} of {last + 1}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={shown === last}
                onClick={() => {
                  setPage(shown + 1);
                  setSelected("");
                }}
              >
                Next
              </Button>
            </div>
          )}
          {target?.original && (
            <CoverFinder
              key={target.duty.id}
              {...props}
              target={target.duty}
              original={target.original}
            />
          )}
        </>
      )}
    </section>
  );
}
