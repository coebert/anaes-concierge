// Synthetic people only.
import { describe, expect, it } from "vitest";
import {
  buildIdentityIndex,
  needsCoordinatorConfirmation,
  planStaffRow,
  readRowPerson,
  resolvePerson,
  type SourcePerson,
} from "./person-identity";

const person = (id: string, ext: string | null, name: string, email: string) => ({
  id,
  clwrota_external_id: ext,
  full_name: name,
  email,
});
const directory = [
  person("old-sas", "100", "Dr Alex Sample", "alex@example.test"),
  person("new-st1", "200", "Dr Blair Example", "blair@example.test"),
  person("unlinked", null, "Dr Casey Unlinked", "casey@example.test"),
];
const index = buildIdentityIndex(directory);
const source = (o: Partial<SourcePerson>): SourcePerson => ({
  stableId: null,
  hasOtherId: false,
  email: null,
  name: null,
  ...o,
});
const who = (o: Partial<SourcePerson>) => resolvePerson(source(o), index);

describe("rota and leave rows: who is this?", () => {
  it("the stable CLWRota ID wins over a reused email and name", () => {
    expect(who({ stableId: "200", email: "alex@example.test", name: "Alex Sample" })).toEqual({
      matched: true,
      id: "new-st1",
      via: "stable_id",
      emailElsewhere: true,
    });
  });

  it("an unknown or conflicting ID is never replaced by an email or name match", () => {
    expect(who({ stableId: "999", email: "alex@example.test" })).toEqual({
      matched: false,
      reason: "conflicting_id",
    });
    expect(who({ stableId: "999", name: "Dr Alex Sample" })).toEqual({
      matched: false,
      reason: "conflicting_id",
    });
    expect(who({ stableId: "999", email: "casey@example.test" })).toEqual({
      matched: false,
      reason: "unknown_id",
    });
  });

  it("an ID held by two records is left for review", () => {
    const twice = buildIdentityIndex([
      person("a", "7", "A One", "a@example.test"),
      person("b", " 7 ", "B Two", "b@example.test"),
    ]);
    expect(resolvePerson(source({ stableId: "7" }), twice)).toEqual({
      matched: false,
      reason: "duplicate_id",
    });
  });

  it("identifiers from another namespace are not matched against the stable ID", () => {
    const row = {
      person: { esr_employee_number: "100", email: "alex@example.test", rota_name: "Alex Sample" },
    };
    expect(resolvePerson(readRowPerson(row), index)).toEqual({
      matched: false,
      reason: "unrecognised_id",
    });
  });

  it("email or name is used only with no ID, and only when unambiguous and consistent", () => {
    expect(who({ email: "CASEY@example.test", name: "Dr Casey Unlinked" })).toMatchObject({
      matched: true,
      id: "unlinked",
    });
    expect(who({ name: "Casey Unlinked [Non-SAG]" })).toMatchObject({ id: "unlinked" });
    expect(who({ email: "alex@example.test", name: "Blair Example" })).toEqual({
      matched: false,
      reason: "conflicting_evidence",
    });
    expect(who({ email: "stranger@example.test", name: "Alex Sample" })).toEqual({
      matched: false,
      reason: "conflicting_evidence",
    });
    const namesakes = buildIdentityIndex([
      person("a", null, "Sam Twin", "a@example.test"),
      person("b", null, "Sam Twin", "b@example.test"),
    ]);
    expect(resolvePerson(source({ name: "Sam Twin" }), namesakes)).toEqual({
      matched: false,
      reason: "ambiguous",
    });
  });
});

describe("staff import: identity is never transferred", () => {
  const plan = (o: Partial<SourcePerson>, dup: string[] = []) =>
    planStaffRow(source(o), index, new Set(dup));

  it("keeps a different stored ID", () => {
    expect(plan({ stableId: "999", email: "alex@example.test", name: "Alex Sample" })).toEqual({
      action: "review",
      reason: "conflicting_id",
    });
  });

  it("never copies a changed email across", () => {
    expect(plan({ stableId: "100", email: "new@example.test", name: "Alex Sample" })).toEqual({
      action: "update",
      id: "old-sas",
      linkStableId: false,
      emailDiffers: true,
    });
    expect(plan({ stableId: "100", email: "new@example.test", name: "Dana Other" })).toEqual({
      action: "review",
      reason: "conflicting_evidence",
    });
  });

  it("links an ID only onto a record that has none, with matching email and surname", () => {
    expect(plan({ stableId: "300", email: "casey@example.test", name: "Casey Unlinked" })).toEqual({
      action: "update",
      id: "unlinked",
      linkStableId: true,
      emailDiffers: false,
    });
  });

  it("does not create a second record beside an unlinked namesake", () => {
    expect(plan({ stableId: "300", email: "other@example.test", name: "Casey Unlinked" })).toEqual({
      action: "review",
      reason: "conflicting_evidence",
    });
  });

  it("holds an ID the report gives to two different emails", () => {
    expect(plan({ stableId: "100", email: "alex@example.test" }, ["100"])).toEqual({
      action: "review",
      reason: "duplicate_id",
    });
  });
});

describe("inactive or departed people", () => {
  it("needs confirmation when inactive, or after the leaving date", () => {
    expect(needsCoordinatorConfirmation({ active: false }, "2031-01-01")).toBe(true);
    expect(
      needsCoordinatorConfirmation({ active: true, left_at: "2030-12-31" }, "2031-01-01"),
    ).toBe(true);
    expect(
      needsCoordinatorConfirmation({ active: true, left_at: "2031-01-01" }, "2031-01-01"),
    ).toBe(false);
  });
});
