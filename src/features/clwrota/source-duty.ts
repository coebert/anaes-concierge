import { normaliseRotaLabelText } from "@/lib/clwrota-labels";
import type { AssignmentSourceDetails } from "./source-details";
import type { ResolvedDutyType } from "./parsing";

type Place = Pick<AssignmentSourceDetails, "place_name" | "place_category">;

// CLWRota's role is often the person's grade (including people covering
// down). Only the structured on-call place identifies a specific rota.
// Never promote a free-text mention in a title, note or staff field.
export function placedOnCallDuty(place: Place): ResolvedDutyType | null {
  const label = (s: string | null) =>
    normaliseRotaLabelText(s ?? "").replace(/\bon call\b/g, "oncall");
  if (label(place.place_category) !== "oncall") return null;
  switch (label(place.place_name)) {
    case "sho oncall":
      return "sho_oncall";
    case "registrar oncall":
      return "registrar_oncall";
    case "general consultant oncall":
      return "general_consultant_oncall";
    case "intensive care consultant oncall":
    case "icu consultant oncall":
      return "icu_consultant_oncall";
    case "nhh 1st oncall":
      return "nhh_oncall";
    default:
      return null;
  }
}

export function resolveImportedDuty(place: Place, classified: ResolvedDutyType, tutorial: boolean) {
  const onCall = placedOnCallDuty(place);
  if (onCall) return onCall;
  if (tutorial) return "teaching";
  // Apply the confirmed generic clinic mapping. Named locations such as
  // Pain Clinic keep their existing local theatre or specialty mapping.
  if (
    classified === "theatre" &&
    normaliseRotaLabelText(place.place_category ?? "") === "clinic" &&
    normaliseRotaLabelText(place.place_name ?? "") === "clinic"
  ) {
    return "clinic";
  }
  return classified;
}

type Stored = {
  clwrota_external_id: string | null;
  staff_id: string;
  session_date: string;
  session: string;
  duty_type: string;
};
type Expected = Stored & { clwrota_external_id: string; source_details: Place };

// Compare back to the original position, independently of the duty chosen
// for writing. Return aggregate counts only. A missing row is a mismatch.
export function countPlacementErrors(expected: readonly Expected[], saved: readonly Stored[]) {
  const rows = new Map(saved.map((r) => [r.clwrota_external_id, r]));
  let mismatched = 0;
  for (const source of expected) {
    const duty = placedOnCallDuty(source.source_details);
    if (!duty) continue;
    const row = rows.get(source.clwrota_external_id);
    if (
      !row ||
      row.duty_type !== duty ||
      row.staff_id !== source.staff_id ||
      row.session_date !== source.session_date ||
      row.session !== source.session
    )
      mismatched++;
  }
  return mismatched;
}
