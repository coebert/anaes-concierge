import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { PageLoading } from "@/components/loading";
import type { LeaveRow, ProfileRow } from "@/features/leave/tabs/shared";
import { upcomingRequests, type TeamStatus } from "@/features/leave/department-leave";
import DepartmentRequests from "@/features/leave/tabs/DepartmentRequests";
import LeaveFilters from "@/features/leave/tabs/LeaveFilters";
import { londonDateISO } from "@/lib/utils";

export function UpcomingLeaveTab({
  loading,
  allUpcoming,
  profileById,
}: {
  loading: boolean;
  allUpcoming: LeaveRow[];
  profileById: Map<string, ProfileRow>;
}) {
  const [status, setStatus] = useState<TeamStatus>("all");
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<0 | 7 | 28>(0);
  const [limit, setLimit] = useState(40);
  const today = londonDateISO();
  const items = useMemo(
    () => upcomingRequests(allUpcoming, profileById, today, range, search, status),
    [allUpcoming, profileById, today, range, search, status],
  );
  const reset = () => {
    setSearch("");
    setStatus("all");
    setRange(0);
    setLimit(40);
  };
  if (loading) return <PageLoading />;
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">All upcoming leave</CardTitle>
        <CardDescription>
          Includes leave already in progress. Date ranges start today.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            aria-label="Upcoming date range"
            className="h-11 rounded-md border border-input bg-background px-2 text-sm"
            value={range}
            onChange={(e) => {
              setRange(Number(e.target.value) as 0 | 7 | 28);
              setLimit(40);
            }}
          >
            <option value={0}>All upcoming dates</option>
            <option value={7}>Next 7 days</option>
            <option value={28}>Next 28 days</option>
          </select>
          <LeaveFilters
            {...{ status, search, reset }}
            setSearch={(s) => {
              setSearch(s);
              setLimit(40);
            }}
            setStatus={(s) => {
              setStatus(s);
              setLimit(40);
            }}
            filterActive={!!search || !!range || status !== "all"}
          />
        </div>
        <p role="status" className="text-sm font-medium">
          {items.length
            ? "Showing " +
              Math.min(items.length, limit) +
              " of " +
              items.length +
              (items.length === 1 ? " request" : " requests")
            : allUpcoming.length
              ? "No requests match these filters."
              : "No upcoming leave recorded."}
        </p>
        {!!items.length && <DepartmentRequests items={items.slice(0, limit)} />}
        {items.length > limit && (
          <Button
            className="min-h-11 w-full"
            variant="outline"
            onClick={() => setLimit((l) => l + 40)}
          >
            Show {Math.min(40, items.length - limit)} more requests
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
