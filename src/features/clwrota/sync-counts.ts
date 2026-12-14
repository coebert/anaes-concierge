// Only confirmed saves can fill a rota gap. A missing preflight is not
// evidence that all assignments were newly inserted.
export function successfulAssignmentCounts(
  saved: ReadonlySet<string>,
  existing: ReadonlySet<string> | null,
) {
  let assignmentsInserted = 0,
    assignmentsUpdated = 0;
  if (existing)
    for (const id of saved) {
      if (existing.has(id)) assignmentsUpdated++;
      else assignmentsInserted++;
    }
  return { assignmentsInserted, assignmentsUpdated };
}
