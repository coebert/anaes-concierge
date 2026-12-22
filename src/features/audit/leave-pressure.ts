import { pagedSelect } from "@/lib/paged-select";
import { chunkIds } from "@/lib/supabase-chunked";
import { isValidIsoDate } from "@/features/leave/leave-count";
import type { StaffMini, ForecastRow, ForecastData } from "./leave-forecast";

// Load only the fields visible in department leave, with a stable ordering.
// A failed page rejects the entire read so a short result cannot look complete.
export async function loadLeaveData(start: string, end: string): Promise<ForecastData> {
  const rows = await pagedSelect<ForecastRow>(
    "leave_requests",
    "id,staff_id,start_date,end_date,status,type,half_day_start,half_day_end",
    {
      filter: (q) =>
        q.in("status", ["approved", "pending"]).lte("start_date", end).gte("end_date", start),
      order: ["start_date", "id"],
    },
  );
  if (
    rows.some(
      (r) =>
        !r.staff_id ||
        !isValidIsoDate(r.start_date) ||
        !isValidIsoDate(r.end_date) ||
        r.start_date > r.end_date,
    )
  )
    throw new Error("Check the dates and staff details on the leave requests.");
  const ids = [...new Set(rows.map((r) => r.staff_id))];
  const staff = new Map<string, StaffMini>();
  for (const slice of chunkIds(ids)) {
    const people = await pagedSelect<StaffMini>("profiles", "id,full_name,grade", {
      filter: (q) => q.in("id", slice),
      order: ["id"],
    });
    for (const person of people) staff.set(person.id, person);
  }
  return { rows, staff };
}
export function pressureColor(count: number, peak: number) {
  if (!count || !peak) return "bg-muted/40 text-muted-foreground";
  const pct = count / peak;
  if (pct >= 0.85) return "bg-rose-700 text-white";
  if (pct >= 0.65) return "bg-orange-300 text-orange-950";
  if (pct >= 0.4) return "bg-amber-200 text-amber-950";
  return "bg-teal-100 text-teal-950";
}
