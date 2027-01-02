import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { AppShell } from "@/components/app-shell";
import { Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated")({
  // Supabase stores the session in localStorage, which is not available on
  // the server. Rendering this gate on the server makes every hard refresh
  // look "signed out" until the client hydrates, and any protected serverFn
  // loaders below run unauthenticated and 401. Client-render the subtree.
  ssr: false,
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { isAuthenticated, loading, membership, refreshRoles, signOut } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      void navigate({ to: "/login" });
    }
  }, [loading, isAuthenticated, navigate]);

  if (loading || !isAuthenticated) {
    return (
      <div className="safe-page flex min-h-dvh items-center justify-center bg-muted/30">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Stethoscope className="h-8 w-8 animate-pulse text-primary" />
          <p className="text-sm">Loading…</p>
        </div>
      </div>
    );
  }

  if (membership !== "active") {
    const unavailable = membership === "unavailable";
    return (
      <div className="safe-page flex min-h-dvh items-center justify-center bg-muted/30">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>
              {unavailable ? "Could not verify your access" : "Staff access required"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p role="alert" className="text-sm text-muted-foreground">
              {unavailable
                ? "Your sign-in succeeded, but staff access could not be checked. No rota information has been loaded."
                : "This account does not currently have verified active staff access. Contact your rota coordinator if you believe this is incorrect."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void refreshRoles()}>Check access again</Button>
              <Button
                variant="outline"
                onClick={() =>
                  void signOut().catch(() =>
                    toast.error("Sign-out could not be confirmed. Close this tab and try again."),
                  )
                }
              >
                Sign out
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
