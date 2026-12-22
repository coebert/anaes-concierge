import { useState, useMemo } from "react";
import { RULES } from "@/features/rota-checker/rules";
import {
  presentFindings,
  inputGroups,
  isInput,
  displayDate,
} from "@/features/rota-checker/findings";
import FindingList from "./FindingList";
import SpreadsheetPreview from "./SpreadsheetPreview";
const label = (p) =>
  ({
    issues_found: "Issues found",
    review_needed: "Review required",
    insufficient_data: "Insufficient data",
    no_issues_in_checked_rules: "No issues in the assessed checks",
  })[p] ?? p.replaceAll("_", " ");
export default function CheckResults({ result, onExport, busy, onReview }) {
  const { report, proposals, sources } = result,
    all = useMemo(() => presentFindings(report), [report]),
    flags = all.filter((p) => !isInput(p)),
    questions = inputGroups(all, report.unknownCells ?? []),
    [tab, setTab] = useState(flags.length || !questions.length ? "issues" : "input"),
    [person, setPerson] = useState("all"),
    [unassessedOnly, setUnassessedOnly] = useState(false),
    [page, setPage] = useState(0),
    [focus, setFocus] = useState(null),
    [sourceName, setSourceName] = useState(sources[0]?.name),
    [returnTab, setReturnTab] = useState("issues");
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
    selected = sources.find((p) => p.name === sourceName) ?? sources[0],
    jump = (ref) => {
      if (!ref) return;
      setSourceName(ref.sheet);
      setFocus(ref);
      setReturnTab(tab);
      setTab("sheet");
    };
  return (
    <section className="space-y-5 rounded-xl border bg-card p-5" aria-label="Rota analysis results">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">
            {!flags.length && questions.length && report.overall !== "insufficient_data"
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
        <button
          type="button"
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          disabled={busy}
          onClick={onExport}
        >
          Download highlighted Excel report
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Rota findings", flags.length, "issues"],
          ["Workbook questions", questions.length, "input"],
          ["Unassessed checks", report.summary.notAssessed, "coverage"],
          ["Blank cells", report.summary.unknownCells, "input"],
        ].map(([name, n, view]) => (
          <button
            type="button"
            key={name}
            className="rounded-lg border bg-muted/40 p-3 text-left hover:bg-accent"
            onClick={() => {
              setTab(view);
              setUnassessedOnly(view === "coverage");
              setPage(0);
              setPerson("all");
            }}
          >
            <strong className="block text-2xl">{n.toLocaleString("en-GB")}</strong>
            <span className="text-sm">{name}</span>
          </button>
        ))}
      </div>
      {questions.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>Partial check.</strong> The findings use the duties with recorded times. Check any
          outstanding entries before relying on the totals.{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              setTab("input");
              setPerson("all");
            }}
          >
            Review workbook questions
          </button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {report.basis} The checker does not certify full compliance or change the live rota.
      </p>
      {report.department ? (
        <p role="status" className="rounded-lg border bg-muted/50 p-3 text-sm">
          <strong>
            Departmental cover ·{" "}
            {report.department.status === "checked"
              ? "covered"
              : report.department.status === "issues_found"
                ? "gaps found"
                : "unassessed"}
          </strong>{" "}
          {report.department.detail}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Departmental cover was not checked. To assess minimum staffing, include both groups and
          enable the out-of-hours check.
        </p>
      )}
      {report.summary.truncated && (
        <p role="alert" className="rounded-lg border bg-amber-50 p-3 text-sm text-amber-950">
          The detailed report reached its issue limit. Correct the input problems or split the
          workbook before relying on this analysis.
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Analysis views">
        {[
          ["issues", "Rota findings"],
          ["input", "Workbook questions"],
          ["suggestions", "Suggested changes"],
          ["coverage", "Rule coverage"],
          ["sheet", "Highlighted worksheet"],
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
              setTab(id);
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
      {(tab === "issues" || tab === "input") && (
        <FindingList
          key={tab + person}
          items={filtered.filter((p) => !isInput(p))}
          review={tab === "input"}
          groups={groups}
          jump={jump}
          onReview={onReview}
          sources={sources}
        />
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
          {!rules.length && <p className="text-sm">No checks match this selection.</p>}
          {rules.slice(page * 20, page * 20 + 20).map((p, i) => (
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
              <p className="mt-1 text-xs text-muted-foreground">{p.source}</p>
            </article>
          ))}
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
        </div>
      )}
      {tab === "sheet" && selected && (
        <div className="space-y-4">
          <label className="text-sm">
            Worksheet
            <select
              className="ml-3 rounded border bg-background p-2"
              value={selected.name}
              onChange={(e) => {
                setSourceName(e.target.value);
                setFocus(null);
              }}
            >
              {sources.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          </label>
          {focus && (
            <p className="text-sm font-medium">
              Selected cell {focus.sheet}!{focus.address}{" "}
              <button type="button" className="ml-2 underline" onClick={() => setTab(returnTab)}>
                Back to {returnTab === "input" ? "workbook questions" : "findings"}
              </button>
            </p>
          )}
          <SpreadsheetPreview
            grid={selected.grid}
            issues={report.issues.map((p) => ({
              ...p,
              refs: (p.refs ?? []).filter((r) => r.sheet === selected.name),
            }))}
            unknown={report.unknownCells.filter((p) => p.sheet === selected.name)}
            focus={focus}
          />
        </div>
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
                      p.shifts,
                      p.totalHours,
                      p.observedAverage,
                      p.adjustedAverage ?? "Not assessed",
                      p.peak168,
                    ].map((v, i) => (
                      <td key={i} className="p-3">
                        {v}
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
