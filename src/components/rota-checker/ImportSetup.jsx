import { FIELDS, columnLabel } from "@/features/rota-checker/import-model";
import SpreadsheetPreview from "./SpreadsheetPreview";
const input = "mt-1 block w-full rounded-md border bg-background p-2 text-sm";
export default function ImportSetup({
  model,
  config,
  setConfig,
  definitions,
  setDefinitions,
  onSheet,
  onRefresh,
  busy,
}) {
  const headers = model.grid[(config.headerRow ?? 1) - 1] ?? [],
    primary = ["person", "date", "start", "end", "code", "rotaCohort"],
    setField = (name, value) =>
      setConfig((p) => ({
        ...p,
        fields: { ...p.fields, [name]: value === "" ? undefined : Number(value) },
      })),
    columns = Array.from({ length: Math.max(0, ...model.grid.map((r) => r.length)) }, (_, i) => i);
  const mapping = (name) => (
    <label key={name} className="text-sm">
      {FIELDS[name]}
      <select
        className={input}
        value={config.fields?.[name] ?? ""}
        onChange={(e) => setField(name, e.target.value)}
      >
        <option value="">Not used</option>
        {columns.map((c) => (
          <option key={c} value={c}>
            {columnLabel(c)} ·{" "}
            {headers[c] instanceof Date
              ? headers[c].toISOString().slice(0, 10)
              : String(headers[c] ?? "Untitled").slice(0, 55)}
          </option>
        ))}
      </select>
    </label>
  );
  const change = (index, name, value) =>
    setDefinitions((p) =>
      p.map((d, i) =>
        i === index
          ? {
              ...d,
              [name]: value,
              ...(["start", "end", "kind"].includes(name) ? { confirmed: false } : {}),
            }
          : d,
      ),
    );
  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="text-lg font-semibold">Map the spreadsheet</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Worksheet
            <select
              disabled={busy}
              className={input}
              value={model.sheetName}
              onChange={(e) => onSheet(e.target.value)}
            >
              {model.sheetNames.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Layout
            <select
              className={input}
              value={config.layout}
              onChange={(e) => setConfig((p) => ({ ...p, layout: e.target.value }))}
            >
              <option value="records">One duty per row</option>
              <option value="staff-rows">Doctors in rows, dates in columns</option>
              <option value="date-rows">Dates in rows, doctors in columns</option>
            </select>
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            ["headerRow", "Header row"],
            ["firstDataRow", "First data row"],
            ["lastDataRow", "Last data row"],
          ].map(([name, label]) => (
            <label key={name} className="text-sm">
              {label}
              <input
                className={input}
                type="number"
                min="1"
                max={model.grid.length}
                value={config[name] ?? ""}
                onChange={(e) => setConfig((p) => ({ ...p, [name]: Number(e.target.value) }))}
              />
            </label>
          ))}
        </div>
        {config.layout === "records" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{primary.map(mapping)}</div>
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                Optional columns: LTFT, fixed days, locked duties, grade, breaks and NROC
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Object.keys(FIELDS)
                  .filter((p) => !primary.includes(p))
                  .map(mapping)}
              </div>
            </details>
          </>
        ) : (
          <>
            <label className="block max-w-sm text-sm">
              {config.layout === "staff-rows" ? "Doctor-name column" : "Date column"}
              <select
                className={input}
                value={config.layout === "staff-rows" ? config.personColumn : config.dateColumn}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    [p.layout === "staff-rows" ? "personColumn" : "dateColumn"]: Number(
                      e.target.value,
                    ),
                  }))
                }
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {columnLabel(c)}
                  </option>
                ))}
              </select>
            </label>
            {config.layout === "date-rows" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["firstStaffColumn", "First staff column"],
                    ["lastStaffColumn", "Last staff column"],
                  ].map(([id, text]) => (
                    <label className="text-sm" key={id}>
                      {text}
                      <select
                        className={input}
                        value={
                          config[id] ??
                          (id === "firstStaffColumn" ? config.dateColumn + 1 : columns.at(-1))
                        }
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            [id]: Number(e.target.value),
                            notesConfirmed: false,
                            separateConfirmed: false,
                          }))
                        }
                      >
                        {columns
                          .filter((c) => c > config.dateColumn)
                          .map((c) => (
                            <option key={c} value={c}>
                              {columnLabel(c)}{" "}
                              {headers[c] ? "· " + String(headers[c]).slice(0, 40) : ""}
                            </option>
                          ))}
                      </select>
                    </label>
                  ))}
                </div>
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!!config.separateConfirmed}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, separateConfirmed: e.target.checked }))
                    }
                  />
                  Each column identifies a separate doctor, including repeated headings.
                </label>
                {(config.notes?.length || config.undated?.length) > 0 && (
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={!!config.notesConfirmed}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, notesConfirmed: e.target.checked }))
                      }
                    />
                    I have checked the side notes and undated rows for additional duties.
                  </label>
                )}
              </>
            )}
            {config.layout === "staff-rows" && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold">
                  Doctor ID, rota group and working pattern
                </summary>
                <div className="grid gap-3 sm:grid-cols-2 mt-2">
                  {[
                    "personId",
                    "grade",
                    "rotaCohort",
                    "fte",
                    "contractedHours",
                    "fixedDaysOff",
                  ].map(mapping)}
                </div>
              </details>
            )}
            <label className="flex items-start gap-3 rounded-lg bg-muted/40 p-3 text-sm">
              <input
                className="mt-1"
                type="checkbox"
                checked={!!config.blankMeansRest}
                onChange={(e) => setConfig((p) => ({ ...p, blankMeansRest: e.target.checked }))}
              />
              I confirm blank duty cells mean rest/off. Otherwise blanks remain unresolved.
            </label>
          </>
        )}
        {model.metadata.formulaCount > 0 && (
          <p className="text-sm text-muted-foreground">
            Saved Excel results are read automatically. Only missing or invalid results needed for
            this rota are flagged.
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          className="rounded-lg border px-3 py-2 text-sm"
          onClick={onRefresh}
        >
          Refresh shift codes from this mapping
        </button>
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Preview the source worksheet
          </summary>
          <div className="mt-4">
            <SpreadsheetPreview grid={model.grid} />
          </div>
        </details>
      </section>
      {definitions.length > 0 && (
        <section className="space-y-4 rounded-xl border bg-card p-5">
          <h2 className="text-lg font-semibold">Confirm shift-code meanings</h2>
          <p className="text-sm text-muted-foreground">
            Explicit start/finish columns take precedence. When only a code is present, enter its
            actual local timings and confirm it. Study leave needs actual attendance times: it
            counts as working time and remains fixed to that doctor. “NROC” means non-resident
            availability; an in-hospital on-call shift is resident work.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead>
                <tr>
                  {["Code", "Meaning", "Start", "Finish", "Paid break minutes", "Confirmed"].map(
                    (p) => (
                      <th key={p} className="p-2">
                        {p}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {definitions.map((d, i) => (
                  <tr key={d.code} className="border-t">
                    <th className="p-2">{d.code}</th>
                    <td className="p-2">
                      <select
                        aria-label={"Meaning for " + d.code}
                        className="rounded border bg-background p-2"
                        value={d.kind}
                        onChange={(e) => change(i, "kind", e.target.value)}
                      >
                        {[
                          "resident",
                          "nroc",
                          "off",
                          "annual_leave",
                          "study_leave",
                          "sick",
                          "unavailable",
                          "not_on_call",
                        ].map((v) => (
                          <option key={v} value={v}>
                            {v.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    </td>
                    {["start", "end"].map((name) => (
                      <td key={name} className="p-2">
                        <input
                          aria-label={name + " for " + d.code}
                          className="rounded border bg-background p-2"
                          type="time"
                          disabled={!["resident", "nroc", "study_leave"].includes(d.kind)}
                          value={d[name] ?? ""}
                          onChange={(e) => change(i, name, e.target.value)}
                        />
                      </td>
                    ))}
                    <td className="p-2">
                      <input
                        aria-label={"Break minutes for " + d.code}
                        type="number"
                        min="0"
                        max="240"
                        className="w-24 rounded border bg-background p-2"
                        value={d.breakMinutes ?? ""}
                        onChange={(e) => change(i, "breakMinutes", e.target.value)}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        aria-label={"Confirm " + d.code}
                        type="checkbox"
                        checked={!!d.confirmed}
                        onChange={(e) => change(i, "confirmed", e.target.checked)}
                      />
                      {d.kind === "nroc" && (
                        <details className="mt-2">
                          <summary className="cursor-pointer">NROC data</summary>
                          <div className="space-y-2 py-2">
                            {[
                              ["expectedWorkHours", "Expected work hours"],
                              ["unpredictableHours", "Unpredictable hours"],
                              ["totalRestHours", "Expected total rest hours"],
                              ["continuousNightRestHours", "Continuous rest 22:00–07:00"],
                              ["episodes", "Work episodes"],
                              ["handoverMinutes", "Handover extension minutes"],
                            ].map(([name, label]) => (
                              <label key={name} className="block text-xs">
                                {label}
                                <input
                                  type="number"
                                  min="0"
                                  step="0.25"
                                  className={input}
                                  value={d[name] ?? ""}
                                  onChange={(e) => change(i, name, e.target.value)}
                                />
                              </label>
                            ))}
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
