import { useState, useRef, useMemo, useLayoutEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Table2,
  ArrowRight,
  Clock3,
  Expand,
  Shrink,
} from "lucide-react";
import { columnLabel } from "@/features/rota-checker/import-model";
import { isInput, displayDate } from "@/features/rota-checker/findings";
import {
  cellMark,
  indexWorkbook,
  keyFor,
  refAt,
  sheetTarget,
  sheetWindow,
  shiftTime,
  shortDay,
  showValue,
  targets,
} from "@/features/rota-checker/worksheet";
import "./WorkbookView.css";

function Links({ refs, choose, selected }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="wb-links">
      {refs.slice(0, expanded ? 120 : 8).map((ref) => (
        <button
          type="button"
          key={keyFor(ref)}
          aria-pressed={keyFor(ref) === selected}
          onClick={() => choose(ref)}
        >
          {keyFor(ref)}
        </button>
      ))}
      {refs.length > 8 && !expanded && (
        <button type="button" onClick={() => setExpanded(true)}>
          +{refs.length - 8} more
        </button>
      )}
      {refs.length > 120 && expanded && <span>Showing the first 120 source cells.</span>}
    </div>
  );
}

function Evidence({ selected, cell, active, showItem, date, night, move, heading, raw }) {
  const rest = cell?.items?.filter((i) => i !== active) ?? [];
  const label = selected ? keyFor(selected) : "No source cell";
  return (
    <aside className="wb-info" aria-label="Selected cell and findings">
      <div className="wb-current" aria-live="polite">
        <div className="wb-id">
          <strong>{label}</strong>
          {date && <span>{displayDate(date)}</span>}
        </div>
        {cell?.duties.length
          ? cell.duties.map((d) => (
              <div key={d.id}>
                <strong>{d.personName}</strong>
                <div>
                  <Clock3 size={14} aria-hidden="true" /> {showValue(raw)} · {shiftTime(d)}
                </div>
                {d.shoCover && <p className="wb-cross">Covering the SHO slot</p>}
                {d.covers === false && <p>Excluded from independent cover</p>}
              </div>
            ))
          : selected && (
              <p>
                {heading && <strong>{heading} · </strong>}
                {showValue(raw) || "Blank cell"}
              </p>
            )}
      </div>
      {active && (
        <article className="wb-issue" data-kind={active.severity}>
          <div className="wb-tag">
            {isInput(active)
              ? "Workbook question"
              : active.rule === "night_cover"
                ? "Night staffing"
                : active.severity === "error"
                  ? "Potential breach"
                  : "Warning"}
          </div>
          <h4>{active.title}</h4>
          <p className="wb-muted">
            {!cell?.duties.length && active.personId && active.personName + " · "}
            {active.when}
          </p>
          <p>{active.explanation}</p>
          <div className="wb-action">
            <strong>Next step</strong>
            {active.action}
          </div>
          {active.refs.length > 0 && (
            <Links
              key={active.id}
              refs={active.refs}
              selected={label}
              choose={(ref) => move(ref, active)}
            />
          )}
        </article>
      )}
      {!!rest.length && (
        <section>
          <strong>Also linked to this cell</strong>
          {rest.map((i) => (
            <button className="wb-other" type="button" key={i.id} onClick={() => showItem(i)}>
              {i.title}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          ))}
        </section>
      )}
      {cell?.blank && (
        <section>
          This cell is blank. Confirm what it means before counting this time as rest.
        </section>
      )}
      {!active && !cell?.blank && (
        <section className="wb-muted">
          No finding is linked to this cell. Check the full report for outstanding information.
        </section>
      )}
      {night && (
        <section className="wb-night" data-gap={!!night.missing.length}>
          <strong>Night of {displayDate(night.date)}</strong>
          <p className="wb-muted">20:00 to 08:30 the next morning</p>
          <p>
            <b>SHO</b> · {night.sho}
          </p>
          <p>
            <b>SpR</b> · {night.registrar}
          </p>
          {(!!night.missing.length || night.cross) && <p>{night.detail}</p>}
          <Links key={night.date} refs={night.refs} choose={(ref) => move(ref)} selected={label} />
        </section>
      )}
    </aside>
  );
}

function freezeColour(colour) {
  if (!/^#[0-9a-f]{6}$/i.test(colour ?? "")) return undefined;
  const [r, g, b] = colour
    .slice(1)
    .match(/../g)
    .map((h) => parseInt(h, 16));
  return {
    backgroundColor: colour,
    color: 0.299 * r + 0.587 * g + 0.114 * b < 130 ? "white" : "#122c43",
  };
}

export default function WorkbookView({ sources, report, items, cursor, onMove, back }) {
  const index = useMemo(() => indexWorkbook(sources, report, items), [sources, report, items]);
  const flags = useMemo(() => items.filter((i) => !isInput(i)), [items]);
  const [only, setOnly] = useState(false),
    [full, setFull] = useState(false),
    [expanded, setExpanded] = useState(false);
  const scroll = useRef(null),
    root = useRef(null),
    keyboard = useRef(false);
  const first = flags.find((i) => targets(i).some((ref) => index.bySheet.has(ref.sheet)));
  const focus = cursor
    ? cursor.ref
    : first
      ? targets(first).find((ref) => index.bySheet.has(ref.sheet))
      : sheetTarget(index, index.sheets[0]);
  const sheet = index.sheets.find((s) => s.name === focus?.sheet) ?? index.sheets[0];
  const { name, grid, view, header, pin } = sheet;
  const selected = focus?.sheet === name ? focus : null;
  const cell = selected ? index.cells.get(keyFor(selected)) : null;
  const active = cursor?.item ?? cell?.items[0] ?? (!cursor ? first : null);
  const position = flags.indexOf(active);
  const marks = index.bySheet.get(name);
  const date = sheet.dates.get(selected?.row) ?? cell?.duties[0]?.date ?? active?.date;
  const filtered = only && !!marks.rows.size && (!selected || marks.rows.has(selected.row));
  const { compact, rows, columns, visible, cols, start, left, perPage, cap } = sheetWindow(
    sheet,
    marks,
    selected,
    { full, only: filtered },
  );
  const connected = useMemo(
    () =>
      new Set(
        (active ? targets(active) : []).filter((r) => r.sheet === name).map((r) => r.address),
      ),
    [active, name],
  );
  const move = (ref, item, viaKey = false) => {
    const dest = index.sheets.find((s) => s.name === ref?.sheet);
    if (ref && !dest) return;
    if (dest?.compact && !dest.compact.includes(ref.column)) setFull(true);
    if (only && !index.bySheet.get(ref?.sheet)?.rows.has(ref?.row)) setOnly(false);
    keyboard.current = viaKey;
    onMove({ ref, item, center: !!item && !viaKey });
  };
  const pick = (item) => move(targets(item).find((r) => index.bySheet.has(r.sheet)) ?? null, item);
  const selectCell = (ref, viaKey = false) =>
    move(ref, ref.sheet === name && connected.has(ref.address) ? active : undefined, viaKey);
  const otherSheet = (s) => {
    if (s.name === name) return;
    setOnly(false);
    setFull(false);
    move(sheetTarget(index, s, date));
  };
  const switchDate = (value) => {
    const row = sheet.rowsByDate.get(value);
    if (row != null) move(refAt(name, row, view.dateColumn));
  };
  useLayoutEffect(() => {
    const box = scroll.current,
      node = box.querySelector('[aria-current="true"]');
    if (cursor?.scroll) root.current?.scrollIntoView({ block: "start" });
    if (!node) return;
    const reveal = () => {
      const outer = box.getBoundingClientRect(),
        target = node.getBoundingClientRect();
      const pinCell = box.querySelector("thead .wb-pin");
      const stickyWidth = (pinCell?.offsetWidth ?? 0) + box.querySelector(".wb-row").offsetWidth;
      const minX = outer.left + (node.closest(".wb-pin") ? 0 : stickyWidth);
      const top = box.querySelector("thead th").getBoundingClientRect().bottom;
      const bottom = outer.top + box.clientHeight;
      const right = outer.left + box.clientWidth;
      if (
        node.closest("tbody") &&
        (target.top < top || target.bottom > bottom || !cursor || cursor.center)
      ) {
        // Keep as much of the linked run as fits in the viewport.
        const linked = [...box.querySelectorAll("tbody [data-related=true]")];
        const a = linked.at(0)?.getBoundingClientRect().top ?? target.top;
        const b = linked.at(-1)?.getBoundingClientRect().bottom ?? target.bottom;
        const fit = a <= target.top + 1 && b >= target.bottom - 1 && b - a <= bottom - top;
        box.scrollTop += ((fit ? a + b : target.top + target.bottom) - top - bottom) / 2;
      }
      if (target.left < minX || target.right > right) {
        box.scrollLeft += target.left - minX - Math.max(0, (right - minX - target.width) / 2);
      }
    };
    reveal();
    if (keyboard.current) {
      node.focus({ preventScroll: true });
      keyboard.current = false;
    }
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(reveal);
    resize.observe(box);
    return () => resize.disconnect();
  }, [cursor, name, start, left, filtered, compact, expanded]);
  const handleKey = (ev) => {
    let r = rows.indexOf(selected?.row),
      c = Math.max(0, columns.indexOf(selected?.column));
    switch (ev.key) {
      case "ArrowLeft":
        c--;
        break;
      case "ArrowRight":
        c++;
        break;
      case "ArrowUp":
        r--;
        break;
      case "ArrowDown":
        r++;
        break;
      case "Home":
        c = 0;
        break;
      case "End":
        c = columns.length - 1;
        break;
      default:
        return;
    }
    ev.preventDefault();
    if (c >= 0 && c < columns.length && r >= -1 && r < rows.length)
      selectCell(refAt(name, r === -1 ? header : rows[r], columns[c]), true);
  };
  const cellAt = (row, col, head = false) => {
    const ref = refAt(name, row, col),
      info = index.cells.get(keyFor(ref)),
      mark = cellMark(info),
      focusHere = selected?.address === ref.address,
      isDate = col === view.dateColumn && sheet.dates.has(row),
      iso = isDate ? sheet.dates.get(row) : null,
      night = iso && index.nights.get(iso),
      duty = info?.duties[0],
      red = duty?.shoCover,
      raw = grid[row]?.[col],
      value = iso ? shortDay(iso) : showValue(raw),
      count = info?.items.length ?? 0;
    const text = [
      keyFor(ref),
      !head && showValue(grid[header]?.[col]),
      value || "Blank",
      duty && shiftTime(duty),
      duty?.shoCover && "Covering SHO",
      info?.blank && "Unconfirmed",
      count && count + (count === 1 ? " linked check" : " linked checks"),
      night && night.detail,
    ]
      .filter(Boolean)
      .join(" · ");
    const Cell = head ? "th" : "td";
    return (
      <Cell
        key={col}
        scope={head ? "col" : undefined}
        className={col === pin ? "wb-pin" : undefined}
        data-kind={mark}
        data-related={connected.has(ref.address) || undefined}
        data-cross={!!red || undefined}
        data-active={focusHere || undefined}
        style={
          head || mark === "error" || mark === "review"
            ? undefined
            : freezeColour(view.palette?.[view.fills?.[ref.address]])
        }
      >
        <button
          type="button"
          aria-label={text}
          title={ref.address}
          aria-current={focusHere ? "true" : undefined}
          tabIndex={focusHere || (!selected && row === header && col === cols[0]) ? 0 : -1}
          onClick={() => selectCell(ref)}
          onKeyDown={handleKey}
        >
          {head && <small>{columnLabel(col)}</small>}
          <span>{value || "\u00a0"}</span>
          {mark === "blank" && <i aria-hidden="true">?</i>}
          {!!count && <i aria-hidden="true">{count > 1 ? count : "!"}</i>}
          {night && (
            <em aria-hidden="true" data-alert={!!night.missing.length}>
              {night.missing.length ? "Gap" : night.cross ? "SHO" : "✓"}
            </em>
          )}
        </button>
      </Cell>
    );
  };

  const step = (dir) =>
    pick(
      flags[
        (position < 0 ? (dir > 0 ? 0 : flags.length - 1) : position + dir + flags.length) %
          flags.length
      ],
    );
  return (
    <section className="rota-book" ref={root} aria-label="Interactive rota">
      <div className="wb-tools">
        <div className="wb-switch" aria-label="Worksheets">
          {index.sheets.map((s) => (
            <button
              key={s.name}
              type="button"
              aria-pressed={name === s.name}
              onClick={() => otherSheet(s)}
            >
              <Table2 size={15} aria-hidden="true" />
              {s.name} <span>{index.bySheet.get(s.name).flags.size}</span>
            </button>
          ))}
        </div>
        {flags.length > 0 && (
          <div className="wb-step">
            <button type="button" aria-label="Previous finding" onClick={() => step(-1)}>
              <ChevronLeft size={17} />
            </button>
            <select
              aria-label="Go to finding"
              value={position}
              onChange={(e) => pick(flags[Number(e.target.value)])}
            >
              <option value="-1" disabled>
                {flags.length} findings
              </option>
              {flags.map((item, i) => (
                <option key={item.id} value={i}>
                  {i +
                    1 +
                    " / " +
                    flags.length +
                    " · " +
                    (targets(item)[0] ? keyFor(targets(item)[0]) : item.personName) +
                    " · " +
                    item.title}
                </option>
              ))}
            </select>
            <button type="button" aria-label="Next finding" onClick={() => step(1)}>
              <ChevronRight size={17} />
            </button>
          </div>
        )}
        <button
          type="button"
          className="wb-expand"
          onClick={() => setExpanded((v) => !v)}
          aria-pressed={expanded}
        >
          {expanded ? <Shrink size={16} /> : <Expand size={16} />}
          {expanded ? "Show details" : "Wider grid"}
        </button>
      </div>
      <div className="wb-tools wb-options">
        {sheet.dates.size > 0 && (
          <label>
            <CalendarDays size={15} aria-hidden="true" />
            Date
            <select
              aria-label="Go to date"
              value={sheet.rowsByDate.has(date) ? date : ""}
              onChange={(e) => switchDate(e.target.value)}
            >
              <option disabled value="">
                Choose date
              </option>
              {[...sheet.rowsByDate.keys()].sort().map((iso) => (
                <option key={iso} value={iso}>
                  {shortDay(iso) + " " + iso.slice(0, 4)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={filtered}
            disabled={!marks.rows.size}
            onChange={(e) => {
              if (e.target.checked && !marks.rows.has(selected?.row))
                move(sheetTarget(index, sheet));
              setOnly(e.target.checked);
            }}
          />
          Rows with findings ({marks.rows.size})
        </label>
        {sheet.compact && (
          <label>
            <input
              type="checkbox"
              checked={!compact}
              onChange={(e) => {
                if (!e.target.checked && !sheet.compact.includes(selected?.column))
                  move(refAt(name, selected?.row ?? header, pin));
                setFull(e.target.checked);
              }}
            />
            All columns
          </label>
        )}
        {back && (
          <button type="button" className="wb-back" onClick={back.click}>
            {back.label}
          </button>
        )}
      </div>
      <div className="wb-legend">
        <span>
          <b>!</b> Finding
        </span>
        <span>
          <b>!</b> Review
        </span>
        <span>
          <b>?</b> Unconfirmed
        </span>
        <span>
          <strong>Red text</strong> SHO cover
        </span>
        {sheet.calendar && <span>✓ Both night roles shown</span>}
      </div>
      <div className={"wb-body" + (expanded ? " wb-wide" : "")}>
        <div className="wb-grid">
          <div
            className="wb-scroll"
            ref={scroll}
            role="region"
            aria-label={name + " worksheet"}
            tabIndex={0}
          >
            <table aria-label={name + " rota"}>
              <thead>
                <tr>
                  <th scope="col" className="wb-row">
                    {header + 1}
                  </th>
                  {cols.map((col) => cellAt(header, col, true))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const iso = sheet.dates.get(row),
                    weekend = iso && [0, 6].includes(new Date(iso + "T12:00Z").getUTCDay());
                  return (
                    <tr
                      key={row}
                      data-weekend={weekend || undefined}
                      data-selected={row === selected?.row || undefined}
                    >
                      <th className="wb-row" scope="row">
                        {row + 1}
                      </th>
                      {cols.map((col) => cellAt(row, col))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(rows.length > perPage || columns.length > cap) && (
            <div className="wb-tools wb-pages">
              {rows.length > perPage && (
                <>
                  <button
                    type="button"
                    disabled={start === 0}
                    onClick={() =>
                      move(refAt(name, rows[start - perPage], selected?.column ?? cols[0]))
                    }
                  >
                    Previous rows
                  </button>
                  <span>
                    {start + 1}–{start + visible.length} of {rows.length}
                  </span>
                  <button
                    type="button"
                    disabled={start + perPage >= rows.length}
                    onClick={() =>
                      move(refAt(name, rows[start + perPage], selected?.column ?? cols[0]))
                    }
                  >
                    Next rows
                  </button>
                </>
              )}
              {columns.length > cap && (
                <>
                  <button
                    type="button"
                    disabled={!left}
                    onClick={() => move(refAt(name, selected?.row ?? header, columns[left - cap]))}
                  >
                    Earlier columns
                  </button>
                  <button
                    type="button"
                    disabled={left + cap >= columns.length}
                    onClick={() => move(refAt(name, selected?.row ?? header, columns[left + cap]))}
                  >
                    Later columns
                  </button>
                </>
              )}
            </div>
          )}
          <p className="wb-help">
            Select a cell or use the arrow keys to inspect it. Numbers show overlapping checks. This
            view is read-only.
          </p>
        </div>
        <div className="wb-panel">
          <Evidence
            selected={selected}
            active={active}
            cell={cell}
            showItem={(item) => move(selected, item)}
            date={date}
            night={index.nights.get(date)}
            move={move}
            heading={
              selected && selected.row !== header ? showValue(grid[header]?.[selected.column]) : ""
            }
            raw={selected && grid[selected.row]?.[selected.column]}
          />
        </div>
      </div>
    </section>
  );
}
