// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { Route } from "./admin.access-requests";

const calls = vi.hoisted(() => ({
  list: vi.fn(),
  decide: vi.fn(),
  check: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: <T,>(fn: T) => fn }));
vi.mock("@/features/access-requests/admin-access-requests.functions", () => ({
  listAccessRequests: calls.list,
  checkAccessAccount: calls.check,
  decideAccessRequest: calls.decide,
  deleteAccessRequest: calls.remove,
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

const Page = Route.options.component as ComponentType;
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  return client;
}
function row(index = 1, status = "pending") {
  return {
    id: String(index),
    full_name: "Example " + index,
    email: "person" + index + "@example.invalid",
    status,
    created_at: "2026-12-15T09:00:00Z",
    decided_at: status !== "pending" ? "2026-12-15T10:00:00Z" : null,
    message: null,
    decision_notes: null,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(cleanup);
describe("merged staff access review", () => {
  it("checks an existing invitation from history without deciding or sending", async () => {
    calls.list.mockResolvedValue({ requests: [row(1, "approved")] });
    calls.check.mockResolvedValue("awaiting_activation");
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Check account" }));
    expect(await screen.findByText(/Awaiting activation/)).toBeTruthy();
    expect(calls.check).toHaveBeenCalledWith({ data: { id: "1" } });
    expect(calls.decide).not.toHaveBeenCalled();
    expect(calls.remove).not.toHaveBeenCalled();
  });
  it("records an optional note once and moves the request to history", async () => {
    calls.list
      .mockResolvedValueOnce({ requests: [row()] })
      .mockResolvedValue({ requests: [row(1, "approved")] });
    calls.decide.mockResolvedValue({ ok: true, outcome: "already_invited" });
    mount();
    fireEvent.click(await screen.findByText(/Add an administrator note/));
    fireEvent.change(screen.getByLabelText("Decision note for Example 1"), {
      target: { value: "   Checked   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Approved")).toBeTruthy();
    expect(calls.decide).toHaveBeenCalledExactlyOnceWith({
      data: { id: "1", decision: "approved", notes: "Checked" },
    });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(calls.check).not.toHaveBeenCalled();
  });
  it("finds an older record and filters history by outcome", async () => {
    calls.list.mockResolvedValue({
      requests: [
        ...Array.from({ length: 210 }, (_, i) => row(i + 1, "approved")),
        row(211, "declined"),
      ],
    });
    mount();
    const search = await screen.findByLabelText(/Find a request/);
    expect(screen.queryByText("Example 211")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Example 11")).toBeTruthy();
    fireEvent.change(search, { target: { value: "PERSON211@" } });
    expect(screen.getByText("Example 211")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter decision history"), {
      target: { value: "approved" },
    });
    expect(screen.getByText("No matching decisions.")).toBeTruthy();
  });
  it("blocks decisions on a stale list and lets the admin retry", async () => {
    calls.list
      .mockResolvedValueOnce({ requests: [row()] })
      .mockRejectedValueOnce(new Error("failed"))
      .mockResolvedValue({ requests: [row()] });
    mount();
    const approve = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    const retry = await screen.findByRole("button", { name: /Retry/ });
    expect(approve.hasAttribute("disabled")).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(approve.hasAttribute("disabled")).toBe(false));
    expect(calls.decide).not.toHaveBeenCalled();
  });
});
