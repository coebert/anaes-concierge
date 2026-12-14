export default function GeneratorDeclarations({ input, onChange }) {
  const declarations = [
    [
      "availabilityConfirmed",
      "The included leave, requests, teaching, fixed duties and other-employer work are complete and current for every doctor.",
    ],
    [
      "boundaryConfirmed",
      "All actual duties in the 14 days before and 3 days after the period are entered in Fixed duties. Dates without entries are confirmed rest.",
    ],
    [
      "budgetsConfirmed",
      "Each doctor's FTE, fixed days off and work-hour budget match their agreed work schedule. Annual leave is credited so it will not be made up on other days.",
    ],
    [
      "holidaysConfirmed",
      "The England/Wales bank holiday list is complete for the selected period.",
    ],
    [
      "fullCycle",
      "The selected period is a complete rota cycle covering a whole number of weeks, so whole-cycle weekend frequency can be checked.",
    ],
    [
      "referenceConfirmed",
      "Select the complete cycle above to confirm that this is also the generic work-schedule reference period (shorter of cycle, placement or 26 weeks). Each doctor has a verified prospective leave adjustment in days, including study-leave prospective cover where applicable.",
    ],
  ];
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">Confirm the planning evidence</h2>
      {declarations.map(([key, label]) => (
        <label key={key} className="flex items-start gap-3 text-sm">
          <input
            className="mt-1"
            type="checkbox"
            disabled={key === "referenceConfirmed" && !input.fullCycle}
            checked={!!input[key]}
            onChange={(e) =>
              onChange({
                ...input,
                [key]: e.target.checked,
                ...(key === "fullCycle" && !e.target.checked ? { referenceConfirmed: false } : {}),
              })
            }
          />
          {label}
        </label>
      ))}
      <p className="text-xs text-muted-foreground">
        Unchecked declarations remain visible in the report. Reference-period averages are assessed
        only with the supplied per-doctor adjustment and declarations. Individual competencies,
        actual breaks and local approval still require review. No request is automatically rejected
        and no draft is sent to staff.
      </p>
    </section>
  );
}
