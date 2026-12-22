import { plainDate, clock, shiftTimes, localDate } from "./time.js";
import { MAX_SHIFTS, MAX_PEOPLE } from "./rules.js";
export const FIELDS = {
  person: "Doctor / name",
  personId: "Doctor ID (optional)",
  date: "Start date",
  start: "Start time",
  end: "Finish time",
  endDate: "Finish date (optional)",
  code: "Shift code",
  kind: "Duty type (optional)",
  grade: "Training grade (optional)",
  rotaCohort: "Rota group: SHO or registrar",
  breakMinutes: "Paid break minutes",
  expectedWorkHours: "NROC expected working hours",
  unpredictableHours: "NROC unpredictable hours",
  totalRestHours: "NROC expected total rest",
  continuousNightRestHours: "NROC continuous overnight rest",
  episodes: "NROC work episodes",
  handoverMinutes: "NROC handover extension minutes",
  group: "Continuous duty ID",
  covers: "Service cover (yes/no)",
  onCall: "On call (yes/no)",
  locked: "Fixed / locked duty (yes/no)",
  fte: "FTE / WTE fraction",
  contractedHours: "Personal contracted hours/week",
  fixedDaysOff: "Fixed weekdays off (Mon=1)",
};
export const columnLabel = (index) => {
  let s = "";
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
export const cellAddress = (row, column) => columnLabel(column) + (row + 1);
const clean = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
const key = (value) => clean(value).toLocaleLowerCase("en-GB");
export { key as doctorKey };
export function excelDate(value, date1904 = false) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 35000 && value <= 74000) {
    const base = Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30);
    return plainDate(new Date(base + value * 86400000));
  }
  return plainDate(value);
}
function maybeDate(value, date1904) {
  try {
    return excelDate(value, date1904);
  } catch {
    return null;
  }
}
const aliases = {
  person: ["doctor", "name", "trainee", "staff", "resident", "clinician"],
  personId: ["doctorid", "staffid", "gmc", "id"],
  date: ["date", "startdate", "dutydate", "shiftdate"],
  start: ["start", "starttime", "shiftstart", "from"],
  end: ["end", "finish", "endtime", "finishtime", "shiftend", "to"],
  endDate: ["enddate", "finishdate"],
  code: ["code", "shift", "shiftcode", "duty"],
  kind: ["kind", "type", "dutytype"],
  grade: ["grade", "traininggrade", "traininglevel"],
  rotaCohort: [
    "rotacohort",
    "rotatype",
    "rota",
    "rotagroup",
    "cohort",
    "swapgroup",
    "gradeswapgroup",
  ],
  breakMinutes: ["breakminutes", "breaksminutes", "paidbreakminutes"],
  expectedWorkHours: ["expectedworkhours", "workinghours", "prospectivehours"],
  unpredictableHours: ["unpredictablehours"],
  totalRestHours: ["totalresthours"],
  continuousNightRestHours: ["continuousnightresthours"],
  episodes: ["episodes", "workepisodes"],
  handoverMinutes: ["handoverminutes"],
  group: ["dutyid", "shiftid", "continuousdutyid"],
  onCall: ["oncall"],
  covers: ["servicecover", "countstowardscover", "clinicalcover"],
  locked: ["fixed", "locked", "fixedduty", "fixedstudyduty"],
  fte: ["fte", "wte", "ltftfraction"],
  contractedHours: [
    "actualhoursweek",
    "weeklyhours",
    "contractedhours",
    "personalcontractedhoursweek",
  ],
  fixedDaysOff: ["fixeddaysoff", "fixedweekdaysoff", "fixedweekdaysoffmon1"],
};
export function detectMapping(grid, date1904 = false) {
  let best = {
    layout: "records",
    headerRow: 1,
    firstDataRow: 2,
    lastDataRow: grid.length,
    personColumn: 0,
    dateColumn: 0,
    fields: {},
    score: 0,
  };
  for (let r = 0; r < Math.min(15, grid.length); r++) {
    const row = grid[r] ?? [],
      fields = {};
    row.forEach((value, c) => {
      const normalized = key(value).replace(/[^a-z0-9]/g, "");
      for (const [name, names] of Object.entries(aliases))
        if (names.includes(normalized) && fields[name] === undefined) fields[name] = c;
    });
    const score =
      Object.keys(fields).length +
      (fields.person !== undefined &&
      fields.date !== undefined &&
      (fields.code !== undefined || (fields.start !== undefined && fields.end !== undefined))
        ? 1000
        : 0);
    if (score > best.score)
      best = { ...best, layout: "records", headerRow: r + 1, firstDataRow: r + 2, fields, score };
    const dates = row.map((p, c) => ({ date: maybeDate(p, date1904), c })).filter((p) => p.date);
    if (dates.length >= 2 && dates.length + 5 > best.score)
      best = {
        ...best,
        layout: "staff-rows",
        headerRow: r + 1,
        firstDataRow: r + 2,
        fields,
        personColumn: fields.person ?? 0,
        score: dates.length + 5,
      };
  }
  for (let c = 0; c < Math.min(6, grid[0]?.length ?? 0); c++) {
    let dates = 0,
      first = -1;
    for (let r = 0; r < Math.min(20, grid.length); r++)
      if (maybeDate(grid[r]?.[c], date1904)) {
        dates++;
        if (first < 0) first = r;
      }
    if (dates >= 2 && dates + 5 > best.score)
      best = {
        ...best,
        layout: "date-rows",
        headerRow: Math.max(1, first),
        firstDataRow: first + 1,
        dateColumn: c,
        score: dates + 5,
      };
  }
  // A calendar may start with administrative dates, weekday and holiday
  // lookups and finish with a COUNTIF summary. Bound the actual duty table.
  if (best.layout === "date-rows") {
    const heading = grid[best.headerRow - 1] ?? [];
    let first = best.dateColumn + 1;
    while (
      /^(?:day|day of week|weekday|bank hol(?:iday)?s?|public holiday|bh)\??$/i.test(
        clean(heading[first]),
      )
    )
      first++;
    if (first > best.dateColumn + 1) {
      let last = heading.length - 1;
      while (last >= first && !clean(heading[last])) last--;
      if (last >= first) {
        best.firstStaffColumn = first;
        best.lastStaffColumn = last;
        const footer = grid.findIndex(
          (row, r) => r >= best.firstDataRow && /^totals?$/i.test(clean(row[best.dateColumn])),
        );
        if (
          footer >= 0 &&
          !grid.slice(footer).some((row) => maybeDate(row[best.dateColumn], date1904))
        ) {
          let end = footer;
          // Do not trim invalid dates inside the table. Below the last
          // date, retain populated cells for explicit review as notes.
          while (end >= best.firstDataRow && !maybeDate(grid[end - 1]?.[best.dateColumn], date1904))
            end--;
          best.lastDataRow = end;
          best.footerRow = footer + 1;
        }
      }
    }
  }
  delete best.score;
  return best;
}
export function normalizeCohort(value) {
  const text = key(value);
  if (!text) return null;
  if (["sho", "sho rota"].includes(text)) return "sho";
  if (["registrar", "registrar rota", "reg", "reg rota"].includes(text)) return "registrar";
  throw Error(
    "Rota group must be SHO or registrar. Training grade alone does not establish rota eligibility.",
  );
}
export function definitionForCode(code) {
  const name = clean(code),
    upper = name.toUpperCase(),
    known = {
      OFF: "off",
      O: "off",
      REST: "off",
      ZERO: "off",
      DO: "off",
      AL: "annual_leave",
      "A/L": "annual_leave",
      SL: "study_leave",
      "S/L": "study_leave",
      SICK: "sick",
      NOC: "not_on_call",
      "NOT ON CALL": "not_on_call",
    };
  if (upper === "STUDY")
    return { code: name, kind: "study_leave", start: "", end: "", confirmed: false };
  if (known[upper])
    return {
      code: name,
      kind: known[upper],
      start: "",
      end: "",
      confirmed: known[upper] !== "study_leave",
    };
  const match = /^(?:[A-Za-z ]+\s+)?(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/.exec(name);
  return {
    code: name,
    kind: "resident",
    start: match ? clock(match[1]) : "",
    end: match ? clock(match[2]) : "",
    confirmed: false,
  };
}
export function dutyColumns(grid, config) {
  const header = grid[(config.headerRow ?? 1) - 1] ?? [];
  return header
    .map((v, c) => ({ name: clean(v), c }))
    .filter(
      ({ c, name }) =>
        name &&
        c > config.dateColumn &&
        c >= (config.firstStaffColumn ?? 0) &&
        c <= (config.lastStaffColumn ?? Infinity),
    );
}
const matrixCode = (grid, config, r, c) =>
  config.cellCodes?.[cellAddress(r, c)] ?? clean(grid[r]?.[c]);
export function discoverCodes(grid, config) {
  const codes = new Set(),
    header = (config.headerRow ?? 1) - 1,
    start = (config.firstDataRow ?? header + 2) - 1,
    end = Math.min(config.lastDataRow ?? grid.length, grid.length);
  if (config.layout === "records") {
    const c = config.fields.code;
    if (c !== undefined && c !== null)
      for (let r = start; r < end; r++) {
        const v = clean(grid[r]?.[c]);
        if (v) codes.add(v);
      }
  } else if (config.layout === "staff-rows") {
    const columns = (grid[header] ?? [])
      .map((v, c) => (maybeDate(v, config.date1904) ? c : null))
      .filter((c) => c !== null);
    for (let r = start; r < end; r++)
      for (const c of columns) {
        const v = clean(grid[r]?.[c]);
        if (v) codes.add(v);
      }
  } else {
    const cols = dutyColumns(grid, config).map((p) => p.c);
    for (let r = start; r < end; r++)
      if (maybeDate(grid[r]?.[config.dateColumn], config.date1904))
        for (const c of cols) {
          const v = matrixCode(grid, config, r, c);
          if (v) codes.add(v);
        }
  }
  if (codes.size > 100)
    throw Error("More than 100 shift codes were found. Check the selected layout and data range.");
  return [...new Map([...codes].sort().map((code) => [key(code), code])).values()].map(
    definitionForCode,
  );
}
function optionalNumber(value, label, max = 48) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n < 0 || n > max)
    throw Error(label + " is outside its allowed range.");
  return n;
}
function normalizeKind(value) {
  const k = key(value).replace(/[ -]/g, "_"),
    map = {
      resident: "resident",
      shift: "resident",
      day: "resident",
      night: "resident",
      work: "resident",
      non_resident: "nroc",
      nroc: "nroc",
      non_resident_on_call: "nroc",
      off: "off",
      rest: "off",
      annual_leave: "annual_leave",
      al: "annual_leave",
      study_leave: "study_leave",
      sl: "study_leave",
      sick: "sick",
      unavailable: "unavailable",
      not_on_call: "not_on_call",
      noc: "not_on_call",
    };
  if (!map[k])
    throw Error(
      "Choose resident, NROC, off, annual_leave, study_leave, sick or unavailable for the duty type.",
    );
  return map[k];
}
export function normalizeRota(
  grid,
  config,
  definitions,
  { sheet = "Rota", formulaErrors = [], excelErrors = [] } = {},
) {
  if (
    !Array.isArray(grid) ||
    grid.length > 20001 ||
    grid.some((row) => !Array.isArray(row) || row.length > 370)
  )
    throw Error("The selected sheet is too large.");
  const result = {
      sheet,
      shifts: [],
      people: [],
      unavailable: [],
      notOnCall: [],
      off: [],
      issues: [],
      unknownCells: [],
      ignoredBlankRows: 0,
      firstDate: null,
      lastDate: null,
    },
    people = new Map(),
    defs = new Map(definitions.map((d) => [key(d.code), d]));
  const header = (config.headerRow ?? 1) - 1,
    start = (config.firstDataRow ?? header + 2) - 1,
    end = Math.min(config.lastDataRow ?? grid.length, grid.length),
    formulaSet = new Set([...formulaErrors, ...excelErrors]),
    dates = [];
  if (
    ![header, start, end].every(Number.isInteger) ||
    header < 0 ||
    start <= header ||
    end <= start
  )
    throw Error("Choose a valid header row and data range.");
  const issue = (r, c, message, severity = "error", context = {}) =>
    result.issues.push({
      id: "import:" + sheet + ":" + r + ":" + c + ":" + result.issues.length,
      rule: "import",
      severity,
      message,
      personId: null,
      shiftIds: [],
      refs: [{ sheet, address: cellAddress(r, c), row: r, column: c }],
      ...context,
    });
  const failedRows = new Set(),
    failedHeaders = new Set(),
    badResults = new Set(excelErrors);
  const datedColumns =
    config.layout === "date-rows" ? new Set(dutyColumns(grid, config).map((p) => p.c)) : null;
  const staffDates =
    config.layout === "staff-rows"
      ? new Set((grid[header] ?? []).flatMap((v, c) => (maybeDate(v, config.date1904) ? [c] : [])))
      : null;
  for (const address of formulaSet) {
    const match = /^([A-Z]+)([1-9]\d*)$/.exec(address);
    if (!match) continue;
    let col = 0;
    for (const ch of match[1]) col = col * 26 + ch.charCodeAt(0) - 64;
    const r = +match[2] - 1,
      c = col - 1;
    if (r !== header && (r < start || r >= end)) continue;
    const mapped = Object.values(config.fields ?? {}).includes(c);
    const inUse = datedColumns
      ? c === config.dateColumn ||
        datedColumns.has(c) ||
        (r === header &&
          c >= (config.firstStaffColumn ?? config.dateColumn + 1) &&
          c <= (config.lastStaffColumn ?? Infinity))
      : staffDates
        ? c === config.personColumn || mapped || staffDates.has(c) || r === header
        : mapped;
    if (!inUse) continue;
    if (r === header) failedHeaders.add(c);
    else if (
      config.layout === "records" ||
      (datedColumns ? c === config.dateColumn : !staffDates.has(c))
    )
      failedRows.add(r);
    issue(
      r,
      c,
      badResults.has(address)
        ? "Excel reports an error in this rota cell. Check the source value before counting this duty."
        : "Excel has no saved result for this rota cell. Check the formula in Excel and save its result before counting this duty.",
    );
  }
  function person(value, idValue, grade, rotaCohort) {
    const name = clean(value);
    if (!name || name.length > 150)
      throw Error("A doctor name of no more than 150 characters is required.");
    const id = key(idValue) || key(name);
    if (people.has(id) && key(people.get(id).name) !== key(name))
      throw Error(
        "The same doctor ID has different names. Correct the identity before checking or suggesting swaps.",
      );
    if (id.length > 120) throw Error("Doctor identifiers must be no more than 120 characters.");
    if (!people.has(id))
      people.set(id, {
        id,
        name,
        grade: clean(grade) || null,
        rotaCohort: normalizeCohort(rotaCohort),
      });
    else if (grade && people.get(id).grade && people.get(id).grade !== clean(grade))
      throw Error("This doctor has conflicting grades / swap groups.");
    const cohort = normalizeCohort(rotaCohort);
    if (cohort) {
      if (people.get(id).rotaCohort && people.get(id).rotaCohort !== cohort)
        throw Error(
          "This doctor appears in both the SHO and registrar groups. Resolve the identity or group conflict.",
        );
      people.get(id).rotaCohort = cohort;
    }
    return people.get(id);
  }
  function addDuty({
    r,
    c,
    dateValue,
    name,
    idValue,
    grade,
    rotaCohort,
    codeValue,
    startValue,
    endValue,
    endDateValue,
    kindValue,
    extra = {},
    personColumn,
  }) {
    let p, date;
    const code = clean(codeValue);
    try {
      const address = cellAddress(r, c);
      if (formulaSet.has(address)) return;
      p = person(name, idValue, grade, rotaCohort);
      date = excelDate(dateValue, config.date1904);
      const definition = defs.get(key(code));
      dates.push(date);
      for (const field of ["fte", "contractedHours"])
        if (extra[field] != null && String(extra[field]).trim() !== "") {
          const n = optionalNumber(extra[field], field, field === "fte" ? 1 : 48);
          if (field === "fte" && n <= 0)
            throw Error("FTE must be a fraction greater than zero and no more than one.");
          if (p[field] != null && Math.abs(p[field] - n) > 1e-7)
            throw Error("Conflicting " + field + " values for this doctor.");
          p[field] = n;
        }
      if (extra.fixedDaysOff != null && clean(extra.fixedDaysOff)) {
        const off =
          key(extra.fixedDaysOff) === "none"
            ? []
            : [
                ...new Set(
                  String(extra.fixedDaysOff)
                    .split(/[,; ]+/)
                    .filter(Boolean)
                    .map(Number),
                ),
              ].sort((a, b) => a - b);
        if (off.some((n) => !Number.isInteger(n) || n < 1 || n > 7))
          throw Error("Fixed weekdays off use Monday=1 through Sunday=7.");
        if (p.fixedDaysOff && JSON.stringify(p.fixedDaysOff) !== JSON.stringify(off))
          throw Error("Conflicting fixed weekdays off for this doctor.");
        p.fixedDaysOff = off;
      }
      const hasTimes = clean(startValue) !== "" && clean(endValue) !== "";
      if (!hasTimes && (clean(startValue) !== "" || clean(endValue) !== ""))
        throw Error(
          "A start or finish is missing. Supply both times or use a confirmed code alone.",
        );
      const kind = kindValue ? normalizeKind(kindValue) : (definition?.kind ?? "resident"),
        ref = {
          sheet,
          address,
          row: r,
          column: c,
          personAddress: cellAddress(r, personColumn ?? c),
        };
      if (kind === "not_on_call") {
        result.notOnCall.push({ personId: p.id, date, refs: [ref] });
        if (hasTimes)
          throw Error(
            "A not-on-call request also has duty times. Check whether a separate duty was planned.",
          );
        return;
      }
      const study = kind === "study_leave";
      if (["off", "annual_leave", "study_leave", "sick", "unavailable"].includes(kind)) {
        (kind === "off" ? result.off : result.unavailable).push({
          personId: p.id,
          date,
          kind,
          refs: [ref],
        });
        if (!study) {
          if (hasTimes)
            throw Error(
              "A non-working/leave row also contains duty times. Clear those times or correct the duty type.",
            );
          return;
        }
      }
      if (!hasTimes && (!definition?.confirmed || !definition.start || !definition.end))
        throw Error(
          code
            ? "Confirm the actual start and finish times for shift code " + code + "."
            : "Start and finish times are missing.",
        );
      if (definition && !hasTimes && definition.kind !== kind)
        throw Error("The duty type and shift-code definition disagree.");
      const times = shiftTimes({
          date,
          start: hasTimes ? startValue : definition.start,
          end: hasTimes ? endValue : definition.end,
          endDate: endDateValue ? excelDate(endDateValue, config.date1904) : undefined,
        }),
        id = sheet + ":" + r + ":" + c;
      const lockedValue = key(extra.locked),
        coverValue = key(extra.covers),
        onCall = key(extra.onCall);
      if (!["", "true", "yes", "1", "false", "no", "0"].includes(onCall))
        throw Error("On call must be yes or no.");
      if (!["", "true", "yes", "1", "false", "no", "0"].includes(coverValue))
        throw Error("Service cover must be yes or no.");
      if (
        !coverValue &&
        config.layout === "records" &&
        config.fields?.covers != null &&
        !study &&
        kind === "resident"
      )
        throw Error("The service cover cell is blank. Confirm yes or no.");
      if ((study || kind === "nroc") && ["yes", "true", "1"].includes(coverValue))
        throw Error("Study and NROC duties cannot count towards resident service cover.");
      if (!["", "true", "false", "yes", "no", "0", "1"].includes(lockedValue))
        throw Error("Fixed/locked duty must be yes or no.");
      const row = {
        id,
        personId: p.id,
        personName: p.name,
        grade: p.grade,
        rotaCohort: p.rotaCohort,
        code: code || "Work",
        kind: study ? "resident" : kind,
        studyAttendance: study,
        onCall: onCall
          ? ["true", "yes", "1"].includes(onCall)
          : (definition?.onCall ?? /^(?:LD|Long Day|Night)$/i.test(code)),
        covers:
          study || kind === "nroc" || definition?.nonCover
            ? false
            : coverValue
              ? ["true", "yes", "1"].includes(coverValue)
              : null,
        locked: study || !!definition?.fixed || ["true", "yes", "1"].includes(lockedValue),
        ...times,
        refs: [ref],
        group: clean(extra.group) || null,
      };
      for (const [name, value] of Object.entries({
        ...definition,
        ...Object.fromEntries(
          Object.entries(extra).filter(([, v]) => v !== null && v !== undefined && v !== ""),
        ),
      })) {
        if (["breakMinutes", "handoverMinutes"].includes(name))
          row[name] = optionalNumber(value, name, 240);
        if (
          [
            "expectedWorkHours",
            "unpredictableHours",
            "totalRestHours",
            "continuousNightRestHours",
          ].includes(name)
        )
          row[name] = optionalNumber(value, name, 48);
        if (name === "episodes") row[name] = optionalNumber(value, name, 100);
      }
      if (
        row.expectedWorkHours != null &&
        row.expectedWorkHours > (row.endMs - row.startMs) / 3600000
      )
        throw Error("Expected on-call work cannot exceed the availability period.");
      result.shifts.push(row);
    } catch (error) {
      issue(r, c, error.message, "error", { personId: p?.id ?? null, date, code });
    }
  }
  const value = (row, field) =>
    config.fields?.[field] !== undefined && config.fields?.[field] !== null
      ? row[config.fields[field]]
      : null;
  if (config.layout === "records") {
    if (config.fields?.person === undefined || config.fields?.date === undefined)
      throw Error("Map the doctor and start-date columns.");
    for (let r = start; r < end; r++) {
      if (failedRows.has(r)) continue;
      const row = grid[r] ?? [];
      if (!row.some((v) => v !== null && v !== undefined && v !== "")) {
        result.ignoredBlankRows++;
        continue;
      }
      const extra = Object.fromEntries(
        [
          "breakMinutes",
          "expectedWorkHours",
          "unpredictableHours",
          "totalRestHours",
          "continuousNightRestHours",
          "episodes",
          "handoverMinutes",
          "group",
          "locked",
          "covers",
          "onCall",
          "fte",
          "contractedHours",
          "fixedDaysOff",
        ].map((k) => [k, value(row, k)]),
      );
      addDuty({
        r,
        c: config.fields.code ?? config.fields.start ?? config.fields.person,
        dateValue: value(row, "date"),
        name: value(row, "person"),
        idValue: value(row, "personId"),
        grade: value(row, "grade"),
        rotaCohort: value(row, "rotaCohort"),
        codeValue: value(row, "code"),
        startValue: value(row, "start"),
        endValue: value(row, "end"),
        endDateValue: value(row, "endDate"),
        kindValue: value(row, "kind"),
        extra,
        personColumn: config.fields.person,
      });
    }
  } else if (config.layout === "staff-rows") {
    const columns = (grid[header] ?? [])
      .map((v, c) => ({ date: maybeDate(v, config.date1904), c }))
      .filter((p) => p.date && p.c !== config.personColumn);
    if (!columns.length) throw Error("No complete calendar dates were found in the header row.");
    if (new Set(columns.map((p) => p.date)).size !== columns.length)
      issue(
        header,
        columns[0].c,
        "A calendar date appears more than once in the header. Use distinct duty IDs or a one-duty-per-row sheet.",
      );
    for (let r = start; r < end; r++) {
      if (failedRows.has(r)) continue;
      const row = grid[r] ?? [],
        name = row[config.personColumn];
      if (!clean(name) && !columns.some((p) => clean(row[p.c]))) {
        result.ignoredBlankRows++;
        continue;
      }
      for (const { date, c } of columns) {
        if (failedHeaders.has(c) || formulaSet.has(cellAddress(r, c))) continue;
        const code = clean(row[c]);
        if (!code && !formulaSet.has(cellAddress(r, c))) {
          if (config.blankMeansRest) {
            try {
              const p = person(
                name,
                value(row, "personId"),
                value(row, "grade"),
                value(row, "rotaCohort"),
              );
              result.off.push({
                personId: p.id,
                date,
                kind: "off",
                refs: [{ sheet, address: cellAddress(r, c), row: r, column: c }],
              });
              dates.push(date);
            } catch (error) {
              issue(r, c, error.message);
            }
          } else
            result.unknownCells.push({
              sheet,
              address: cellAddress(r, c),
              row: r,
              column: c,
              message: "Blank cell has not been confirmed as a rest day.",
            });
          continue;
        }
        addDuty({
          r,
          c,
          dateValue: date,
          name,
          idValue: value(row, "personId"),
          grade: value(row, "grade"),
          rotaCohort: value(row, "rotaCohort"),
          extra: {
            fte: value(row, "fte"),
            contractedHours: value(row, "contractedHours"),
            fixedDaysOff: value(row, "fixedDaysOff"),
          },
          codeValue: code,
          personColumn: config.personColumn,
        });
      }
    }
  } else if (config.layout === "date-rows") {
    const columns = dutyColumns(grid, config);
    if (!columns.length) throw Error("No doctor names were found in the header row.");
    const repeated = columns.filter((p) =>
      columns.some((q) => p.c !== q.c && key(p.name) === key(q.name)),
    );
    if (repeated.length && !config.separateConfirmed)
      issue(
        header,
        repeated[0].c,
        "Repeated headings are kept separate by column. Confirm that each column represents a different doctor before checking swaps or full cover.",
        "warning",
        {
          refs: repeated.map(({ c }) => ({
            sheet,
            address: cellAddress(header, c),
            row: header,
            column: c,
          })),
          needsReview: true,
        },
      );
    // Anonymised rotas often have several doctors with the same initial and FTE.
    // Distinguish them by source column. Leave ordinary named grids mergeable.
    for (const col of columns) {
      const match = /\(\s*(0?\.\d+|1(?:\.0+)?)\s*\)$/.exec(col.name);
      if (config.byColumn || config.separateConfirmed || repeated.includes(col)) {
        col.idValue = JSON.stringify(["column", sheet, col.c]);
        col.name = sheet + " " + columnLabel(col.c) + " · " + col.name;
      }
      col.fte = match ? Number(match[1]) : null;
    }
    for (
      let c = config.firstStaffColumn ?? config.dateColumn + 1;
      c <= (config.lastStaffColumn ?? grid[header].length - 1);
      c++
    )
      if (
        !failedHeaders.has(c) &&
        !clean(grid[header]?.[c]) &&
        grid.slice(start, end).some((row) => clean(row?.[c]))
      )
        issue(header, c, "Missing doctor name above a populated column.");
    for (let r = start; r < end; r++) {
      if (failedRows.has(r)) continue;
      const row = grid[r] ?? [],
        date = maybeDate(row[config.dateColumn], config.date1904);
      if (!date) {
        if (columns.some((p) => clean(row[p.c])))
          issue(r, config.dateColumn, "This data row does not have a valid calendar date.");
        else result.ignoredBlankRows++;
        continue;
      }
      dates.push(date);
      for (const { name, c, idValue, fte } of columns) {
        const address = cellAddress(r, c);
        if (failedHeaders.has(c) || formulaSet.has(address)) continue;
        const code = matrixCode(grid, config, r, c);
        if (!code) {
          const ref = { sheet, address, row: r, column: c };
          const p = person(name, idValue, null, config.rotaCohort);
          if (config.blankMeansRest)
            result.off.push({ personId: p.id, date, kind: "off", refs: [ref] });
          else
            result.unknownCells.push({
              ...ref,
              date,
              personId: p.id,
              message: "Blank cell has not been confirmed as a rest day.",
            });
          continue;
        }
        addDuty({
          r,
          c,
          dateValue: date,
          name,
          idValue,
          rotaCohort: config.rotaCohort,
          extra: { fte },
          codeValue: code,
          personColumn: c,
        });
      }
    }
  } else throw Error("Choose a supported spreadsheet layout.");
  if (result.shifts.length > MAX_SHIFTS || people.size > MAX_PEOPLE)
    throw Error("Use no more than 20,000 duties and 200 doctors in one analysis.");
  result.people = [...people.values()];
  dates.sort();
  result.firstDate = dates[0] ?? null;
  result.lastDate = dates.at(-1) ?? null;
  // Leave / unavailability covers the full local calendar day; night shifts count on every day they touch.
  for (const shift of result.shifts)
    if (
      result.unavailable.some(
        (p) =>
          p.personId === shift.personId &&
          p.date >= shift.date &&
          p.date <= localDate(shift.endMs - 1) &&
          !(shift.studyAttendance && p.kind === "study_leave"),
      )
    )
      result.issues.push({
        id: "leave:" + shift.id,
        rule: "leave_conflict",
        severity: "error",
        message: "A work duty touches recorded leave or unavailability.",
        personId: shift.personId,
        shiftIds: [shift.id],
        refs: shift.refs,
      });
  return result;
}
