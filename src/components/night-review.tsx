import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Moon, RefreshCw } from "lucide-react";
import { nightDuties, nightLeave } from "@/features/duties/night-review-queries";
import { nightReports } from "@/features/duties/night-roles";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { addDaysIso } from "@/features/leave/leave-count";
import { formatShortDayMonthGB, cn } from "@/lib/utils";
import { QueryErrorNotice } from "./query-state-notice";
import { NightRoleLine } from "./night-roles";
import { Button } from "./ui/button";

type Props = {
  today: string;
  profiles?: readonly { id: string; full_name: string | null }[];
  directoryError: unknown;
  refreshDirectory: () => void;
};
type Filter = "review" | "sho" | "spr" | "leave" | "identity" | "all";

// Only mounted on the coordinator/admin dashboard, alongside its weekly import evidence.
export function NightReview({ today, profiles, directoryError, refreshDirectory }: Props) {
  const [filter, pick] = useState<Filter>("review");
  const dates = Array.from({ length: 7 }, (_, i) => addDaysIso(today, i));
  const end = dates[6];
  const assignments = useQuery(nightDuties(today, end));
  const leave = useQuery(nightLeave(today, end, assignments.error ? undefined : assignments.data));
  const evidence = useQuery(weekEvidence(addDaysIso(today, -1), end));
  const failed = assignments.error || directoryError;
  const pending = !assignments.data || !profiles;
  const extraPending = !failed && !pending && (leave.isPending || evidence.isPending);
  const refreshing = assignments.isFetching || leave.isFetching || evidence.isFetching;
  function refresh() {
    refreshDirectory();
    void assignments.refetch();
    if (leave.isEnabled) void leave.refetch();
    void evidence.refetch();
  }
  const check = (date: string) => !!evidence.error || verifyWeek(evidence.data, date);
  const review =
    failed || pending
      ? []
      : nightReports(
          dates,
          assignments.data ?? [],
          new Map(profiles?.map((p) => [p.id, p])),
          leave.error ? [] : leave.data,
        );
  const flagged = review.filter((n) => n.concerns.length || check(n.date) || leave.error);
  const identities = review.filter((n) => n.identityIssue);
  const labels: { key: Filter; label: string; items: typeof review }[] = [
    { key: "review", label: "Needs review", items: flagged },
    { key: "sho", label: "SHO not listed", items: review.filter((n) => n.missing.includes("SHO")) },
    { key: "spr", label: "SpR not listed", items: review.filter((n) => n.missing.includes("SpR")) },
    ...(identities.length
      ? [{ key: "identity" as const, label: "Check names", items: identities }]
      : []),
    ...(!leave.error
      ? [
          {
            key: "leave" as const,
            label: "Leave overlap",
            items: review.filter((n) => n.leaveConflict),
          },
        ]
      : []),
    { key: "all", label: "All nights", items: review },
  ];
  const active = labels.find((g) => g.key === filter) ?? labels[0];
  const [expand, setExpand] = useState(false);
  const limited = !expand && active.items.length > 3;
  return (
    <section
      aria-label="Seven-night review"
      className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Moon aria-hidden className="size-4 text-primary" />
            Night cover · next 7 nights
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatShortDayMonthGB(today)} to {formatShortDayMonthGB(end)} · One SHO and a separate
            SpR per night.
          </p>
        </div>
        <Button
          size="icon"
          variant="outline"
          aria-label="Refresh night review"
          onClick={refresh}
          disabled={refreshing}
          className="size-11 shrink-0"
        >
          <RefreshCw
            aria-hidden
            className={cn("size-4", refreshing && "motion-safe:animate-spin")}
          />
        </Button>
      </div>
      {failed ? (
        <QueryErrorNotice
          what="night duties or staff details"
          error="Verify nights in CLWRota."
          onRetry={refresh}
        />
      ) : pending || extraPending ? (
        <p role="status" className="text-sm">
          Checking night entries…
        </p>
      ) : (
        <>
          {leave.error && (
            <QueryErrorNotice
              what="night leave checks"
              error="All nights need a manual leave check."
              onRetry={() => void leave.refetch()}
            />
          )}
          {evidence.error && (
            <p className="text-sm font-medium">
              Week status unavailable. Check all nights in CLWRota.
            </p>
          )}
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Filter next seven nights"
          >
            {labels.map((g) => (
              <Button
                key={g.key}
                variant={g.key === active.key ? "default" : "outline"}
                className="min-h-11 whitespace-normal px-2.5 text-xs"
                aria-pressed={g.key === active.key}
                onClick={() => {
                  pick(g.key);
                  setExpand(false);
                }}
              >
                {g.label} ({g.items.length})
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Each night counts once under Needs review, including nights with uncertain data. Select
            a start date to open the rota.
          </p>
          <div className="space-y-2">
            {(limited ? active.items.slice(0, 3) : active.items).map((n) => (
              <NightRoleLine key={n.date} night={n} weekly verify={check(n.date)} />
            ))}
            {!active.items.length && (
              <p role="status" className="text-sm">
                {active.key === "review"
                  ? "Two different doctors are listed on each of the seven nights."
                  : "No nights match this filter."}{" "}
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center font-medium text-primary underline"
                  onClick={() => {
                    pick("all");
                    setExpand(true);
                  }}
                >
                  See all nights
                </button>
              </p>
            )}
            {active.items.length > 3 && (
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full text-primary"
                aria-expanded={expand}
                onClick={() => setExpand(!expand)}
              >
                {limited ? "Show all " + active.items.length + " nights" : "Show fewer nights"}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
            <p className="max-w-prose">
              Based on night roles stored in this app, not a live CLWRota comparison. Confirm
              timings, eligibility and any changes with the rota team.
            </p>
            <Link
              to="/calendar"
              search={{ date: today, view: "month", late: true }}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline"
            >
              Month of night duties
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
