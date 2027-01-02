// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
const { auth, navigate, recheck, signOut } = vi.hoisted(() => ({
  auth: vi.fn(),
  navigate: vi.fn(),
  recheck: vi.fn(async () => {}),
  signOut: vi.fn(async () => {}),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => navigate,
  Outlet: () => <div>Private rota data</div>,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: auth }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>Private navigation{children}</div>,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
import { Route } from "./_authenticated";
const Layout = (Route as unknown as { options: { component: () => ReactNode } }).options.component;
const configure = (membership: string, loading = false, isAuthenticated = true) =>
  auth.mockReturnValue({ membership, loading, isAuthenticated, refreshRoles: recheck, signOut });
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());
describe("authenticated layout staff membership", () => {
  it.each(["not_member", "unavailable"])(
    "does not mount private UI when membership is %s",
    (membership) => {
      configure(membership);
      render(<Layout />);
      expect(screen.queryByText("Private navigation")).toBeNull();
      expect(screen.queryByText("Private rota data")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Check access again" }));
      expect(recheck).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
      expect(signOut).toHaveBeenCalledOnce();
    },
  );
  it("keeps private UI unmounted when membership is being checked", () => {
    configure("checking", true);
    render(<Layout />);
    expect(screen.queryByText("Private rota data")).toBeNull();
  });
  it("mounts authorized content only after the active gate opens", () => {
    configure("active");
    render(<Layout />);
    expect(screen.getByText("Private rota data")).toBeTruthy();
  });
});
