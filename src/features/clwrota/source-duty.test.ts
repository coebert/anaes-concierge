import { describe, expect, it } from "vitest";
import { extractAssignmentSourceDetails } from "./source-details";
import { classifyDutyType, type DutyTypeMappingRow } from "./parsing";
import { placedOnCallDuty, resolveImportedDuty, countPlacementErrors } from "./source-duty";

const place = (name: string, category = "Oncall", role = "ST1") =>
  extractAssignmentSourceDetails({
    place: { name },
    place_category: { name: category },
    role: { name: role },
    session: { rota_label: "night" },
    rota_status: "Published",
    state: "actual",
  });
const generic: DutyTypeMappingRow[] = [
  {
    active: true,
    match_type: "substring",
    pattern: "on call",
    priority: 70,
    duty_type: "general_consultant_oncall",
    grade_filter: "consultant",
    trainee_seniority_filter: null,
  },
  {
    active: true,
    match_type: "substring",
    pattern: "on call",
    priority: 76,
    duty_type: "sho_oncall",
    grade_filter: "trainee",
    trainee_seniority_filter: "junior",
  },
  {
    active: true,
    match_type: "substring",
    pattern: "on call",
    priority: 82,
    duty_type: "registrar_oncall",
    grade_filter: null,
    trainee_seniority_filter: null,
  },
];
describe("structured CLWRota on-call places", () => {
  it.each(["ST1", "ACCS", "CT1", "CT2", "ST6", "SAS", "Consultant", null])(
    "preserves SHO cover for grade %s",
    (level) => {
      const source = place("SHO on call", "Oncall", level ?? "");
      const grade = level === "Consultant" ? "consultant" : level === "SAS" ? "sas" : "trainee";
      const fallback = classifyDutyType([source.place_name, level], grade, level, generic);
      expect(resolveImportedDuty(source, fallback, false)).toBe("sho_oncall");
      expect(resolveImportedDuty(source, fallback, true)).toBe("sho_oncall");
    },
  );
  it.each([
    ["  SHO  On-Call ", "sho_oncall"],
    ["Registrar Oncall", "registrar_oncall"],
    ["General Consultant on call", "general_consultant_oncall"],
    ["Intensive Care Consultant on call", "icu_consultant_oncall"],
    ["NHH 1st Oncall", "nhh_oncall"],
  ])("prefers the assigned position %s", (name, expected) => {
    expect(resolveImportedDuty(place(name, "On-call"), "icu_ct2_plus", false)).toBe(expected);
  });
  it("does not promote free text, partial labels, unsupported places or different categories", () => {
    for (const p of [
      place("SHO on call", "Theatre"),
      place("Relief SHO on call"),
      place("SHO on call / Registrar on call"),
      place("SHO on call", ""),
      place("On call"),
    ]) {
      expect(placedOnCallDuty(p)).toBeNull();
      expect(resolveImportedDuty(p, "obstetrics", false)).toBe("obstetrics");
      expect(resolveImportedDuty(p, "spa", true)).toBe("teaching");
    }
    expect(
      placedOnCallDuty(
        extractAssignmentSourceDetails({ slot_notes: "SHO on call", slot_titles: "SHO on call" }),
      ),
    ).toBeNull();
  });
  it("detects a missing, relabelled, moved or reassigned source slot even if upsert returned success", () => {
    const row = {
      clwrota_external_id: "ext1",
      staff_id: "A",
      session_date: "2030-01-07",
      session: "night",
      duty_type: "sho_oncall",
      source_details: place("SHO on call"),
    };
    expect(countPlacementErrors([row], [row])).toBe(0);
    expect(countPlacementErrors([row], [])).toBe(1);
    for (const change of [
      { duty_type: "registrar_oncall" },
      { session: "am" },
      { session_date: "2030-01-08" },
      { staff_id: "B" },
      { clwrota_external_id: "ext2" },
    ])
      expect(countPlacementErrors([row], [{ ...row, ...change }])).toBe(1);
  });
});

describe("structured Clinic place", () => {
  it.each(["Consultant", "ST4"])("classifies Clinic for %s separately from theatre", (role) => {
    expect(resolveImportedDuty(place("Clinic", "Clinic", role), "theatre", false)).toBe("clinic");
  });

  it("leaves local theatre, HEMS and generic weekend labels on their existing path", () => {
    for (const [name, category] of [
      ["Clinic", "Theatre"],
      ["Pain Clinic", "Clinic"],
      ["HEMS", "Theatre"],
      ["Weekend day list 08:00 - 18:00", "Theatre"],
    ]) {
      expect(resolveImportedDuty(place(name, category), "theatre", false)).toBe("theatre");
    }
    const weekend = place("Weekend day list 08:00 - 18:00", "Theatre");
    expect(resolveImportedDuty(weekend, "registrar_oncall", false)).toBe("registrar_oncall");
    const clinic = place("Clinic", "Clinic");
    expect(resolveImportedDuty(clinic, "spa", false)).toBe("spa");
    expect(resolveImportedDuty(clinic, "theatre", true)).toBe("teaching");
  });
});
