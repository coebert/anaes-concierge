import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { loadWorkloadEquity } from "./queries";
import { workloadEquity } from "./model";
import { onCallPattern } from "./on-call-pattern";

/** Optional, bounded read using the same query/cache and calculations as the
 * coordinator-only equity view. No workload-based eligibility or ranking. */
export function useCoverWorkload(start: string, end: string, enabled: boolean) {
  const { user, hasRole } = useAuth();
  const allowed = enabled && !!user && (hasRole("admin") || hasRole("rota_coordinator"));
  const data = useQuery({
    queryKey: ["workload-equity", user?.id, start, end],
    queryFn: () => loadWorkloadEquity(start, end),
    staleTime: 30_000,
    retry: false,
    enabled: allowed,
  });
  const evidence = useQuery({ ...weekEvidence(start, end), enabled: allowed });
  const pending =
    allowed && (data.isFetching || evidence.isFetching || data.isPending || evidence.isPending);
  const result = useMemo(() => {
    if (!allowed || pending || !data.data || data.error || !evidence.data || evidence.error)
      return { patterns: undefined, error: null };
    try {
      const verify = (d: string) => verifyWeek(evidence.data, d);
      const report = workloadEquity({ ...data.data, window: { start, end }, verify });
      return {
        patterns: new Map(
          report.rows.map((r) => [r.person.id, onCallPattern(r, report.invalidRows, verify)]),
        ),
        error: null,
      };
    } catch (error) {
      return { patterns: undefined, error };
    }
  }, [allowed, pending, start, end, data.data, data.error, evidence.data, evidence.error]);
  return {
    ...result,
    error: data.error || evidence.error || result.error,
    pending,
    retry: () => {
      if (allowed) {
        void data.refetch();
        void evidence.refetch();
      }
    },
  };
}
