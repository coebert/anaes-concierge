import { describe, expect, it } from "vitest";
import { googleSignInSurface } from "./google-sign-in";

describe("Google OAuth hosting surface", () => {
  it("uses the current Supabase identity provider on standalone Base44 staging", () => {
    expect(
      googleSignInSurface("https://branch.imported.base44-preview.app/login?next=evil", false),
    ).toEqual({ mode: "supabase", callback: "https://branch.imported.base44-preview.app/login" });
  });
  it("uses the current Supabase identity provider on Base44's hosted app", () => {
    expect(googleSignInSurface("https://rota.base44.app/login", false).mode).toBe("supabase");
  });
  it("requires standalone Google sign-in when the Base44 editor embeds the app", () => {
    expect(googleSignInSurface("https://branch.imported.base44-preview.app/login", true).mode).toBe(
      "standalone",
    );
  });
  it.each([
    "https://rota.lovable.app/login",
    "https://original.custom.example/login",
    "https://rota.base44.app.attacker.example/login",
    "http://rota.base44.app/login",
  ])("does not silently switch the provider on other surfaces: %s", (url) =>
    expect(googleSignInSurface(url, false).mode).toBe("lovable"),
  );
});
