import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import { addDaysIso } from "@/features/leave/leave-count";
import { pagedSelect } from "@/lib/paged-select";
import { computeRobustness } from "@/features/audit/robustness";
import StaffingOutlook from "@/components/StaffingOutlook";
import { Button } from "@/components/ui/button";

export default function DepartmentPlanning({ today }: { today: string }) {
  const { user } = useAuth(),
    end = addDaysIso(today, 6);
  const risk = useQuery({
    queryKey: ["summary-robustness", today, end],
    queryFn: () => computeRobustness(today, end),
    retry: false,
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
    refetchInterval: 300000,
  });
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Department planning</h2>
      <StaffingOutlook
        today={today}
        days={risk.data?.days}
        daytimeError={risk.error}
        profiles={people.data}
        directoryError={people.error}
        retryDaytime={() => void risk.refetch()}
        retryDirectory={() => void people.refetch()}
      />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link to="/admin/inbox">Coordinator inbox</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/cover-planning">Cover planning</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/training-opportunities">Training opportunities</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/workload-equity">Workload equity</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/specialty-resilience">Specialty resilience</Link>
        </Button>
      </div>
    </section>
  );
}
