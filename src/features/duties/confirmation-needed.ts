// Today-and-later duties held by people marked inactive or departed. They stay
// assigned exactly as the source had them; active-only name lookups would
// otherwise hide them. Read-only, shown to coordinators and admins.
import { queryOptions } from "@tanstack/react-query";
import { needsCoordinatorConfirmation } from "@/features/clwrota/person-identity";
import { pagedSelect } from "@/lib/paged-select";
import { chunkIds } from "@/lib/supabase-chunked";

export type ConfirmationPerson = {
  id: string;
  full_name: string | null;
  active: boolean | null;
  left_at: string | null;
};
export type ConfirmationRow = {
  id: string;
  staff_id: string;
  session_date: string;
  session: string;
  duty_type: string;
};
export type DutyToConfirm = ConfirmationRow & { name: string };

export function dutiesToConfirm(
  people: readonly ConfirmationPerson[],
  rows: readonly ConfirmationRow[],
  today: string,
): DutyToConfirm[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  return rows
    .flatMap((row) => {
      const person = byId.get(row.staff_id);
      if (!person || row.session_date < today) return [];
      if (!needsCoordinatorConfirmation(person, row.session_date)) return [];
      return [{ ...row, name: person.full_name?.trim() || "Name unavailable" }];
    })
    .sort((a, b) => a.session_date.localeCompare(b.session_date) || a.id.localeCompare(b.id));
}

export const confirmationNeeded = (today: string) =>
  queryOptions({
    queryKey: ["assignments", "needs-confirmation", today],
    retry: false,
    refetchInterval: 300000,
    queryFn: async () => {
      const people = await pagedSelect<ConfirmationPerson>(
        "profiles",
        "id,full_name,active,left_at",
        { filter: (q) => q.or("active.eq.false,left_at.not.is.null"), order: ["id"] },
      );
      const rows: ConfirmationRow[] = [];
      for (const ids of chunkIds(people.map((p) => p.id))) {
        rows.push(
          ...(await pagedSelect<ConfirmationRow>(
            "rota_assignments",
            "id,staff_id,session_date,session,duty_type",
            {
              filter: (q) => q.in("staff_id", ids).gte("session_date", today),
              order: ["session_date", "id"],
            },
          )),
        );
      }
      return dutiesToConfirm(people, rows, today);
    },
  });
