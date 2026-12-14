import { addDays } from "../rota-checker/time.js";
export function generatorSeed(profiles, allowances, leave, from, to, snapshot) {
  const active = profiles.filter((p) => p.active === true && !p.left_at && p.grade === "trainee"),
    ids = new Set(active.map((p) => p.id));
  const requests = leave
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
      "Review every rota group, FTE and work-hour budget. Study times and NOC requests must be entered explicitly. Imported leave blocks entire dates, including half-day records; adjust only after local review. " +
      (snapshot
        ? "These are transferred records from 12 December 2026, not a current live feed."
        : "Confirm all external duties and requests are included."),
  };
}
