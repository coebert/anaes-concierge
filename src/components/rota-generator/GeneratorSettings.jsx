import { changeSetting } from "@/features/rota-generator/planning-period";
import { OOH_RULE } from "@/features/rota-generator/config";
const inputClass = "mt-1 block w-full rounded border bg-background p-2 text-sm";
export default function GeneratorSettings({ input, onChange }) {
<<<<<<< HEAD
  const set = (key, value) =>
    onChange({
      ...input,
      [key]: value,
      ...(["startDate", "endDate"].includes(key)
        ? {
            fullCycle: false,
            availabilityConfirmed: false,
            boundaryConfirmed: false,
            budgetsConfirmed: false,
            holidaysConfirmed: false,
            referenceConfirmed: false,
          }
        : {}),
    });
=======
  const set = (key, value) => onChange(changeSetting(input, key, value));
>>>>>>> origin/main
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">Planning period and duty times</h2>
      <p className="text-sm">
        {OOH_RULE} There is no minimum between 08:00 and 17:00 on ordinary weekdays.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["startDate", "From", "date"],
          ["endDate", "Through", "date"],
          ["fullTimeWeeklyHours", "Full-time rota hours/week", "number"],
        ].map(([key, label, type]) => (
          <label key={key} className="text-sm">
            {label}
            <input
              className={inputClass}
              type={type}
              min={type === "number" ? 1 : "2000-01-01"}
              max={type === "number" ? 48 : "2100-12-31"}
              step={type === "number" ? 0.25 : undefined}
              value={input[key]}
              onChange={(e) => set(key, e.target.value)}
            />
          </label>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["day", "Long day"],
          ["night", "Night"],
          ["normal", "Normal day"],
        ].map(([key, label]) => (
          <div key={key} className="rounded-lg border p-3">
            <p className="text-sm font-semibold">{label}</p>
            <div className="mt-2 flex gap-2">
              {["Start", "End"].map((part) => (
                <label className="min-w-0 flex-1 text-xs" key={part}>
                  {part === "End" ? "Finish" : "Start"}
                  <input
                    className={inputClass}
                    type="time"
                    aria-label={label + (part === "End" ? " finish" : " start")}
                    value={input[key + part]}
                    onChange={(e) => set(key + part, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          className="mt-1"
          type="checkbox"
          checked={input.fillNormalDays}
          onChange={(e) => set("fillNormalDays", e.target.checked)}
        />
        Add normal weekday duties towards individual work-hour budgets where rest and availability
        allow. These duties have no staffing minimum.
      </label>
      <p className="text-xs text-muted-foreground">
        Default long days and nights include your 30-minute handovers. Elapsed hours include UK
        clock changes; a clock-back night can exceed 13 hours and needs a different approved duty
        arrangement. The previous evening's night is included to cover the first morning. Duties
        crossing either boundary are shown in full. Full-time hours/week sets the default
        proportional LTFT budget; enter the actual agreed hours where different.
      </p>
    </section>
  );
}
