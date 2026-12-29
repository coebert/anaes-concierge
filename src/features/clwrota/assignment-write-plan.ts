import { assignmentNaturalKey } from "./assignment-dedupe";

type Slot = {
  staff_id: string;
  session_date: string;
  session: string;
};

export type StoredAssignment = Slot & {
  id: string;
  source: string | null;
  locally_modified: boolean | null;
  clwrota_external_id: string | null;
};

type Incoming = Slot & { clwrota_external_id: string };

// An upsert matches by external ID across the entire table, not just the
// import window. Resolve both unique keys before deleting any conflicting
// rows. A blocked move must also protect its old slot against replacements.
export function planAssignmentWrites(
  incoming: Incoming[],
  stored: StoredAssignment[],
  window: { from: string; to: string },
  observed: ReadonlySet<string>,
  /** Source keys whose owner is unverified this run: their rows stay put. */
  unverifiedKeys: ReadonlySet<string> = new Set(),
) {
  const byExternalId = new Map<string, StoredAssignment>();
  const bySlot = new Map<string, StoredAssignment>();
  const target = new Map(incoming.map((row) => [assignmentNaturalKey(row), row]));
  const blocked = new Set<string>();
  const outside = new Set<string>();
  const protectedSlots = new Set<string>();
  const reviewSlots = new Set<string>();
  const inScope = (date: string) => date >= window.from && date <= window.to && observed.has(date);
  for (const row of stored) {
    const slot = assignmentNaturalKey(row);
    bySlot.set(slot, row);
    if (row.clwrota_external_id) byExternalId.set(row.clwrota_external_id, row);
    if (row.locally_modified !== false || row.source !== "clwrota" || !row.clwrota_external_id) {
      protectedSlots.add(slot);
    }
    if (row.clwrota_external_id && unverifiedKeys.has(row.clwrota_external_id)) {
      protectedSlots.add(slot);
      reviewSlots.add(slot);
    }
  }
  for (const next of incoming) {
    const id = next.clwrota_external_id;
    const prior = byExternalId.get(id);
    if (prior && protectedSlots.has(assignmentNaturalKey(prior))) blocked.add(id);
    if (!inScope(next.session_date) || (prior && !inScope(prior.session_date))) {
      outside.add(id);
      blocked.add(id);
      if (prior) protectedSlots.add(assignmentNaturalKey(prior));
    }
  }
  // Also protect chains of moves into slots whose occupant cannot move.
  // Set iteration visits newly added keys and terminates even for cycles.
  for (const key of protectedSlots) {
    const next = target.get(key);
    if (!next) continue;
    blocked.add(next.clwrota_external_id);
    const prior = byExternalId.get(next.clwrota_external_id);
    if (prior) protectedSlots.add(assignmentNaturalKey(prior));
  }
  const heldForReview = new Set<string>();
  for (const next of incoming) {
    const id = next.clwrota_external_id;
    if (blocked.has(id) && !outside.has(id) && reviewSlots.has(assignmentNaturalKey(next))) {
      heldForReview.add(id);
    }
  }
  const staleIds = new Set<string>();
  const preExisting = new Set<string>();
  for (const next of incoming) {
    const id = next.clwrota_external_id;
    if (blocked.has(id)) continue;
    const occupied = bySlot.get(assignmentNaturalKey(next));
    if (occupied && occupied.clwrota_external_id !== id) staleIds.add(occupied.id);
  }
  for (const [id, row] of byExternalId) if (!staleIds.has(row.id)) preExisting.add(id);
  return { blocked, outside, staleIds, preExisting, protectedSlots, heldForReview };
}
