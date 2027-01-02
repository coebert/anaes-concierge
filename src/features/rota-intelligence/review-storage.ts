import { addDaysIso, isValidIsoDate } from "@/features/leave/leave-count";
import { REVIEW_DAYS, SLOTS, type DigestDay } from "./model";
import type { Slot } from "@/features/duties/display";
export const REVIEW_KEY = "anaes-rota-review-v1";
export type ReviewedDay = DigestDay & { reviewedAt: string };
export type ReviewBaseline = { version: 1; owner: string; days: ReviewedDay[] };
const MAX_AGE = 30 * 86400000;
const hash = (v: unknown) => v === null || (typeof v === "string" && /^[0-9a-f]{64}$/.test(v));
function validDateRecord(v: unknown, now: number): v is ReviewedDay {
  if (!v || typeof v !== "object") return false;
  const d = v as ReviewedDay,
    at = Date.parse(d.reviewedAt);
  return (
    isValidIsoDate(d.date) &&
    typeof d.reviewedAt === "string" &&
    Number.isFinite(at) &&
    at <= now &&
    at >= now - MAX_AGE &&
    !!d.slots &&
    Object.keys(d.slots).length === 4 &&
    SLOTS.every((s) => Object.hasOwn(d.slots, s) && hash(d.slots[s]))
  );
}
export function parseBaseline(
  raw: string | null,
  owner: string,
  now = Date.now(),
): ReviewBaseline | null {
  if (!raw || raw.length > 30000) return null;
  try {
    const b = JSON.parse(raw) as ReviewBaseline;
    if (
      b?.version !== 1 ||
      b.owner !== owner ||
      !Array.isArray(b.days) ||
      b.days.length > REVIEW_DAYS
    )
      return null;
    const days = b.days.filter((d) => validDateRecord(d, now));
    if (new Set(days.map((d) => d.date)).size !== days.length) return null;
    return { version: 1, owner, days };
  } catch {
    return null;
  }
}
export function readBaseline(owner: string) {
  return parseBaseline(window.sessionStorage.getItem(REVIEW_KEY), owner);
}
export function writeBaseline(b: ReviewBaseline) {
  window.sessionStorage.setItem(REVIEW_KEY, JSON.stringify(b));
}
export function clearBaseline() {
  window.sessionStorage.removeItem(REVIEW_KEY);
}
/** Called synchronously at identity transition; only same-account restored tab may retain hashes. */
export function reconcileReviewOwner(owner: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (!owner || !parseBaseline(window.sessionStorage.getItem(REVIEW_KEY), owner)) clearBaseline();
  } catch {
    /* browser storage may be unavailable; review view reports it */
  }
}
export type Difference = {
  date: string;
  slot: Slot;
  kind: "added" | "removed" | "changed";
  reviewedAt: string;
};
/** No comparison outside overlapping, independently verified dates. */
export function compareReview(
  b: ReviewBaseline | null,
  current: readonly DigestDay[],
  verified: (date: string) => boolean,
  now = Date.now(),
) {
  const old = new Map(
    (b?.days ?? []).filter((d) => validDateRecord(d, now)).map((d) => [d.date, d]),
  );
  const changes: Difference[] = [];
  let compared = 0,
    unverified = 0,
    unreviewed = 0;
  for (const d of current) {
    const p = old.get(d.date);
    if (!verified(d.date)) {
      unverified++;
      continue;
    }
    if (!p) {
      unreviewed++;
      continue;
    }
    compared++;
    for (const slot of SLOTS) {
      const a = p.slots[slot],
        v = d.slots[slot];
      if (a === v) continue;
      changes.push({
        date: d.date,
        slot,
        kind: a === null ? "added" : v === null ? "removed" : "changed",
        reviewedAt: p.reviewedAt,
      });
    }
  }
  return { changes, compared, unverified, unreviewed };
}
/** Never overwrite a previously verified date with uncertain data. Rolling
 * range only; no implicit comparison of new dates or dates which elapsed. */
export function markReviewed(
  owner: string,
  b: ReviewBaseline | null,
  current: readonly DigestDay[],
  today: string,
  verified: (date: string) => boolean,
  now = Date.now(),
): ReviewBaseline {
  const end = addDaysIso(today, REVIEW_DAYS - 1),
    limit = (d: string) => d >= today && d <= end;
  const old = new Map(
    (b?.owner === owner ? b.days : [])
      .filter((d) => limit(d.date) && validDateRecord(d, now))
      .map((d) => [d.date, d]),
  );
  for (const d of current)
    if (limit(d.date) && verified(d.date))
      old.set(d.date, { ...d, reviewedAt: new Date(now).toISOString() });
  return {
    version: 1,
    owner,
    days: [...old.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
