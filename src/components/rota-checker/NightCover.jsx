import React, { useState, useMemo, useRef } from "react";
import { displayDate } from "@/features/rota-checker/findings";
import { ChevronLeft, ChevronRight, Search, ArrowUpRight } from "lucide-react";

const pageSize = 14;
const filters = [
  ["gaps", "Needs review", (r) => r.missing.length > 0],
  ["sho", "SHO gaps", (r) => r.missing.includes("SHO")],
  ["spr", "SpR gaps", (r) => r.missing.includes("SpR")],
  ["cross", "Red SHO duties", (r) => r.cross],
  ["all", "All nights", () => true],
];

function nameKey(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function roleText(row, role) {
  const gap = row.missing.includes(role);
  const value = role === "SHO" ? row.sho : row.registrar;
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <span className={gap ? "font-semibold text-destructive" : "font-semibold"}>
        {role}
        {gap ? " · check cover" : ""}
      </span>
      <div>{value}</div>
    </div>
  );
}

export default function NightCover({ cover, jump, findings }) {
  const [mode, select] = useState(cover.missing ? "gaps" : "all");
  const [night, pick] = useState("");
  const [name, search] = useState("");
  const [page, go] = useState(0);
  const [opened, setOpened] = useState(!!cover.missing);
  const list = useRef(null);
  const issues = useMemo(
    () => new Map(findings.filter((f) => f.rule === "night_cover").map((f) => [f.date, f])),
    [findings],
  );
  const all = cover.rows;
  const groups = useMemo(
    () => filters.map(([key, label, predicate]) => ({ key, label, items: all.filter(predicate) })),
    [all],
  );
  const terms = nameKey(name).split(" ").filter(Boolean);
  const rows = groups
    .find((g) => g.key === mode)
    .items.filter(
      (r) =>
        (!night || night === r.date) &&
        (!terms.length || terms.every((t) => nameKey(r.sho + " " + r.registrar).includes(t))),
    );
  const start = page * pageSize;
  const review = cover.missing || !all.length;
  const reset = () => {
    select("all");
    pick("");
    search("");
    go(0);
  };
  function changePage(to) {
    go(to);
    if (list.current) {
      list.current.scrollTop = 0;
      list.current.focus({ preventScroll: true });
    }
  }
  return (
    <section
      aria-label="Night staffing"
      className={
        "min-w-0 rounded-lg border p-3 text-sm " +
        (review ? "border-destructive bg-destructive-muted" : "border-success/40 bg-success-muted")
      }
    >
      <h3 className="font-semibold">Night cover · one SHO and one separate SpR</h3>
      <p role={review ? "alert" : "status"} className="mt-1 font-medium">
        {cover.detail}
      </p>
      {!!all.length && (
        <>
          <button
            type="button"
            aria-expanded={opened}
            onClick={() => setOpened(!opened)}
            className="min-h-10 text-left font-semibold text-primary underline underline-offset-4"
          >
            {opened ? "Hide night-by-night staffing" : "View night-by-night staffing"}
          </button>
          {opened && (
            <div className="min-w-0 space-y-3">
              <p className="text-xs text-muted-foreground">
                {displayDate(all[0].date)} to {displayDate(all.at(-1).date)} by night start. Each
                night runs from 20:00 to 08:30 the next morning. Red senior duties appear in the SHO
                slot only. A matching note adds no second doctor. Check identities and eligibility
                locally.
              </p>
              <div
                role="group"
                aria-label="Night staffing filters"
                className="flex flex-wrap gap-1.5"
              >
                {groups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    aria-pressed={mode === g.key}
                    onClick={() => {
                      select(g.key);
                      go(0);
                      pick("");
                      search("");
                    }}
                    className={
                      "min-h-10 rounded-md border px-2 py-1.5 text-xs font-medium sm:text-sm " +
                      (mode === g.key
                        ? "bg-primary text-primary-foreground"
                        : "bg-background hover:bg-muted")
                    }
                  >
                    {g.label} ({g.items.length})
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Counts cover the full rota. A date can appear in both gap lists and counts once
                under Needs review.
              </p>
              <div className="flex min-w-0 flex-wrap items-end gap-2">
                <label className="min-w-0 text-xs font-medium">
                  Find a night
                  <input
                    aria-label="Find a night"
                    className="mt-1 block h-11 max-w-full rounded-md border bg-background px-2 text-sm"
                    type="date"
                    value={night}
                    min={all[0].date}
                    max={all.at(-1).date}
                    onChange={(e) => {
                      pick(e.target.value);
                      select("all");
                      search("");
                      go(0);
                    }}
                  />
                </label>
                <label className="min-w-0 flex-1 basis-44 text-xs font-medium">
                  Doctor shown on duty
                  <span className="relative mt-1 block">
                    <Search
                      aria-hidden
                      className="absolute left-2.5 top-3.5 size-4 text-muted-foreground"
                    />
                    <input
                      className="block h-11 w-full rounded-md border bg-background pl-8 pr-2 text-base"
                      type="search"
                      aria-label="Doctor shown on duty"
                      placeholder="Search names"
                      value={name}
                      onChange={(e) => {
                        search(e.target.value);
                        go(0);
                      }}
                    />
                  </span>
                </label>
                {(night || name || mode !== "all") && (
                  <button
                    type="button"
                    className="min-h-11 px-2 font-medium text-primary underline"
                    onClick={reset}
                  >
                    Show all
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p role="status" className="text-xs font-medium">
                  {rows.length
                    ? start +
                      1 +
                      "–" +
                      Math.min(start + pageSize, rows.length) +
                      " of " +
                      rows.length +
                      (rows.length === 1 ? " night" : " nights")
                    : night && (night < all[0].date || night > all.at(-1).date)
                      ? "This date is outside the rota."
                      : "No nights match these filters."}
                </p>
                {rows.length > pageSize && (
                  <div className="flex gap-1">
                    {[-1, 1].map((i) => (
                      <button
                        key={i}
                        type="button"
                        aria-label={i < 0 ? "Previous nights" : "Next nights"}
                        disabled={i < 0 ? page === 0 : start + pageSize >= rows.length}
                        onClick={() => changePage(page + i)}
                        className="grid size-10 place-items-center rounded-md border bg-background disabled:opacity-40"
                      >
                        {i < 0 ? (
                          <ChevronLeft className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {!!rows.length && (
                <ul
                  ref={list}
                  aria-label="Nights in this view"
                  tabIndex={0}
                  className="max-h-[26rem] min-w-0 divide-y overflow-auto rounded-md border bg-card px-3"
                >
                  {rows.slice(start, start + pageSize).map((r) => {
                    const issue = issues.get(r.date);
                    const primary = issue?.highlightRefs?.[0] ?? r.refs[0];
                    return (
                      <li
                        key={r.date}
                        className="grid min-w-0 gap-2 py-3 md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]"
                      >
                        <div>
                          <time className="block font-semibold" dateTime={r.date}>
                            {displayDate(r.date)}
                          </time>
                          <div
                            className={
                              r.missing.length
                                ? "text-xs font-semibold text-destructive"
                                : "text-xs text-muted-foreground"
                            }
                          >
                            {r.missing.length
                              ? "Check " + r.missing.join(" and ")
                              : "Both roles shown"}
                          </div>
                          {r.cross && <div className="mt-1 text-xs font-medium">Red SHO duty</div>}
                        </div>
                        {roleText(r, "SHO")}
                        {roleText(r, "SpR")}
                        {!!r.missing.length && (
                          <p className="font-medium text-destructive md:col-span-3">{r.detail}</p>
                        )}
                        {primary && (
                          <div className="flex min-w-0 flex-wrap items-center gap-2 md:col-span-3">
                            <button
                              type="button"
                              aria-label={"View night of " + displayDate(r.date) + " in rota"}
                              onClick={() => jump(primary, issue)}
                              className="inline-flex min-h-10 items-center gap-1 rounded border bg-background px-2 font-medium text-primary"
                            >
                              View in rota
                              <ArrowUpRight aria-hidden className="size-4" />
                            </button>
                            {r.refs.map((ref) => (
                              <button
                                type="button"
                                key={ref.sheet + ":" + ref.address}
                                className="min-h-10 min-w-0 px-1 text-xs text-primary underline [overflow-wrap:anywhere]"
                                onClick={() => jump(ref, issue)}
                              >
                                {ref.sheet}!{ref.address}
                              </button>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
