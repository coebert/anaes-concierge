export const RULESET = {
  id: "england-2016-tcs-v14-2026-06",
  version: "NHS Employers TCS v14 · June 2026",
  verifiedOn: "2026-12-13",
  url: "https://www.nhsemployers.org/system/files/2026-06/Doctors-dentists-in-training-2016-TCS-version-14-June-2026.pdf",
  timeZone: "Europe/London",
};
export const RULES = {
  night_cover: {
    label: "Night staffing · SHO and SpR",
    reference: "Salisbury minimum night cover",
  },
  service_cover: {
    label: "Out-of-hours SHO and registrar cover",
    reference: "Salisbury local cover requirement",
  },
  not_on_call: { label: "Not-on-call request", reference: "Trainee availability request" },
  fixed_days: {
    label: "Work on recorded fixed non-working weekdays",
    reference: "Agreed individual work schedule / availability",
  },
  overlap: { label: "Overlapping duties", reference: "Spreadsheet integrity" },
  duplicate: { label: "Duplicate duties", reference: "Spreadsheet integrity" },
  leave_conflict: {
    label: "Work during recorded leave/unavailability",
    reference: "Spreadsheet integrity / agreed availability",
  },
  shift_length: {
    label: "Resident shift no longer than 13 hours",
    reference: "Schedule 3 paragraph 9",
  },
  rolling_hours: {
    label: "No more than 72 working hours in any 168 hours",
    reference: "Schedule 3 paragraph 8",
  },
  daily_rest: {
    label: "At least 11 hours between resident shifts",
    reference: "Schedule 3 paragraphs 19–20",
  },
  night_run: {
    label: "No more than four consecutive night shifts",
    reference: "Schedule 3 paragraph 12",
  },
  night_rest: {
    label: "At least 46 hours after any resident night run",
    reference: "Schedule 3 paragraph 13",
  },
  long_run: {
    label: "Consecutive shifts longer than 10 hours",
    reference: "Schedule 3 paragraphs 10–11,15",
  },
  late_long_run: {
    label: "No more than four consecutive long late/evening shifts",
    reference: "Schedule 3 paragraph 11; joint/BMA rota guidance",
  },
  late_long_rest: {
    label: "48 hours after four long late/evening shifts",
    reference: "Schedule 3 paragraph 11",
  },
  long_rest: {
    label: "48 hours after the maximum long-shift run",
    reference: "Schedule 3 paragraphs 10–11,15",
  },
  working_days: {
    label: "Consecutive worked calendar days",
    reference: "Schedule 3 paragraphs 14–15,44",
  },
  run_rest: {
    label: "48 hours after the maximum consecutive work run",
    reference: "Schedule 3 paragraphs 14–15",
  },
  weekend: { label: "Whole-cycle weekend frequency", reference: "Schedule 3 paragraphs 16–18" },
  average: {
    label: "Average weekly working hours",
    reference: "Schedule 3 paragraph 7; Schedule 4 paragraph 14",
  },
  breaks: {
    label: "Scheduled paid break entitlement",
    reference: "Schedule 3 paragraphs 21–22; Schedule 2 paragraph 17",
  },
  nroc_length: {
    label: "Non-resident on-call period length",
    reference: "Schedule 3 paragraph 26",
  },
  nroc_run: {
    label: "Consecutive non-resident on-call periods",
    reference: "Schedule 3 paragraph 27",
  },
  nroc_frequency: {
    label: "No more than three on-call periods in seven days without agreement",
    reference: "Schedule 3 paragraph 28",
  },
  nroc_following: {
    label: "Duty duration following non-resident on-call",
    reference: "Schedule 3 paragraphs 29–31",
  },
  nroc_rest: {
    label: "Expected non-resident on-call rest",
    reference: "Schedule 3 paragraphs 30–33",
  },
  nroc_work: {
    label: "Prospective non-resident on-call working time",
    reference: "Schedule 3 paragraphs 35–45",
  },
  boundaries: { label: "Rota boundaries and missing duties", reference: "Analysis coverage" },
  external: {
    label: "Other employers, competence, staffing and delivery",
    reference: "Schedule 3 paragraphs 2–4; Schedule 4",
  },
};
export const HOUR = 3600000,
  MAX_SHIFTS = 20000,
  MAX_PEOPLE = 200;
const validDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function agreementValid(value, endDate, startDate = endDate) {
  return (
    value?.declared === true &&
    typeof value.reference === "string" &&
    value.reference.trim().length >= 3 &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.reviewedOn ?? "") &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.validUntil ?? "") &&
    validDate(value.reviewedOn) &&
    validDate(value.validUntil) &&
    value.reviewedOn <= startDate &&
    value.validUntil >= endDate &&
    Date.parse(value.validUntil) - Date.parse(value.reviewedOn) <= 366 * 86400000
  );
}
