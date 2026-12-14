import test from "node:test";
import { draftPeriod, initialCheckDates } from "../../src/features/rota-checker/draft-period.js";
import { combineRotaSheets } from "../../src/features/rota-checker/combine.js";
import {
  detectMapping,
  discoverCodes,
  normalizeRota,
} from "../../src/features/rota-checker/import-model.js";
import { analyzeRota } from "../../src/features/rota-checker/engine.js";
import { reviewDepartment } from "../../src/features/rota-checker/department.js";
import assert from "node:assert/strict";
import { validateGenerated } from "../../src/features/rota-generator/validate.js";
import { generateRota } from "../../src/features/rota-generator/generate.js";
import {
  normalizePlan,
  blockedReason,
  makeShift,
  periodHours,
} from "../../src/features/rota-generator/model.js";
import { auditCoverage, requiredSlots } from "../../src/features/rota-generator/coverage.js";
import {
  demonstrationPlan,
  exportGeneratorInputs,
  importGeneratorWorkbook,
  exportGeneratedRota,
} from "../../src/features/rota-generator/workbook.js";
import { generatorSeed } from "../../src/features/rota-generator/source-model.js";
import { readRotaWorkbook } from "../../src/features/rota-checker/xlsx.js";
import { datesTouched, dayNumber, localMs, addDays } from "../../src/features/rota-checker/time.js";
const fixture = () => ({
  ...demonstrationPlan("2026-12-14"),
  availabilityConfirmed: true,
  boundaryConfirmed: true,
  fullCycle: true,
  budgetsConfirmed: true,
  holidaysConfirmed: true,
  holidays: [
    { date: "2026-12-25", name: "Christmas Day" },
    { date: "2026-12-28", name: "Substitute Boxing Day" },
    { date: "2027-01-01", name: "New Year" },
  ],
});
let input, plan, result;
test("four-week generation provides continuous SHO and registrar OOH cover with no detected hard breaches", () => {
  input = fixture();
  plan = normalizePlan(input);
  result = generateRota(input, { maxAttempts: 1 });
  assert.equal(result.fullCoverage, true);
  assert.equal(result.gaps.length, 0);
  assert.equal(result.report.summary.errors, 0);
  assert.equal(result.inputErrors.length, 0);
  assert.ok(result.shifts.length > 100);
  assert.ok(
    result.shifts
      .filter((s) => s.code === "LD" || s.code === "N")
      .every((s) => (s.endMs - s.startMs) / 3600000 === 12.5),
  );
});
test("every duty stays in its confirmed cohort and all LTFT/work-hour budgets are respected", () => {
  for (const s of result.shifts) {
    assert.equal(s.rotaCohort, plan.people.get(s.personId).cohort);
    if (s.cohort) assert.equal(s.cohort, s.rotaCohort);
    assert.equal(blockedReason(plan, plan.people.get(s.personId), s), null);
  }
  for (const p of result.stats) assert.ok(p.hours <= p.targetHours + 0.01);
  const ltft = result.stats.filter((p) => p.fte < 1);
  assert.equal(ltft.length, 2);
  assert.ok(ltft.every((p) => p.targetHours === 147.2));
});
test("approved annual leave, pending NOC and whole-calendar LTFT off days are never silently relaxed", () => {
  for (const s of result.shifts) {
    const p = plan.people.get(s.personId);
    assert.ok(
      !datesTouched(s.startMs, s.endMs).some((date) => p.daysOff.includes(dayNumber(date))),
    );
    if (s.personId === "sho-1") assert.ok(!datesTouched(s.startMs, s.endMs).includes("2026-12-21"));
    if (s.personId === "registrar-1" && s.onCall)
      assert.ok(
        !datesTouched(s.startMs, s.endMs).some((d) => ["2026-12-17", "2026-12-18"].includes(d)),
      );
  }
});
test("study attendance is locked working time and cannot be used to meet service cover", () => {
  const study = result.shifts.find((s) => s.code === "STUDY");
  assert.ok(study);
  assert.equal(study.fixed, true);
  assert.equal(study.covers, false);
  assert.equal(periodHours(study, plan), 8);
  assert.ok(
    !result.shifts.some(
      (s) =>
        s.personId === study.personId &&
        s.id !== study.id &&
        s.startMs < study.endMs &&
        s.endMs > study.startMs,
    ),
  );
});
test("first-morning cover includes the previous evening's night and counts only period overlap in budgets", () => {
  assert.ok(result.shifts.some((s) => s.date === "2026-12-13" && s.code === "N"));
  const first = result.shifts.find((s) => s.date === "2026-12-13" && s.code === "N");
  assert.equal(periodHours(first, plan), 8.5);
  assert.ok(result.shifts.some((s) => s.date === "2027-01-10" && s.code === "N"));
});
test("there is no ordinary-weekday daytime minimum; bank holidays require all-day cover", () => {
  const p = normalizePlan({
      ...fixture(),
      endDate: "2026-12-14",
      fullCycle: false,
      absences: [],
      holidays: [],
      staff: fixture().staff.map((p) => ({ ...p, leaveCredit: 0 })),
    }),
    shifts = [];
  for (const group of ["sho", "registrar"]) {
    const person = p.staff.find((s) => s.cohort === group);
    shifts.push(
      makeShift(p, person, {
        id: group + "-am",
        date: p.startDate,
        start: "00:00",
        end: "08:00",
        covers: true,
      }),
      makeShift(p, person, {
        id: group + "-pm",
        date: p.startDate,
        start: "17:00",
        end: "00:00",
        covers: true,
      }),
    );
  }
  assert.equal(auditCoverage(p, shifts).length, 0);
  p.holidays.add(p.startDate);
  const gaps = auditCoverage(p, shifts);
  assert.equal(gaps.length, 2);
  assert.ok(gaps.every((g) => g.endMs - g.startMs === 9 * 3600000));
});
test("not-on-call permits a normal weekday duty but blocks crossing nights and mislabeled OOH cover", () => {
  const p = normalizePlan(fixture()),
    person = p.people.get("registrar-1"),
    day = makeShift(p, person, {
      id: "day",
      date: "2026-12-17",
      code: "D",
      start: "08:00",
      end: "17:00",
      covers: false,
      onCall: false,
    });
  assert.equal(blockedReason(p, person, day), null);
  const night = makeShift(p, person, {
    ...day,
    id: "night",
    date: "2026-12-16",
    code: "N",
    start: "20:00",
    end: "08:30",
  });
  assert.match(blockedReason(p, person, night), /not_on_call/);
  const mislabeled = makeShift(p, person, {
    ...day,
    start: "08:00",
    end: "20:30",
    covers: true,
    onCall: false,
  });
  assert.equal(mislabeled.onCall, true);
  assert.match(blockedReason(p, person, mislabeled), /not_on_call/);
});
test("missing rota groups, annual leave credit and study times are actionable input errors", () => {
  let f = fixture();
  f.staff[0].cohort = "ST3";
  assert.throws(() => normalizePlan(f), /explicit SHO or registrar/);
  f = fixture();
  f.staff[0].leaveCredit = "";
  assert.throws(() => normalizePlan(f), /annual leave credit/);
  f = fixture();
  f.absences[1].start = "";
  assert.throws(() => normalizePlan(f), /actual study/);
});
test("insufficient staffing reports gaps without assigning unsafe work", () => {
  const f = fixture();
  f.staff = f.staff.filter((p) => p.id === "sho-1" || p.id === "registrar-1");
  f.absences = [];
  f.fullCycle = false;
  f.endDate = "2026-12-20";
  f.fillNormalDays = false;
  f.staff.forEach((p) => (p.leaveCredit = 0));
  const r = generateRota(f, { maxAttempts: 1 });
  assert.ok(r.gaps.length);
  assert.equal(r.status, "cover_gaps");
  assert.equal(r.report.summary.errors, 0);
  assert.ok(r.stats.every((p) => p.hours <= p.targetHours + 0.01));
});
test("conflicting locked duties are preserved and prevent a deceptively complete generation", () => {
  const f = fixture();
  f.fixed = [
    {
      personId: "sho-1",
      date: "2026-12-21",
      code: "LD",
      start: "08:00",
      end: "20:30",
      breakMinutes: 60,
      onCall: "yes",
      covers: "yes",
    },
  ];
  const r = generateRota(f, { maxAttempts: 1 });
  assert.equal(r.status, "fixed_constraints_invalid");
  assert.ok(r.inputErrors.some((p) => p.message.includes("annual_leave")));
  assert.equal(r.shifts.filter((s) => s.id === "fixed-0").length, 1);
  assert.equal(r.attempts, 0);
});
test("rejected/cancelled requests do not block availability; malformed status is not silently ignored", () => {
  const f = fixture();
  f.absences[2].status = "rejected";
  const p = normalizePlan(f),
    person = p.people.get("registrar-1"),
    s = makeShift(p, person, { date: "2026-12-17", start: "20:00", end: "08:30", onCall: true });
  assert.equal(blockedReason(p, person, s), null);
  f.absences[2].status = "typo";
  assert.throws(() => normalizePlan(f), /invalid type, status/);
});
test("a bounded timeout remains an incomplete draft with every uncovered interval audited", () => {
  const r = generateRota(fixture(), { budgetMs: 0 });
  assert.ok(r.gaps.length);
  assert.equal(r.fullCoverage, false);
  assert.equal(r.searchLimited, true);
});
test("generator Excel inputs and exported draft round-trip with values only", async () => {
  const imported = await importGeneratorWorkbook(await exportGeneratorInputs(input));
  assert.equal(imported.staff.length, 20);
  assert.equal(imported.availabilityConfirmed, false);
  assert.equal(imported.absences[2].type, "not_on_call");
  const out = await readRotaWorkbook(await exportGeneratedRota(input, result));
  assert.equal(out.metadata.formulaCount, 0);
  const sheet = out.sheets.find((s) => s.name === "Generated rota"),
    cfg = detectMapping(sheet.grid);
  const parsed = normalizeRota(sheet.grid, cfg, discoverCodes(sheet.grid, cfg), {
    sheet: sheet.name,
  });
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.shifts.length, result.shifts.length);
  assert.equal(parsed.shifts.filter((s) => s.studyAttendance).length, 1);
  for (const [i, s] of result.shifts.entries()) {
    const row = parsed.shifts[i];
    assert.equal(row.startMs, s.startMs);
    assert.equal(row.endMs, s.endMs);
    assert.equal(row.personId, s.personId);
    assert.equal(row.rotaCohort, s.rotaCohort);
    assert.equal(row.covers, !!s.covers);
  }
  const flags = {
    completeWindow: true,
    windowStart: input.startDate,
    windowEnd: input.endDate,
    checkCover: true,
    bankHolidays: input.holidays.map((h) => h.date).join(", "),
    holidaysConfirmed: true,
  };
  const report = reviewDepartment(parsed, analyzeRota(parsed, flags), flags);
  assert.equal(report.department.status, "checked");
  assert.equal(report.summary.errors, 0);
  assert.ok(out.sheets.some((p) => p.name === "Uncovered OOH"));
  assert.ok(out.sheets.some((p) => p.name === "Rule coverage"));
  assert.equal(
    out.sheets.find((p) => p.name === "Generated rota").grid.length,
    result.shifts.length + 1,
  );
});
test("per-doctor reference averaging enforces the declared prospective leave adjustment", () => {
  const f = fixture();
  f.referenceConfirmed = true;
  f.staff.find((p) => p.id === "sho-10").referenceLeaveDays = 10;
  const p = normalizePlan(f),
    doctor = p.people.get("sho-10"),
    shifts = [];
  for (let day = 0; day < 28; day++) {
    const date = addDays(p.startDate, day);
    if (dayNumber(date) <= 5)
      shifts.push(
        makeShift(p, doctor, {
          id: "reference-" + day,
          date,
          code: "D",
          start: "08:00",
          end: "17:00",
          breakMinutes: 30,
        }),
      );
  }
  const r = validateGenerated(p, shifts);
  assert.ok(r.issues.some((e) => e.personId === doctor.id && e.rule === "average"));
  assert.ok(
    r.coverage.some(
      (e) => e.personId === doctor.id && e.rule === "average" && e.status === "issues_found",
    ),
  );
});
test("missing reference inputs and LTFT hours over40 cannot quietly pass generation", () => {
  let f = fixture();
  f.referenceConfirmed = true;
  f.staff[0].referenceLeaveDays = "";
  assert.throws(() => normalizePlan(f), /valid prospective leave adjustment/);
  f = fixture();
  f.staff[9].weeklyHours = 42;
  assert.throws(() => normalizePlan(f), /LTFT weekly hours/);
});
test("generator worker invalidates old results and exports a values-only draft", async () => {
  const replies = [];
  globalThis.self = { postMessage: (r) => replies.push(r) };
  await import("../../src/workers/rota-generator.worker.js");
  let id = 0;
  const send = async (kind, payload = {}) => {
    await self.onmessage({ data: { id: ++id, kind, payload } });
    return replies.pop();
  };
  const small = {
    ...fixture(),
    endDate: "2026-12-20",
    fullCycle: false,
    absences: [],
    staff: fixture().staff.map((p) => ({ ...p, leaveCredit: 0 })),
    fillNormalDays: false,
  };
  assert.equal((await send("generate", { input: small })).ok, true);
  const out = await send("export");
  assert.equal(out.ok, true);
  assert.equal((await readRotaWorkbook(out.result.buffer)).metadata.formulaCount, 0);
  await send("clear");
  assert.equal((await send("export")).ok, false);
  delete globalThis.self;
});
test("rotation dates prorate the default hour budget instead of compressing a full-period workload", () => {
  const f = fixture();
  f.staff[3].from = "2026-12-28";
  f.staff[3].to = "2027-01-10";
  const p = normalizePlan(f);
  assert.equal(p.staff[3].targetHours, 92);
});
test("app seeding scopes to trainees, keeps unknown cohorts unknown and omits protected text", () => {
  const r = generatorSeed(
    [
      {
        id: "a",
        full_name: "A",
        grade: "trainee",
        active: true,
        ltft_days_off: [2],
        email: "PROTECTED",
      },
      { id: "b", full_name: "B", grade: "consultant", active: true },
    ],
    [{ staff_id: "a", leave_year_start: "2026-04-01", ltft_fraction: 0.6 }],
    [
      {
        staff_id: "a",
        type: "annual",
        status: "approved",
        start_date: "2026-12-21",
        end_date: "2026-12-21",
        reason: "PROTECTED",
      },
      {
        staff_id: "b",
        type: "annual",
        status: "approved",
        start_date: "2026-12-21",
        end_date: "2026-12-21",
      },
    ],
    "2026-12-14",
    "2027-01-10",
    true,
  );
  assert.equal(r.staff.length, 1);
  assert.equal(r.staff[0].cohort, "");
  assert.equal(r.staff[0].fte, 0.6);
  assert.equal(r.staff[0].daysOff, "3");
  assert.equal(r.staff[0].leaveCredit, "");
  assert.equal(r.absences.length, 1);
  assert.ok(!JSON.stringify(r).includes("PROTECTED"));
  assert.match(r.warning, /not a current live feed/);
});

test("a generated Excel draft starts after its lead-in night without losing that duty", async () => {
  const book = await readRotaWorkbook(await exportGeneratedRota(input, result));
  const sheet = book.sheets.find((s) => s.name === "Generated rota"),
    cfg = detectMapping(sheet.grid);
  const data = combineRotaSheets([
    normalizeRota(sheet.grid, cfg, discoverCodes(sheet.grid, cfg), { sheet: sheet.name }),
  ]);
  const period = draftPeriod(book, data);
  assert.deepEqual(period, { start: input.startDate, end: input.endDate });
  assert.equal(data.firstDate, addDays(input.startDate, -1));
  const draft = { ...data, draftPeriod: period };
  const opts = {
    ...initialCheckDates(draft),
    completeWindow: true,
    checkCover: true,
    bankHolidays: input.holidays.map((h) => h.date).join(", "),
    holidaysConfirmed: true,
  };
  assert.equal(opts.windowStart, input.startDate);
  assert.equal(opts.windowEnd, input.endDate);
  const reviewed = reviewDepartment(draft, analyzeRota(draft, opts), opts);
  assert.equal(reviewed.department.status, "checked");
  assert.equal(reviewed.summary.errors, 0);
  const multiple = {
    ...data,
    sheets: [data.sheet, "More duties"],
    firstDate: addDays(data.firstDate, -1),
  };
  assert.equal(draftPeriod(book, multiple), null);
  assert.equal(initialCheckDates(multiple, draft, opts).windowStart, multiple.firstDate);
  const custom = addDays(input.startDate, 1);
  assert.equal(
    initialCheckDates(draft, draft, { ...opts, windowStart: custom }).windowStart,
    custom,
  );
});
test("an edited draft cannot hide separate shifts or use ambiguous or invalid dates to shorten checks", async () => {
  const book = await readRotaWorkbook(await exportGeneratedRota(input, result));
  const sheet = book.sheets.find((s) => s.name === "Generated rota"),
    cfg = detectMapping(sheet.grid);
  const data = combineRotaSheets([
    normalizeRota(sheet.grid, cfg, discoverCodes(sheet.grid, cfg), { sheet: sheet.name }),
  ]);
  const broken = {
    ...data,
    shifts: [
      { ...data.shifts[0], endMs: localMs(input.startDate, "00:00") },
      ...data.shifts.slice(1),
    ],
  };
  assert.equal(draftPeriod(book, broken), null);
  assert.equal(draftPeriod({ ...book, metadata: { formulaCount: 1 } }, data), null);
  assert.equal(draftPeriod(book, { ...data, issues: [{ rule: "import" }] }), null);
  const settings = book.sheets.find((s) => s.name === "Settings").grid;
  const start = settings.find((r) => r[0] === "startDate");
  settings.push(start);
  assert.equal(draftPeriod(book, data), null);
  settings.pop();
  start[1] = "2026-02-31";
  assert.equal(draftPeriod(book, data), null);
  start[1] = addDays(input.startDate, 1);
  assert.equal(draftPeriod(book, data), null);
  assert.equal(initialCheckDates(data).windowStart, data.firstDate);
});
