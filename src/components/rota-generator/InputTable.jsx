import { useState, useSyncExternalStore } from "react";
import { TABLES, blankRow } from "@/features/rota-generator/config";
const smallScreen = "(max-width: 1023px)";
const isNarrow = () => window.matchMedia(smallScreen).matches;
function onResize(notify) {
  const media = window.matchMedia(smallScreen);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
const choices = {
  cohort: ["", "sho", "registrar"],
  type: ["annual_leave", "study_leave", "not_on_call", "unavailable"],
  status: ["approved", "pending", "rejected", "cancelled"],
  onCall: ["no", "yes"],
  covers: ["no", "yes"],
};
export default function InputTable({ table, rows, staff = [], linked, onRename, onChange }) {
  // Store a row index so that rotating a phone keeps that row visible.
  const narrow = useSyncExternalStore(onResize, isNarrow, () => false);
  const size = narrow ? 1 : 10;
  const [anchor, setAnchor] = useState(0),
    setPage = (n) => setAnchor(n * size),
    [idError, setIdError] = useState(""),
    current = Math.floor(Math.max(0, Math.min(anchor, rows.length - 1)) / size),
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
    setAnchor(rows.length);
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
      {narrow && rows.length > 1 && rows.length <= 200 && (
        <label className="block text-sm font-medium">
          Go to {table === "staff" ? "doctor" : "row"}
          <select
            className="mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-md border bg-background px-2 text-base"
            value={current}
            onChange={(e) => setAnchor(Number(e.target.value))}
          >
            {rows.map((r, i) => (
              <option key={i} value={i}>
                {i + 1} of {rows.length} ·{" "}
                {r.name ||
                  staff.find((s) => s.id === r.personId)?.name ||
                  r.date ||
                  r.id ||
                  "Entry"}
              </option>
            ))}
          </select>
        </label>
      )}
      {narrow && rows.length > 200 && (
        <label className="block text-sm">
          Go to row (1–{rows.length})
          <input
            type="number"
            min={1}
            max={rows.length}
            className="ml-2 min-h-11 w-24 rounded border bg-background px-2 text-base"
            key={current}
            defaultValue={current + 1}
            onBlur={(e) => {
              const n = e.currentTarget.valueAsNumber;
              if (Number.isInteger(n) && n > 0 && n <= rows.length) setAnchor(n - 1);
              else e.currentTarget.value = String(current + 1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        </label>
      )}
      <div
        tabIndex={0}
        role="region"
        aria-label={table + " entries"}
        className="max-w-full overflow-x-auto rounded-lg border"
      >
        <table className="w-full text-left text-xs lg:min-w-[750px] max-lg:block max-lg:[&_tbody]:block max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:w-full max-lg:[&_select]:w-full max-lg:[&_input]:min-w-0 max-lg:[&_select]:min-w-0 max-lg:[&_input]:text-base max-lg:[&_select]:text-base">
          <thead className="bg-muted max-lg:sr-only">
            <tr>
              {columns.map(([key, label]) => (
                <th
                  key={key}
                  scope="col"
                  className={
                    key === "name" || key === "personId" ? "sticky left-0 z-10 bg-muted p-2" : "p-2"
                  }
                >
                  {label}
                </th>
              ))}
              <th className="p-2">Remove</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * size, current * size + size).map((row, i) => {
              const index = current * size + i;
              return (
                <tr
                  key={index}
                  className="border-t max-lg:grid max-lg:grid-cols-1 max-lg:gap-y-1 max-lg:py-2 max-lg:even:bg-muted/30 sm:max-lg:grid-cols-2"
                >
                  {columns.map(([key, label]) => (
                    <td
                      key={key}
                      className={
                        key === "name" || key === "personId"
                          ? "min-w-0 p-2 lg:sticky lg:left-0 lg:z-10 lg:border-r lg:bg-card"
                          : "min-w-0 p-2"
                      }
                    >
                      <span aria-hidden="true" className="mb-1 block text-sm font-medium lg:hidden">
                        {label} · {index + 1}
                      </span>
                      {key === "id" ? (
                        <input
                          key={String(row.id)}
                          aria-label={
                            label +
                            " row " +
                            (index + 1) +
                            (row.name && key !== "name" ? " · " + row.name : "")
                          }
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
                          aria-label={
                            label +
                            " row " +
                            (index + 1) +
                            (row.name && key !== "name" ? " · " + row.name : "")
                          }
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
                          aria-label={
                            label +
                            " row " +
                            (index + 1) +
                            (row.name && key !== "name" ? " · " + row.name : "")
                          }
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
                          aria-label={
                            label +
                            " row " +
                            (index + 1) +
                            (row.name && key !== "name" ? " · " + row.name : "")
                          }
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
                      className="min-h-11 px-2 underline disabled:opacity-50"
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
        <button type="button" className="min-h-11 rounded-lg border px-3 py-2" onClick={add}>
          Add row
        </button>
        <span>
          {rows.length === 0
            ? "0 rows"
            : narrow
              ? `Row ${current + 1} of ${rows.length}`
              : `${rows.length} rows · Page ${current + 1} of ${Math.ceil(rows.length / size)}`}
        </span>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={!current}
            className="min-h-11 px-2 underline disabled:opacity-40"
            onClick={() => setPage(current - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={(current + 1) * size >= rows.length}
            className="min-h-11 px-2 underline disabled:opacity-40"
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
