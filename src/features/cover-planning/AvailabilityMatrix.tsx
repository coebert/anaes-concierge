import { Link } from "@tanstack/react-router";
import { cn, formatDateGB } from "@/lib/utils";
import { slotNames } from "@/features/duties/display";
import {
  matrixCell,
  MATRIX_SLOTS,
  type MatrixState,
  type MatrixPerson,
  type MatrixDuty,
  type MatrixLeave,
} from "./matrix";

const styles: Record<MatrixState, string> = {
  conflict: "border-destructive/40 bg-destructive/10 text-destructive",
  duty: "border-primary/25 bg-primary/5",
  leave: "border-muted-foreground/30 bg-muted text-foreground",
  review: "border-warning/50 bg-warning-muted",
  pattern: "border-muted-foreground/30 bg-muted/50",
  unlisted: "border-dashed bg-background text-muted-foreground",
  "not-active": "border-muted bg-muted/30 text-muted-foreground",
};
type Props = {
  people: MatrixPerson[];
  dates: string[];
  duties: Map<string, MatrixDuty[]>;
  leave: Map<string, MatrixLeave[]>;
  verify: (date: string) => boolean;
};

export default function AvailabilityMatrix({ people, dates, duties, leave, verify }: Props) {
  return (
    <div
      className="relative max-h-[70dvh] overflow-auto rounded-xl border"
      role="region"
      aria-label="Staff commitments matrix"
      tabIndex={0}
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20 bg-card">
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-30 min-w-32 border-b border-r bg-card p-3 text-left"
            >
              Staff
            </th>
            {dates.map((date) => (
              <th scope="col" key={date} className="min-w-36 border-b border-r p-3 text-left">
                <Link
                  className="font-semibold text-primary underline"
                  to="/calendar"
                  search={{ date, view: "day" }}
                >
                  {formatDateGB(date)}
                </Link>
                <p className="mt-1 font-normal text-muted-foreground">
                  {verify(date) ? "Verify source" : "Import current · published"}
                </p>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id}>
              <th
                scope="row"
                className="sticky left-0 z-10 w-32 border-b border-r bg-card p-2 text-left align-top"
              >
                <Link
                  className="block break-words text-primary underline"
                  to="/calendar/staff/$staffId"
                  params={{ staffId: person.id }}
                  search={{ date: dates[0], view: "week" }}
                >
                  {person.full_name || "Name unavailable"}
                </Link>
                <span className="block pt-1 font-normal capitalize text-muted-foreground">
                  {person.grade ?? "Unknown"}
                </span>
              </th>
              {dates.map((date) => (
                <td key={date} className="border-b border-r p-1 align-top">
                  {MATRIX_SLOTS.map((slot) => {
                    const cell = matrixCell(
                      person,
                      date,
                      slot,
                      duties.get(person.id) ?? [],
                      leave.get(person.id) ?? [],
                      verify,
                    );
                    return (
                      <div
                        key={slot}
                        className={cn(
                          "mb-1 min-w-0 rounded border p-1.5 leading-snug last:mb-0",
                          styles[cell.state],
                        )}
                        title={cell.detail}
                      >
                        <span className="font-medium">{slotNames[slot]} · </span>
                        {cell.label}
                        {cell.unverified && (
                          <span className="block font-medium text-muted-foreground">
                            Verify source
                          </span>
                        )}
                        {cell.state === "conflict" && <span className="block">{cell.detail}</span>}
                      </div>
                    );
                  })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {people.length === 0 && (
        <p className="p-4 text-sm text-muted-foreground">No staff match the selected filters.</p>
      )}
    </div>
  );
}
