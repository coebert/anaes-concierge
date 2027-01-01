import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { approvedOverlapDays, dutyName, touchesLeave, type Slot } from "@/features/duties/display";
import { leaveHalvesOn } from "@/features/leave/leave-halves";
import { validMatrixLeave, type MatrixLeave } from "@/features/cover-planning/matrix";

export const REVIEW_DAYS = 28;
export const SLOTS = ["am", "pm", "eve", "night"] as const;
export type OwnDutyRow = {
  id: string;
  staff_id: string;
  supervisor_id: string | null;
  attending_consultant_ids: string[] | null;
  session_date: string;
  session: Slot;
  duty_type: string;
  role_on_list: string | null;
  theatre_session_id: string | null;
  list: {
    id: string;
    session_date: string;
    session: string;
    theatre: { name: string } | null;
    specialty: { name: string } | null;
  } | null;
};
export type OwnProfile = {
  start_date: string | null;
  rotation_end_date: string | null;
  grade: string | null;
  ltft_days_off: number[] | null;
};
export type Commitment = { label: string; relationship: string; linkCheck: boolean; key: string };
export type Concern = {
  kind:
    | "approved-leave"
    | "pending-leave"
    | "pattern"
    | "placement"
    | "night"
    | "multiple"
    | "list";
  text: string;
  slot: Slot;
};
export type DayReview = {
  date: string;
  slots: Record<Slot, Commitment[]>;
  concerns: Concern[];
  approvedHalves: string[];
  pendingHalves: string[];
  nightEnding: boolean;
};
export type DigestDay = { date: string; slots: Record<Slot, string | null> };
export type PersonalReview = {
  today: string;
  end: string;
  days: DayReview[];
  digests: DigestDay[];
  generatedAt: string;
};

function commitments(rows: readonly OwnDutyRow[], userId: string) {
  const map = new Map<string, Map<string, Commitment>>();
  for (const r of rows) {
    const relationships = [
      r.staff_id === userId && "Primary",
      r.attending_consultant_ids?.includes(userId) && "Named attending",
      r.supervisor_id === userId && "Named supervisor",
    ].filter(Boolean) as string[];
    // Reject a foreign record rather than silently accept a leaked row.
    if (!relationships.length)
      throw Error("An unrelated assignment was returned. Review unavailable.");
    if (!isValidIsoDate(r.session_date) || !SLOTS.includes(r.session) || !r.staff_id)
      throw Error("Invalid rota date or slot. Review unavailable.");
    const linked =
      !!r.theatre_session_id &&
      r.list?.id === r.theatre_session_id &&
      r.list.session_date === r.session_date &&
      r.list.session === r.session;
    const linkCheck = r.duty_type === "theatre" && !linked;
    const label = [
      dutyName(r.duty_type),
      linked ? r.list?.specialty?.name : null,
      linked ? r.list?.theatre?.name : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const role = r.staff_id === userId ? (r.role_on_list ?? "") : "";
    const relationship =
      relationships.join(" · ") + (role ? " · " + role.replaceAll("_", " ") : "");
    // Ignore import-generated assignment IDs, updated_at, and duplicate semantic rows.
    const key = JSON.stringify([
      r.duty_type,
      relationship,
      linked ? r.theatre_session_id : null,
      label,
      linkCheck,
    ]);
    const slot = r.session_date + "|" + r.session;
    const values = map.get(slot) ?? new Map<string, Commitment>();
    values.set(key, { label, relationship, linkCheck, key });
    map.set(slot, values);
  }
  return map;
}

export function buildReviewDays(
  rows: readonly OwnDutyRow[],
  leave: readonly MatrixLeave[],
  profile: OwnProfile,
  userId: string,
  today: string,
): DayReview[] {
  if (!isValidIsoDate(today)) throw Error("Invalid date");
  if (
    leave.some(
      (l) =>
        l.staff_id !== userId ||
        !validMatrixLeave(l) ||
        !["approved", "pending"].includes(l.status),
    )
  )
    throw Error("Invalid or unrelated leave record. Review unavailable.");
  const map = commitments(rows, userId);
  const at = (date: string, slot: Slot) =>
    [...(map.get(date + "|" + slot)?.values() ?? [])].sort((a, b) => a.key.localeCompare(b.key));
  const out: DayReview[] = [];
  for (let i = 0; i < REVIEW_DAYS; i++) {
    const date = addDaysIso(today, i),
      previous = addDaysIso(date, -1);
    const slots = Object.fromEntries(SLOTS.map((s) => [s, at(date, s)])) as DayReview["slots"];
    const concerns: Concern[] = [];
    const add = (kind: Concern["kind"], text: string, slot: Slot) => {
      if (!concerns.some((c) => c.kind === kind && c.slot === slot))
        concerns.push({ kind, text, slot });
    };
    const nightEnding = at(previous, "night").length > 0;
    const dayOfWeek = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
    const outside =
      (isValidIsoDate(profile.start_date) && date < profile.start_date) ||
      (profile.grade === "trainee" &&
        isValidIsoDate(profile.rotation_end_date) &&
        date > profile.rotation_end_date);
    for (const slot of SLOTS) {
      if (!slots[slot].length) continue;
      const a = { session_date: date, session: slot };
      const overlaps = approvedOverlapDays(a, leave);
      if (overlaps.length)
        add(
          "approved-leave",
          overlaps.some((d) => d !== date)
            ? "Approved leave overlaps this duty or the following morning."
            : "Approved leave overlaps this recorded duty.",
          slot,
        );
      if (leave.some((l) => l.status === "pending" && touchesLeave(l, a)))
        add("pending-leave", "Pending leave request overlaps this duty.", slot);
      if (profile.ltft_days_off?.includes(dayOfWeek))
        add("pattern", "Duty on a recorded LTFT day off; check the working pattern.", slot);
      if (outside) add("placement", "Duty outside recorded employment or rotation dates.", slot);
      if (slots[slot].length > 1)
        add(
          "multiple",
          "Multiple distinct duty references in this slot; check the commitments.",
          slot,
        );
      if (slots[slot].some((s) => s.linkCheck))
        add("list", "Theatre assignment has no matching linked list; verify the detail.", slot);
    }
    if (nightEnding) {
      const priorDuty = { session_date: previous, session: "night" as const };
      if (approvedOverlapDays(priorDuty, leave).includes(date))
        add("approved-leave", "Night duty continuing into approved leave this morning.", "am");
      if (leave.some((l) => l.status === "pending" && leaveHalvesOn(l, date).has("am")))
        add("pending-leave", "Night duty continuing into requested leave this morning.", "am");
      if (slots.am.length)
        add(
          "night",
          "Previous night's duty and an AM assignment are both recorded; check rest and timing.",
          "am",
        );
    }
    const halves = (status: string) =>
      [
        ...new Set(
          leave.filter((l) => l.status === status).flatMap((l) => [...leaveHalvesOn(l, date)]),
        ),
      ].sort();
    out.push({
      date,
      slots,
      concerns,
      approvedHalves: halves("approved"),
      pendingHalves: halves("pending"),
      nightEnding,
    });
  }
  return out;
}

export async function digestDays(days: readonly DayReview[], userId: string): Promise<DigestDay[]> {
  return Promise.all(
    days.map(async (d) => ({
      date: d.date,
      slots: Object.fromEntries(
        await Promise.all(
          SLOTS.map(async (slot) => {
            const records = d.slots[slot];
            if (!records.length) return [slot, null] as const;
            const input = JSON.stringify([userId, d.date, slot, records.map((r) => r.key).sort()]);
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
            return [
              slot,
              Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(""),
            ] as const;
          }),
        ),
      ) as DigestDay["slots"],
    })),
  );
}
