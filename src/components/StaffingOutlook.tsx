import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { addDaysIso } from "@/features/leave/leave-count";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { nightDuties, nightLeave } from "@/features/duties/night-review-queries";
import { nightReports } from "@/features/duties/night-roles";
import { riskLabel, type computeRobustness } from "@/features/audit/robustness";
import { formatDateGB, cn } from "@/lib/utils";

type Days = Awaited<ReturnType<typeof computeRobustness>>["days"];
type Directory = readonly { id: string; full_name: string | null }[];

type Props = {
  today: string;
  days: Days | undefined;
  daytimeError: unknown;
  profiles: Directory | undefined;
  directoryError: unknown;
  retryDaytime: () => void;
  retryDirectory: () => void;
};
const tones = {
  ok: "border-success/40 bg-success-muted text-success",
  tight: "border-warning/40 bg-warning-muted",
  spa_required: "border-warning/50 bg-warning-muted",
  shortfall: "border-destructive/40 bg-destructive/10 text-destructive",
};

export default function StaffingOutlook({
  today,
  days,
  daytimeError,
  profiles,
  directoryError,
  retryDaytime,
  retryDirectory,
}: Props) {
  const end = addDaysIso(today, 6);
  const dates = Array.from({ length: 7 }, (_, i) => addDaysIso(today, i));
  const evidence = useQuery(weekEvidence(addDaysIso(today, -1), end));
  const nights = useQuery(nightDuties(today, end));
  const leave = useQuery(nightLeave(today, end, nights.error ? undefined : nights.data));
  const nightReady =
    !nights.error && !directoryError && !leave.error && !!nights.data && !!profiles && !!leave.data;
  const reports = nightReady
    ? nightReports(dates, nights.data!, new Map(profiles!.map((p) => [p.id, p])), leave.data!)
    : [];
  const sourceReview = (date: string) => !!evidence.error || verifyWeek(evidence.data, date);
  const error = daytimeError || directoryError || nights.error || leave.error || evidence.error;
  const district = dates.map((date) => {
    const day = !daytimeError ? days?.find((d) => d.date === date) : undefined;
    const night = reports.find((n) => n.date === date);
    return { date, day, night, review: sourceReview(date) };
  });
  const needingSource = district.filter((d) => d.review).length;
  const nightReviewCount = nightReady
    ? district.filter((d) => d.review || !d.night || d.night.concerns.length > 0).length
    : null;
  const verifiedHalves = district.flatMap((d) =>
    !d.review && d.day
      ? [...(!sourceReview(addDaysIso(d.date, -1)) ? [d.day.am] : []), d.day.pm]
      : [],
  );
  const numberOfShortfallHalves = verifiedHalves.length
    ? verifiedHalves.filter((h) => h.risk === "shortfall").length
    : null;
  return (
    <Card className="border-primary/20">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Seven-day staffing outlook</CardTitle>
          <Link to="/cover-planning" className="text-sm font-medium text-primary underline">
            Cover planning
          </Link>
        </div>
        <CardDescription>
          Daytime estimates and recorded SHO/SpR night roles. Unknown or provisional data cannot
          establish staffing adequacy.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-1 gap-2 min-[430px]:grid-cols-3">
          <div className="rounded-lg border p-2.5">
            <p className="text-xs text-muted-foreground">
              Verified-source daytime shortfall halves (estimate)
            </p>
            <p className="text-xl font-semibold tabular-nums">{numberOfShortfallHalves ?? "—"}</p>
            <p className="text-xs text-muted-foreground">
              {verifiedHalves.length
                ? verifiedHalves.length + " assessed halves with current source"
                : "No assessed halves with current source"}
            </p>
          </div>
          <div className="rounded-lg border p-2.5">
            <p className="text-xs text-muted-foreground">Nights needing review</p>
            <p className="text-xl font-semibold tabular-nums">{nightReviewCount ?? "—"}</p>
          </div>
          <div className="rounded-lg border p-2.5">
            <p className="text-xs text-muted-foreground">Dates requiring source verification</p>
            <p className="text-xl font-semibold tabular-nums">
              {evidence.data && !evidence.error ? needingSource : "—"}
            </p>
          </div>
        </div>
        {error && (
          <QueryErrorNotice
            what="part of the staffing outlook"
            error={error}
            onRetry={() => {
              retryDaytime();
              retryDirectory();
              void evidence.refetch();
              void nights.refetch();
              if (leave.isEnabled) void leave.refetch();
            }}
          />
        )}
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/60">
              <tr>
                {["Date", "AM", "PM", "Night"].map((h) => (
                  <th key={h} scope="col" className="px-2 py-2 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {district.map(({ date, day, night, review }) => (
                <tr key={date} className="border-t align-top">
                  <th scope="row" className="min-w-20 p-2 text-left font-medium">
                    <Link
                      to="/calendar"
                      search={{ date, view: "day" }}
                      className="text-primary underline"
                    >
                      {formatDateGB(date)}
                    </Link>
                    {review && (
                      <span className="mt-1 block text-muted-foreground">Verify source</span>
                    )}
                  </th>
                  {(["am", "pm"] as const).map((half) => {
                    const assessment = day?.[half];
                    const uncertain =
                      review || (half === "am" && sourceReview(addDaysIso(date, -1)));
                    return (
                      <td key={half} className="p-1.5">
                        <Link
                          to="/robustness/day/$date"
                          params={{ date }}
                          className={cn(
                            "block min-h-11 rounded border px-2 py-1.5 leading-snug",
                            assessment && !uncertain
                              ? tones[assessment.risk]
                              : "bg-muted/40 text-muted-foreground",
                          )}
                        >
                          {assessment ? (
                            <>
                              {uncertain && (
                                <span className="block font-semibold">Provisional</span>
                              )}
                              {riskLabel(assessment.risk)}
                              <span className="block">Headroom {assessment.headroom}</span>
                            </>
                          ) : (
                            "Not assessed"
                          )}
                        </Link>
                      </td>
                    );
                  })}
                  <td className="p-1.5">
                    <Link
                      to="/calendar"
                      search={{ date, view: "day", late: true }}
                      className="block min-h-11 rounded border px-2 py-1.5"
                    >
                      <Badge
                        variant={
                          review || !night || night.concerns.length ? "outline" : "secondary"
                        }
                      >
                        {!night
                          ? "Unknown"
                          : review
                            ? "Verify"
                            : night.concerns.length
                              ? "Review"
                              : "Both listed"}
                      </Badge>
                      {night && night.concerns.length > 0 && (
                        <span className="mt-1 block text-muted-foreground">
                          {night.concerns.join("; ")}
                        </span>
                      )}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Source verification covers import completeness/freshness and reported publication, not
          attendance or clinical suitability. SPA remains separate from headroom. Confirm changes
          with the rota team.
        </p>
      </CardContent>
    </Card>
  );
}
