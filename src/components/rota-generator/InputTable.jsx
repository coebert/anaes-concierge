import { useState } from "react";
import { TABLES, blankRow } from "@/features/rota-generator/config";
const choices = {
  cohort: ["", "sho", "registrar"],
  type: ["annual_leave", "study_leave", "not_on_call", "unavailable"],
  status: ["approved", "pending", "rejected", "cancelled"],
  onCall: ["no", "yes"],
  covers: ["no", "yes"],
};
export default function InputTable({ table, rows, staff = [], linked, onRename, onChange }) {
  const [page, setPage] = useState(0),
    [idError, setIdError] = useState(""),
    current = Math.min(page, Math.max(0, Math.ceil(rows.length / 10) - 1)),
    columns = TABLES[table],
    set = (index, key, value) =>
      onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const add = () => {
    onChange([
      ...rows,
      {
        ...blankRow(table),
        ...(table === "staff"
          ? { id: "doctor-" + crypto.randomUUID().slice(0, 8), fte: 1, leaveCredit: 0 }
          : table === "absences"
            ? { type: "not_on_call", status: "pending" }
            : table === "fixed"
              ? { onCall: "no", covers: "no" }
              : {}),
      },
    ]);
    setPage(Math.floor(rows.length / 10));
  };
  return (
    <div className="space-y-3">
      {table === "staff" && (
        <p className="text-xs text-muted-foreground">
          Editing an ID updates its requests and fixed duties. Remove or reassign those rows before
          removing a linked doctor.
        </p>
      )}
      {idError && (
        <p role="alert" className="text-sm text-destructive">
          {idError}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[750px] text-left text-xs">
          <thead className="bg-muted">
            <tr>
              {columns.map(([key, label]) => (
                <th key={key} className="p-2">
                  {label}
                </th>
              ))}
              <th className="p-2">Remove</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * 10, current * 10 + 10).map((row, i) => {
              const index = current * 10 + i;
              return (
                <tr key={index} className="border-t">
                  {columns.map(([key, label]) => (
                    <td key={key} className="p-2">
                      {key === "id" ? (
                        <input
                          key={String(row.id)}
                          aria-label={label + " row " + (index + 1)}
                          className="w-32 rounded border bg-background p-2"
                          defaultValue={row.id}
                          maxLength={100}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") event.currentTarget.blur();
                            if (event.key === "Escape") {
                              event.currentTarget.value = row.id;
                              event.currentTarget.blur();
                            }
                          }}
                          onBlur={(event) => {
                            const field = event.currentTarget;
                            try {
                              if (field.value !== String(row.id)) onRename(index, field.value);
                              field.value = field.value.trim();
                              setIdError("");
                            } catch (error) {
                              field.value = row.id;
                              setIdError(
                                "Row " + (index + 1) + " kept its previous ID. " + error.message,
                              );
                            }
                          }}
                        />
                      ) : key === "personId" ? (
                        <select
                          aria-label={label + " row " + (index + 1)}
                          className="w-36 rounded border bg-background p-2"
                          value={row[key] ?? ""}
                          onChange={(e) => set(index, key, e.target.value)}
                        >
                          <option value="">Choose doctor</option>
                          {staff.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name || p.id}
                            </option>
                          ))}
                        </select>
                      ) : choices[key] ? (
                        <select
                          aria-label={label + " row " + (index + 1)}
                          className="w-32 rounded border bg-background p-2"
                          value={row[key] ?? ""}
                          onChange={(e) => set(index, key, e.target.value)}
                        >
                          {!choices[key].includes(row[key] ?? "") && (
                            <option value={row[key] ?? ""}>{row[key] || "Choose"}</option>
                          )}
                          {choices[key].map((v) => (
                            <option key={v} value={v}>
                              {v || "Unassigned"}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          aria-label={label + " row " + (index + 1)}
                          className="w-32 rounded border bg-background p-2"
                          type={
                            ["date", "from", "to"].includes(key)
                              ? "date"
                              : ["start", "end"].includes(key)
                                ? "time"
                                : "text"
                          }
                          value={row[key] ?? ""}
                          maxLength={150}
                          onChange={(e) => set(index, key, e.target.value)}
                        />
                      )}
                    </td>
                  ))}
                  <td className="p-2">
                    <button
                      type="button"
                      className="underline disabled:opacity-50"
                      aria-label={"Remove " + table + " row " + (index + 1)}
                      disabled={table === "staff" && linked.has(row.id)}
                      onClick={() => onChange(rows.filter((_, n) => n !== index))}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="p-4 text-sm text-muted-foreground">No rows added.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <button type="button" className="rounded-lg border px-3 py-2" onClick={add}>
          Add row
        </button>
        <span>
          {rows.length} rows · Page {current + 1}
        </span>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={!current}
            className="underline disabled:opacity-40"
            onClick={() => setPage(current - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={(current + 1) * 10 >= rows.length}
            className="underline disabled:opacity-40"
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
