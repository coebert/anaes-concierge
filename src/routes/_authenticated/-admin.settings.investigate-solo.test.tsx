// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InvestigateSoloCard } from "./-admin-settings-investigate-solo-card";

const { review } = vi.hoisted(() => ({ review: vi.fn() }));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: <T,>(fn: T) => fn,
}));

vi.mock("@/features/clwrota/clwrota.functions", () => ({
  reviewTraineeSupervision: review,
}));

const findings = {
  counts: {
    consultant_or_sas_on_session: 1,
    unmatched_theatre_solo: 1,
    non_training_label: 0,
  },
  sample: [
    {
      assignment_id: "trainee-on-shared-list",
      staff_name: "Dr Trainee",
      session_date: "2026-06-10",
      category: "consultant_or_sas_on_session",
      reason: "Shared list with a consultant or SAS doctor. Review the supervision record.",
    },
  ],
};

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <InvestigateSoloCard />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
}

afterEach(() => {
  cleanup();
  review.mockReset();
});

describe("Admin trainee supervision review", () => {
  it("shows read-only findings for an imported trainee on a shared list", async () => {
    review.mockResolvedValue(findings);
    renderCard();

    expect(await screen.findByText("Shared lists to review")).toBeTruthy();
    expect(screen.getByText(/Dr Trainee · 2026-06-10/)).toBeTruthy();
    expect(review).toHaveBeenCalledExactlyOnceWith({ data: {} });
    expect(screen.queryByRole("button", { name: /fix|apply|reclassify/i })).toBeNull();
  });

  it("reports a fetch failure and retries the review", async () => {
    review.mockRejectedValueOnce(new Error("Request timed out")).mockResolvedValueOnce(findings);
    renderCard();

    expect((await screen.findByRole("alert")).textContent).toContain("Request timed out");
    expect(screen.queryByText("Shared lists to review")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Shared lists to review")).toBeTruthy();
    expect(review).toHaveBeenCalledTimes(2);
  });
});
