// @vitest-environment jsdom
/**
 * UI tests for the leave request dialog with a half-day range that
 * spans a week boundary (Fri PM → Mon AM).
 *
 * Includes validation, overlap review and retry paths. Uses synthetic staff.
 *
 * The Radix Select is stubbed with native <select> so userEvent can
 * change values deterministically in jsdom.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { act, fireEvent, render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// ---- Mocks (hoisted) -------------------------------------------------------

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
  },
}));

// Auth: fake user id.
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-1" } }),
}));

// notifyLeaveSubmitted is invoked after insert — turn it into a no-op.
vi.mock("@/features/leave/leave-notifications.functions", () => ({
  notifyLeaveSubmitted: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => vi.fn(async () => ({})),
}));

// Capture insert payload; also stub computeLeaveConflicts.
const insertSpy = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (_t: string) => ({
      insert: (row: unknown) => {
        const result = insertSpy(row);
        return {
          select: () => ({
            maybeSingle: async () => result ?? { data: { id: "L1" }, error: null },
          }),
        };
      },
    }),
  },
}));
vi.mock("@/features/leave/leave-utils", async () => {
  const actual = await vi.importActual<typeof import("@/features/leave/leave-utils")>(
    "@/features/leave/leave-utils",
  );
  return { ...actual, computeLeaveConflicts: vi.fn(async () => []) };
});

// Replace Radix Select with a native <select> so userEvent.selectOptions
// works reliably in jsdom. Children are <SelectItem value>label — flatten
// them into <option>s.
vi.mock("@/components/ui/select", () => {
  const Select = ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
  }) => {
    const options: React.ReactNode[] = [];
    const collect = (nodes: React.ReactNode) => {
      React.Children.forEach(nodes, (child) => {
        if (!React.isValidElement(child)) return;
        const el = child as React.ReactElement<{ value?: string; children?: React.ReactNode }>;
        if (el.props && "value" in el.props) {
          options.push(
            <option key={el.props.value} value={el.props.value}>
              {el.props.children}
            </option>,
          );
        } else if (el.props && el.props.children) {
          collect(el.props.children);
        }
      });
    };
    collect(children);
    return (
      <select
        data-testid="mock-select"
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      >
        {options}
      </select>
    );
  };
  const passthrough = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return {
    Select,
    SelectTrigger: passthrough,
    SelectValue: passthrough,
    SelectContent: passthrough,
    SelectItem: passthrough,
  };
});

// ---- Import after mocks ----------------------------------------------------

import { computeLeaveConflicts, type LeaveConflict } from "@/features/leave/leave-utils";
import { LeaveRequestDialog } from "@/components/leave-request-dialog";

// ---- Helpers ---------------------------------------------------------------

const FRI = "2026-01-09";
const MON = "2026-01-12";

function getSelects() {
  // Order in the DOM: [type, half-day-start, half-day-end].
  const selects = screen.getAllByTestId("mock-select") as HTMLSelectElement[];
  return { typeSel: selects[0], startSel: selects[1], endSel: selects[2] };
}

// The <Label> in shadcn/ui is not always associated with the sibling
// Input via htmlFor. Fall back to querying inputs directly by type.
function fallbackDateInputs() {
  const inputs = Array.from(document.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
  return { start: inputs[0], end: inputs[1] };
}

async function setDatesResilient(startVal: string, endVal: string) {
  const { start, end } = fallbackDateInputs();
  // Programmatic assign is more reliable than typing into a date input in jsdom.
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  nativeSetter.call(start, startVal);
  start.dispatchEvent(new Event("input", { bubbles: true }));
  start.dispatchEvent(new Event("change", { bubbles: true }));
  nativeSetter.call(end, endVal);
  end.dispatchEvent(new Event("input", { bubbles: true }));
  end.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  toastError.mockClear();
  toastSuccess.mockClear();
  insertSpy.mockReset();
  vi.mocked(computeLeaveConflicts).mockReset().mockResolvedValue([]);
});
afterEach(() => cleanup());

describe("LeaveRequestDialog — week-boundary half-day range", () => {
  it("Fri (PM only) → Mon (AM only) shows the working-days confirmation and inserts with pm/am markers", async () => {
    const user = userEvent.setup();
    render(<LeaveRequestDialog open onOpenChange={() => {}} onSubmitted={() => {}} />);

    await setDatesResilient(FRI, MON);

    const { startSel, endSel } = getSelects();
    await user.selectOptions(startSel, "pm");
    await user.selectOptions(endSel, "am");

    // Confirmation of the working-day count is visible.
    const confirm = await screen.findByText(/Estimated/i);
    expect(confirm.textContent ?? "").toMatch(/1\s*working day/i);
    await user.click(screen.getByRole("button", { name: "Check dates" }));
    expect(insertSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /submit request/i }));

    // Insert called exactly once with the correct half-day mapping.
    expect(insertSpy).toHaveBeenCalledTimes(1);
    const payload = insertSpy.mock.calls[0][0] as {
      start_date: string;
      end_date: string;
      half_day_start: string | null;
      half_day_end: string | null;
    };
    expect(payload.start_date).toBe(FRI);
    expect(payload.end_date).toBe(MON);
    expect(payload.half_day_start).toBe("pm");
    expect(payload.half_day_end).toBe("am");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("turns an impossible PM to AM range into an explicit single-day choice", async () => {
    const user = userEvent.setup();
    render(<LeaveRequestDialog open onOpenChange={() => {}} />);
    await setDatesResilient(FRI, MON);
    const { startSel, endSel } = getSelects();
    await user.selectOptions(startSel, "pm");
    await user.selectOptions(endSel, "am");
    fireEvent.change(screen.getByLabelText("End date"), { target: { value: FRI } });
    expect(screen.getByRole("alert").textContent).toMatch(/choose full day/i);
    await user.click(screen.getByRole("button", { name: "Check dates" }));
    expect(computeLeaveConflicts).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
    await user.click(screen.getByRole("radio", { name: "PM only" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("shows reversed dates inline and blocks checking", async () => {
    render(<LeaveRequestDialog open onOpenChange={() => {}} />);
    await setDatesResilient(MON, FRI);
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /end date must be on or after start date/i,
    );
    expect(
      (screen.getByRole("button", { name: "Check dates" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(insertSpy).not.toHaveBeenCalled();
  });
});

function start() {
  const user = userEvent.setup();
  render(<LeaveRequestDialog open onOpenChange={() => {}} />);
  fireEvent.change(screen.getByLabelText("Start date"), { target: { value: MON } });
  return user;
}
const button = (name: string) => screen.getByRole("button", { name });
const check = vi.mocked(computeLeaveConflicts);
describe("Review a leave request", () => {
  it.each([
    ["Full day", null, null],
    ["AM only", null, "am"],
    ["PM only", "pm", null],
  ] as const)(
    "maps %s into the same dates and markers for review and submission",
    async (label, first, last) => {
      const user = start();
      expect((screen.getByLabelText("End date") as HTMLInputElement).value).toBe(MON);
      await user.click(screen.getByRole("radio", { name: label }));
      await user.click(button("Check dates"));
      expect(check).toHaveBeenCalledWith("user-1", MON, MON, first, last);
      expect(insertSpy).not.toHaveBeenCalled();
      await user.click(button("Submit request"));
      expect(insertSpy).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          start_date: MON,
          end_date: MON,
          half_day_start: first,
          half_day_end: last,
          conflict_notes: null,
        }),
      );
    },
  );
  it("ignores an old check that resolves after the selected half changes", async () => {
    let resolve!: (rows: LeaveConflict[]) => void;
    check.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const user = start();
    await user.click(button("Check dates"));
    await user.click(screen.getByRole("radio", { name: "PM only" }));
    await user.click(button("Check dates"));
    await act(async () =>
      resolve([{ type: "rota_assignment", date: MON, duty: "Stale assignment", session: "am" }]),
    );
    expect(screen.queryByText(/Stale assignment/)).toBeNull();
    await user.click(button("Submit request"));
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ half_day_start: "pm", conflict_notes: null }),
    );
  });
  it("shows the handover and colleague's half, then requires a new check for changed dates", async () => {
    check.mockResolvedValueOnce([
      {
        type: "rota_assignment",
        session: "night",
        date: "2026-01-11",
        carryIn: true,
        duty: "SHO on call",
      },
      { type: "other_leave", session: "pm", date: MON, staffName: "A Colleague" },
    ]);
    const user = start();
    await user.click(button("Check dates"));
    expect(screen.getAllByText(/Check morning handover/).length).toBeGreaterThan(0);
    expect(screen.getByText(/PM · A Colleague/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: FRI } });
    expect(screen.queryByRole("button", { name: "Submit request" })).toBeNull();
    expect((screen.getByLabelText("End date") as HTMLInputElement).value).toBe(FRI);
    expect(insertSpy).not.toHaveBeenCalled();
  });
  it("offers retry without sending or implying no overlap on a failed read", async () => {
    check.mockRejectedValueOnce(Error("offline"));
    const user = start();
    await user.click(button("Check dates"));
    expect(screen.queryByText(/No overlap found/)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/incomplete/);
    await user.click(button("Retry check"));
    expect(button("Submit request")).toBeTruthy();
    expect(insertSpy).not.toHaveBeenCalled();
  });
  it("preserves the coordinator review route and records incomplete checks", async () => {
    check.mockRejectedValueOnce(Error("offline"));
    const user = start();
    await user.click(button("Check dates"));
    await user.click(button("Send for review"));
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ conflict_notes: expect.stringMatching(/not verified/) }),
    );
  });
  it("checks the date prefilled from My rota and keeps weekend duty checks available", async () => {
    const user = userEvent.setup();
    render(<LeaveRequestDialog open initialDate="2026-01-10" onOpenChange={() => {}} />);
    expect(screen.getByText(/Estimated 0 working days/)).toBeTruthy();
    await user.click(button("Check dates"));
    expect(check).toHaveBeenCalledWith("user-1", "2026-01-10", "2026-01-10", null, null);
    expect(insertSpy).not.toHaveBeenCalled();
  });
  it("protects against resubmission after a lost network response", async () => {
    insertSpy.mockReturnValueOnce({ data: null, error: { message: "network" }, status: 0 });
    const user = start();
    await user.click(button("Check dates"));
    await user.click(button("Submit request"));
    expect(screen.getByRole("alert").textContent).toMatch(/check my leave/i);
    expect(screen.queryByRole("button", { name: "Submit request" })).toBeNull();
  });
  it("does not offer to submit twice when the insert cannot be confirmed", async () => {
    insertSpy.mockReturnValueOnce({ data: null, error: null });
    const user = start();
    await user.click(button("Check dates"));
    await user.click(button("Submit request"));
    expect(screen.getByRole("alert").textContent).toMatch(/check my leave/i);
    expect(screen.queryByRole("button", { name: "Submit request" })).toBeNull();
    expect(insertSpy).toHaveBeenCalledTimes(1);
  });
});
