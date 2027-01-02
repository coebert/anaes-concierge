import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { useLondonToday } from "@/hooks/use-london-today";
import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { weekEvidence, verifyWeek } from "@/features/duties/week-evidence";
import { RotaWeekEvidence } from "@/components/rota-week-evidence";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { PageLoading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { formatDateGB } from "@/lib/utils";
import { loadSpecialtyResilience } from "@/features/cover-planning/resilience-queries";
import {
  specialtyResilience,
  topShare,
  type ResilienceRow,
} from "@/features/cover-planning/resilience";

export const Route = createFileRoute("/_authenticated/specialty-resilience")({
  head: () => ({ meta: [{ title: "Specialty resilience — Anaesthesia Rota Ally" }] }),
  component: ResiliencePage,
});

function ResiliencePage() {
  const { loading, user, hasRole } = useAuth();
  if (loading) return <PageLoading />;
  if (!hasRole("admin") && !hasRole("rota_coordinator")) return <Navigate to="/" />;
  return <ResilienceWorkspace key={user?.id} />;
}

function ResilienceWorkspace() {
  const today = useLondonToday();
  const { user } = useAuth();
  const [start, setStart] = useState(today);
  const [length, setLength] = useState(14);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("volume");
  const [expanded, setExpanded] = useState("");
  const end = addDaysIso(start, length - 1);
  const data = useQuery({
    queryKey: ["specialty-resilience", user?.id, start, end],
    queryFn: () => loadSpecialtyResilience(start, end),
    staleTime: 30000,
    retry: false,
  });
  const source = useQuery(weekEvidence(start, end));
  const report = useMemo(
    () =>
      data.data &&
      specialtyResilience({
        ...data.data,
        verify: (date) => !!source.error || verifyWeek(source.data, date),
      }),
    [data.data, source.data, source.error],
  );
  const provisional = !source.data || !!source.error || source.data.some((w) => w.verify);
  const totals = report?.rows.reduce(
    (a, b) => ({
      sessions: a.sessions + b.sessions,
      named: a.named + b.named,
      single: a.single + b.single,
      noNamed: a.noNamed + b.noNamed,
    }),
    { sessions: 0, named: 0, single: 0, noNamed: 0 },
  );
  const rows =
    report?.rows
      .filter((r) =>
        r.name.toLocaleLowerCase("en-GB").includes(search.trim().toLocaleLowerCase("en-GB")),
      )
      .sort((a, b) =>
        sort === "share"
          ? (topShare(b) ?? -1) - (topShare(a) ?? -1) || b.named - a.named
          : sort === "single"
            ? b.single - a.single || b.sessions - a.sessions
            : b.sessions - a.sessions,
      ) ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Specialty resilience"
        description="Review recorded theatre session participation and reliance on individual consultants and SAS doctors."
        actions={
          <Button variant="outline" asChild>
            <Link to="/cover-planning">Cover planning</Link>
          </Button>
        }
      />
      <div className="rounded-xl border bg-card p-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Start date
          <input
            type="date"
            className="min-h-11 rounded-md border bg-background px-2"
            value={start}
            onChange={(e) => {
              if (isValidIsoDate(e.target.value)) setStart(e.target.value);
            }}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Range
          <select
            className="min-h-11 rounded-md border bg-background px-2"
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
          >
            <option value={7}>7 days</option>
            <option value={14}>14 days</option>
            <option value={28}>28 days</option>
          </select>
        </label>
        <Button variant="outline" onClick={() => setStart(addDaysIso(start, -length))}>
          Previous
        </Button>
        <Button variant="outline" onClick={() => setStart(today)}>
          Today
        </Button>
        <Button variant="outline" onClick={() => setStart(addDaysIso(start, length))}>
          Next
        </Button>
      </div>
      <RotaWeekEvidence start={start} end={end} />
      {data.error ? (
        <QueryErrorNotice
          error={data.error}
          what="specialty participation data"
          onRetry={() => void data.refetch()}
        />
      ) : !report || !totals ? (
        <PageLoading />
      ) : (
        <>
          {provisional && (
            <p
              role="status"
              className="rounded-md border border-warning/40 bg-warning-muted p-3 text-sm font-medium"
            >
              Provisional: some import or publication evidence needs verification. Observed
              concentration may change after source confirmation; these are not risk or eligibility
              scores.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Theatre sessions listed", totals.sessions],
              ["Active consultant/SAS named", totals.named],
              ["Only one consultant/SAS named", totals.single],
              ["No active consultant/SAS named", totals.noNamed],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border bg-card p-3">
                <p className="text-xs font-medium text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Distinct AM/PM theatre sessions in active theatre records. A doctor named as primary or
            recorded attending consultant is counted once per session. These are rostered records,
            not attendance or independently verified capability. No active consultant/SAS named is
            not a gap: a trainee may be rostered, a list may be unlinked, cancelled or incompletely
            imported.
          </p>
          {(report.excludedTheatres > 0 || report.mismatchedLinks > 0) && (
            <p className="rounded-md border p-2 text-xs text-muted-foreground">
              Excluded {report.excludedTheatres} recorded sessions in unknown/inactive theatres;{" "}
              {report.mismatchedLinks} mismatched session links ignored. Review source and setup
              separately.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
              Find specialty
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-h-11 rounded-md border bg-background px-3"
                placeholder="Search specialty"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Sort by
              <select
                className="min-h-11 rounded-md border bg-background px-2"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="volume">Listed sessions</option>
                <option value="share">Largest individual share</option>
                <option value="single">One named consultant/SAS</option>
              </select>
            </label>
          </div>
          {rows.length === 0 ? (
            <p className="rounded-xl border p-4 text-sm">
              No matching theatre session records in this view. This does not establish absence of
              theatre work.
            </p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {rows.map((row) => (
                <SpecialtyCard
                  key={row.id}
                  row={row}
                  expanded={expanded === row.id}
                  onExpand={() => setExpanded(expanded === row.id ? "" : row.id)}
                />
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Individual share = sessions naming that doctor ÷ sessions with at least one active
            consultant/SAS named. Doctors can share lists, so shares need not sum to 100%. Use the
            detail to identify potential dependency for discussion, not as evidence that a service
            cannot run without an individual.
          </p>
        </>
      )}
    </div>
  );
}

function SpecialtyCard({
  row,
  expanded,
  onExpand,
}: {
  row: ResilienceRow;
  expanded: boolean;
  onExpand: () => void;
}) {
  const share = topShare(row);
  const top = row.participants[0];
  const [allDetails, setAllDetails] = useState(false);
  const names = new Map(row.participants.map((p) => [p.id, p.name]));
  const segments = [
    { n: row.single, style: "bg-primary" },
    { n: row.named - row.single, style: "bg-primary/35" },
    { n: row.noNamed, style: "bg-muted-foreground/30" },
  ];
  return (
    <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap justify-between items-start gap-2">
        <h2 className="font-semibold">{row.name}</h2>
        <span className="text-sm tabular-nums">{row.sessions} listed sessions</span>
      </div>
      <div
        className="flex h-3 rounded-full overflow-hidden bg-muted"
        role="img"
        aria-label={
          row.single +
          " one named consultant or SAS, " +
          (row.named - row.single) +
          " multiple, " +
          row.noNamed +
          " none named"
        }
      >
        {segments.map((seg, i) => (
          <div
            key={i}
            className={seg.style}
            style={{ width: (seg.n / row.sessions) * 100 + "%" }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span>
          <span className="inline-block size-2 rounded bg-primary mr-1" />
          One named: {row.single}
        </span>
        <span>
          <span className="inline-block size-2 rounded bg-primary/35 mr-1" />
          Multiple: {row.named - row.single}
        </span>
        <span>
          <span className="inline-block size-2 rounded bg-muted-foreground/30 mr-1" />
          None: {row.noNamed}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Distinct consultant/SAS</p>
          <p className="text-lg font-semibold">{row.participants.length}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Largest individual share</p>
          <p className="text-lg font-semibold">{share === null ? "—" : Math.round(share) + "%"}</p>
          {top && (
            <p className="text-xs break-words">
              {top.name} · {top.sessions}/{row.named} named
            </p>
          )}
        </div>
      </div>
      {(row.verifyCount > 0 || row.unmapped > 0) && (
        <p className="text-xs text-muted-foreground">
          {row.verifyCount > 0 && row.verifyCount + " session(s) need source verification. "}
          {row.unmapped > 0 &&
            row.unmapped +
              " session(s) contain inactive, departed or unidentified staff references."}
        </p>
      )}
      <Button variant="outline" size="sm" onClick={onExpand} aria-expanded={expanded}>
        {expanded ? "Hide details" : "View participants and dates"}
      </Button>
      {expanded && (
        <div className="space-y-3 border-t pt-3">
          <h3 className="text-sm font-semibold">Recorded participation</h3>
          {row.participants.length ? (
            <ul className="divide-y">
              {row.participants.map((p) => (
                <li className="py-2 text-sm flex flex-wrap justify-between gap-1" key={p.id}>
                  <span>{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.sessions} named · {p.onlyNamed} sole named
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No active consultant or SAS doctor named in linked records.
            </p>
          )}
          <h3 className="text-sm font-semibold">Session records</h3>
          <ul className="divide-y">
            {row.details.slice(0, allDetails ? undefined : 12).map((d) => (
              <li className="py-2 text-sm" key={d.id}>
                <Link
                  to="/calendar"
                  search={{ date: d.date, view: "day" }}
                  className="font-medium text-primary underline"
                >
                  {formatDateGB(d.date)} · {d.slot.toUpperCase()}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {d.seniors.length
                    ? d.seniors.map((id) => names.get(id) ?? "Unknown").join(", ")
                    : "No active consultant/SAS named"}
                  {d.unverified && " · Verify source"}
                  {d.unmappedStaff && " · Staff reference requires review"}
                </p>
              </li>
            ))}
          </ul>
          {row.details.length > 12 && (
            <Button variant="outline" size="sm" onClick={() => setAllDetails(!allDetails)}>
              {allDetails ? "Show first 12" : "Show all " + row.details.length}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
