import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import { addDaysIso } from "@/features/leave/leave-count";
import { pagedSelect } from "@/lib/paged-select";
import { computeRobustness } from "@/features/audit/robustness";
import StaffingOutlook from "@/components/StaffingOutlook";
import { Button } from "@/components/ui/button";

export default function DepartmentPlanning({ today }: { today: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Department planning</h2>
      <Button
        variant="outline"
        className="min-h-11 h-auto w-full justify-between sm:w-auto sm:gap-3"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls="intelligence-staffing-outlook"
      >
        {expanded ? "Hide seven-day staffing outlook" : "Show seven-day staffing outlook"}
        {expanded ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
      </Button>
      <div id="intelligence-staffing-outlook" hidden={!expanded}>
        {expanded && <OutlookDetails today={today} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal sm:min-h-9">
          <Link to="/admin/inbox">Coordinator inbox</Link>
        </Button>
        <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal sm:min-h-9">
          <Link to="/cover-planning">Cover planning</Link>
        </Button>
        <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal sm:min-h-9">
          <Link to="/training-opportunities">Training opportunities</Link>
        </Button>
        <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal sm:min-h-9">
          <Link to="/workload-equity">Workload equity</Link>
        </Button>
        <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal sm:min-h-9">
          <Link to="/specialty-resilience">Specialty resilience</Link>
        </Button>
      </div>
    </section>
  );
}

function OutlookDetails({ today }: { today: string }) {
  const { user } = useAuth(),
    end = addDaysIso(today, 6);
  const risk = useQuery({
    queryKey: ["summary-robustness", today, end],
    queryFn: () => computeRobustness(today, end),
    retry: false,
    staleTime: 30000,
    refetchInterval: 300000,
  });
  const people = useQuery({
    queryKey: ["intelligence-directory", user?.id],
    queryFn: () =>
      pagedSelect<{ id: string; full_name: string | null }>("profiles", "id,full_name", {
        filter: (q) => q.eq("active", true).in("grade", ["consultant", "sas", "trainee"]),
        order: ["id"],
      }),
    retry: false,
    staleTime: 30000,
    refetchInterval: 300000,
  });
  return (
    <StaffingOutlook
      today={today}
      days={risk.data?.days}
      daytimeError={risk.error}
      profiles={people.data}
      directoryError={people.error}
      retryDaytime={() => void risk.refetch()}
      retryDirectory={() => void people.refetch()}
    />
  );
}
