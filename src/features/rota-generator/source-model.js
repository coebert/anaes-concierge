import { addDays } from "../rota-checker/time.js";
// Keep formal status when an application and a preference overlap. Each study day
// must result in at most one attendance duty, with times only for matching dates.
function mergeRequests(formal, planning) {
  const rows = [...formal];
  for (const p of planning) {
    let spans = [
      {
        personId: p.staff_id,
        type: p.kind,
        from: p.start_date,
        to: p.end_date,
        status: "pending",
        start: p.study_start || "",
        end: p.study_end || "",
      },
    ];
    for (let i = 0; i < rows.length && spans.length; i++) {
      const prior = rows[i];
      if (prior.personId !== p.staff_id || prior.type !== p.kind) continue;
      spans = spans.flatMap((s) => {
        if (prior.from > s.to || prior.to < s.from) return [s];
        if (s.type === "study_leave" && s.start && s.end) {
          if (prior.start && (prior.start !== s.start || prior.end !== s.end))
            throw Error("Conflicting study times. Review the trainee requests first.");
          if (!prior.start) {
            const from = prior.from > s.from ? prior.from : s.from,
              to = prior.to < s.to ? prior.to : s.to;
            if (prior.from < from) rows.push({ ...prior, to: addDays(from, -1) });
            if (prior.to > to) rows.push({ ...prior, from: addDays(to, 1) });
            rows[i] = { ...prior, from, to, start: s.start, end: s.end };
          }
        }
        const left = [];
        if (s.from < prior.from) left.push({ ...s, to: addDays(prior.from, -1) });
        if (s.to > prior.to) left.push({ ...s, from: addDays(prior.to, 1) });
        return left;
      });
    }
    rows.push(...spans);
    if (rows.length > 5000) throw Error("Too many requests. Shorten the planning period.");
  }
  return rows;
}
export function generatorSeed(profiles, allowances, leave, from, to, snapshot, plans = []) {
  const active = profiles.filter((p) => p.active === true && !p.left_at && p.grade === "trainee"),
    ids = new Set(active.map((p) => p.id));
  const formal = leave
    .filter(
      (p) =>
        ids.has(p.staff_id) &&
        ["approved", "pending"].includes(p.status) &&
        p.start_date <= addDays(to, 3) &&
        p.end_date >= addDays(from, -14),
    )
    .map((p) => ({
      personId: p.staff_id,
      type:
        p.type === "annual" ? "annual_leave" : p.type === "study" ? "study_leave" : "unavailable",
      from: p.start_date,
      to: p.end_date,
      status: p.status,
      start: "",
      end: "",
    }));
  const lower = addDays(from, -14),
    upper = addDays(to, 3);
  const planning = plans.filter(
    (p) => ids.has(p.staff_id) && !p.withdrawn_at && p.start_date <= upper && p.end_date >= lower,
  );
  const requests = mergeRequests(formal, planning);
  const staff = active.map((p) => {
    const own = allowances
        .filter((a) => a.staff_id === p.id && a.leave_year_start <= from)
        .sort((a, b) => b.leave_year_start.localeCompare(a.leave_year_start)),
      fraction = own[0]?.ltft_fraction;
    const fte = typeof fraction === "number" && fraction > 0 && fraction <= 1 ? fraction : "";
    return {
      id: p.id,
      name: p.full_name,
      cohort: "",
      fte,
      weeklyHours: "",
      periodHours: "",
      referenceLeaveDays: "",
      leaveCredit: requests.some((a) => a.personId === p.id && a.type === "annual_leave") ? "" : 0,
      daysOff: Array.isArray(p.ltft_days_off)
        ? p.ltft_days_off
            .map((d) => {
              if (!Number.isInteger(d) || d < 0 || d > 6)
                throw Error("An app working pattern is invalid.");
              return d + 1;
            })
            .join(",")
        : "",
      codes: "",
      from: p.start_date ?? "",
      to: p.rotation_end_date ?? "",
    };
  });
  return {
    staff,
    absences: requests,
    fixed: [],
    snapshot,
    warning:
      planning.length +
      " planning requests loaded alongside formal leave. Review each rota group, FTE and hour budget. Add any missing study times and external requests. Imported leave protects whole dates including half days. " +
      (snapshot
        ? "These are transferred records from 12 December 2026, not a current live feed."
        : "Confirm all external duties and requests are included."),
  };
}
