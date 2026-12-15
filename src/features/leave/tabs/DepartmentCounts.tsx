import { cn } from "@/lib/utils";
import type { summariseDay } from "@/features/leave/department-leave";

export default function DepartmentCounts({
  summary,
}: {
  summary: ReturnType<typeof summariseDay>;
}) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        {(["approved", "pending"] as const).map((key) => {
          const { day, am, pm } = summary.groups[key];
          const grade = summary.grades[key];
          return (
            <div
              key={key}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3",
                key === "approved" ? "border-primary/20 bg-primary/5" : "bg-muted/40",
              )}
            >
              <div className="flex items-baseline gap-2">
                <strong className="text-2xl tabular-nums">{day.size}</strong>
                <span className="text-sm font-medium">
                  {key === "approved" ? "Approved" : "Pending"}
                </span>
              </div>
              <div className="flex gap-3 text-sm tabular-nums">
                <span>
                  AM <strong>{am.size}</strong>
                </span>
                <span>
                  PM <strong>{pm.size}</strong>
                </span>
              </div>
              <div className="w-full text-xs text-muted-foreground">
                Consultants {grade.consultant} · SAS {grade.sas} · Trainees {grade.trainee} · Other{" "}
                {grade.other}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Department totals count each person once per status. A person can appear in both. Pending
        leave awaits a decision.
      </p>
      {summary.ambiguous > 0 && (
        <p role="alert" className="text-sm font-medium">
          Check half days on {summary.ambiguous} {summary.ambiguous === 1 ? "request" : "requests"}.
          These are excluded from the totals.
        </p>
      )}
    </div>
  );
}
