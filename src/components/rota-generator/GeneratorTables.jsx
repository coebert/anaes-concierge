<<<<<<< HEAD
import { requestSummary } from "@/features/rota-generator/period";
=======
import { editDoctorId } from "@/features/rota-generator/planning-period";
>>>>>>> origin/main
import InputTable from "./InputTable";
const details = {
  staff: [
    "Junior doctors",
    "Give each doctor an explicit SHO or registrar group. FTE is a fraction, e.g. 0.6. Actual hours/week is the agreed personal average; blank uses full-time rota hours × FTE. Enter annual leave credit hours or an adjusted period work-hour budget when annual leave is present. Prospective leave adjustment days is a separate input for confirmed generic-reference averaging; it is not inferred from actual booked leave. Fixed days off use Mon=1 to Sun=7 and block the whole calendar day, including overnight overlap. Eligibility codes restrict allocations to D, LD or N.",
  ],
  absences: [
    "Future leave and not-on-call requests",
    "Types: annual_leave, study_leave, not_on_call and unavailable. Approved and pending rows are protected. Annual/study/unavailable requests block clinical duties touching any of those dates; not-on-call requests block on-call duties, including nights crossing the date. Study times are required and count as working time. Enter separate rows for different study-day timings.",
  ],
  fixed: [
    "Fixed duties and boundary context",
    "Record locked duties, other-employer work and teaching, including the preceding 14 and following 3 days. Enter paid break minutes. Mark Counts towards cover only for an eligible service-cover duty. Fixed duties are preserved; conflicting fixed data is reported for correction.",
  ],
  holidays: [
    "England/Wales bank holidays",
    "Bank holidays need continuous day and night cover. Load the official list or enter all applicable dates, then confirm it for this period.",
  ],
};
export default function GeneratorTables({ input, onChange }) {
<<<<<<< HEAD
  const summary = requestSummary(input.absences, input.startDate, input.endDate);
=======
  const linked = new Set(
    [...input.absences, ...input.fixed].map((row) => row.personId).filter(Boolean),
  );
>>>>>>> origin/main
  return (
    <div className="space-y-5">
      {Object.entries(details).map(([table, [title, description]]) => (
        <details key={table} open={table === "staff"} className="rounded-xl border bg-card p-5">
          <summary className="cursor-pointer text-lg font-semibold">
            {title} · {input[table].length}
            {table === "absences" && summary && (
              <span className="mt-1 block text-sm font-normal text-muted-foreground">
                {summary}
              </span>
            )}
          </summary>
          <p className="my-4 text-sm text-muted-foreground">{description}</p>
          <InputTable
            table={table}
            rows={input[table]}
            staff={input.staff}
            linked={linked}
            onRename={(index, value) => onChange(editDoctorId(input, index, value))}
            onChange={(rows) =>
              onChange({
                ...input,
                [table]: rows,
                availabilityConfirmed: false,
                boundaryConfirmed: false,
                budgetsConfirmed: false,
                referenceConfirmed: false,
                ...(table === "holidays" ? { holidaysConfirmed: false } : {}),
              })
            }
          />
        </details>
      ))}
    </div>
  );
}
