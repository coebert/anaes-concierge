import { describe, expect, it, vi } from "vitest";
import {
  checkRequestAccount,
  decideAccessRequestCore,
  supabaseDecideDeps,
  type AccessRequestRow,
  type AdminClientLike,
  type AuthAccount,
  type DecideDeps,
  type ProfileState,
} from "./decide-access-request.server";
import { describeDecision } from "./decision-feedback";

const ID = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const PROFILE = "33333333-3333-4333-8333-333333333333";
const EMAIL = "new.person@example.invalid";
const NOW = new Date("2026-12-15T10:00:00.000Z");

type World = {
  row: AccessRequestRow | null;
  profileId?: string | null;
  account?: AuthAccount | "missing" | "error";
  profile?: ProfileState | "error";
  lookupError?: boolean;
  loadError?: boolean;
  claimError?: boolean;
  inviteError?: { code?: string; status?: number } | "throw";
  /** Runs just before the conditional update, to simulate a competing admin. */
  beforeClaim?: (w: World) => void;
};
const okAccount: AuthAccount = {
  email: EMAIL,
  confirmed: true,
  invited: true,
  bannedUntil: null,
  deleted: false,
};
const okProfile: ProfileState = { active: true, departed: false, roleCount: 1 };
const pending = (): AccessRequestRow => ({
  id: ID,
  email: EMAIL,
  full_name: "Synthetic Person",
  status: "pending",
});

function world(w: World) {
  const invite = vi.fn(async (_email: string, _name: string) => {
    if (w.inviteError === "throw") throw new Error("smtp down: secret detail");
    return { error: w.inviteError ?? null };
  });
  const claims: unknown[] = [];
  const deps: DecideDeps = {
    now: () => NOW,
    loadRequest: async () =>
      w.loadError
        ? { data: null, error: new Error("db") }
        : { data: w.row && { ...w.row }, error: null },
    findProfileIdByEmail: async () =>
      w.lookupError
        ? { data: null, error: new Error("db") }
        : { data: w.profileId ?? null, error: null },
    getAuthAccount: async () =>
      w.account === "missing" || w.account === undefined
        ? { account: null, notFound: true, error: null }
        : w.account === "error"
          ? { account: null, notFound: false, error: new Error("auth down") }
          : { account: w.account, notFound: false, error: null },
    loadProfileState: async () =>
      w.profile === "error" || w.profile === undefined
        ? { data: null, error: new Error("db") }
        : { data: w.profile, error: null },
    // Same semantics as: UPDATE … WHERE id = ? AND status = 'pending' RETURNING id
    claimPending: async (id, expectedEmail, patch) => {
      w.beforeClaim?.(w);
      if (w.claimError) return { data: null, error: new Error("db") };
      if (!w.row || w.row.id !== id || w.row.email !== expectedEmail || w.row.status !== "pending")
        return { data: null, error: null };
      w.row.status = patch.status;
      claims.push(patch);
      return { data: { id }, error: null };
    },
    invite,
  };
  const run = (decision: "approved" | "declined", notes?: string) =>
    decideAccessRequestCore(deps, { id: ID, decision, notes, adminId: ADMIN });
  return { deps, invite, claims, run, w };
}

describe("access request decisions", () => {
  it("approves a brand-new person: records the decision, then invites once", async () => {
    const t = world({ row: pending(), profileId: null });
    expect(await t.run("approved", "  fine  ")).toEqual({ ok: true, outcome: "invited" });
    expect(t.claims).toEqual([
      {
        status: "approved",
        decided_at: NOW.toISOString(),
        decided_by: ADMIN,
        decision_notes: "fine",
      },
    ]);
    expect(t.invite).toHaveBeenCalledExactlyOnceWith(EMAIL, "Synthetic Person");
  });

  it("invites an imported placeholder record that has no sign-in account yet", async () => {
    const t = world({
      row: pending(),
      profileId: PROFILE,
      account: "missing",
      profile: { ...okProfile, roleCount: 0 },
    });
    expect(await t.run("approved")).toEqual({ ok: true, outcome: "invited" });
    expect(t.invite).toHaveBeenCalledTimes(1);
  });

  it("declines without sending or looking anyone up", async () => {
    const t = world({ row: pending(), lookupError: true });
    expect(await t.run("declined")).toEqual({ ok: true, outcome: "declined" });
    expect(t.w.row?.status).toBe("declined");
    expect(t.invite).not.toHaveBeenCalled();
  });

  it("a retry of a decided request changes nothing and sends nothing", async () => {
    const t = world({ row: pending(), profileId: null });
    await t.run("approved");
    expect(await t.run("approved")).toEqual({
      ok: false,
      reason: "already_decided",
      status: "approved",
    });
    expect(await t.run("declined")).toEqual({
      ok: false,
      reason: "already_decided",
      status: "approved",
    });
    expect(t.w.row?.status).toBe("approved");
    expect(t.claims).toHaveLength(1);
    expect(t.invite).toHaveBeenCalledTimes(1);
  });

  it("two admins approving at once: one winner, one invitation", async () => {
    const w: World = { row: pending(), profileId: null };
    const a = world(w);
    const b = world(w); // shares the same row
    const [ra, rb] = await Promise.all([a.run("approved"), b.run("approved")]);
    const results = [ra, rb];
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "already_decided")).toHaveLength(1);
    expect(a.invite.mock.calls.length + b.invite.mock.calls.length).toBe(1);
  });

  it("losing the race to a decline neither overwrites it nor invites", async () => {
    const t = world({
      row: pending(),
      profileId: null,
      beforeClaim: (w) => {
        if (w.row) w.row.status = "declined";
      },
    });
    expect(await t.run("approved")).toEqual({
      ok: false,
      reason: "already_decided",
      status: "declined",
    });
    expect(t.w.row?.status).toBe("declined");
    expect(t.invite).not.toHaveBeenCalled();
  });

  it("existing active member: approval recorded, no invitation", async () => {
    const t = world({ row: pending(), profileId: PROFILE, account: okAccount, profile: okProfile });
    expect(await t.run("approved")).toEqual({ ok: true, outcome: "already_registered" });
    expect(t.w.row?.status).toBe("approved");
    expect(t.invite).not.toHaveBeenCalled();
  });

  it("existing member who was invited but has not activated: no duplicate invitation", async () => {
    const t = world({
      row: pending(),
      profileId: PROFILE,
      account: { ...okAccount, confirmed: false, email: `  ${EMAIL.toUpperCase()} ` },
      profile: okProfile,
    });
    expect(await t.run("approved")).toEqual({ ok: true, outcome: "already_invited" });
    expect(t.invite).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<World>, string]>([
    ["email lookup unavailable", { lookupError: true }, "unavailable"],
    ["request read unavailable", { loadError: true }, "unavailable"],
    [
      "sign-in service unavailable",
      { profileId: PROFILE, account: "error", profile: okProfile },
      "unavailable",
    ],
    [
      "staff record unreadable",
      { profileId: PROFILE, account: okAccount, profile: "error" },
      "unavailable",
    ],
    [
      "account email differs",
      {
        profileId: PROFILE,
        account: { ...okAccount, email: "other@example.invalid" },
        profile: okProfile,
      },
      "account_mismatch",
    ],
    [
      "account has no email",
      { profileId: PROFILE, account: { ...okAccount, email: null }, profile: okProfile },
      "account_mismatch",
    ],
    [
      "inactive staff record",
      { profileId: PROFILE, account: okAccount, profile: { ...okProfile, active: false } },
      "account_inactive",
    ],
    [
      "departed staff record",
      { profileId: PROFILE, account: okAccount, profile: { ...okProfile, departed: true } },
      "account_inactive",
    ],
    [
      "inactive placeholder",
      { profileId: PROFILE, account: "missing", profile: { ...okProfile, active: false } },
      "account_inactive",
    ],
    [
      "no current role",
      { profileId: PROFILE, account: okAccount, profile: { ...okProfile, roleCount: 0 } },
      "account_inactive",
    ],
    [
      "banned account",
      {
        profileId: PROFILE,
        account: { ...okAccount, bannedUntil: "2027-01-01T00:00:00Z" },
        profile: okProfile,
      },
      "account_inactive",
    ],
    [
      "unreadable ban date",
      { profileId: PROFILE, account: { ...okAccount, bannedUntil: "soon" }, profile: okProfile },
      "account_inactive",
    ],
    [
      "deleted account",
      { profileId: PROFILE, account: { ...okAccount, deleted: true }, profile: okProfile },
      "account_inactive",
    ],
  ])("fails closed when %s: nothing recorded, nothing sent", async (_n, over, reason) => {
    const t = world({ row: pending(), ...over });
    expect(await t.run("approved")).toEqual({ ok: false, reason });
    expect(t.w.row?.status).toBe("pending");
    expect(t.claims).toHaveLength(0);
    expect(t.invite).not.toHaveBeenCalled();
  });

  it("an expired ban does not block an existing member", async () => {
    const t = world({
      row: pending(),
      profileId: PROFILE,
      account: { ...okAccount, bannedUntil: "2026-01-01T00:00:00Z" },
      profile: okProfile,
    });
    expect(await t.run("approved")).toEqual({ ok: true, outcome: "already_registered" });
  });

  it("a failed save reports unavailable and does not invite", async () => {
    const t = world({ row: pending(), profileId: null, claimError: true });
    expect(await t.run("approved")).toEqual({ ok: false, reason: "unavailable" });
    expect(t.invite).not.toHaveBeenCalled();
  });

  it("missing request", async () => {
    const t = world({ row: null });
    expect(await t.run("approved")).toEqual({ ok: false, reason: "not_found" });
  });

  it.each<[World["inviteError"], string]>([
    [{ status: 500 }, "send_failed"],
    ["throw", "send_failed"],
    [{ code: "email_exists", status: 422 }, "account_exists"],
  ])("invitation failure %j is reported as %s without backend text", async (inviteError, cause) => {
    const t = world({ row: pending(), profileId: null, inviteError });
    const res = await t.run("approved");
    expect(res).toEqual({ ok: true, outcome: "invite_failed", cause });
    const fb = describeDecision(res);
    expect(fb.tone).toBe("warning");
    expect(fb.message).not.toMatch(/smtp|secret|example\.invalid/);
    // The approval stands; a retry must not send again.
    expect(await t.run("approved")).toMatchObject({ ok: false, reason: "already_decided" });
    expect(t.invite).toHaveBeenCalledTimes(1);
  });

  it("feedback tells 'invited, awaiting activation' apart from 'already registered'", () => {
    const invited = describeDecision({ ok: true, outcome: "already_invited" }).message;
    const registered = describeDecision({ ok: true, outcome: "already_registered" }).message;
    expect(invited).toMatch(/already been invited/);
    expect(registered).toMatch(/already has an active account/);
    expect(invited).not.toBe(registered);
    expect(describeDecision({ ok: true, outcome: "declined" }).message).toMatch(/Nothing was sent/);
  });
});

describe("service-role adapter", () => {
  function client(
    over: {
      user?: Record<string, unknown> | null;
      authError?: { status?: number; code?: string };
    } = {},
  ) {
    const calls: Array<[string, ...unknown[]]> = [];
    const builder = (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "update", "eq"]) {
        b[m] = (...a: unknown[]) => (calls.push([`${table}.${m}`, ...a]), b);
      }
      b["maybeSingle"] = async () => ({ data: { id: ID }, error: null });
      return b;
    };
    const admin = {
      from: builder,
      rpc: vi.fn(async () => ({ data: PROFILE, error: null })),
      auth: {
        admin: {
          getUserById: vi.fn(async () =>
            over.authError
              ? { data: { user: null }, error: over.authError }
              : { data: { user: over.user ?? null }, error: null },
          ),
          inviteUserByEmail: vi.fn(async () => ({ error: null })),
        },
      },
    } satisfies AdminClientLike;
    return { admin, calls };
  }

  it("claims only pending rows, in one update that returns the winner", async () => {
    const { admin, calls } = client();
    const patch = {
      status: "approved" as const,
      decided_at: NOW.toISOString(),
      decided_by: ADMIN,
      decision_notes: null,
    };
    await supabaseDecideDeps(admin).claimPending(ID, EMAIL, patch);
    expect(calls).toEqual([
      ["access_requests.update", patch],
      ["access_requests.eq", "id", ID],
      ["access_requests.eq", "status", "pending"],
      ["access_requests.eq", "email", EMAIL],
      ["access_requests.select", "id"],
    ]);
  });

  it("uses the service-only exact email lookup", async () => {
    const { admin } = client();
    expect(await supabaseDecideDeps(admin).findProfileIdByEmail(EMAIL)).toEqual({
      data: PROFILE,
      error: null,
    });
    expect(admin.rpc).toHaveBeenCalledWith("find_profile_id_by_email", { p_email: EMAIL });
  });

  it("only a definite 'no such account' counts as a placeholder; other errors do not", async () => {
    const missing = await supabaseDecideDeps(
      client({ authError: { status: 404, code: "user_not_found" } }).admin,
    ).getAuthAccount(PROFILE);
    expect(missing).toMatchObject({ notFound: true, error: null });
    const down = await supabaseDecideDeps(
      client({ authError: { status: 503 } }).admin,
    ).getAuthAccount(PROFILE);
    expect(down.notFound).toBe(false);
    expect(down.error).toBeTruthy();
    const empty = await supabaseDecideDeps(client({ user: null }).admin).getAuthAccount(PROFILE);
    expect(empty.notFound).toBe(false);
    expect(empty.error).toBeTruthy();
  });

  it("never treats a generic gateway 404 as proof of a missing account", async () => {
    const { admin } = client({ authError: { status: 404 } });
    expect((await supabaseDecideDeps(admin).getAuthAccount(PROFILE)).notFound).toBe(false);
  });

  it("reads an unconfirmed invited account as not confirmed", async () => {
    const r = await supabaseDecideDeps(
      client({
        user: { email: EMAIL, invited_at: "2026-12-01T00:00:00Z", email_confirmed_at: null },
      }).admin,
    ).getAuthAccount(PROFILE);
    expect(r.account).toEqual({
      email: EMAIL,
      confirmed: false,
      invited: true,
      bannedUntil: null,
      deleted: false,
    });
  });
});

describe("one request and one staff identity", () => {
  it.each([
    [true, true, "activated"],
    [false, true, "awaiting_activation"],
    [false, false, "unavailable"],
  ] as const)(
    "checks history without sending or deciding, confirmed=%s invited=%s",
    async (confirmed, invited, expected) => {
      const t = world({
        row: { ...pending(), status: "approved" },
        profileId: PROFILE,
        account: { ...okAccount, confirmed, invited },
        profile: okProfile,
      });
      expect(await checkRequestAccount(t.deps, ID)).toBe(expected);
      expect(t.invite).not.toHaveBeenCalled();
      expect(t.claims).toHaveLength(0);
    },
  );
  it("leaves a changed address for review", async () => {
    const t = world({
      row: pending(),
      beforeClaim(w) {
        if (w.row) w.row.email = "changed@example.invalid";
      },
    });
    expect(await t.run("approved")).toEqual({ ok: false, reason: "unavailable" });
    expect(t.invite).not.toHaveBeenCalled();
    expect(t.claims).toHaveLength(0);
  });
  it("does not issue a new invite when a role exists but the sign-in account cannot be verified", async () => {
    const t = world({ row: pending(), profileId: PROFILE, profile: okProfile, account: "missing" });
    expect(await t.run("approved")).toEqual({ ok: false, reason: "unavailable" });
    expect(t.invite).not.toHaveBeenCalled();
    expect(t.claims).toHaveLength(0);
  });
  it("distinguishes unlinked requests, with no advice to destroy history", async () => {
    const t = world({ row: pending() });
    expect(await checkRequestAccount(t.deps, ID)).toBe("no_link");
    const warning = describeDecision({ ok: true, outcome: "invite_failed", cause: "send_failed" });
    expect(warning.message).not.toMatch(/delete|remove|request again/i);
    expect(t.invite).not.toHaveBeenCalled();
  });
});
