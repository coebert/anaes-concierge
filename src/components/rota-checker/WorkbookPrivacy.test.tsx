// @vitest-environment jsdom
import { cleanup, render, renderHook, act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import { useRotaChecker } from "@/hooks/useRotaChecker";
import { Route } from "@/routes/_authenticated/rota-checker";

const identity = vi.hoisted(() => ({ user: { id: "first" } as { id: string } | null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => identity }));
vi.mock("@/components/rota-checker/RotaChecker", () => ({
  default: () => <input aria-label="Temporary workbook" />,
}));
const Page = Route.options.component as ComponentType;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  identity.user = { id: "first" };
});

it("never reuses a workbook across user identities, logout or history restoration", () => {
  const screen = render(<Page />);
  const input = () => screen.getByRole("textbox") as HTMLInputElement;
  input().value = "private fixture";
  identity.user = { id: "second" };
  screen.rerender(<Page />);
  expect(input().value).toBe("");
  input().value = "restored fixture";
  act(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  expect(input().value).toBe("");
  identity.user = null;
  screen.rerender(<Page />);
  expect(screen.queryByRole("textbox")).toBeNull();
});
function fakeWorker() {
  return {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: null as Worker["onmessage"],
    onerror: null as Worker["onerror"],
  };
}
it("closing the checker rejects pending work and blocks late file reads from starting a new worker", async () => {
  vi.stubGlobal("Worker", class {});
  const w = fakeWorker(),
    build = vi.fn(() => w as unknown as Worker);
  const { result, unmount } = renderHook(() => useRotaChecker(build));
  const run = result.current.run;
  let pending!: Promise<unknown>;
  act(() => {
    pending = run("load");
  });
  const rejected = expect(pending).rejects.toThrow(/closed/);
  unmount();
  await rejected;
  expect(w.terminate).toHaveBeenCalledTimes(1);
  await expect(run("load")).rejects.toThrow(/closed/);
  expect(build).toHaveBeenCalledTimes(1);
});
it("dropping an old workbook prevents late events from closing its replacement", async () => {
  vi.stubGlobal("Worker", class {});
  const prior = fakeWorker(),
    current = fakeWorker();
  let count = 0;
  const { result } = renderHook(() =>
    useRotaChecker(() => (count++ ? current : prior) as unknown as Worker),
  );
  let pending!: Promise<unknown>;
  act(() => {
    pending = result.current.run("load");
  });
  const rejected = expect(pending).rejects.toThrow(/cancelled/);
  act(() => result.current.cancel());
  await rejected;
  act(() => {
    pending = result.current.run("demo");
  });
  const listener = prior.onerror as unknown as () => void;
  act(() => listener());
  expect(current.terminate).not.toHaveBeenCalled();
  const reply = current.onmessage as unknown as (event: MessageEvent) => void;
  act(() => reply(new MessageEvent("message", { data: { id: 2, ok: true, result: "new" } })));
  await expect(pending).resolves.toBe("new");
});
