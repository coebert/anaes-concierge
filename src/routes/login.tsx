import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { googleSignInSurface } from "@/lib/google-sign-in";
import { useAuth } from "@/lib/auth-context";
import { getRememberMe, setRememberMe } from "@/lib/remember-me";
import { listMyPasskeys } from "@/features/passkeys/passkeys.functions";
import {
  OfferPasskeyRegistration,
  shouldOfferPasskey,
} from "@/components/offer-passkey-registration";
import { PasskeyLoginButton } from "@/components/passkey-login-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { AppLogo } from "@/components/app-logo";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [{ title: "Sign in — Salisbury Anaesthetics Rota" }],
  }),
  component: LoginPage,
});

const schema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(6).max(128),
});

function LoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(() => getRememberMe());
  const [busy, setBusy] = useState(false);
  const [offerPasskey, setOfferPasskey] = useState(false);

  const listPk = useServerFn(listMyPasskeys);
  const [googleSurface, setGoogleSurface] = useState<ReturnType<typeof googleSignInSurface> | null>(
    null,
  );

  useEffect(() => {
    setGoogleSurface(googleSignInSurface(window.location.href, window.parent !== window));
  }, []);

  useEffect(() => {
    // OAuth providers may return a failure instead of a session. Never render
    // or record raw provider messages, codes, tokens or callback URLs.
    const u = new URL(window.location.href);
    if (u.searchParams.has("error") || new URLSearchParams(u.hash.slice(1)).has("error")) {
      toast.error(
        "Google sign-in was not completed. Try again, or use your existing email and password.",
      );
    }
  }, []);

  useEffect(() => {
    if (!loading && isAuthenticated && !offerPasskey) {
      void navigate({ to: "/" });
    }
  }, [loading, isAuthenticated, navigate, offerPasskey]);

  const goHome = () => {
    setOfferPasskey(false);
    void navigate({ to: "/" });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setBusy(true);
    setRememberMe(remember);
    try {
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      if (error) {
        // A dropped connection comes back as an error result (status 0 /
        // retryable fetch error), not a throw — give the same friendly text.
        const retryable =
          error.name === "AuthRetryableFetchError" ||
          (error as { status?: number }).status === 0 ||
          /failed to fetch|network/i.test(error.message);
        toast.error(
          retryable
            ? "Couldn't reach the sign-in service. Check your connection and try again."
            : error.message,
        );
        return;
      }
      // Passkey offer is optional — never block sign-in if the check fails.
      let offer = false;
      try {
        offer = await shouldOfferPasskey(listPk);
      } catch {
        offer = false;
      }
      if (offer) setOfferPasskey(true);
      else void navigate({ to: "/" });
    } catch {
      toast.error("Couldn't reach the sign-in service. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    if (!googleSurface || googleSurface.mode === "standalone") return;
    setBusy(true);
    setRememberMe(remember);
    let redirecting = false;
    try {
      if (googleSurface.mode === "supabase") {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: googleSurface.callback },
        });
        if (error || !data.url) {
          toast.error(
            "Google sign-in could not start. Try again, or use your existing email and password.",
          );
          return;
        }
        redirecting = true;
        return;
      }
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: googleSurface.callback,
      });
      if (result.error) {
        toast.error(result.error.message ?? "Google sign-in failed");
        return;
      }
      if (result.redirected) {
        redirecting = true; // page is navigating away; keep the button busy
        return;
      }
      void navigate({ to: "/" });
    } catch {
      toast.error("Couldn't start Google sign-in. Check your connection and try again.");
    } finally {
      if (!redirecting) setBusy(false);
    }
  };

  return (
    <div className="safe-page flex min-h-dvh items-center justify-center bg-muted/30">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2 text-center">
          <AppLogo className="mx-auto h-14 w-14 rounded-xl" />
          <CardTitle className="text-2xl">Salisbury Anaesthetics Rota</CardTitle>
          <CardDescription>Sign in to manage and view the department rota.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {offerPasskey ? (
            <OfferPasskeyRegistration onDone={goHome} />
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="username webauthn"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <Link
                      to="/reset-password"
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Forgot?
                    </Link>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password webauthn"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="remember"
                    checked={remember}
                    onCheckedChange={(v) => setRemember(v === true)}
                  />
                  <Label htmlFor="remember" className="text-sm font-normal cursor-pointer">
                    Keep me signed in
                  </Label>
                </div>
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? "Signing in…" : "Sign in"}
                </Button>
              </form>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">or</span>
                </div>
              </div>

              {googleSurface?.mode === "standalone" ? (
                <>
                  <Button asChild variant="outline" className="w-full">
                    <a href={googleSurface.callback} target="_blank" rel="noopener noreferrer">
                      Open sign-in in a new tab
                    </a>
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Use a standalone tab for Google sign-in. You can use your existing email and
                    password here.
                  </p>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleGoogle}
                  disabled={busy || !googleSurface}
                >
                  Continue with Google
                </Button>
              )}

              <PasskeyLoginButton
                email={email}
                disabled={busy}
                onSuccess={() => {
                  setRememberMe(remember);
                  void navigate({ to: "/" });
                }}
              />

              <p className="text-center text-sm text-muted-foreground">
                Need access?{" "}
                <Link to="/signup" className="font-medium text-foreground hover:underline">
                  Request access
                </Link>
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
