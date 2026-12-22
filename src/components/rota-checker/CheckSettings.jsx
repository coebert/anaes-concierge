import { useServerFn } from "@tanstack/react-start";
import { getGeneratorBankHolidays } from "@/lib/rota-generator-functions";
import { QueryErrorNotice } from "@/components/query-state-notice";
import { useState } from "react";
const input = "mt-1 block w-full rounded-md border bg-background p-2 text-sm";
export default function CheckSettings({ imported, options, setOptions }) {
  const fetchHolidays = useServerFn(getGeneratorBankHolidays);
  const [fetchState, setFetchState] = useState("idle");
  const loadHolidays = async () => {
    const { windowStart: start, windowEnd: end } = options;
    setFetchState("loading");
    try {
      const r = await fetchHolidays();
      if (!r.years.includes(start.slice(0, 4)) || !r.years.includes(end.slice(0, 4))) throw Error();
      const bankHolidays = r.holidays
        .map((p) => p.date)
        .filter((d) => d >= start && d <= end)
        .join(", ");
      setOptions((p) =>
        p.windowStart === start && p.windowEnd === end
          ? { ...p, bankHolidays, holidaysConfirmed: false }
          : p,
      );
      setFetchState("loaded");
    } catch {
      setFetchState("failed");
    }
  };
  const draftProblem = imported.issues.find((issue) => issue.id === "draft-inputs");
  const [page, setPage] = useState(0),
    profiles = options.profiles ?? {},
    set = (name, value) =>
      setOptions((p) => ({
        ...p,
        [name]: value,
        ...(name === "leaveAdjustmentDays" ? { referenceConfirmed: false } : {}),
        ...(name === "windowStart" || name === "windowEnd"
          ? {
              completeWindow: false,
              fullCycle: false,
              repeats: false,
              referenceConfirmed: false,
              holidaysConfirmed: false,
              bankHolidays: "",
            }
          : {}),
        ...(name === "bankHolidays" ? { holidaysConfirmed: false } : {}),
        ...((name === "fullCycle" || name === "completeWindow") && !value
          ? { repeats: false }
          : {}),
      })),
    setProfile = (id, name, value) =>
      setOptions((p) => ({
        ...p,
        profiles: { ...p.profiles, [id]: { ...p.profiles?.[id], [name]: value } },
      })),
    cohort = (person) => person.rotaCohort || profiles[person.id]?.rotaCohort || "";
  const assign = (group) =>
    setOptions((p) => ({
      ...p,
      profiles: Object.fromEntries(
        imported.people.map((person) => [
          person.id,
          {
            ...p.profiles?.[person.id],
            rotaCohort: (p.profiles?.[person.id]?.rotaCohort ?? person.rotaCohort) || group,
          },
        ]),
      ),
    }));
  const agreement = (name, label) => (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">{label}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="col-span-full flex gap-3 text-sm">
          <input
            type="checkbox"
            checked={!!options[name]?.declared}
            onChange={(e) => set(name, { ...options[name], declared: e.target.checked })}
          />
          A documented, current agreement covers the doctors being checked.
        </label>
        <label className="text-sm">
          Agreement reference
          <input
            className={input}
            maxLength={200}
            value={options[name]?.reference ?? ""}
            onChange={(e) => set(name, { ...options[name], reference: e.target.value })}
          />
        </label>
        <label className="text-sm">
          Reviewed on
          <input
            className={input}
            type="date"
            value={options[name]?.reviewedOn ?? ""}
            onChange={(e) => set(name, { ...options[name], reviewedOn: e.target.value })}
          />
        </label>
        <label className="text-sm">
          Valid until
          <input
            className={input}
            type="date"
            value={options[name]?.validUntil ?? ""}
            onChange={(e) => set(name, { ...options[name], validUntil: e.target.value })}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          The rule extension is used only with a reference and dates showing an annual review
          covering this period. The app records your declaration; it cannot verify the approval.
        </p>
      </div>
    </details>
  );
  return (
    <section className="space-y-5 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">Set the period and rota groups</h2>
      <p className="text-sm">
        {imported.shifts.length} {imported.shifts.length === 1 ? "duty" : "duties"} and{" "}
        {imported.people.length} {imported.people.length === 1 ? "doctor" : "doctors"} read.{" "}
        {imported.issues.length} import issue{imported.issues.length === 1 ? "" : "s"};{" "}
        {imported.unknownCells.length} unresolved blank cell
        {imported.unknownCells.length === 1 ? "" : "s"}.
      </p>
      {imported.draftEvidence && (
        <p className="rounded-md border p-3 text-sm">
          The checker uses the draft’s {imported.draftEvidence.requestCount} approved or pending
          requests when checking duties and suggesting changes. Review the bank holiday dates before
          confirming cover.
        </p>
      )}
      {draftProblem && (
        <p role="alert" className="text-sm text-destructive">
          {draftProblem.message}
        </p>
      )}
      {imported.draftPeriod && (
        <p className="rounded-md border bg-muted/50 p-3 text-sm">
          Draft period{" "}
          <strong>
            {imported.draftPeriod.start.split("-").reverse().join("/")} to{" "}
            {imported.draftPeriod.end.split("-").reverse().join("/")}
          </strong>
          .{" "}
          {options.windowStart === imported.draftPeriod.start &&
          options.windowEnd === imported.draftPeriod.end
            ? "These dates are selected."
            : "You are checking a different period."}{" "}
          Keep the preceding night in the worksheet to check morning cover and rest.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">
          Check from
          <input
            type="date"
            className={input}
            value={options.windowStart ?? ""}
            onChange={(e) => set("windowStart", e.target.value)}
          />
        </label>
        <label className="text-sm">
          Check through
          <input
            type="date"
            className={input}
            value={options.windowEnd ?? ""}
            onChange={(e) => set("windowEnd", e.target.value)}
          />
        </label>
      </div>
      <div className="space-y-3 text-sm">
        {[
          [
            "completeWindow",
            "I confirm the included worksheets together cover all duties, locum work, training and handover for every listed doctor over the supplied period, including dates not shown.",
          ],
          ["fullCycle", "The checked period is a complete rota cycle."],
          [
            "repeats",
            "This complete cycle repeats. Check its end-to-start joins using the same duty pattern.",
          ],
        ].map(([name, label]) => (
          <label key={name} className="flex items-start gap-3">
            <input
              className="mt-1"
              type="checkbox"
              disabled={name === "repeats" && (!options.fullCycle || !options.completeWindow)}
              checked={!!options[name]}
              onChange={(e) => set(name, e.target.checked)}
            />
            {label}
          </label>
        ))}
      </div>
      <section className="rounded-lg border p-4 text-sm space-y-3">
        <p>
          <strong>Minimum night cover is always checked</strong> for an SHO and a separate SpR from
          20:00 to 08:30, including the last night.
        </p>
        <label className="flex items-start gap-3 font-medium">
          <input
            className="mt-1"
            type="checkbox"
            checked={!!options.checkCover}
            onChange={(e) => set("checkCover", e.target.checked)}
          />
          Also check weekday evenings, weekends and bank holidays
        </label>
        {options.checkCover && (
          <>
            <p>
              Include both groups and the night before the first checked day. The minimum is one SHO
              and one registrar from 17:00 to 08:00 on weekdays and throughout weekends and bank
              holidays. Study and non-resident on-call duties do not count.
            </p>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1"
                checked={!!options.allClinicalCover}
                onChange={(e) => set("allClinicalCover", e.target.checked)}
              />
              Every resident clinical duty without a service cover flag provides cover. For
              exceptions, add a Service cover column with yes or no per duty.
            </label>
            <button
              type="button"
              className="rounded border px-3 py-2"
              disabled={!options.windowStart || !options.windowEnd || fetchState === "loading"}
              onClick={loadHolidays}
            >
              {fetchState === "loading" ? "Loading dates…" : "Load GOV.UK bank holidays"}
            </button>
            {fetchState === "failed" && (
              <QueryErrorNotice
                error="Enter and confirm dates manually if the period is outside the GOV.UK feed."
                what="bank holidays"
                onRetry={loadHolidays}
              />
            )}
            <label className="block">
              Bank holidays in this period, separated by commas
              <input
                placeholder="DD/MM/YYYY, DD/MM/YYYY"
                maxLength={600}
                disabled={fetchState === "loading"}
                className={input}
                value={options.bankHolidays ?? ""}
                onChange={(e) => set("bankHolidays", e.target.value)}
              />
            </label>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1"
                disabled={fetchState === "loading"}
                checked={!!options.holidaysConfirmed}
                onChange={(e) => set("holidaysConfirmed", e.target.checked)}
              />
              I have checked England and Wales bank holidays for these dates, including any
              substitute days. A blank list means none.
            </label>
          </>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        For a dated non-repeating rota, include at least 14 days before and 7 days after the checked
        period to assess rest and rolling hours at the boundaries. You can still screen a shorter
        extract.
      </p>
      <div className="space-y-3 rounded-lg border p-4">
        <h3 className="font-semibold">SHO and registrar rotas</h3>
        <p className="text-sm text-muted-foreground">
          Swaps and reassignments stay within the same confirmed rota group. Unassigned doctors are
          excluded from the proposal search. To change an imported group, correct the workbook.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded border px-3 py-2 text-sm"
            onClick={() => assign("sho")}
          >
            Mark unassigned as SHO
          </button>
          <button
            type="button"
            className="rounded border px-3 py-2 text-sm"
            onClick={() => assign("registrar")}
          >
            Mark unassigned as registrar
          </button>
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr>
                {["Doctor", "Rota group", "LTFT", "Personal contracted hours/week"].map((p) => (
                  <th key={p} className="p-2">
                    {p}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {imported.people.slice(page * 12, page * 12 + 12).map((p) => (
                <tr key={p.id} className="border-t">
                  <th className="p-2">
                    {p.name}
                    {p.fixedDaysOff?.length > 0 && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        Fixed weekdays off: {p.fixedDaysOff.join(", ")} (Mon=1)
                      </span>
                    )}
                    {p.grade && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {p.grade}
                      </span>
                    )}
                  </th>
                  <td className="p-2">
                    <select
                      aria-label={"Rota group for " + p.name}
                      className="rounded border bg-background p-2"
                      value={cohort(p)}
                      disabled={!!p.rotaCohort}
                      title={
                        p.rotaCohort
                          ? "Assigned in the workbook. Correct the source sheet to change this group."
                          : undefined
                      }
                      onChange={(e) => setProfile(p.id, "rotaCohort", e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      <option value="sho">SHO</option>
                      <option value="registrar">Registrar</option>
                    </select>
                  </td>
                  <td className="p-2">
                    <input
                      aria-label={"LTFT for " + p.name}
                      type="checkbox"
                      checked={!!(profiles[p.id]?.ltft ?? (p.fte != null && p.fte < 1))}
                      onChange={(e) => setProfile(p.id, "ltft", e.target.checked)}
                    />
                  </td>
                  <td className="p-2">
                    <input
                      aria-label={"Contracted hours for " + p.name}
                      type="number"
                      min="0.01"
                      max="48"
                      step="0.01"
                      className="w-28 rounded border bg-background p-2"
                      value={
                        profiles[p.id]?.contractedHours ??
                        (Number.isFinite(p.contractedHours)
                          ? Number(p.contractedHours.toFixed(8))
                          : "")
                      }
                      onChange={(e) =>
                        setProfile(
                          p.id,
                          "contractedHours",
                          e.target.value === "" ? null : Number(e.target.value),
                        )
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {imported.people.length > 12 && (
          <div className="flex justify-between text-sm">
            <button
              type="button"
              disabled={!page}
              className="rounded border px-3 py-1 disabled:opacity-40"
              onClick={() => setPage((p) => p - 1)}
            >
              Previous doctors
            </button>
            <span>
              Page {page + 1} of {Math.ceil(imported.people.length / 12)}
            </span>
            <button
              type="button"
              disabled={(page + 1) * 12 >= imported.people.length}
              className="rounded border px-3 py-1 disabled:opacity-40"
              onClick={() => setPage((p) => p + 1)}
            >
              Next doctors
            </button>
          </div>
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          Generic work-schedule averaging and documented exceptions
        </summary>
        <div className="mt-4 space-y-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              className="mt-1"
              type="checkbox"
              checked={!!options.referenceConfirmed}
              onChange={(e) =>
                setOptions((p) => ({
                  ...p,
                  referenceConfirmed: e.target.checked,
                  averagingMode: "generic",
                }))
              }
            />
            This is the complete generic work-schedule reference period (the shorter of cycle,
            placement or 26 weeks), and I have supplied the prospective leave adjustment below.
          </label>
          <label className="block max-w-sm text-sm">
            Average leave days excluded in this cycle
            <input
              className={input}
              type="number"
              min="0"
              step="0.5"
              value={options.leaveAdjustmentDays ?? 0}
              onChange={(e) => set("leaveAdjustmentDays", Number(e.target.value))}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Leave days are deducted as fifths of a week. Without a confirmed reference period, the
            observed average is descriptive and the contractual average remains unassessed.
          </p>
          {agreement("fiveLongAgreement", "Agreement for up to five consecutive long day shifts")}
          {agreement(
            "eightDaysAgreement",
            "Agreement for up to eight consecutive work days / shifts",
          )}
          {agreement("weekendAgreement", "Required approval for more than one weekend in three")}
          {agreement("nrocAgreement", "Local agreement for extended NROC patterns")}
        </div>
      </details>
    </section>
  );
}
