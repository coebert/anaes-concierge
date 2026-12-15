import type { AccountCheck, DecideResult } from "./decide-access-request.server";

export type DecisionFeedback = {
  tone: "success" | "info" | "warning" | "error";
  message: string;
  /** The list on screen is out of date and should be reloaded. */
  refresh: boolean;
};

/** Admin-facing wording for each decision result. No backend text, no staff details. */
export function describeDecision(r: DecideResult): DecisionFeedback {
  if (r.ok) {
    switch (r.outcome) {
      case "declined":
        return { tone: "success", message: "Request declined. Nothing was sent.", refresh: true };
      case "invited":
        return { tone: "success", message: "Approved and invitation sent.", refresh: true };
      case "already_invited":
        return {
          tone: "info",
          message:
            "Approved. This person has already been invited and hasn't activated their account yet, so no second invitation was sent.",
          refresh: true,
        };
      case "already_registered":
        return {
          tone: "info",
          message:
            "Approved. This person already has an active account, so no invitation was sent. They can sign in as usual.",
          refresh: true,
        };
      case "invite_failed":
        return {
          tone: "warning",
          message:
            r.cause === "account_exists"
              ? "Approved. An account already exists. Check the account and staff profile before inviting anyone."
              : "Approval saved. We couldn't confirm the invitation. Use Check account in History and verify the email in Staff before arranging an invitation.",
          refresh: true,
        };
    }
  }
  switch (r.reason) {
    case "already_decided":
      return {
        tone: "info",
        message: `This request was already ${r.status}. Nothing was changed or sent.`,
        refresh: true,
      };
    case "not_found":
      return { tone: "error", message: "This request no longer exists.", refresh: true };
    case "account_inactive":
      return {
        tone: "error",
        message:
          "Review the staff profile before approval. It may be inactive, blocked or missing a role. No invitation was sent.",
        refresh: false,
      };
    case "account_mismatch":
      return {
        tone: "error",
        message:
          "The email on the linked account differs from this request. Check the staff profile before approving. Nothing was sent.",
        refresh: false,
      };
    case "unavailable":
      return {
        tone: "error",
        message:
          "We couldn’t verify the account or confirm the decision. Refresh the list and check the staff record before trying again.",
        refresh: true,
      };
  }
}

export const accountFeedback: Record<AccountCheck, string> = {
  activated: "Active staff account. Email confirmed.",
  awaiting_activation:
    "Awaiting activation. Ask them to open their existing invitation. If it has expired, they can use Forgot? on the sign-in page.",
  no_link:
    "No linked sign-in account found. Check the email in Staff before arranging an invitation.",
  review: "Check the profile, role and email in Staff before proceeding.",
  unavailable: "Account status unavailable. Refresh the list and try again.",
};
