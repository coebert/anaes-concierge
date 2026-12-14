import { QueryErrorNotice } from "@/components/query-state-notice";

type Input = { error: unknown; isLoading: boolean; refetch: () => Promise<unknown> };

/** Keep controls locked until every source of availability is present. */
export function queryProblem(queries: Input[], what: string) {
  const failures = queries.filter((q) => q.error);
  if (failures.length)
    return (
      <QueryErrorNotice
        what={what}
        error="Some records could not be loaded. Retry to see the complete view."
        onRetry={() => {
          for (const q of failures) void q.refetch();
        }}
      />
    );
  if (queries.some((q) => q.isLoading))
    return (
      <p role="status" className="p-3 text-sm text-muted-foreground">
        Loading {what}…
      </p>
    );
  return null;
}
