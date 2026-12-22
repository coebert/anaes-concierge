import { useState } from "react";
const control = "min-w-0 rounded-md border bg-background px-2 py-1.5 text-sm";
const work = (d) => ["resident", "study_leave"].includes(d.kind);
export default function DetectedRotas({
  setup,
  change,
  onCheck,
  onManual,
  busy,
  hasImport,
  expanded,
  setExpanded,
}) {
  const { sheets, definitions } = setup;
  const [showTimes, setShowTimes] = useState(false);
  const count = (key) => sheets.reduce((sum, s) => sum + s[key], 0);
  const missing = definitions.filter((d) => work(d) && (!d.start || !d.end));
  const timed = definitions.filter((d) => work(d) && d.start && d.end);
  const times = new Map();
  for (const d of timed) {
    const time = d.start + "–" + d.end;
    times.set(time, [
      ...(times.get(time) ?? []),
      d.code.replace(/ \d\d:\d\d–\d\d:\d\d$/, " (colour key)"),
    ]);
  }
  const edit = (d, field, value) =>
    change({
      ...setup,
      definitions: definitions.map((item) => (item === d ? { ...d, [field]: value } : item)),
    });
  const checkbox = (field, label) => (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={!!setup[field]}
        onChange={(e) => change({ ...setup, [field]: e.target.checked })}
      />
      {label}
    </label>
  );
  return (
    <section
      id="detected-rotas"
      tabIndex={-1}
      aria-label="Detected rotas"
      className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {sheets.length === 1 ? "Rota detected" : "Rotas detected"}
        </h2>
        <button type="button" className="text-sm text-primary underline" onClick={onManual}>
          Set up individual worksheets
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {sheets.map((s) => (
          <div key={s.name} className="rounded-lg bg-muted/50 p-3 text-sm">
            <p className="font-semibold">
              {s.name} <span className="ml-2 font-mono text-xs font-normal">{s.range}</span>
            </p>
            <p>
              {s.staff} staff columns across {s.dates} days
            </p>
            {s.repeated.length > 0 && (
              <p className="mt-1 text-xs">
                Repeated headings in {s.repeated.join(", ")} are kept separate.
              </p>
            )}
          </div>
        ))}
      </div>
      <p className="text-sm">
        The checker automatically reads saved Excel values. Weekdays, bank holiday lookups and
        totals are outside the duty grid.{" "}
        {count("colourDays") > 0 && (
          <>The colour key sets the times for {count("colourDays")} duties.</>
        )}
      </p>
      <p className="rounded-md bg-muted/60 p-3 text-sm">
        <strong>Night cover is always checked.</strong> Each night needs an SHO and a separate SpR
        from 20:00 to 08:30. Red senior duties and named (Night) entries indicate SHO cover.
        Repeated entries count once.
      </p>
      <div className="space-y-2 text-sm">
        <h3 className="font-semibold">Times used for this check</h3>
        {[...times].map(([time, codes]) => (
          <div key={time} className="flex flex-wrap gap-x-4">
            <span className="min-w-28 font-medium tabular-nums">{time}</span>
            <span>{codes.join(", ")}</span>
          </div>
        ))}
        {definitions.some((d) => d.kind === "not_on_call") && (
          <p className="text-sm">
            NOC records a request to avoid on-call work. It adds no duty or rest hours.
          </p>
        )}
        {definitions.some((d) => d.nonCover) && (
          <p className="text-xs text-muted-foreground">
            Timed education and shadow shifts count as work and stay with that doctor. They do not
            provide independent cover.
          </p>
        )}
      </div>
      {hasImport && expanded && (
        <p className="text-xs text-muted-foreground">
          Changing the import will reset the additional checks. Review those settings again after
          rechecking.
        </p>
      )}
      {missing.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <strong>
            Times needed for {missing.map((d) => d.code + " (" + d.count + ")").join(", ")}
          </strong>
          <p>
            You can check the remaining duties now. These entries will stay out of the hours and
            rest calculations until you set their meaning or times.
          </p>
        </div>
      )}
      <details
        open={expanded}
        onToggle={(e) => setExpanded(e.currentTarget.open)}
        className="rounded-lg border p-3"
      >
        <summary className="cursor-pointer text-sm font-medium">
          Review times, blank cells and rota groups
        </summary>
        <div className="mt-4 space-y-4">
          <p className="text-sm">
            Use local times including handover. A finish before the start means the following
            morning. Changes apply only to this check.
          </p>
          <div className="divide-y">
            {definitions
              .filter((d) => showTimes || !d.confirmed)
              .map((d) => (
                <div
                  key={d.code}
                  className="grid grid-cols-2 items-end gap-2 py-3 sm:grid-cols-[minmax(8rem,1fr)_minmax(8rem,1fr)_auto_auto]"
                >
                  <p className="self-center break-words text-sm font-medium">
                    {d.code} <span className="font-normal text-muted-foreground">({d.count})</span>
                  </p>
                  <select
                    aria-label={"Meaning for " + d.code}
                    className={control}
                    value={d.kind}
                    onChange={(e) => edit(d, "kind", e.target.value)}
                  >
                    <option value="resident">Work</option>
                    <option value="not_on_call">Not on call</option>
                    <option value="off">Rest / off</option>
                    <option value="annual_leave">Annual leave</option>
                    <option value="study_leave">Study leave</option>
                    <option value="sick">Sick leave</option>
                    <option value="unavailable">Unavailable</option>
                  </select>
                  {["start", "end"].map((k) => (
                    <label key={k} className="grid min-w-0 gap-1 text-xs">
                      {k === "start" ? "Start" : "Finish"}
                      <input
                        aria-label={(k === "start" ? "Start" : "Finish") + " for " + d.code}
                        disabled={!work(d)}
                        className={control + " w-full disabled:opacity-50"}
                        type="time"
                        value={work(d) ? (d[k] ?? "") : ""}
                        onChange={(e) => edit(d, k, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
              ))}
          </div>
          {!showTimes && definitions.some((d) => d.confirmed) && (
            <button type="button" className="text-sm underline" onClick={() => setShowTimes(true)}>
              Show rest, leave and request codes
            </button>
          )}
          {count("blanks") > 0 &&
            checkbox(
              "blankMeansRest",
              "All " +
                count("blanks").toLocaleString("en-GB") +
                " blank duty cells mean rest or no scheduled work. Leave unticked if unsure.",
            )}
          {sheets.some((s) => s.repeated.length > 0) &&
            checkbox(
              "separateConfirmed",
              "Each staff column represents a different person, including repeated initials.",
            )}
          {count("notes") + count("undated") > 0 &&
            checkbox(
              "notesConfirmed",
              "I have checked the " +
                count("notes") +
                " side entries and " +
                count("undated") +
                " undated entries. They add no extra duties.",
            )}
          {checkbox(
            "confirmGroups",
            "Confirm rota groups for swaps and the wider out-of-hours check. " +
              sheets
                .map((s) => s.name + " = " + (s.group === "sho" ? "SHO" : "registrar"))
                .join(", ") +
              ".",
          )}
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded-lg bg-primary px-5 py-3 font-medium text-primary-foreground disabled:opacity-50"
          disabled={busy}
          onClick={onCheck}
        >
          {hasImport ? "Recheck" : "Check"} {sheets.map((s) => s.name).join(" and ")}
        </button>
        <span className="text-xs text-muted-foreground">
          Uses the times shown above. You can review the settings and run it again.
        </span>
      </div>
    </section>
  );
}
