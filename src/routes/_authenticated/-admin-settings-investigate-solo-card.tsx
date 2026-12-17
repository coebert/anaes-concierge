import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import { reviewTraineeSupervision } from "@/features/clwrota/clwrota.functions";
import { Stat } from "./-admin-settings-stat";

export function InvestigateSoloCard() {
  const review = useServerFn(reviewTraineeSupervision);
  const reviewRequest = useMutation({ mutationFn: () => review({ data: {} }) });
  const result = reviewRequest.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Review trainee supervision</CardTitle>
        <CardDescription>
          Review imported trainee assignments from the past 60 days and next 60 days. Confirm each
          shared-list role from the supervision record before editing the rota.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button
          variant="outline"
          size="sm"
          disabled={reviewRequest.isPending}
          onClick={() => reviewRequest.mutate()}
        >
          {reviewRequest.isPending ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
          Review assignments
        </Button>
        {reviewRequest.isError ? (
          <QueryErrorNotice
            error={reviewRequest.error}
            what="the supervision review"
            onRetry={() => reviewRequest.mutate()}
          />
        ) : null}

        {result ? (
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Stat
                label="Shared lists to review"
                value={result.counts.consultant_or_sas_on_session}
                tone={result.counts.consultant_or_sas_on_session > 0 ? "info" : undefined}
              />
              <Stat
                label="Review: unmatched theatre row"
                value={result.counts.unmatched_theatre_solo}
                tone={result.counts.unmatched_theatre_solo > 0 ? "danger" : undefined}
              />
              <Stat
                label="Review: non-training label"
                value={result.counts.non_training_label}
                tone={result.counts.non_training_label > 0 ? "danger" : undefined}
              />
            </div>
            {result.sample.length > 0 ? (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">
                  Sample findings ({result.sample.length})
                </summary>
                <ul className="mt-1 space-y-0.5 pl-4">
                  {result.sample.map((s) => (
                    <li key={s.assignment_id}>
                      <Badge variant="outline" className="mr-1">
                        {s.category === "consultant_or_sas_on_session"
                          ? "Shared list"
                          : s.category === "unmatched_theatre_solo"
                            ? "Theatre unplaced"
                            : "Non-working label"}
                      </Badge>
                      {s.staff_name} · {s.session_date ?? "—"} · {s.reason}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
