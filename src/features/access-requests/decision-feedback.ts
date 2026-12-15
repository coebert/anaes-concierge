import type { DecideResult } from "./decide-access-request.server";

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
              ? "Approved, but no invitation was sent: a sign-in account already exists for this email that isn't linked to a staff record. Check the staff list before doing anything else."
              : "Approved, but the invitation email could not be sent, so they have not been invited. Check the email address; if it's right, remove this request from History and ask them to request access again.",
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
          "Not approved: this email belongs to a staff record that is inactive, has left, is blocked or has no role. Sort that out in the staff list first. Nothing was sent.",
        refresh: false,
      };
    case "account_mismatch":
      return {
        tone: "error",
        message:
          "Not approved: the staff record for this email is linked to an account with a different email address. Nothing was changed or sent.",
        refresh: false,
      };
    case "unavailable":
      return {
        tone: "error",
        message: "Couldn't check or save this just now. Nothing was changed or sent — try again.",
        refresh: false,
      };
  }
}
