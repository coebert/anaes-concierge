import { leaveDates } from "@/features/leave/leave-dates";
import type { DisplayLeave } from "@/features/leave/department-leave";
import { Badge } from "@/components/ui/badge";
import { gradeLabel, statusVariant } from "@/features/leave/tabs/shared";

export default function DepartmentRequests({ items }: { items: DisplayLeave[] }) {
  return (
    <ul className="divide-y" aria-label="Leave requests">
      {items.map(({ row, profile, session }) => (
        <li
          key={row.id}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_6rem]"
        >
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="font-semibold">{profile?.full_name || "Name unavailable"}</div>
            <span className="text-xs text-muted-foreground">
              {gradeLabel(profile?.grade)} ·{" "}
              <span className="capitalize">{row.type.replaceAll("_", " ")}</span>
            </span>
          </div>
          <div className="col-span-2 min-w-0 self-center break-words md:col-span-1 md:col-start-2 md:row-start-1">
            {session && <span className="mr-2 font-medium">{session}</span>}
            {(!session || row.start_date !== row.end_date) && (
              <span className="text-xs text-muted-foreground tabular-nums">{leaveDates(row)}</span>
            )}
          </div>
          <Badge
            variant={statusVariant(row.status)}
            className="col-start-2 row-start-1 justify-self-end capitalize md:col-start-3"
          >
            {row.status}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
