import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { drainPages } from "@/lib/paged-fetch-core";
import { londonToday, problem, type Entry } from "./model";

type Db = SupabaseClient<Database>;
type RecordRow = Entry & {
  id: string;
  staff_id: string;
  created_at: string;
  submitted_by: string | null;
  withdrawn_at: string | null;
  withdrawn_by: string | null;
};
type PlanningTable = {
  Row: RecordRow;
  Insert: Entry & { staff_id: string; submitted_by: string };
  Update: { withdrawn_at: string; withdrawn_by: string };
  Relationships: [];
};
type Schema = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & { rota_planning_requests: PlanningTable };
  };
};
const requests = (db: Db) =>
  (db as unknown as SupabaseClient<Schema>).from("rota_planning_requests");
type Actor = { userId: string; roles: ReadonlySet<string> };
function writer(ctx: Actor) {
  return ctx.roles.has("admin") || ctx.roles.has("rota_coordinator");
}
async function members(db: Db, ctx: Actor, staffId?: string) {
  if (!writer(ctx) && staffId && staffId !== ctx.userId) throw Error("Forbidden");
  const only = writer(ctx) ? staffId : ctx.userId;
  const people = await drainPages(
    (from, to) => {
      const q = db
        .from("profiles")
        .select("id,full_name")
        .eq("grade", "trainee")
        .eq("active", true)
        .is("left_at", null);
      return (only ? q.eq("id", only) : q).order("id").range(from, to);
    },
    { label: "requests.trainees", maxRows: 200 },
  );
  if (only && (people.length !== 1 || people[0].id !== only))
    throw Error("An active trainee profile is required.");
  return people.sort((a, b) => a.full_name.localeCompare(b.full_name, "en-GB"));
}
export async function loadRequests(db: Db, ids: string[], start: string, end?: string) {
  if (!ids.length) return [];
  return drainPages(
    (from, to) => {
      const q = requests(db)
        .select("id,staff_id,kind,start_date,end_date,study_start,study_end,created_at")
        .in("staff_id", ids)
        .is("withdrawn_at", null)
        .gte("end_date", start);
      return (end ? q.lte("start_date", end) : q).order("id").range(from, to);
    },
    { label: "requests.future", maxRows: 5000 },
  );
}
export async function inbox(db: Db, ctx: Actor) {
  const people = await members(db, ctx);
  const rows = await loadRequests(
    db,
    people.map((p) => p.id),
    londonToday(),
  );
  return {
    people,
    rows: rows.sort((a, b) => a.start_date.localeCompare(b.start_date)),
    writer: writer(ctx),
  };
}
export async function submit(db: Db, ctx: Actor, data: { staffId: string; entries: Entry[] }) {
  const { staffId, entries } = data;
  await members(db, ctx, staffId);
  const today = londonToday();
  const reason = problem(entries, today, await loadRequests(db, [staffId], today));
  if (reason) return { problem: reason };
  const { error } = await requests(db).insert(
    entries.map((e) => ({ ...e, staff_id: staffId, submitted_by: ctx.userId })),
  );
  if (error?.code === "23505")
    return { problem: "Already submitted. Refresh the list before trying again." };
  if (error) throw Error("Could not submit the list.");
  return { problem: "" };
}
export async function withdraw(db: Db, ctx: Actor, data: { id: string; staffId: string }) {
  await members(db, ctx, data.staffId);
  const { data: changed, error } = await requests(db)
    .update({ withdrawn_at: new Date().toISOString(), withdrawn_by: ctx.userId })
    .eq("id", data.id)
    .eq("staff_id", data.staffId)
    .is("withdrawn_at", null)
    .gte("end_date", londonToday())
    .select("id")
    .maybeSingle();
  if (error || !changed) throw Error("Request unavailable. Refresh the list.");
  return { withdrawn: true };
}
