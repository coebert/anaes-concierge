// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import DepartmentPlanning from "./DepartmentPlanning";
const { compute, directory } = vi.hoisted(() => ({
  compute: vi.fn(async () => ({ days: [] })),
  directory: vi.fn(async () => []),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "test-coordinator" } }) }));
vi.mock("@/lib/paged-select", () => ({ pagedSelect: directory }));
vi.mock("@/features/audit/robustness", () => ({ computeRobustness: compute }));
vi.mock("@/components/StaffingOutlook", () => ({ default: () => <div>Seven-day details</div> }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe("on-demand coordinator staffing outlook", () => {
  it("does not start heavy staffing reads until the clinician opens it", async () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <DepartmentPlanning today="2027-01-02" />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("link", { name: "Cover planning" })).toBeTruthy();
    expect(screen.queryByText("Seven-day details")).toBeNull();
    expect(compute).not.toHaveBeenCalled();
    expect(directory).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "Show seven-day staffing outlook" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    await waitFor(() => expect(compute).toHaveBeenCalledTimes(1));
    expect(directory).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Seven-day details")).toBeTruthy();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Hide seven-day staffing outlook" }));
    expect(screen.queryByText("Seven-day details")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });
});
