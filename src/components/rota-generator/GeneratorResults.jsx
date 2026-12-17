import { RULES } from "@/features/rota-checker/rules";
import { useState } from "react";
import { formatTime, localDate, localTime } from "@/features/rota-checker/time";
export default function GeneratorResults({ result, onExport, busy }) {
  const [page, setPage] = useState(0),
    [person, setPerson] = useState("all"),
    filtered = result.shifts.filter((s) => person === "all" || s.personId === person);
  return (
    <section className="space-y-5 rounded-xl border bg-card p-5" aria-label="Generated rota draft">
      <div className="flex flex-wrap justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">
            {result.inputErrors.length
              ? "Fixed constraints need correction"
              : !result.fullCoverage
                ? "Uncovered out-of-hours periods"
                : result.report.summary.errors
                  ? "Cover filled · rule errors to resolve"
                  : result.status === "review_required"
                    ? "Cover filled · checks still need review"
                    : "Cover filled · ready for local review"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {result.shifts.length} duties · {result.evaluated} candidate checks ·{" "}
            {(result.elapsedMs / 1000).toFixed(1)} seconds
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
          onClick={onExport}
        >
          Download Excel draft and checks
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Uncovered OOH periods", result.gaps.length],
          ["Detected rule errors", result.report.summary.errors],
          ["Warnings", result.report.summary.warnings],
          ["Unassessed checks", result.report.summary.notAssessed],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-muted/40 p-4">
            <strong className="block text-2xl">{value}</strong>
            <span className="text-xs">{label}</span>
          </div>
        ))}
      </div>
      <p className="text-sm">{result.basis}</p>
      {result.report.summary.truncated && (
        <p role="alert" className="rounded-lg border p-3 text-destructive">
          Report incomplete. Split the period and recheck before relying on this draft.
        </p>
      )}
      {!!result.report.summary.notAssessed && (
        <details className="rounded-lg border p-4 text-sm">
          <summary className="cursor-pointer font-semibold">
            What still needs checking ({result.report.summary.notAssessed})
          </summary>
          <ul className="mt-3 space-y-3">
            {[
              ...new Set(
                result.report.coverage
                  .filter((p) => p.status === "not_assessed")
                  .map((p) => p.rule),
              ),
            ].map((rule) => {
              const rows = result.report.coverage.filter(
                (p) => p.rule === rule && p.status === "not_assessed",
              );
              return (
                <li key={rule}>
                  <strong>
                    {RULES[rule]?.label ?? rule} · {rows.length}
                  </strong>
                  {[...new Set(rows.map((p) => p.detail))].map((detail) => (
                    <p key={detail}>{detail}</p>
                  ))}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {result.declarations.length > 0 && (
        <p className="rounded-lg border bg-amber-50 p-3 text-sm text-amber-950">
          Some planning evidence is unconfirmed. Review the declarations above before relying on
          this draft.
        </p>
      )}
      {result.capacityLimited && (
        <p role="alert" className="rounded-lg border p-3 text-destructive">
          Draft incomplete. The 20,000-duty limit stopped normal day allocation. Shorten the
          planning period and generate again.
        </p>
      )}
      {result.searchLimited && (
        <p className="rounded-lg border bg-amber-50 p-3 text-sm text-amber-950">
          The bounded search reached its time limit. Uncovered periods may be solvable with a
          different pattern or a smaller planning period.
        </p>
      )}
      {(result.inputErrors.length > 0 || result.report.issues.length > 0) && (
        <div className="space-y-2 rounded-lg border p-4">
          <h3 className="font-semibold">Issues to resolve</h3>
          {[...result.inputErrors, ...result.report.issues].slice(0, 20).map((p, i) => (
            <p key={i} className="text-sm">
              {result.stats.find((s) => s.personId === p.personId)?.name ?? "Rota"}: {p.message}
            </p>
          ))}
          <p className="text-xs text-muted-foreground">
            All issues and check coverage are included in the Excel report.
          </p>
        </div>
      )}
      {result.gaps.length > 0 && (
        <div className="space-y-3 rounded-lg border p-4">
          <h3 className="font-semibold">Uncovered periods</h3>
          {result.gaps.slice(0, 20).map((g, i) => (
            <p key={i} className="text-sm font-medium">
              {g.cohort === "sho" ? "SHO" : "Registrar"} · {formatTime(g.startMs)} to{" "}
              {formatTime(g.endMs)}
            </p>
          ))}
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">
              Why duty templates could not be assigned
            </summary>
            <div className="mt-3 space-y-2">
              {result.unfilled.slice(0, 12).map((p) => (
                <p key={p.id}>
                  {p.date} · {p.cohort} · {p.code}:{" "}
                  {Object.entries(p.reasons ?? {})
                    .map(([reason, n]) => reason + " (" + n + ")")
                    .join("; ") || "Search limit reached or no eligible assignment found."}
                </p>
              ))}
            </div>
          </details>
          <p className="text-sm text-muted-foreground">
            Review leave/request conflicts, same-group capacity, fixed days off and rest periods.
            Add eligible cover or revise the duty pattern; protected requests and work-hour limits
            have not been relaxed. The Excel file contains every uncovered interval.
          </p>
        </div>
      )}
      <div className="overflow-auto">
        <h3 className="mb-3 font-semibold">Hours, LTFT allocation and fairness</h3>
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead>
            <tr>
              {[
                "Doctor",
                "Group",
                "FTE",
                "Work budget",
                "Planned hours",
                "Unallocated",
                "Nights",
                "Weekends",
              ].map((p) => (
                <th key={p} className="p-2">
                  {p}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.stats.map((p) => (
              <tr key={p.personId} className="border-t">
                {[
                  p.name,
                  p.cohort,
                  p.fte,
                  p.targetHours,
                  p.hours,
                  p.shortfall,
                  p.nights,
                  p.weekends,
                ].map((v, i) => (
                  <td key={i} className="p-2">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          Period totals include only duty time inside the planning period. Unallocated hours need a
          work-schedule review; normal days are added only when they fit within the budget and
          safety rules.
        </p>
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold">Draft duties</h3>
        <label className="text-sm">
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
            {result.stats.map((p) => (
              <option key={p.personId} value={p.personId}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="overflow-auto">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead>
              <tr>
                {["Date", "Doctor", "Group", "Duty", "Start", "Finish", "Fixed"].map((p) => (
                  <th key={p} className="p-2">
                    {p}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(page * 20, page * 20 + 20).map((s) => (
                <tr key={s.id} className="border-t">
                  {[
                    localDate(s.startMs),
                    s.personName,
                    s.rotaCohort,
                    s.code,
                    localTime(s.startMs),
                    localTime(s.endMs),
                    s.fixed ? "Yes" : "No",
                  ].map((v, i) => (
                    <td key={i} className="p-2">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-between text-sm">
          <button
            type="button"
            className="underline disabled:opacity-40"
            disabled={!page}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous duties
          </button>
          <span>
            {page + 1} / {Math.max(1, Math.ceil(filtered.length / 20))}
          </span>
          <button
            type="button"
            className="underline disabled:opacity-40"
            disabled={(page + 1) * 20 >= filtered.length}
            onClick={() => setPage((p) => p + 1)}
          >
            Next duties
          </button>
        </div>
      </div>
      <a
        className="inline-block text-xs text-primary underline"
        href={result.report.ruleset.url}
        target="_blank"
        rel="noreferrer"
      >
        Source terms and conditions
      </a>
    </section>
  );
}
