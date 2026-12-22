import { useState } from "react";
import { targets } from "@/features/rota-checker/worksheet";

function References({ refs, jump }) {
  const [count, more] = useState(12);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {refs.slice(0, count).map((ref) => (
        <button
          type="button"
          key={ref.sheet + "!" + ref.address}
          className="rounded-md border border-current/25 px-2.5 py-1.5 font-mono text-xs underline underline-offset-2"
          onClick={() => jump(ref)}
        >
          {ref.sheet}!{ref.address}
        </button>
      ))}
      {refs.length > count && (
        <button type="button" className="p-1 text-sm underline" onClick={() => more(count + 36)}>
          Show more ({refs.length - count} left)
        </button>
      )}
    </div>
  );
}

export default function FindingList({ items, groups, review, jump, onReview, sources }) {
  const [rule, setRule] = useState("all"),
    [sheet, setSheet] = useState("all"),
    [count, setCount] = useState(15);
  const rules = new Map(items.map((p) => [p.rule, p.title]));
  const filtered = items.filter(
    (p) =>
      (rule === "all" || rule === p.rule) &&
      (sheet === "all" || p.refs.some((r) => r.sheet === sheet)),
  );
  const select = "block mt-1 max-w-full w-full rounded-md border bg-background p-2 text-sm";
  if (review)
    return (
      <div className="space-y-3">
        {onReview && (
          <button
            type="button"
            className="rounded-lg border bg-accent px-3 py-2 text-sm font-medium"
            onClick={onReview}
          >
            Review shift times and import choices
          </button>
        )}
        {!groups.length && (
          <p className="text-sm">No outstanding workbook questions for this selection.</p>
        )}
        {groups.slice(0, count).map((g) => (
          <details key={g.key} className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer">
              <strong>
                {g.sheet} · {g.type}
                {g.refs.length
                  ? " · " + g.refs.length + " cell" + (g.refs.length === 1 ? "" : "s")
                  : ""}
              </strong>
              <span className="mt-1 block">{g.message}</span>
            </summary>
            <div className="pt-3">
              <References refs={g.refs} jump={jump} />
            </div>
          </details>
        ))}
        {groups.length > count && (
          <button
            type="button"
            className="rounded border p-2 text-sm"
            onClick={() => setCount(count + 15)}
          >
            Show more questions
          </button>
        )}
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 text-sm">
        {sources.length > 1 && (
          <label>
            Worksheet
            <select
              className={select}
              value={sheet}
              onChange={(e) => {
                setSheet(e.target.value);
                setCount(15);
              }}
            >
              <option value="all">All worksheets</option>
              {sources.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className="min-w-0 max-w-full">
          Check
          <select
            className={select}
            value={rule}
            onChange={(e) => {
              setRule(e.target.value);
              setCount(15);
            }}
          >
            <option value="all">All checks</option>
            {[...rules].map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <p role="status" className="py-2 text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? "finding" : "findings"}
        </p>
      </div>
      {!filtered.length && (
        <p className="rounded-lg bg-muted/50 p-4 text-sm">
          {rule !== "all" || sheet !== "all"
            ? "No findings match these filters."
            : "No rota issues were identified in the assessed duties for this selection. Review workbook questions and unassessed checks before drawing conclusions."}
        </p>
      )}
      {filtered.slice(0, count).map((p) => (
        <article
          key={p.id}
          className={
            "space-y-3 rounded-lg border border-l-4 p-4 text-sm " +
            (p.severity === "error" ? "border-l-red-600" : "border-l-amber-500")
          }
        >
          <header className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1 break-words">
              <p className="font-medium">
                {p.personName}
                {p.when && " · " + p.when}
              </p>
              <h3 className="text-base font-semibold">{p.title}</h3>
            </div>
            <span
              className={
                "rounded px-2 py-1 text-xs font-semibold " +
                (p.severity === "error" ? "bg-red-100 text-red-950" : "bg-amber-100 text-amber-950")
              }
            >
              {p.rule === "night_cover"
                ? "Check night cover"
                : p.severity === "error"
                  ? "Potential breach"
                  : "Warning"}
            </span>
          </header>
          <p>{p.explanation}</p>
          {p.dutyLabels.length > 0 &&
            (p.dutyLabels.length <= 2 ? (
              <div className="space-y-1 text-muted-foreground">
                {p.dutyLabels.map((label, i) => (
                  <p key={i}>{label}</p>
                ))}
              </div>
            ) : (
              <details>
                <summary className="cursor-pointer font-medium">
                  View {p.dutyLabels.length} duties
                </summary>
                <ul className="mt-1 space-y-1">
                  {p.dutyLabels.map((label, i) => (
                    <li key={i}>{label}</li>
                  ))}
                </ul>
              </details>
            ))}
          <p className="rounded-md bg-muted/50 px-3 py-2">
            <strong className="block mb-1">Next step</strong> {p.action}
          </p>
          {targets(p).length > 0 && (
            <button
              type="button"
              onClick={() => jump(targets(p)[0], p)}
              className="rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground"
            >
              Show on rota
            </button>
          )}
          <References refs={p.refs} jump={(ref) => jump(ref, p)} />
          {p.source && <p className="text-xs text-muted-foreground">{p.source}</p>}
        </article>
      ))}
      {filtered.length > count && (
        <button
          type="button"
          className="rounded border p-2 text-sm"
          onClick={() => setCount(count + 15)}
        >
          Show more findings ({filtered.length - count} left)
        </button>
      )}
    </div>
  );
}
