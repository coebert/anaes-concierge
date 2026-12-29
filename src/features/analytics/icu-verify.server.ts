import { creditedStaffIds } from "./icu-workload";
// Server-only: live comparison of intensive-care (ICU) sessions between the
// CLWRota source report and the rows the ICU audit reads from
// `rota_assignments`.
//
// The audit page counts ICU activity out of synced `rota_assignments` rows.
// This module re-fetches the CLWRota report for the same window, classifies
// each row with the same admin-configured duty-type mappings the sync uses,
// and diffs the two sets so an admin can see exactly which sessions are
// missing or extra.
//
// COMPARISON ONLY. This check never inserts, updates or deletes canonical rota
// rows: a difference is not proof that a stored duty is stale (this check reads
// a narrower view of the feed than the importer). Only the primary importer
// reconciles `rota_assignments`, under its own guards. The only writes here are
// source evidence upserts; evidence is never deleted either.
import {
  classifyDutyType,
  ensureRotaReportFields,
  explicitDateWindow,
  fetchReportRaw,
  looksLikeTutorialLabel,
  normaliseDate,
  normaliseSession,
  parsePaCredit,
  parseRows,
  pick,
  splitPersonNames,
} from "@/features/clwrota/parsing";
import { loadDutyTypeMappings } from "@/features/clwrota/parsing.server";
import {
  buildIdentityIndex,
  needsCoordinatorConfirmation,
  readRowPerson,
  resolvePerson,
  type IdentityReview,
} from "@/features/clwrota/person-identity";
import { extractAssignmentSourceDetails } from "@/features/clwrota/source-details";
import { placedOnCallDuty, resolveImportedDuty } from "@/features/clwrota/source-duty";
import { isNonWorkingRotaLabel } from "@/lib/clwrota-labels";
import { drainPages } from "@/lib/paged-fetch-core";
import { fetchAllPaged } from "@/lib/supabase-chunked";
import { ICU_DUTY_TYPES } from "./icu-workload";

export type IcuSessionKey = {
  key: string;
  staffId: string;
  staffName: string;
  session_date: string;
  session: string;
  dutyType: string;
  label: string | null;
  /** Why a stored duty the check did not find deserves care before acting. */
  note?: "added in the app" | "edited in the app" | "date not fully checked" | undefined;
};

export type IcuStaffCompareRow = {
  staffId: string;
  staffName: string;
  sourceCount: number;
  auditCount: number;
  diff: number;
};

export type IcuVerifyResult = {
  windowStart: string;
  windowEnd: string;
  sourceCount: number;
  auditCount: number;
  missingFromAudit: IcuSessionKey[];
  extraInAudit: IcuSessionKey[];
  byStaff: IcuStaffCompareRow[];
  /** Session keys differ (even when the two counts happen to be equal). */
  diverged: boolean;
  /** False when any ICU-relevant source row could not be attributed. */
  coverageVerified: boolean;
  unverified: {
    rows: number;
    dates: string[];
    reasons: Partial<Record<IdentityReview | "unreadable_date_or_session", number>>;
  };
  evidence: { attempted: number; saved: number; error: string | null };
  /** Earlier source records this check did not see. Kept, never deleted. */
  unseenTraceCount: number;
  /** Today-or-later duties held by people marked inactive or departed. */
  needsConfirmation: IcuSessionKey[];
};

// Must mirror the CLWRota sync's `dutyLabels` exactly — same fields, same
// order — so the comparison classifies every row the way the sync did. When
// the two read different fields (or the same fields in a different order),
// on-call halves show up as "extra in audit" even though CLWRota reports them.
const LABEL_GROUPS: string[][] = [
  ["slot_titles", "consultant", "surgeon", "surgical_consultant", "Consultant"],
  [
    "role.name",
    "assignment_type.name",
    "place_category.name",
    "role",
    "duty",
    "type",
    "Role",
    "Duty",
  ],
  [
    "slot_speciality",
    "service.local_name",
    "service.long_name",
    "specialty",
    "speciality",
    "service",
    "Specialty",
    "Service",
  ],
  [
    "place.name",
    "place.external_code",
    "theatre",
    "location",
    "room",
    "Theatre",
    "list",
    "Location",
  ],
  [
    "slot_notes",
    "place.name",
    "place.additional_info",
    "slot_titles",
    "notes",
    "note",
    "comment",
    "comments",
    "session.notes",
    "shift.notes",
    "assignment.notes",
    "activity",
    "activity.name",
    "description",
    "session.description",
    "shift.description",
    "role.description",
    "assignment_type.description",
    "extra_type.description",
    "details",
    "topic",
    "subject",
    "title",
  ],
];
const LABEL_KEYS = LABEL_GROUPS.map((g) => g[0]);

function normaliseName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^(dr|mr|mrs|ms|miss|prof)\.?\s+/, "")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Surname-only match against normalised profile names, used only when the
 * surname belongs to exactly one consultant/SAS doctor. */
function bySurnameUnique(norm: string, byName: Map<string, string>): string | undefined {
  const parts = norm.split(" ").filter(Boolean);
  const surname = parts[parts.length - 1];
  if (!surname) return undefined;
  const initial = parts.length > 1 ? parts[0][0] : null;
  const matches: string[] = [];
  for (const [name, id] of byName) {
    const np = name.split(" ").filter(Boolean);
    if (np[np.length - 1] !== surname) continue;
    if (initial && !(np[0] ?? "").startsWith(initial)) continue;
    matches.push(id);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export async function verifyIcuWindow(opts: {
  startIso: string;
  endIso: string;
}): Promise<IcuVerifyResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: settings, error: settingsErr } = await supabaseAdmin
    .from("clwrota_sync_state")
    .select("rota_report_url")
    .eq("id", 1)
    .maybeSingle();
  if (settingsErr) throw new Error(settingsErr.message);
  const url = settings?.rota_report_url;
  if (!url) throw new Error("No rota report URL configured.");

  const apiKey = process.env["CLWROTA_API_KEY"] ?? "";
  if (!apiKey) throw new Error("CLWROTA_API_KEY is not configured.");

  // Identity is resolved against EVERY profile (so a trainee's ID can never
  // fall through to a consultant by name); the tally is consultant / SAS only.
  type Profile = {
    id: string;
    email: string | null;
    full_name: string | null;
    clwrota_external_id: string | null;
    grade: string | null;
    training_level: string | null;
    active: boolean | null;
    left_at: string | null;
  };
  const allProfiles = await drainPages<Profile>(
    (from, to) =>
      supabaseAdmin
        .from("profiles")
        .select("id,email,full_name,clwrota_external_id,grade,training_level,active,left_at")
        .order("id", { ascending: true })
        .range(from, to),
    { label: "icu-check.profiles" },
  );
  const identity = buildIdentityIndex(allProfiles);
  const profiles = allProfiles.filter((p) => p.grade === "consultant" || p.grade === "sas");

  const byName = new Map<string, string>();
  const nameById = new Map<string, string>();
  const profById = new Map<string, Profile>();
  for (const p of profiles) {
    if (p.full_name) byName.set(normaliseName(String(p.full_name)), p.id);
    nameById.set(p.id, String(p.full_name ?? p.email ?? p.id));
    profById.set(p.id, p);
  }

  const dutyMappings = await loadDutyTypeMappings();

  const windowedUrl = explicitDateWindow(ensureRotaReportFields(url), opts.startIso, opts.endIso);
  const text = await fetchReportRaw(windowedUrl, apiKey, { extendFutureWindow: false });
  const { rows, parseError } = parseRows(text);
  // An unreadable or empty download says nothing about the rota.
  if (parseError) throw new Error(`CLWRota report could not be read: ${parseError.slice(0, 200)}`);
  if (rows.length === 0) throw new Error("CLWRota returned no rows, so nothing was compared.");

  const icuTypes = new Set<string>(ICU_DUTY_TYPES);
  const source = new Map<string, IcuSessionKey>();
  // Traceability: the CLWRota record that produced each detected ICU session.
  type Evidence = {
    staffId: string;
    session_date: string;
    session: string;
    dutyType: string;
    clwrotaExternalId: string | null;
    matchedField: string | null;
    matchedValue: string | null;
    placeName: string | null;
    slotTitles: string | null;
    roleLabel: string | null;
    personLabel: string | null;
    paCredit: number | null;
    attendees: string[];
    sourceRow: Record<string, unknown>;
  };
  const evidence = new Map<string, Evidence>();

  let unverifiedRows = 0;
  const unverifiedDates = new Set<string>();
  const reasons: IcuVerifyResult["unverified"]["reasons"] = {};
  const unverified = (reason: keyof typeof reasons, date: string | null) => {
    unverifiedRows += 1;
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    if (date) unverifiedDates.add(date);
  };
  // Could this row be intensive care for somebody, whoever they turn out to be?
  const mightBeIcu = (row: Record<string, unknown>) => {
    const labels = LABEL_GROUPS.map((keys) => pick(row, keys));
    const placed = placedOnCallDuty(extractAssignmentSourceDetails(row));
    if (placed) return icuTypes.has(placed);
    return ["consultant", "sas", "trainee"].some((grade) =>
      icuTypes.has(classifyDutyType(labels, grade, null, dutyMappings)),
    );
  };

  for (const row of rows) {
    const session_date = normaliseDate(
      pick(row, ["date", "session_date", "Date", "rota_date", "day"]) ?? null,
    );
    const session = normaliseSession(
      pick(row, [
        "session.rota_label",
        "shift.rota_label",
        "session.name",
        "shift.name",
        "session",
        "session_half",
        "half",
        "Session",
        "period",
        "shift",
        "time",
        "start_time",
      ]) ?? null,
    );
    if (session_date && (session_date < opts.startIso || session_date > opts.endIso)) continue;
    if (!session_date || !session) {
      if (mightBeIcu(row)) unverified("unreadable_date_or_session", session_date);
      continue;
    }

    const labels = LABEL_GROUPS.map((keys) => pick(row, keys));
    // Same "not working" rule the importer applies, on the same kind of fields.
    if (
      isNonWorkingRotaLabel([
        pick(row, ["slot_titles", "consultant", "Consultant"]),
        pick(row, ["role.name", "assignment_type.name", "place_category.name", "role", "duty"]),
        pick(row, ["slot_speciality", "service.local_name", "specialty", "service"]),
        pick(row, ["place.name", "theatre", "location", "room", "list"]),
        pick(row, ["slot_notes", "notes", "note", "comment"]),
      ])
    ) {
      continue;
    }

    const source_person = readRowPerson(row);
    const nameRaw = source_person.name;
    const who = resolvePerson(source_person, identity);
    if (!who.matched) {
      if (mightBeIcu(row)) unverified(who.reason, session_date);
      continue;
    }
    const staffId = who.id;
    const prof = profById.get(staffId);
    if (!prof) continue; // not consultant / SAS

    // Place-based on-call positions take priority, exactly as in the importer.
    const details = extractAssignmentSourceDetails(row);
    const dutyType = resolveImportedDuty(
      details,
      classifyDutyType(labels, prof.grade, prof.training_level, dutyMappings),
      looksLikeTutorialLabel(labels),
    );
    if (!icuTypes.has(dutyType)) continue;

    // ICU rows can name several consultants in the slot text ("Dr Hogan &
    // Dr Coe"); the audit credits each of them, so the comparison keys must
    // expand the same way. Mirror the sync's attendee extraction.
    const slotText = pick(row, ["slot_titles", "consultant", "Consultant"]);
    const attendees = new Set<string>([staffId]);
    for (const fragment of splitPersonNames(slotText)) {
      const norm = normaliseName(fragment);
      if (!norm) continue;
      const match =
        byName.get(norm) ??
        byName.get(`dr ${norm}`.replace(/\s+/g, " ").trim()) ??
        bySurnameUnique(norm, byName);
      if (match) attendees.add(match);
    }

    const pa = parsePaCredit(row);
    const baseLabel = labels.find((l) => l && l.trim() !== "") ?? null;
    const label = pa != null ? `${baseLabel ?? "ICU"} (${pa} PA)` : baseLabel;
    // Which field actually made this row read as intensive care.
    const matchedIdx = labels.findIndex(
      (l) =>
        !!l &&
        l.trim() !== "" &&
        classifyDutyType([l], prof.grade, prof.training_level, dutyMappings) === dutyType,
    );
    const attendeeIds = [...attendees];
    for (const id of attendees) {
      const key = `${id}|${session_date}|${session}`;
      if (!evidence.has(key)) {
        evidence.set(key, {
          staffId: id,
          session_date,
          session,
          dutyType,
          clwrotaExternalId: pick(row, ["id", "rota_id", "assignment_id", "external_id"]) ?? null,
          matchedField: matchedIdx >= 0 ? (LABEL_KEYS[matchedIdx] ?? null) : null,
          matchedValue: matchedIdx >= 0 ? (labels[matchedIdx] ?? null) : null,
          placeName: pick(row, ["place.name"]) ?? null,
          slotTitles: pick(row, ["slot_titles"]) ?? null,
          roleLabel: pick(row, ["role.name", "assignment_type.name"]) ?? null,
          personLabel: nameRaw ? String(nameRaw) : null,
          paCredit: pa,
          attendees: attendeeIds,
          sourceRow: row as Record<string, unknown>,
        });
      }
      if (source.has(key)) continue;
      source.set(key, {
        key,
        staffId: id,
        staffName: nameById.get(id) ?? String(nameRaw ?? id),
        session_date,
        session,
        dutyType,
        label,
      });
    }
  }

  // Audit side: what the ICU audit page counts for the same window.
  const auditRows = await fetchAllPaged<{
    id: string;
    staff_id: string;
    session_date: string;
    session: string;
    duty_type: string;
    attending_consultant_ids: string[] | null;
    source: string;
    locally_modified: boolean;
  }>(() =>
    supabaseAdmin
      .from("rota_assignments")
      .select(
        "id,staff_id,session_date,session,duty_type,attending_consultant_ids,source,locally_modified",
      )
      .gte("session_date", opts.startIso)
      .lte("session_date", opts.endIso)
      .in("duty_type", [...ICU_DUTY_TYPES])
      .order("session_date", { ascending: true })
      .order("staff_id", { ascending: true })
      .order("id", { ascending: true }),
  );

  const audit = new Map<string, IcuSessionKey>();
  const assignmentIdByKey = new Map<string, string>();
  const originByKey = new Map<string, IcuSessionKey["note"]>();
  for (const r of auditRows) {
    if (!nameById.has(r.staff_id)) continue; // non consultant/SAS — out of scope
    // Credit every attending consultant stored on the row, exactly as the
    // ICU audit tally does, so the comparison is apples-to-apples.
    const credited = creditedStaffIds(r);
    for (const id of credited) {
      if (!nameById.has(id)) continue;
      const key = `${id}|${r.session_date}|${r.session}`;
      if (audit.has(key)) continue;
      assignmentIdByKey.set(key, r.id);
      originByKey.set(
        key,
        r.source !== "clwrota"
          ? "added in the app"
          : r.locally_modified
            ? "edited in the app"
            : undefined,
      );
      audit.set(key, {
        key,
        staffId: id,
        staffName: nameById.get(id) ?? id,
        session_date: r.session_date,
        session: r.session,
        dutyType: r.duty_type,
        label: null,
      });
    }
  }

  // Persist traceability: which CLWRota record produced each ICU session.
  const nowIso = new Date().toISOString();
  const evidenceRows = [...evidence.entries()].map(([key, e]) => ({
    assignment_id: assignmentIdByKey.get(key) ?? null,
    staff_id: e.staffId,
    session_date: e.session_date,
    session: e.session as "am" | "pm" | "eve" | "night",
    duty_type: e.dutyType as never,
    clwrota_external_id: e.clwrotaExternalId,
    matched_field: e.matchedField,
    matched_value: e.matchedValue,
    place_name: e.placeName,
    slot_titles: e.slotTitles,
    role_label: e.roleLabel,
    person_label: e.personLabel,
    pa_credit: e.paCredit,
    attending_consultant_ids: e.attendees,
    source_row: e.sourceRow as never,
    detected_by: "verify",
    detected_at: nowIso,
    updated_at: nowIso,
  }));
  // Upsert only. Previously collected evidence is never deleted here: a record
  // missing from one download is not proof that the session did not happen.
  let saved = 0;
  let evidenceError: string | null = null;
  for (let i = 0; i < evidenceRows.length; i += 200) {
    const chunk = evidenceRows.slice(i, i + 200);
    const { error } = await supabaseAdmin.from("icu_detection_matches").upsert(chunk, {
      onConflict: "staff_id,session_date,session",
    });
    if (error) {
      console.error("[icu.check] evidence upsert failed", error.code ?? "unknown");
      evidenceError = "Source evidence could not be saved.";
      break;
    }
    saved += chunk.length;
  }

  const stored = await fetchAllPaged<{
    staff_id: string;
    session_date: string;
    session: string;
  }>(() =>
    supabaseAdmin
      .from("icu_detection_matches")
      .select("staff_id,session_date,session")
      .gte("session_date", opts.startIso)
      .lte("session_date", opts.endIso)
      .order("session_date", { ascending: true })
      .order("id", { ascending: true }),
  );
  const unseenTraceCount = stored.filter(
    (r) => !evidence.has(`${r.staff_id}|${r.session_date}|${r.session}`),
  ).length;

  const byDate = (a: IcuSessionKey, b: IcuSessionKey) =>
    a.session_date.localeCompare(b.session_date) || a.key.localeCompare(b.key);
  const missingFromAudit = [...source.values()].filter((s) => !audit.has(s.key)).sort(byDate);
  const extraInAudit = [...audit.values()]
    .filter((a) => !source.has(a.key))
    .map((a) => ({
      ...a,
      note:
        originByKey.get(a.key) ??
        (unverifiedDates.has(a.session_date) ? ("date not fully checked" as const) : undefined),
    }))
    .sort(byDate);

  const today = new Date().toISOString().slice(0, 10);
  const needsConfirmation = [...new Map([...audit, ...source]).values()]
    .filter((k) => {
      const p = profById.get(k.staffId);
      return !!p && k.session_date >= today && needsCoordinatorConfirmation(p, k.session_date);
    })
    .sort(byDate);

  const staffTally = new Map<string, IcuStaffCompareRow>();
  const bump = (id: string, field: "sourceCount" | "auditCount") => {
    let row = staffTally.get(id);
    if (!row) {
      row = {
        staffId: id,
        staffName: nameById.get(id) ?? id,
        sourceCount: 0,
        auditCount: 0,
        diff: 0,
      };
      staffTally.set(id, row);
    }
    row[field] += 1;
  };
  for (const s of source.values()) bump(s.staffId, "sourceCount");
  for (const a of audit.values()) bump(a.staffId, "auditCount");
  const byStaff = [...staffTally.values()]
    .map((r) => ({ ...r, diff: r.sourceCount - r.auditCount }))
    .sort(
      (a, b) =>
        Math.abs(b.diff) - Math.abs(a.diff) ||
        b.sourceCount - a.sourceCount ||
        a.staffName.localeCompare(b.staffName),
    );

  // Counts only: no names, IDs or feed text.
  console.info(
    "[icu.check]",
    JSON.stringify({
      from: opts.startIso,
      to: opts.endIso,
      rows: rows.length,
      source: source.size,
      app: audit.size,
      missing: missingFromAudit.length,
      extra: extraInAudit.length,
      unverified: unverifiedRows,
      reasons,
      evidenceSaved: saved,
      evidenceAttempted: evidenceRows.length,
      unseenTraces: unseenTraceCount,
    }),
  );

  return {
    windowStart: opts.startIso,
    windowEnd: opts.endIso,
    sourceCount: source.size,
    auditCount: audit.size,
    missingFromAudit,
    extraInAudit,
    byStaff,
    diverged: missingFromAudit.length > 0 || extraInAudit.length > 0,
    coverageVerified: unverifiedRows === 0,
    unverified: { rows: unverifiedRows, dates: [...unverifiedDates].sort(), reasons },
    evidence: { attempted: evidenceRows.length, saved, error: evidenceError },
    unseenTraceCount,
    needsConfirmation,
  };
}
