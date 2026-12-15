import test from "node:test";
import assert from "node:assert/strict";
import writeXlsxFile from "write-excel-file/universal";
import { DEFAULTS, TABLES } from "../../src/features/rota-generator/config.js";
import {
  changeSetting,
  planningPeriod,
  holidayRows,
  editDoctorId,
} from "../../src/features/rota-generator/planning-period.js";
import {
  demonstrationPlan,
  importGeneratorWorkbook,
  exportGeneratorInputs,
} from "../../src/features/rota-generator/workbook.js";
import { group } from "../../src/features/rota-generator/model.js";
const period = { startDate: "2026-12-14", endDate: "2027-01-10" };

test("UI and generator accept exactly 26 weeks and reject empty, reversed or longer dates", () => {
  assert.equal(planningPeriod({ startDate: "2026-01-01", endDate: "2026-07-01" }).days, 182);
  assert.equal(planningPeriod({ ...period, endDate: period.startDate }).days, 1);
  assert.throws(() => planningPeriod(DEFAULTS), /both planning dates/);
  assert.throws(() => planningPeriod({ ...period, endDate: "2026-01-01" }), /end date/);
  assert.throws(() => planningPeriod({ startDate: "2026-01-01", endDate: "2026-07-02" }), /182/);
  assert.throws(() => planningPeriod({ ...period, startDate: "2026-02-29" }));
});
test("a partial cross-year holiday feed cannot silently supply a complete period", () => {
  const feed = {
    years: ["2026"],
    holidays: [{ date: "2026-12-25" }, { date: "2027-01-01" }, { date: "2027-04-01" }],
  };
  assert.throws(() => holidayRows(period, feed), /every planning year/);
  assert.deepEqual(
    holidayRows(period, { ...feed, years: ["2026", "2027"] }),
    feed.holidays.slice(0, 2),
  );
  assert.throws(() => holidayRows({ ...period, endDate: "2025-01-01" }, feed), /end date/);
});
const confirmations = {
  fullCycle: true,
  referenceConfirmed: true,
  availabilityConfirmed: true,
  budgetsConfirmed: true,
  holidaysConfirmed: true,
  boundaryConfirmed: true,
};
test("date changes require fresh evidence and hours changes revoke the associated budget", () => {
  const input = { ...DEFAULTS, ...period, ...confirmations };
  const changed = changeSetting(input, "endDate", "2027-01-11");
  for (const k of Object.keys(confirmations)) assert.equal(changed[k], false, k);
  for (const k of ["fullTimeWeeklyHours", "dayStart", "nightEnd", "normalEnd", "fillNormalDays"]) {
    const edited = changeSetting(input, k, k === "fillNormalDays" ? false : "42");
    assert.equal(edited.budgetsConfirmed, false);
    assert.equal(edited.referenceConfirmed, false);
    assert.equal(edited.holidaysConfirmed, true);
  }
  assert.equal(changeSetting(input, "endDate", period.endDate), input);
});
test("no declarations are inherited from a re-imported workbook", async () => {
  const original = { ...demonstrationPlan(period.startDate), ...confirmations };
  const imported = await importGeneratorWorkbook(await exportGeneratorInputs(original));
  for (const k of Object.keys(confirmations)) assert.equal(imported[k], false, k);
});
test("renaming a doctor moves their own leave and fixed duties without reassigning other staff", () => {
  const plan = {
    ...demonstrationPlan(period.startDate),
    ...confirmations,
    fixed: [{ personId: "sho-1" }, { personId: "sho-2" }],
  };
  const next = editDoctorId(plan, 0, "  new-id  ");
  assert.equal(next.staff[0].id, "new-id");
  assert.equal(next.absences[0].personId, "new-id");
  assert.equal(next.absences[1].personId, "sho-2");
  assert.deepEqual(
    next.fixed.map((row) => row.personId),
    ["new-id", "sho-2"],
  );
  assert.equal(next.boundaryConfirmed, false);
  assert.equal(plan.fixed[0].personId, "sho-1");
  assert.throws(() => editDoctorId(plan, 0, "sho-2"), /already in use/);
  assert.throws(() => editDoctorId(plan, 0, "   "), /1–100/);
});
test("Excel dates, fractional times, shift flags and group labels match the controls", async () => {
  const header = (key) => TABLES[key].map(([, label]) => label);
  const cells = (key, values) => TABLES[key].map(([k]) => values[k] ?? "");
  const date = new Date(Date.UTC(2026, 11, 14));
  const file = await writeXlsxFile(
    [
      {
        sheet: "Settings",
        data: [
          ["Setting", "Value"],
          ["startDate", "14/12/2026"],
          ["endDate", "10/01/2027"],
          ["dayStart", 1 / 3],
          ["nightEnd", "8:30"],
        ],
      },
      {
        sheet: "Staff",
        data: [
          header("staff"),
          cells("staff", {
            id: 42,
            name: "Example",
            cohort: " REG ",
            from: { value: date, type: Date, format: "dd/mm/yyyy" },
          }),
        ],
      },
      {
        sheet: "Fixed duties",
        data: [
          header("fixed"),
          cells("fixed", {
            personId: 42,
            date: 46370,
            start: 0.5,
            end: 0.75,
            onCall: true,
            covers: 0,
          }),
        ],
      },
    ],
    { worker: false },
  ).toArrayBuffer();
  const input = await importGeneratorWorkbook(file);
  assert.equal(input.startDate, "2026-12-14");
  assert.equal(input.dayStart, "08:00");
  assert.equal(input.nightEnd, "08:30");
  assert.deepEqual([...input.missingSheets].sort(), ["Bank holidays", "Requests"]);
  assert.equal(input.availabilityConfirmed, false);
  assert.equal(input.holidaysConfirmed, false);
  assert.equal(input.staff[0].from, input.startDate);
  assert.equal(input.staff[0].cohort, "registrar");
  assert.equal(input.staff[0].id, "42");
  assert.equal(input.fixed[0].personId, "42");
  assert.match(input.fixed[0].date, /^2026-12-/);
  assert.equal(input.fixed[0].start, "12:00");
  assert.equal(input.fixed[0].end, "18:00");
  assert.equal(input.fixed[0].onCall, "yes");
  assert.equal(input.fixed[0].covers, "no");
});
test("unsupported rota groups and mistyped duty switches cannot be silently accepted", async () => {
  assert.equal(group("constructor"), null);
  assert.equal(group("__proto__"), null);
  const input = demonstrationPlan(period.startDate);
  input.fixed = [
    { personId: "sho-1", date: period.startDate, start: "08:00", end: "17:00", covers: "maybe" },
  ];
  await assert.rejects(
    importGeneratorWorkbook(await exportGeneratorInputs(input)),
    /Fixed duties row 2.*yes or no/,
  );
});
