/**
 * Decision logic for access requests (admin approve / decline).
 *
 * Rules, all enforced here so they can be tested without a database:
 *  - Only a PENDING request can be decided, through ONE conditional update
 *    that returns the winning row. A retry or a second admin never overwrites
 *    a recorded decision and never triggers a second invitation.
 *  - Before an approval is recorded the email is checked against existing
 *    staff records. An exact existing active member (with or without having
 *    activated their invitation) is approved WITHOUT a new invitation and
 *    without touching roles or account confirmation.
 *  - Anything unsafe or unverifiable (inactive/departed record, banned or
 *    deleted account, email mismatch, lookup failure) fails closed: nothing is
 *    recorded and nothing is sent.
 *  - Declining never sends anything.
 * Results carry codes only — never backend error text or staff details.
 */
export type AccessDecision = "approved" | "declined";

export type DecideResult =
  | { ok: true; outcome: "declined" | "invited" | "already_invited" | "already_registered" }
  /** Approval recorded, but no invitation went out. */
  | { ok: true; outcome: "invite_failed"; cause: "account_exists" | "send_failed" }
  | { ok: false; reason: "already_decided"; status: AccessDecision }
  | {
      ok: false;
      reason: "not_found" | "account_inactive" | "account_mismatch" | "unavailable";
    };

export interface AccessRequestRow {
  id: string;
  email: string;
  full_name: string;
  status: "pending" | AccessDecision;
}
export interface AuthAccount {
  email: string | null;
  confirmed: boolean;
  invited: boolean;
  bannedUntil: string | null;
  deleted: boolean;
}
export interface ProfileState {
  active: boolean;
  departed: boolean;
  roleCount: number;
}
type Read<T> = { data: T | null; error: unknown };

export interface DecideDeps {
  loadRequest(id: string): Promise<Read<AccessRequestRow>>;
  /** Service-only exact (case-insensitive, trimmed) email lookup. */
  findProfileIdByEmail(email: string): Promise<Read<string>>;
  /** `notFound` = the sign-in service positively reports no such account. */
  getAuthAccount(
    id: string,
  ): Promise<{ account: AuthAccount | null; notFound: boolean; error: unknown }>;
  loadProfileState(id: string): Promise<Read<ProfileState>>;
  /** UPDATE … WHERE id = ? AND status = 'pending' RETURNING id. */
  claimPending(
    id: string,
    expectedEmail: string,
    patch: {
      status: AccessDecision;
      decided_at: string;
      decided_by: string;
      decision_notes: string | null;
    },
  ): Promise<Read<{ id: string }>>;
  invite(
    email: string,
    fullName: string,
  ): Promise<{ error: { code?: string; status?: number } | null }>;
  now(): Date;
}

type Target =
  | { kind: "invite" }
  | { kind: "existing"; state: "already_invited" | "already_registered" }
  | { kind: "blocked"; reason: "account_inactive" | "account_mismatch" | "unavailable" };

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** Who is behind this email, and is it safe to approve them? */
export async function classifyApprovalTarget(deps: DecideDeps, email: string): Promise<Target> {
  const blocked = (reason: Extract<Target, { kind: "blocked" }>["reason"]): Target => ({
    kind: "blocked",
    reason,
  });
  if (!norm(email)) return blocked("account_mismatch");
  const found = await deps.findProfileIdByEmail(norm(email));
  if (found.error) return blocked("unavailable");
  if (!found.data) return { kind: "invite" }; // nobody on record: ordinary new user

  const profileId = found.data;
  const [auth, profile] = await Promise.all([
    deps.getAuthAccount(profileId),
    deps.loadProfileState(profileId),
  ]);
  if (profile.error || !profile.data) return blocked("unavailable");
  if (!profile.data.active || profile.data.departed) return blocked("account_inactive");

  if (auth.error) return blocked("unavailable");
  if (auth.notFound && !auth.account && profile.data.roleCount === 0) return { kind: "invite" };
  if (!auth.account || auth.notFound) return blocked("unavailable");

  const a = auth.account;
  if (!a.email || norm(a.email) !== norm(email)) return blocked("account_mismatch");
  if (a.deleted) return blocked("account_inactive");
  if (a.bannedUntil) {
    const until = Date.parse(a.bannedUntil);
    // An unreadable ban date is treated as banned.
    if (Number.isNaN(until) || until > deps.now().getTime()) return blocked("account_inactive");
  }
  if (profile.data.roleCount < 1) return blocked("account_inactive");
  if (!a.confirmed && !a.invited) return blocked("unavailable");
  return { kind: "existing", state: a.confirmed ? "already_registered" : "already_invited" };
}

/** Read-only, keyed by a recorded request. Never accept an arbitrary address. */
export type AccountCheck =
  | "activated"
  | "awaiting_activation"
  | "no_link"
  | "review"
  | "unavailable";
export async function checkRequestAccount(deps: DecideDeps, id: string): Promise<AccountCheck> {
  const loaded = await deps.loadRequest(id);
  if (loaded.error || !loaded.data || loaded.data.status === "declined") return "unavailable";
  const target = await classifyApprovalTarget(deps, loaded.data.email);
  if (target.kind === "blocked") return target.reason === "unavailable" ? "unavailable" : "review";
  if (target.kind === "invite") return "no_link";
  return target.state === "already_registered" ? "activated" : "awaiting_activation";
}

export async function decideAccessRequestCore(
  deps: DecideDeps,
  input: { id: string; decision: AccessDecision; notes?: string | undefined; adminId: string },
): Promise<DecideResult> {
  const loaded = await deps.loadRequest(input.id);
  if (loaded.error) return { ok: false, reason: "unavailable" };
  const req = loaded.data;
  if (!req) return { ok: false, reason: "not_found" };
  if (req.status !== "pending") return { ok: false, reason: "already_decided", status: req.status };

  let target: Target | null = null;
  if (input.decision === "approved") {
    target = await classifyApprovalTarget(deps, req.email);
    if (target.kind === "blocked") return { ok: false, reason: target.reason };
  }

  const won = await deps.claimPending(req.id, req.email, {
    status: input.decision,
    decided_at: deps.now().toISOString(),
    decided_by: input.adminId,
    decision_notes: input.notes?.trim() || null,
  });
  if (won.error) return { ok: false, reason: "unavailable" };
  if (!won.data) {
    // Someone else decided between our read and our update. Report theirs.
    const again = await deps.loadRequest(req.id);
    if (again.error) return { ok: false, reason: "unavailable" };
    if (!again.data) return { ok: false, reason: "not_found" };
    if (again.data.status === "pending") return { ok: false, reason: "unavailable" };
    return { ok: false, reason: "already_decided", status: again.data.status };
  }

  if (!target) return { ok: true, outcome: "declined" };
  if (target.kind === "existing") return { ok: true, outcome: target.state };

  let inviteError: { code?: string; status?: number } | null;
  try {
    inviteError = (await deps.invite(req.email, req.full_name)).error;
  } catch {
    inviteError = {};
  }
  if (!inviteError) return { ok: true, outcome: "invited" };
  const exists = inviteError.code === "email_exists" || inviteError.code === "user_already_exists";
  return { ok: true, outcome: "invite_failed", cause: exists ? "account_exists" : "send_failed" };
}

/** Minimal slice of the service-role client this module uses. */
export interface AdminClientLike {
  from(table: string): unknown;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  auth: {
    admin: {
      getUserById(id: string): Promise<{
        data: { user: Record<string, unknown> | null } | null;
        error: { status?: number; code?: string } | null;
      }>;
      inviteUserByEmail(
        email: string,
        options: { data: Record<string, unknown> },
      ): Promise<{ error: { status?: number; code?: string } | null }>;
    };
  };
}
type Res<T> = PromiseLike<{ data: T | null; error: unknown }>;
interface Q<T> {
  select(cols: string): Q<T>;
  select(
    cols: string,
    opts: { head: true; count: "exact" },
  ): {
    eq(col: string, val: string): PromiseLike<{ error: unknown; count: number | null }>;
  };
  update(patch: Record<string, unknown>): Q<T>;
  eq(col: string, val: string): Q<T> & Res<T[]>;
  maybeSingle(): Res<T>;
}

export function supabaseDecideDeps(admin: AdminClientLike): DecideDeps {
  const table = <T>(name: string) => admin.from(name) as Q<T>;
  return {
    now: () => new Date(),
    loadRequest: async (id) =>
      table<AccessRequestRow>("access_requests")
        .select("id, email, full_name, status")
        .eq("id", id)
        .maybeSingle(),
    findProfileIdByEmail: async (email) => {
      const { data, error } = await admin.rpc("find_profile_id_by_email", { p_email: email });
      return { data: typeof data === "string" ? data : null, error };
    },
    getAuthAccount: async (id) => {
      try {
        const { data, error } = await admin.auth.admin.getUserById(id);
        if (error) {
          const notFound =
            error.code === "user_not_found" && (error.status === 404 || error.status === undefined);
          return { account: null, notFound, error: notFound ? null : error };
        }
        const u = data?.user;
        if (!u) return { account: null, notFound: false, error: new Error("no user") };
        const str = (k: string) => (typeof u[k] === "string" && u[k] ? (u[k] as string) : null);
        return {
          account: {
            email: str("email"),
            confirmed: Boolean(str("email_confirmed_at")),
            invited: Boolean(str("invited_at")),
            bannedUntil: str("banned_until"),
            deleted: Boolean(str("deleted_at")),
          },
          notFound: false,
          error: null,
        };
      } catch (error) {
        return { account: null, notFound: false, error };
      }
    },
    loadProfileState: async (id) => {
      const [prof, roles] = await Promise.all([
        table<{ active: boolean | null; left_at: string | null }>("profiles")
          .select("active, left_at")
          .eq("id", id)
          .maybeSingle(),
        table<{ role: string }>("user_roles")
          .select("role", { head: true, count: "exact" })
          .eq("user_id", id),
      ]);
      if (prof.error || roles.error || !prof.data || roles.count == null) {
        return { data: null, error: prof.error ?? roles.error ?? new Error("no profile") };
      }
      return {
        data: {
          active: prof.data.active === true,
          departed: Boolean(prof.data.left_at),
          roleCount: roles.count,
        },
        error: null,
      };
    },
    claimPending: async (id, expectedEmail, patch) =>
      table<{ id: string }>("access_requests")
        .update(patch)
        .eq("id", id)
        .eq("status", "pending")
        .eq("email", expectedEmail)
        .select("id")
        .maybeSingle(),
    invite: async (email, fullName) => {
      const { error } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
      });
      return { error: error ? { code: error.code, status: error.status } : null };
    },
  };
}
