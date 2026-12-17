import writeXlsxFile from "write-excel-file/universal";
import { readRotaWorkbook } from "../rota-checker/xlsx.js";
import { TABLES, SETTINGS, DEFAULTS, OOH_RULE } from "./config.js";
import { group, truth } from "./model.js";
import { excelDate } from "../rota-checker/import-model.js";
import { addDays, clock, localDate, localTime, formatTime } from "../rota-checker/time.js";
const sheetNames = {
  staff: "Staff",
  absences: "Requests",
  fixed: "Fixed duties",
  holidays: "Bank holidays",
};
const text = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : (value ?? ""));
// Native date and time cells can arrive as Date objects or Excel numbers.
// Text must also be canonical before binding it to HTML date/time/select fields.
export function templateValue(key, value, date1904 = false) {
  if (value == null || String(value).trim() === "") return "";
  if (["startDate", "endDate", "date", "from", "to"].includes(key))
    return excelDate(value, date1904);
  if (
    [
      "start",
      "end",
      "dayStart",
      "dayEnd",
      "nightStart",
      "nightEnd",
      "normalStart",
      "normalEnd",
    ].includes(key)
  )
    return clock(value);
  if (key === "cohort") {
    const cohort = group(value);
    if (!cohort || typeof cohort !== "string")
      throw Error("Use SHO or registrar for the rota group.");
    return cohort;
  }
  if (key === "onCall" || key === "covers") {
    if (truth(value)) return "yes";
    if (["false", "0", "no"].includes(String(value).trim().toLowerCase())) return "no";
    throw Error("Use yes or no for On call and Counts towards cover.");
  }
  if (["type", "status"].includes(key)) return String(value).trim().toLowerCase();
  if (["id", "personId"].includes(key)) return String(value).trim();
  return text(value);
}
const header = (values) =>
  values.map((value) => ({
    value,
    type: String,
    fontWeight: "bold",
    backgroundColor: "#17435B",
    textColor: "#FFFFFF",
  }));
const configSheets = (input) => [
  {
    sheet: "Settings",
    data: [
      header(["Setting", "Value"]),
      ...SETTINGS.map((key) => [key, String(input[key] ?? DEFAULTS[key])]),
    ],
  },
  ...Object.entries(TABLES).map(([key, columns]) => ({
    sheet: sheetNames[key],
    data: [
      header(columns.map((p) => p[1])),
      ...(input[key] ?? []).map((row) => columns.map(([name]) => text(row[name]))),
    ],
  })),
];
export async function importGeneratorWorkbook(buffer) {
  return parseGeneratorWorkbook(await readRotaWorkbook(buffer));
}
export function parseGeneratorWorkbook(book) {
  const input = { ...DEFAULTS, staff: [], absences: [], fixed: [], holidays: [] },
    settings = book.sheets.find((s) => s.name === "Settings");
  if (!settings || !book.sheets.some((s) => s.name === "Staff"))
    throw Error("Use the generator template with Settings and Staff worksheets.");
  if (settings.grid[0]?.[0] !== "Setting" || settings.grid[0]?.[1] !== "Value")
    throw Error("Settings headers differ from the template. Use Setting and Value.");
  const seen = new Set();
  for (const [index, row] of settings.grid.slice(1).entries()) {
    if (row.every((v) => !String(v ?? "").trim())) continue;
    const key = String(row[0] ?? "").trim();
    if (!SETTINGS.includes(key))
      throw Error(
        "Unknown setting on Settings row " +
          (index + 2) +
          ". Check the setting name against the template.",
      );
    const value = templateValue(key, row[1], book.metadata.date1904);
    if (seen.has(key)) throw Error("Repeated setting " + key + ". Check the Settings sheet.");
    seen.add(key);
    if (
      typeof DEFAULTS[key] === "boolean" &&
      !["true", "false", "yes", "no", "1", "0"].includes(String(value).trim().toLowerCase())
    )
      throw Error("Choose yes or no for " + key + ".");
    input[key] =
      typeof DEFAULTS[key] === "boolean"
        ? truth(value)
        : typeof DEFAULTS[key] === "number"
          ? Number(value)
          : String(value);
  }
  // Older templates may omit some settings. Require review of any defaults.
  const missing = SETTINGS.filter(
    (key) => !seen.has(key) && (typeof DEFAULTS[key] !== "boolean" || key === "fillNormalDays"),
  );
  if (missing.length) input.missingSettings = missing;
  for (const [key, columns] of Object.entries(TABLES)) {
    const sheet = book.sheets.find((s) => s.name === sheetNames[key]);
    if (!sheet) {
      (input.missingSheets ??= []).push(sheetNames[key]);
      continue;
    }
    const indexes = columns.map(([, label]) => sheet.grid[0]?.findIndex((v) => v === label));
    if (
      indexes.some((i) => i == null || i < 0) ||
      columns.some(([, label]) => sheet.grid[0].filter((v) => v === label).length !== 1)
    )
      throw Error(sheetNames[key] + " headers differ from the template.");
    input[key] = sheet.grid
      .slice(1)
      .map((row, n) =>
        row.every((v) => !String(v ?? "").trim())
          ? null
          : Object.fromEntries(
              columns.map(([name, label], i) => {
                try {
                  return [name, templateValue(name, row[indexes[i]], book.metadata.date1904)];
                } catch (error) {
                  throw Error(
                    sheetNames[key] + " row " + (n + 2) + ", " + label + ". " + error.message,
                  );
                }
              }),
            ),
      )
      .filter(Boolean);
  }
  if (book.metadata.formulaCount)
    throw Error(
      "Generator inputs must be saved values, not formulas. Paste the input tables as values into a copy.",
    );
  input.fullCycle = false;
  input.availabilityConfirmed = false;
  input.boundaryConfirmed = false;
  input.budgetsConfirmed = false;
  input.holidaysConfirmed = false;
  input.referenceConfirmed = false;
  return input;
}
export async function exportGeneratorInputs(input) {
  return writeXlsxFile(configSheets(input), { worker: false }).toArrayBuffer();
}
export function demonstrationPlan(startDate) {
  const staff = [];
  for (const cohort of ["sho", "registrar"])
    for (let i = 1; i <= 10; i++)
      staff.push({
        id: cohort + "-" + i,
        name: (cohort === "sho" ? "SHO " : "Registrar ") + i,
        cohort,
        fte: i === 10 ? 0.8 : 1,
        weeklyHours: "",
        periodHours: "",
        leaveCredit: i === 1 && cohort === "sho" ? 9.2 : 0,
        referenceLeaveDays: i === 1 && cohort === "sho" ? 1 : 0,
        daysOff: i === 10 ? "3" : "",
        codes: "",
        from: "",
        to: "",
      });
  return {
    ...DEFAULTS,
    startDate,
    endDate: addDays(startDate, 27),
    staff,
    absences: [
      {
        personId: "sho-1",
        type: "annual_leave",
        from: addDays(startDate, 7),
        to: addDays(startDate, 7),
        status: "approved",
        start: "",
        end: "",
      },
      {
        personId: "sho-2",
        type: "study_leave",
        from: addDays(startDate, 9),
        to: addDays(startDate, 9),
        status: "approved",
        start: "09:00",
        end: "17:00",
      },
      {
        personId: "registrar-1",
        type: "not_on_call",
        from: addDays(startDate, 3),
        to: addDays(startDate, 4),
        status: "pending",
        start: "",
        end: "",
      },
    ],
    holidays: [],
    fixed: [],
  };
}
export async function exportGeneratedRota(input, result) {
  const rota = [
    header([
      "Doctor",
      "Date",
      "Start",
      "Finish",
      "Shift code",
      "Rota group",
      "Paid break minutes",
      "Duty type",
      "Doctor ID",
      "On call",
      "Service cover",
      "Fixed/study duty",
      "FTE",
      "Personal contracted hours/week",
      "Fixed weekdays off (Mon=1)",
    ]),
    ...result.shifts.map((s) => [
      s.personName,
      localDate(s.startMs),
      localTime(s.startMs),
      localTime(s.endMs),
      s.code,
      s.rotaCohort === "sho" ? "SHO" : "Registrar",
      s.breakMinutes,
      s.requestId && s.code === "STUDY" ? "study_leave" : "resident",
      s.personId,
      s.onCall ? "yes" : "no",
      s.covers ? "yes" : "no",
      s.fixed ? "yes" : "no",
      result.stats.find((p) => p.personId === s.personId)?.fte ?? "",
      result.stats.find((p) => p.personId === s.personId)?.weeklyHours ?? "",
      result.stats.find((p) => p.personId === s.personId)?.fixedDaysOff?.length
        ? result.stats.find((p) => p.personId === s.personId).fixedDaysOff.join(",")
        : "none",
    ]),
  ];
  const gaps = [
    header(["Date", "Rota group", "Uncovered from", "Uncovered until"]),
    ...result.gaps.map((g) => [g.date, g.cohort, formatTime(g.startMs), formatTime(g.endMs)]),
  ];
  const rejected = [
    header(["Date", "Rota group", "Template", "From", "Until", "Candidate rejection reasons"]),
    ...result.unfilled.map((p) => [
      p.date,
      p.cohort,
      p.code,
      formatTime(p.startMs),
      formatTime(p.endMs),
      Object.entries(p.reasons ?? {})
        .map(([reason, count]) => reason + ": " + count)
        .join("; "),
    ]),
  ];
  const hours = [
    header([
      "Doctor",
      "Rota group",
      "FTE",
      "Period budget hours",
      "Worked hours inside period",
      "Unallocated hours",
      "Nights",
      "Long days",
      "Weekends",
    ]),
    ...result.stats.map((p) => [
      p.name,
      p.cohort,
      p.fte,
      p.targetHours,
      p.hours,
      p.shortfall,
      p.nights,
      p.longDays,
      p.weekends,
    ]),
  ];
  const issues = [
    header(["Doctor ID", "Severity", "Rule", "Issue"]),
    ...result.inputErrors.map((p) => [p.personId, "error", "Fixed constraint", p.message]),
    ...result.report.issues.map((p) => [p.personId, p.severity, p.rule, p.message]),
  ];
  const coverage = [
    header(["Doctor", "Check", "Status", "Detail"]),
    ...result.report.coverage.map((p) => [p.personName, p.rule, p.status, p.detail]),
  ];
  const about = [
    header(["Draft rota", "Value"]),
    ["Status", result.status],
    ["Errors", result.report.summary.errors],
    ["Warnings", result.report.summary.warnings],
    ["Checks awaiting evidence", result.report.summary.notAssessed],
    [
      "Report incomplete",
      result.report.summary.truncated ||
      result.searchLimited ||
      result.capacityLimited ||
      result.inputErrors.length
        ? "Yes – review and rerun"
        : "No",
    ],
    [
      "Generation time limit reached",
      result.searchLimited ? "Yes – allocation may be incomplete" : "No",
    ],
    [
      "Duty limit reached",
      result.capacityLimited ? "Yes – normal days incomplete. Shorten the period and rerun." : "No",
    ],
    ["Unallocated cover templates", result.unfilled.length],
    ["Fixed constraint errors", result.inputErrors.length],
    ["Minimum cover", OOH_RULE],
    ["Period", input.startDate + " to " + input.endDate],
    ["Basis", result.basis],
    ["Unconfirmed declarations", result.declarations.join(", ")],
    ["Rule source", result.report.ruleset.url],
    ["Publishing", "This Excel draft has not been published to the live rota."],
    [
      "Hour budgets",
      "Hours include paid breaks, handover and study attendance. Annual leave credit reduces the work budget. Boundary duties are shown in full; period totals count only overlap with the requested period.",
    ],
  ];
  return writeXlsxFile(
    [
      { sheet: "Generated rota", data: rota },
      { sheet: "Uncovered OOH", data: gaps },
      { sheet: "Unallocated templates", data: rejected },
      { sheet: "Hours and fairness", data: hours },
      { sheet: "Issues", data: issues },
      { sheet: "Rule coverage", data: coverage },
      { sheet: "Read me", data: about },
      ...configSheets(input),
    ],
    { worker: false },
  ).toArrayBuffer();
}
