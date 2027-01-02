// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import ReviewChanges from "./ReviewChanges";
import CommitmentTimeline from "./CommitmentTimeline";
import {
  REVIEW_KEY,
  markReviewed,
  writeBaseline,
  readBaseline,
  reconcileReviewOwner,
  compareReview,
} from "./review-storage";
import type { PersonalReview, DayReview, DigestDay } from "./model";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});
const owner = "11111111-1111-1111-1111-111111111111";
const today = "2027-01-04";
const digest: DigestDay = {
  date: today,
  slots: { am: "a".repeat(64), pm: null, eve: null, night: null },
};
const day: DayReview = {
  date: today,
  slots: {
    am: [{ label: "Theatre · ENT", relationship: "Primary", linkCheck: false, key: "" }],
    pm: [],
    eve: [],
    night: [],
  },
  concerns: [
    { kind: "pending-leave", slot: "am", text: "Pending leave request overlaps this duty." },
  ],
  approvedHalves: [],
  pendingHalves: ["am"],
  nightEnding: false,
};
const data: PersonalReview = {
  today,
  end: today,
  days: [day],
  digests: [digest],
  generatedAt: "2027-01-04T12:00:00Z",
};
describe("tab-local review storage and interface", () => {
  it("keeps a same-account review but clears on switch and sign-out", () => {
    const b = markReviewed(owner, null, [digest], today, () => true);
    writeBaseline(b);
    expect(readBaseline(owner)?.days.length).toBe(1);
    reconcileReviewOwner(owner);
    expect(window.sessionStorage.getItem(REVIEW_KEY)).not.toBeNull();
    expect(readBaseline("different-account")).toBeNull();
    reconcileReviewOwner("different-account");
    expect(window.sessionStorage.getItem(REVIEW_KEY)).toBeNull();
    writeBaseline(b);
    reconcileReviewOwner(null);
    expect(window.sessionStorage.getItem(REVIEW_KEY)).toBeNull();
  });
  it("disables save when current evidence is not eligible and does not claim no changes before review", () => {
    const save = vi.fn(),
      clear = vi.fn();
    const comparison = compareReview(null, [digest], () => false);
    const { rerender } = render(
      <ReviewChanges
        data={data}
        comparison={comparison}
        ready
        storageError={null}
        canSave={false}
        hasBaseline={false}
        onSave={save}
        onClear={clear}
      />,
    );
    expect(screen.getByText(/No saved review yet/)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Save first review" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(save).not.toHaveBeenCalled();
    rerender(
      <ReviewChanges
        data={data}
        comparison={comparison}
        ready
        storageError={null}
        canSave
        hasBaseline={false}
        onSave={save}
        onClear={clear}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save first review" }));
    expect(save).toHaveBeenCalledOnce();
  });
  it("comparison labels a removed slot as no longer listed, not cancelled", () => {
    const b = markReviewed(owner, null, [digest], today, () => true);
    const comparison = compareReview(
      b,
      [{ ...digest, slots: { ...digest.slots, am: null } }],
      () => true,
    );
    render(
      <ReviewChanges
        data={data}
        comparison={comparison}
        ready
        storageError={null}
        canSave
        hasBaseline
        onSave={() => {}}
        onClear={() => {}}
      />,
    );
    expect(screen.getByText("No longer listed")).toBeTruthy();
    expect(screen.getByText(/confirm in CLWRota/)).toBeTruthy();
  });
  it("filters timeline to recorded concerns or unverified dates; blank is never a free day", () => {
    const empty: DayReview = {
      ...day,
      date: "2027-01-05",
      slots: { am: [], pm: [], eve: [], night: [] },
      concerns: [],
      pendingHalves: [],
    };
    render(<CommitmentTimeline days={[day, empty]} verified={() => true} />);
    expect(screen.getByText(/Not confirmation of time off/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show dates needing attention" }));
    expect(screen.queryByText(/Not confirmation of time off/)).toBeNull();
    expect(screen.getByText(/Pending leave request overlaps this duty/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "28 days" }));
    expect(screen.getByRole("button", { name: "28 days" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});
