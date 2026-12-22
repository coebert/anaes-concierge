export function combineRotaSheets(imports) {
  if (!imports.length) return null;
  const people = new Map(),
    issues = imports.flatMap((p) => p.issues ?? []);
  for (const data of imports)
    for (const person of data.people) {
      const current = people.get(person.id);
      if (!current) people.set(person.id, { ...person });
      else {
        if (current.name.trim().toLowerCase() !== person.name.trim().toLowerCase())
          issues.push({
            id: "identity-conflict:" + person.id,
            rule: "import",
            severity: "error",
            personId: person.id,
            shiftIds: [],
            refs: [],
            message:
              "The same doctor ID has different names across worksheets. Resolve the identity before suggesting changes.",
          });
        if (current.rotaCohort && person.rotaCohort && current.rotaCohort !== person.rotaCohort)
          issues.push({
            id: "cohort-conflict:" + person.id,
            rule: "import",
            severity: "error",
            personId: person.id,
            shiftIds: [],
            refs: imports.flatMap((p) =>
              p.shifts.filter((s) => s.personId === person.id).flatMap((s) => s.refs),
            ),
            message:
              "The same doctor is listed in both SHO and registrar groups. Resolve the identity/group conflict before suggesting changes.",
          });
        if (!current.rotaCohort) current.rotaCohort = person.rotaCohort;
        if (!current.grade) current.grade = person.grade;
        for (const field of ["fte", "contractedHours", "fixedDaysOff"]) {
          if (
            current[field] != null &&
            person[field] != null &&
            JSON.stringify(current[field]) !== JSON.stringify(person[field])
          )
            issues.push({
              id: "pattern-conflict:" + person.id + ":" + field,
              rule: "import",
              severity: "error",
              personId: person.id,
              shiftIds: [],
              refs: [],
              message:
                "Conflicting " +
                field +
                " values across worksheets. Confirm this doctor’s work pattern.",
            });
          if (current[field] == null && person[field] != null) current[field] = person[field];
        }
      }
    }
  const dates = imports
    .flatMap((p) => [p.firstDate, p.lastDate])
    .filter(Boolean)
    .sort();
  return {
    sheet: imports.map((p) => p.sheet).join(", "),
    sheets: imports.map((p) => p.sheet),
    people: [...people.values()],
    shifts: imports.flatMap((p) => p.shifts),
    issues,
    unknownCells: imports.flatMap((p) => p.unknownCells ?? []),
    nightNotes: imports.flatMap((p) => p.nightNotes ?? []),
    calendarRefs: imports.flatMap((p) => p.calendarRefs ?? []),
    notOnCall: imports.flatMap((p) => p.notOnCall ?? []),
    unavailable: imports.flatMap((p) => p.unavailable ?? []),
    off: imports.flatMap((p) => p.off ?? []),
    ignoredBlankRows: imports.reduce((n, p) => n + (p.ignoredBlankRows ?? 0), 0),
    firstDate: dates[0] ?? null,
    lastDate: dates.at(-1) ?? null,
  };
}
