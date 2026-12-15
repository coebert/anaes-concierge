import { Badge } from "@/components/ui/badge";
import type { SpecialtySession } from "@/features/analytics/specialty-workload";

function sessionLabel(session: string) {
  if (session === "am") return "AM";
  if (session === "pm") return "PM";
  if (session === "eve") return "Evening";
  if (session === "night") return "Night";
  return session || "Session";
}

export default function CalendarSession({
  entry,
  nameById,
}: {
  entry: SpecialtySession;
  nameById: Map<string, string>;
}) {
  return (
    <div className="rounded-md min-w-0 border bg-background p-2 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-1">
        <Badge variant={entry.isOnCall ? "secondary" : "outline"} className="px-1 py-0 text-[11px]">
          {sessionLabel(entry.session)}
        </Badge>
        {entry.isOnCall ? <Badge className="px-1 py-0 text-[11px]">On-call</Badge> : null}
        {entry.extraType ? (
          <Badge variant="destructive" className="px-1 py-0 text-[11px]">
            {entry.extraType}
          </Badge>
        ) : null}
      </div>
      <div className="mt-1 text-sm font-medium leading-tight">{entry.area}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">
        {entry.recordedPa !== null
          ? `CLWRota ${entry.recordedPa} PA`
          : entry.creditedPa > 0
            ? `Estimated ${entry.creditedPa} PA`
            : "No additional PA credit"}
      </div>
      {entry.sharedWith.length > 0 ? (
        <div className="mt-1 text-[11px] text-muted-foreground">
          with {entry.sharedWith.map((id) => nameById.get(id) ?? "Unknown").join(", ")}
        </div>
      ) : null}
    </div>
  );
}
