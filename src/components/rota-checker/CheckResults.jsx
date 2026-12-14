import { useState } from "react";
import { RULES } from "@/features/rota-checker/rules";
import { formatTime } from "@/features/rota-checker/time";
import SpreadsheetPreview from "./SpreadsheetPreview";
const label = (p) =>
  ({
    issues_found: "Issues found",
    review_needed: "Review required",
    insufficient_data: "Insufficient data",
    no_issues_in_checked_rules: "No issues in the assessed checks",
  })[p] ?? p.replaceAll("_", " ");
export default function CheckResults({ result, onExport, busy }) {
  const { report, proposals, sources } = result,
    [tab, setTab] = useState("issues"),
    [person, setPerson] = useState("all"),
    [page, setPage] = useState(0),
    [focus, setFocus] = useState(null),
    [sourceName, setSourceName] = useState(sources[0]?.name),
    names = new Map(report.people.map((p) => [p.id, p.name]));
  const filtered = report.issues.filter((p) => person === "all" || p.personId === person),
    rules = report.coverage.filter((p) => person === "all" || p.personId === person),
    selected = sources.find((p) => p.name === sourceName) ?? sources[0],
    jump = (ref) => {
      if (!ref) return;
      setSourceName(ref.sheet);
      setFocus(ref);
      setTab("sheet");
    };
  return (
    <section className="space-y-5 rounded-xl border bg-card p-5" aria-label="Rota analysis results">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{label(report.overall)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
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
          ["Errors", report.summary.errors],
          ["Warnings", report.summary.warnings],
          ["Unassessed checks", report.summary.notAssessed],
          ["Unresolved cells", report.summary.unknownCells],
        ].map(([name, n]) => (
          <div key={name} className="rounded-lg bg-muted/40 p-4">
            <strong className="block text-2xl">{n}</strong>
            <span className="text-sm text-muted-foreground">{name}</span>
          </div>
        ))}
      </div>
      <p className="text-sm">
        {report.basis} The report does not certify full compliance or change the operational rota.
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
        <p className="text-sm text-muted-foreground">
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
          ["issues", "Issues"],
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
              "rounded-lg border px-3 py-2 text-sm " + (tab === id ? "bg-accent font-semibold" : "")
            }
            onClick={() => {
              setTab(id);
              setPage(0);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {["issues", "coverage", "hours"].includes(tab) && (
        <label className="block max-w-sm text-sm">
          Doctor
          <select
            className="ml-3 rounded border bg-background p-2"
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
      {tab === "issues" && (
        <div className="space-y-3">
          {!filtered.length && (
            <p className="rounded-lg bg-muted/40 p-4 text-sm">
              No errors or warnings were identified in the assessed records. Review unassessed
              checks and unresolved cells.
            </p>
          )}
          {filtered.slice(page * 15, page * 15 + 15).map((issue) => (
            <article
              key={issue.id}
              className={
                "space-y-2 rounded-lg border-l-4 p-4 " +
                (issue.severity === "error"
                  ? "border-red-500 bg-red-50 text-red-950"
                  : "border-amber-500 bg-amber-50 text-amber-950")
              }
            >
              <div className="flex flex-wrap justify-between gap-2">
                <h3 className="font-semibold">
                  {issue.rule === "service_cover"
                    ? "Department"
                    : (names.get(issue.personId) ?? "Spreadsheet import")}{" "}
                  · {RULES[issue.rule]?.label ?? "Input needs correction"}
                </h3>
                <span className="text-xs uppercase">{issue.severity}</span>
              </div>
              <p className="text-sm">{issue.message}</p>
              {issue.earliestStartMs && (
                <p className="text-sm font-medium">
                  Earliest restart under the applicable rest rules:{" "}
                  {formatTime(issue.earliestStartMs)}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {[
                  ...new Map(
                    (issue.refs ?? []).map((r) => [r.sheet + "!" + r.address, r]),
                  ).values(),
                ]
                  .slice(0, 12)
                  .map((ref) => (
                    <button
                      type="button"
                      key={ref.sheet + "!" + ref.address}
                      className="rounded border border-current/20 px-2 py-1 text-xs underline"
                      onClick={() => jump(ref)}
                    >
                      {ref.sheet}!{ref.address}
                    </button>
                  ))}
              </div>
              <p className="text-xs">{issue.source}</p>
            </article>
          ))}
          {filtered.length > 15 && (
            <div className="flex justify-between text-sm">
              <button
                type="button"
                disabled={!page}
                className="rounded border px-3 py-1"
                onClick={() => setPage((p) => p - 1)}
              >
                Previous issues
              </button>
              <span>
                {page + 1} / {Math.ceil(filtered.length / 15)}
              </span>
              <button
                type="button"
                disabled={(page + 1) * 15 >= filtered.length}
                className="rounded border px-3 py-1"
                onClick={() => setPage((p) => p + 1)}
              >
                Next issues
              </button>
            </div>
          )}
          {report.unknownCells?.length > 0 && (
            <div className="rounded-lg border bg-blue-50 p-4 text-sm text-blue-950">
              <p>
                {report.unknownCells.length} blank cells remain unresolved. Confirm their meaning in
                the import setup.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {report.unknownCells.slice(0, 10).map((ref) => (
                  <button
                    type="button"
                    className="underline"
                    key={ref.sheet + "!" + ref.address}
                    onClick={() => jump(ref)}
                  >
                    {ref.sheet}!{ref.address}
                  </button>
                ))}
              </div>
            </div>
          )}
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
            Observed averages do not establish contractual compliance. NROC availability is not
            treated as worked time; its expected work must be supplied.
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
