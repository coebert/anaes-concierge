import { useEffect, useMemo, useState, useRef } from "react";
import { cellAddress, columnLabel } from "@/features/rota-checker/import-model";
const display = (value) =>
  value instanceof Date ? value.toISOString().replace("T", " ").slice(0, 16) : String(value ?? "");
export default function SpreadsheetPreview({ grid, issues = [], unknown = [], focus }) {
  const target = useRef(null);
  const [page, setPage] = useState(0),
    [column, setColumn] = useState(0),
    rowsPerPage = 12,
    columnsPerPage = 10,
    maxColumns = Math.max(0, ...grid.map((r) => r.length));
  useEffect(() => {
    setPage(focus ? Math.floor(focus.row / rowsPerPage) : 0);
    setColumn(focus ? Math.floor(focus.column / columnsPerPage) * columnsPerPage : 0);
  }, [grid, focus]);
  useEffect(() => {
    if (focus && target.current)
      target.current.scrollIntoView({ block: "center", inline: "center" });
  }, [focus, page, column]);
  const marks = useMemo(() => {
    const map = new Map();
    for (const p of issues)
      for (const r of p.refs ?? []) {
        const before = map.get(r.address);
        if (!before || p.severity === "error") map.set(r.address, p.severity);
      }
    for (const r of unknown) if (!map.has(r.address)) map.set(r.address, "unknown");
    return map;
  }, [issues, unknown]);
  const start = page * rowsPerPage,
    visible = grid.slice(start, start + rowsPerPage),
    width = Math.min(columnsPerPage, maxColumns - column);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p>
          Worksheet rows {start + 1}–{Math.min(start + rowsPerPage, grid.length)} of {grid.length};
          columns {columnLabel(column)}–{columnLabel(Math.max(column, column + width - 1))}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded border px-3 py-1 disabled:opacity-40"
            disabled={column === 0}
            onClick={() => setColumn((p) => Math.max(0, p - columnsPerPage))}
          >
            Earlier columns
          </button>
          <button
            type="button"
            className="rounded border px-3 py-1 disabled:opacity-40"
            disabled={column + columnsPerPage >= maxColumns}
            onClick={() => setColumn((p) => p + columnsPerPage)}
          >
            Later columns
          </button>
        </div>
      </div>
      <div className="max-h-[28rem] overflow-auto rounded-lg border">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th className="border-b p-2">Row</th>
              {Array.from({ length: width }, (_, i) => (
                <th key={i} className="min-w-28 border-b p-2">
                  {columnLabel(column + i)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, i) => (
              <tr key={start + i}>
                <th className="border-b bg-muted/40 p-2">{start + i + 1}</th>
                {Array.from({ length: width }, (_, j) => {
                  const c = column + j,
                    address = cellAddress(start + i, c),
                    mark = marks.get(address),
                    selected = focus?.address === address;
                  return (
                    <td
                      key={c}
                      title={address}
                      ref={selected ? target : null}
                      aria-current={selected ? "true" : undefined}
                      className={
                        "max-w-64 break-words border-b border-l p-2 " +
                        (mark === "error"
                          ? "bg-red-100 text-red-950"
                          : mark === "warning"
                            ? "bg-amber-100 text-amber-950"
                            : mark === "unknown"
                              ? "bg-blue-100 text-blue-950"
                              : "") +
                        (selected ? " ring-2 ring-inset ring-primary" : "")
                      }
                    >
                      {display(row[c])}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          className="rounded border px-3 py-1 disabled:opacity-40"
          disabled={page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous rows
        </button>
        <span>Red: error · Amber: review · Blue: unresolved</span>
        <button
          type="button"
          className="rounded border px-3 py-1 disabled:opacity-40"
          disabled={start + rowsPerPage >= grid.length}
          onClick={() => setPage((p) => p + 1)}
        >
          Next rows
        </button>
      </div>
    </section>
  );
}
