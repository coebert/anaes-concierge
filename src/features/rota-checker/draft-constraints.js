import { doctorKey } from "./import-model.js";
import { normalizePlan, isOnCallDuty } from "../rota-generator/model.js";
import { parseGeneratorWorkbook } from "../rota-generator/workbook.js";

// A generated draft has a separate Requests table. A duty-only read would
// lose leave and not-on-call restrictions, particularly when testing a swap.
// Join on the same ID used by the checker, even following a manual Excel edit.
export function attachDraftConstraints(book, data) {
  const grid = (name) => book.sheets.find((s) => s.name === name)?.grid;
  if (
    !data?.sheets.includes("Generated rota") ||
    (grid("Read me")?.[0]?.[0] !== "Draft rota" &&
      grid("Generated rota")?.[0]?.[11] !== "Fixed/study duty")
  )
    return;
  try {
    const input = parseGeneratorWorkbook(book);
    if (input.missingSheets?.length || input.missingSettings?.length)
      throw Error("Restore the original generator worksheets and settings.");
    const plan = normalizePlan(input);
    const staff = new Map(plan.staff.map((p) => [doctorKey(p.id), p]));
    const requests = plan.absences.filter((a) => a.active);
    const employees = data.people.map((person) => {
      const p = staff.get(person.id);
      if (!p || doctorKey(p.name) !== doctorKey(person.name) || p.cohort !== person.rotaCohort)
        throw Error("Check doctor IDs, names and rota groups against the Staff sheet.");
      const off = [...new Set(p.daysOff)].sort((a, b) => a - b);
      if (
        p.fte !== person.fte ||
        p.weeklyHours !== person.contractedHours ||
        JSON.stringify(off) !== JSON.stringify(person.fixedDaysOff)
      )
        throw Error("Check FTE, weekly hours and fixed days off against the Staff sheet.");
      return {
        ...person,
        draftRestrictions: {
          startDate: plan.startDate,
          endDate: plan.endDate,
          from: p.from,
          to: p.to,
          codes: p.codes,
          absences: requests
            .filter((a) => a.personId === p.id)
            .map(({ id, type, from, to, status }) => ({
              id,
              type,
              from,
              to,
              status,
              active: true,
              personId: person.id,
            })),
        },
      };
    });
    // A locked duty or study day cannot be removed, reassigned or altered
    // silently. Count duplicates separately and keep the original source refs.
    const identity = (id, duty, study) =>
      JSON.stringify([doctorKey(id), duty.startMs, duty.endMs, !!study, !!duty.covers]);
    const fixed = new Map();
    for (const duty of plan.fixed) {
      const key = identity(duty.personId, duty, duty.requestId);
      if (!fixed.has(key)) fixed.set(key, []);
      fixed.get(key).push(duty);
    }
    const shifts = data.shifts.map((s) => {
      const original = s.locked && fixed.get(identity(s.personId, s, s.studyAttendance))?.pop();
      return {
        ...s,
        plannedFixed: !!original,
        requestId: original?.requestId,
        onCall: original?.onCall || isOnCallDuty(plan, s),
      };
    });
    if ([...fixed.values()].some((rows) => rows.length))
      throw Error(
        "A fixed duty or study session is missing or changed. Reconcile the draft with Fixed duties and Requests.",
      );
    data.people = employees;
    data.shifts = shifts;
    data.draftEvidence = { requestCount: requests.length, holidays: [...plan.holidays].sort() };
    // Retain the detailed constraints so leave conflicts still appear, but
    // do not accept a partial draft as evidence of all work.
    const complete = grid("Read me")?.filter((row) => row[0] === "Report incomplete");
    if (complete?.length !== 1 || complete[0][1] !== "No")
      throw Error(
        "The generator report is incomplete or missing. Check the Read me sheet and regenerate a complete draft.",
      );
  } catch (error) {
    data.issues.push({
      id: "draft-inputs",
      rule: "import",
      severity: "error",
      personId: null,
      shiftIds: [],
      refs: [],
      message: "Cannot verify the draft against its planning inputs. " + error.message,
    });
  }
}
