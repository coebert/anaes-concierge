import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import type { TeamStatus } from "@/features/leave/department-leave";

type Props = {
  search: string;
  status: TeamStatus;
  setStatus: (v: TeamStatus) => void;
  setSearch: (v: string) => void;
  reset: () => void;
  filterActive: boolean;
};
export default function LeaveFilters({
  search,
  status,
  setStatus,
  setSearch,
  reset,
  filterActive,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-0 max-w-md flex-1 basis-44">
        <Search
          className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground"
          aria-hidden
        />
        <Input
          aria-label="Filter by staff name"
          type="search"
          className="min-h-11 pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find a staff member"
        />
      </label>
      <select
        className="h-11 rounded-md border border-input bg-background px-2 text-sm"
        aria-label="Request status"
        value={status}
        onChange={(e) => setStatus(e.target.value as TeamStatus)}
      >
        <option value="all">All statuses</option>
        <option value="approved">Approved</option>
        <option value="pending">Pending</option>
      </select>
      {filterActive && (
        <Button type="button" variant="ghost" className="min-h-11" onClick={reset}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
