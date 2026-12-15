import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/loading";
import { formatDateWithWeekdayGB, londonDateISO } from "@/lib/utils";
import {
  summariseDay,
  matchesName,
  type SessionFilter,
  type TeamStatus,
} from "@/features/leave/department-leave";
import type { LeaveRow, ProfileRow } from "@/features/leave/tabs/shared";
import DepartmentRequests from "@/features/leave/tabs/DepartmentRequests";
import LeaveDayPicker from "@/features/leave/tabs/LeaveDayPicker";
import LeaveFilters from "@/features/leave/tabs/LeaveFilters";
import DepartmentCounts from "@/features/leave/tabs/DepartmentCounts";

export function DayCalendarTab({
  loading,
  activeRows,
  profileById,
}: {
  loading: boolean;
  activeRows: LeaveRow[];
  profileById: Map<string, ProfileRow>;
}) {
  const [day, select] = useState(() => londonDateISO());
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<SessionFilter>("day");
  const [status, setStatus] = useState<TeamStatus>("all");
  const summary = useMemo(
    () => summariseDay(activeRows, profileById, day),
    [activeRows, profileById, day],
  );
  const filtered = summary.items.filter(
    ({ row, profile, halves }) =>
      (period === "day" || halves.has(period)) &&
      (status === "all" || status === row.status) &&
      matchesName(profile?.full_name, search),
  );
  const people = new Set(filtered.map((r) => r.row.staff_id)).size;
  const active = !!search || period !== "day" || status !== "all";
  const reset = () => {
    setSearch("");
    setStatus("all");
    setPeriod("day");
  };
  if (loading) return <PageLoading />;
  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-wrap gap-3 pb-3 lg:flex-row lg:items-center lg:justify-between">
        <CardTitle className="text-base">Department leave</CardTitle>
        <LeaveDayPicker day={day} select={select} rows={activeRows} />
      </CardHeader>
      <CardContent className="space-y-4">
        <DepartmentCounts summary={summary} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div
            role="group"
            aria-label="Filter by session"
            className="inline-flex rounded-lg border"
          >
            {(["day", "am", "pm"] as const).map((p) => (
              <Button
                key={p}
                className="min-h-11 px-4"
                variant={period === p ? "default" : "ghost"}
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
              >
                {p === "day" ? "All sessions" : p.toUpperCase()}
              </Button>
            ))}
          </div>
          <LeaveFilters
            {...{ search, setSearch, status, setStatus, reset, filterActive: active }}
          />
        </div>
        <p role="status" className="text-sm font-medium">
          {formatDateWithWeekdayGB(day)} ·{" "}
          {filtered.length === 0
            ? summary.items.length
              ? "No requests match these filters."
              : "No approved or pending leave recorded."
            : people +
              (people === 1 ? " person" : " people") +
              " · " +
              filtered.length +
              (filtered.length === 1 ? " request" : " requests") +
              (active ? " after filtering" : "")}
        </p>
        {!!filtered.length && <DepartmentRequests items={filtered} />}
      </CardContent>
    </Card>
  );
}
