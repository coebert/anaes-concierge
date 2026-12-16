import { addDaysIso } from "./leave-count";
import { describeConflict, type LeaveConflict } from "./leave-utils";

export interface ImpactCell {
  before: string;
  after: string;
  changed: boolean;
}
export interface ImpactRow {
  date: string;
  weekend: boolean;
  outOfHours: string[];
  am: ImpactCell;
  pm: ImpactCell;
}

export function buildImpactPreview(
  startDate: string,
  endDate: string,
  halfDayStart: "am" | "pm" | null,
  halfDayEnd: "am" | "pm" | null,
  ownConflicts: LeaveConflict[],
  ready: boolean,
  limit = Infinity,
): ImpactRow[] {
  if (!ready || !startDate || !endDate || endDate < startDate) return [];

  const byKey = new Map<string, string[]>();
  for (const c of ownConflicts) {
    const key =
      (c.carryIn ? addDaysIso(c.date, 1) : c.date) +
      "|" +
      (c.session === "am" || c.session === "pm" ? c.session : "other");
    const items = byKey.get(key) ?? [];
    items.push(
      c.session === "am" || c.session === "pm"
        ? c.theatre || c.duty || "Rota session"
        : describeConflict(c),
    );
    byKey.set(key, items);
  }
  const rows: ImpactRow[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  for (let d = new Date(start); d <= end && rows.length < limit; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay(); // 0 Sun, 6 Sat
    const weekend = dow === 0 || dow === 6;

    // Honour half-day markers: skip halves not covered by the leave.
    const skipAm = iso === startDate && halfDayStart === "pm";
    const skipPm = iso === endDate && halfDayEnd === "am";

    const build = (half: "am" | "pm", skipped: boolean): ImpactCell => {
      const listed = byKey.get(iso + "|" + half);
      if (skipped || (weekend && !listed)) {
        return { before: "—", after: "—", changed: false };
      }
      const before = listed?.join(", ") ?? "No duty recorded";
      return { before, after: "On leave", changed: true };
    };

    rows.push({
      date: iso,
      weekend,
      outOfHours: byKey.get(iso + "|other") ?? [],
      am: build("am", skipAm),
      pm: build("pm", skipPm),
    });
  }
  return rows;
}
