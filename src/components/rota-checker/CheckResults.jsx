import { useState, useMemo } from "react";
import { RULES } from "@/features/rota-checker/rules";
import {
  presentFindings,
  inputGroups,
  missingChecks,
  isInput,
  displayDate,
} from "@/features/rota-checker/findings";
import FindingList from "./FindingList";
import WorkbookView from "./WorkbookView";
const label = (p) =>
  ({
    issues_found: "Issues found",
    review_needed: "Review required",
    insufficient_data: "Insufficient data",
    no_issues_in_checked_rules: "No issues in the assessed checks",
  })[p] ?? p.replaceAll("_", " ");
function NightCover({ cover, jump }) {
  const [mode, setMode] = useState(cover.missing ? "gaps" : "all");
  const [limit, setLimit] = useState(14);
  const rows = cover.rows.filter(
    (r) => mode === "all" || (mode === "gaps" ? r.missing.length : r.cross),
  );
  const concern = cover.missing || !cover.rows.length;
  return (
    <section
      aria-label="Night staffing"
      className={
        "rounded-lg border px-3 py-2 text-sm " +
        (concern ? "border-destructive bg-destructive-muted" : "border-success/40 bg-success-muted")
      }
    >
      <h3 className="font-semibold">Night cover · one SHO and one separate SpR</h3>
      <p className="mt-1 font-medium" role={concern ? "alert" : "status"}>
        {cover.detail}
      </p>
      {!!cover.rows.length && (
        <>
          <details className="mt-1" open={!!cover.missing}>
            <summary className="cursor-pointer font-medium text-primary">
              View night-by-night staffing
            </summary>
            <p className="mt-1 text-xs text-muted-foreground">
              {displayDate(cover.rows[0].date)} to {displayDate(cover.rows.at(-1).date)} by night
              start. Includes the final morning. CT and SPR columns identify the scheduled roles.
              Red senior duties count once as SHO cover. Margin notes alone cannot fill a gap.
              Verify identities and eligibility locally.
            </p>
            <div className="my-3 flex flex-wrap gap-2">
              {[
                ["gaps", "Needs cover or review", cover.missing],
                ["cross", "Red SHO duties", cover.cross],
                ["all", "All nights", cover.rows.length],
              ].map(([id, label, n]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={mode === id}
                  onClick={() => {
                    setMode(id);
                    setLimit(14);
                  }}
                  className={
                    "rounded-md border px-2 py-1 " +
                    (mode === id ? "bg-primary text-primary-foreground" : "bg-background")
                  }
                >
                  {label} ({n})
                </button>
              ))}
            </div>
            {!rows.length && <p>No nights in this view.</p>}
            <ul className="max-h-96 divide-y overflow-auto">
              {rows.slice(0, limit).map((r) => (
                <li key={r.date} className="grid gap-2 py-3 sm:grid-cols-[8rem_1fr_1fr]">
                  <strong>{displayDate(r.date)}</strong>
                  <span className="break-words">SHO · {r.sho}</span>
                  <span className="break-words">SpR · {r.registrar}</span>
                  {!!r.missing.length && (
                    <p className="font-medium text-destructive sm:col-span-3">{r.detail}</p>
                  )}
                  <div className="flex flex-wrap gap-3 sm:col-span-3">
                    {r.refs.map((ref) => (
                      <button
                        type="button"
                        key={ref.sheet + ":" + ref.address}
                        className="text-xs text-primary underline"
                        onClick={() => jump(ref)}
                      >
                        {ref.sheet}!{ref.address}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {rows.length > limit && (
              <button
                type="button"
                onClick={() => setLimit((n) => n + 28)}
                className="mt-2 rounded border p-2"
              >
                Show more nights ({rows.length - limit} left)
              </button>
            )}
          </details>
        </>
      )}
    </section>
  );
}

export default function CheckResults({ result, onExport, busy, onReview }) {
  const { report, proposals, sources } = result,
    all = useMemo(() => presentFindings(report), [report]),
    flags = all.filter((p) => !isInput(p)),
    questions = useMemo(() => inputGroups(all, report.unknownCells ?? []), [all, report]),
    gaps = useMemo(() => missingChecks(report.coverage), [report]),
    peopleFlagged = new Set(flags.map((f) => f.personId).filter(Boolean)).size,
    [tab, setTab] = useState(
      sources.length && report.summary.duties ? "sheet" : questions.length ? "input" : "issues",
    ),
    [person, setPerson] = useState("all"),
    [unassessedOnly, setUnassessedOnly] = useState(false),
    [page, setPage] = useState(0),
    [cursor, setCursor] = useState(null),
    [returnTab, setReturnTab] = useState(null);
  const filtered = all.filter((p) => person === "all" || p.personId === person),
    groups =
      person === "all"
        ? questions
        : inputGroups(
            filtered,
            (report.unknownCells ?? []).filter((c) => c.personId === person),
          ),
    rules = report.coverage.filter(
      (p) =>
        (person === "all" || p.personId === person) &&
        (!unassessedOnly || p.status === "not_assessed"),
    ),
    jump = (ref, item) => {
      if (!ref && !item) return;
      setCursor({ ref, item, scroll: true, center: true });
      setReturnTab(tab === "sheet" ? null : tab);
      setTab("sheet");
    };
  return (
    <section
      className="min-w-0 max-w-full space-y-3 rounded-xl border bg-card p-3 sm:p-5"
      aria-label="Rota analysis results"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">
            {flags.length
              ? flags.length +
                " rota finding" +
                (flags.length === 1 ? "" : "s") +
                (peopleFlagged
                  ? " · " + peopleFlagged + " " + (peopleFlagged === 1 ? "doctor" : "doctors")
                  : "")
              : questions.length && report.overall !== "insufficient_data"
                ? "Workbook review needed"
                : label(report.overall)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {report.window && (
              <>
                {displayDate(report.window.start)} to {displayDate(report.window.end)} ·{" "}
              </>
            )}
            {report.summary.doctors} staff · {report.summary.duties.toLocaleString("en-GB")} duties
            <br />
            {report.ruleset.version} · Europe/London
          </p>
        </div>
        {onExport && (
          <button
            type="button"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            disabled={busy}
            onClick={onExport}
          >
            Download highlighted Excel report
          </button>
        )}
      </div>
      {report.nightCover && <NightCover cover={report.nightCover} jump={jump} />}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          ["Rota findings", flags.length, "issues"],
          ["Workbook questions", questions.filter((q) => q.type !== "Blank cells").length, "input"],
          ["Checks needing information", gaps.length, "coverage"],
          ["Blank cells", report.summary.unknownCells, "input"],
        ].map(([name, n, view]) => (
          <button
            type="button"
            key={name}
            className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2 text-left hover:bg-muted"
            onClick={() => {
              setTab(view);
              setUnassessedOnly(view === "coverage");
              setPage(0);
              setPerson("all");
            }}
          >
            <strong className="block text-xl">{n.toLocaleString("en-GB")}</strong>
            <span className="text-sm">
              {n === 1
                ? name
                    .replace("questions", "question")
                    .replace("findings", "finding")
                    .replace("Checks", "Check")
                    .replace("cells", "cell")
                : name}
            </span>
          </button>
        ))}
      </div>
      {(questions.length > 0 || gaps.length > 0) && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <strong>Partial check.</strong> Findings use the recorded duties.{" "}
          {gaps.length > 0 && (
            <>The {report.summary.notAssessed} incomplete assessments are listed separately. </>
          )}
          {questions.length > 0 && (
            <button
              type="button"
              className="font-medium underline"
              onClick={() => {
                setTab("input");
                setPerson("all");
                setPage(0);
              }}
            >
              Review workbook questions
            </button>
          )}
        </div>
      )}
      {report.department ? (
        <p role="status" className="rounded-lg border bg-muted/50 p-3 text-sm">
          <strong>
            Wider out-of-hours cover ·{" "}
            {report.department.status === "checked"
              ? "covered"
              : report.department.status === "issues_found"
                ? "gaps found"
                : "unassessed"}
          </strong>{" "}
          {report.department.detail}
        </p>
      ) : null}
      {report.summary.truncated && (
        <p role="alert" className="rounded-lg border bg-amber-50 p-3 text-sm text-amber-950">
          The detailed report reached its issue limit. Correct the input problems or split the
          workbook before relying on this analysis.
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Analysis views">
        {[
          ...(sources.length ? [["sheet", "Rota view"]] : []),
          ["issues", "Rota findings"],
          ["input", "Workbook questions"],
          ["suggestions", "Suggested changes"],
          ["coverage", "Rule coverage"],
          ["hours", "Hours summary"],
        ].map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={
              "rounded-lg border px-3 py-2 text-sm " +
              (tab === id ? "bg-primary text-primary-foreground font-semibold" : "")
            }
            onClick={() => {
              if (id === "sheet") setCursor((prev) => (prev ? { ...prev, scroll: false } : null));
              setTab(id);
              setReturnTab(null);
              setUnassessedOnly(false);
              setPage(0);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {["issues", "input", "coverage", "hours"].includes(tab) && (
        <label className="block max-w-sm text-sm">
          Doctor
          <select
            className="mt-1 block w-full rounded border bg-background p-2"
            value={person}
            onChange={(e) => {
              setPerson(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">All doctors</option>
            {report.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {(tab === "issues" ||
        tab === "input" ||
        (tab === "sheet" && ["issues", "input"].includes(returnTab))) && (
        <div hidden={tab === "sheet"}>
          <FindingList
            key={(tab === "sheet" ? returnTab : tab) + person}
            items={filtered.filter((p) => !isInput(p))}
            review={tab === "input" || (tab === "sheet" && returnTab === "input")}
            groups={groups}
            jump={jump}
            onReview={onReview}
            sources={sources}
          />
        </div>
      )}
      {tab === "suggestions" && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Proposals stay within the same confirmed SHO or registrar rota group. Timing-tested
            changes preserve the number and timing of those duty slots and introduce no new assessed
            errors/warnings for either doctor. Competence, consent and remaining unknowns still need
            local review.
          </p>
          {proposals.missingCohorts.length > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              {proposals.missingCohorts.length} doctors have no confirmed rota group and were
              excluded from swap proposals.
            </p>
          )}
          {proposals.requiresCompleteInput && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              Resolve import/blank-cell issues and confirm that all duties are included to enable
              timing-tested proposals. Targeted corrective actions are shown below.
            </p>
          )}
          {proposals.suggestions.map((p) => (
            <article key={p.id} className="space-y-2 rounded-lg border p-4">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded bg-muted px-2 py-1">
                  {p.timingChecked ? "Timing-tested " + p.type : "Manual corrective action"}
                </span>
                {p.cohort && (
                  <span className="rounded bg-accent px-2 py-1 font-semibold">
                    {p.cohort === "sho" ? "SHO" : "Registrar"} only
                  </span>
                )}
              </div>
              <p className="font-medium">{p.description}</p>
              {p.errorsRemoved && (
                <p className="text-sm">
                  {p.errorsRemoved} assessed error{p.errorsRemoved === 1 ? "" : "s"} removed;
                  duty-slot cover preserved.
                </p>
              )}
              <p className="text-sm text-muted-foreground">{p.review}</p>
            </article>
          ))}
          {!proposals.suggestions.length && (
            <p>No corrective changes are proposed for this input.</p>
          )}
          <p className="text-xs text-muted-foreground">
            {proposals.considered} candidate changes checked.
            {proposals.searchLimited
              ? " Search bounded for responsiveness; this is not an exhaustive solution."
              : ""}
          </p>
        </div>
      )}
      {tab === "coverage" && (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={unassessedOnly}
              onChange={(e) => {
                setPage(0);
                setUnassessedOnly(e.target.checked);
              }}
            />
            Show only unassessed checks
          </label>
          {unassessedOnly && !!rules.length && (
            <section
              className="space-y-3 rounded-lg bg-muted/50 p-4 text-sm"
              aria-label="Missing information"
            >
              <h3 className="font-semibold">What still needs checking</h3>
              {missingChecks(rules).map((group) => (
                <details key={group.key}>
                  <summary className="cursor-pointer font-medium">
                    {group.label} · {group.names.length}{" "}
                    {group.names.length === 1 ? "entry" : "entries"}
                  </summary>
                  <p className="my-1">{group.detail}</p>
                  {group.windows.length ? (
                    <ul className="space-y-2">
                      {group.windows.map(({ period, names }) => (
                        <li key={period} className="border-l-2 pl-2">
                          <span className="block font-medium">{period}</span>
                          <span className="text-muted-foreground">{names.join(", ")}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">{group.names.join(", ")}</p>
                  )}
                </details>
              ))}
            </section>
          )}
          {!rules.length && <p className="text-sm">No checks match this selection.</p>}
          {!unassessedOnly &&
            rules.slice(page * 20, page * 20 + 20).map((p, i) => (
              <article
                key={p.personId + "|" + p.rule + "|" + i}
                className="rounded-lg border p-3 text-sm"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>
                    {p.personName} · {RULES[p.rule]?.label ?? p.rule}
                  </strong>
                  <span
                    className={
                      "text-xs uppercase " +
                      (p.status === "not_assessed" ? "text-amber-700" : "text-muted-foreground")
                    }
                  >
                    {p.status.replaceAll("_", " ")}
                  </span>
                </div>
                <p className="mt-2">{p.detail}</p>
                {p.recoveryWindow && <p className="font-medium">{p.recoveryWindow}</p>}
                <p className="mt-1 text-xs text-muted-foreground">{p.source}</p>
              </article>
            ))}
          {!unassessedOnly && (
            <div className="flex justify-between text-sm">
              <button
                type="button"
                disabled={!page}
                className="rounded border px-3 py-1"
                onClick={() => setPage((p) => p - 1)}
              >
                Previous checks
              </button>
              <span>
                {page + 1} / {Math.max(1, Math.ceil(rules.length / 20))}
              </span>
              <button
                type="button"
                disabled={(page + 1) * 20 >= rules.length}
                className="rounded border px-3 py-1"
                onClick={() => setPage((p) => p + 1)}
              >
                Next checks
              </button>
            </div>
          )}
        </div>
      )}
      {tab === "sheet" && !!sources.length && (
        <WorkbookView
          sources={sources}
          report={report}
          items={all}
          cursor={cursor}
          onMove={setCursor}
          back={
            returnTab
              ? {
                  label:
                    "Back to " +
                    ({
                      input: "workbook questions",
                      issues: "findings",
                      coverage: "rule coverage",
                      hours: "hours summary",
                      suggestions: "suggested changes",
                    }[returnTab] ?? "report"),
                  click: () => {
                    setTab(returnTab);
                    setReturnTab(null);
                  },
                }
              : null
          }
        />
      )}
      {tab === "hours" && (
        <div className="overflow-auto">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead>
              <tr>
                {[
                  "Doctor",
                  "Duties",
                  "Known work hours",
                  "Observed hours/week",
                  "Adjusted generic average",
                  "Peak known hours/168h",
                ].map((p) => (
                  <th className="p-3" key={p}>
                    {p}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.stats
                .filter((p) => person === "all" || p.personId === person)
                .map((p) => (
                  <tr key={p.personId} className="border-t">
                    {[
                      p.name,
                      p.shifts || "None recorded",
                      p.totalHours ?? "Not assessed",
                      p.observedAverage ?? "Not assessed",
                      p.adjustedAverage ?? "Not assessed",
                      p.peak168 ?? "Not assessed",
                    ].map((v, i) => (
                      <td
                        key={i}
                        className={
                          "p-3 " +
                          (i === 5 && p.peak168 > 72 ? "bg-red-100 text-red-950 font-semibold" : "")
                        }
                      >
                        {i === 5 &&
                        p.peak168 > 72 &&
                        flags.some(
                          (item) =>
                            item.personId === p.personId &&
                            item.rule === "rolling_hours" &&
                            Math.abs(item.actualHours - p.peak168) < 0.01,
                        ) ? (
                          <button
                            type="button"
                            className="underline"
                            aria-label={p.name + " · show " + v + " hours on rota"}
                            onClick={() => {
                              const issue = flags.find(
                                (item) =>
                                  item.personId === p.personId &&
                                  item.rule === "rolling_hours" &&
                                  Math.abs(item.actualHours - p.peak168) < 0.01,
                              );
                              if (issue) jump(issue.refs?.[0], issue);
                            }}
                          >
                            {v} h
                          </button>
                        ) : (
                          v
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted-foreground">
            Totals include only the portion of each duty inside the selected dates. Overnight work
            after the final midnight falls outside this period. Observed averages do not establish
            contractual compliance. NROC availability is not treated as worked time; its expected
            work must be supplied.
          </p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {report.basis} One run can trigger several checks. The checker cannot certify compliance or
        change the live rota.
        {onReview &&
          !report.department &&
          " Enable the wider check to review evenings, weekends and bank holidays."}
      </p>
      <a
        className="inline-block text-xs text-primary underline"
        href={report.ruleset.url}
        target="_blank"
        rel="noreferrer"
      >
        Read the source terms and conditions
      </a>
    </section>
  );
}
