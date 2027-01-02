import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDateGB, formatDateTimeGB } from "@/lib/utils";
import { slotNames } from "@/features/duties/display";
import type { PersonalReview } from "./model";
import type { compareReview } from "./review-storage";

export default function ReviewChanges({
  data,
  comparison,
  ready,
  storageError,
  canSave,
  onSave,
  onClear,
  hasBaseline,
}: {
  data: PersonalReview;
  comparison: ReturnType<typeof compareReview>;
  ready: boolean;
  storageError: string | null;
  canSave: boolean;
  onSave: () => void;
  onClear: () => void;
  hasBaseline: boolean;
}) {
  return (
    <section className="rounded-xl border bg-card p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">Changes since your saved review</h2>
          <p className="text-xs text-muted-foreground">
            Compare imported duty slots over 28 days. This does not capture intermediate edits or
            confirm attendance.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="min-h-11 h-auto whitespace-normal sm:min-h-8"
            disabled={!canSave}
            onClick={onSave}
          >
            {hasBaseline ? "Save current verified dates" : "Save first review"}
          </Button>
          {hasBaseline && (
            <Button size="sm" className="min-h-11 sm:min-h-8" variant="outline" onClick={onClear}>
              Clear saved review
            </Button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Saved only in this browser tab (including reloads); no duty labels or staff details stored,
        only comparison fingerprints and your account identifier. Clears on sign-out or account
        change. Unverified dates are never marked reviewed.
      </p>
      {storageError && (
        <p role="alert" className="text-sm text-destructive">
          {storageError}
        </p>
      )}
      {!ready ? (
        <p role="status" className="text-sm">
          Checking saved review…
        </p>
      ) : !hasBaseline ? (
        <p className="rounded-lg border bg-muted/30 p-3 text-sm">
          No saved review yet. Inspect the current rota, then save the verified dates to see changes
          next time.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [comparison.changes.length, "Changed slots"],
              [comparison.compared, "Dates compared"],
              [comparison.unverified, "Source / links need check"],
              [comparison.unreviewed, "No prior comparison"],
            ].map(([n, label]) => (
              <div className="rounded-md border p-2" key={label}>
                <p className="text-lg font-semibold tabular-nums">{n}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
          {!comparison.compared ? (
            <p className="text-sm">
              No comparable verified dates yet. No conclusion can be drawn about changes.
            </p>
          ) : !comparison.changes.length ? (
            <p className="text-sm">
              No differences in the {comparison.compared} comparable dates. Other dates have not
              been assessed.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border px-3">
              {comparison.changes.map((c) => (
                <li key={c.date + "|" + c.slot} className="py-3">
                  <div className="flex flex-wrap justify-between gap-2 items-center">
                    <Link
                      to="/me"
                      search={{ date: c.date }}
                      className="font-medium text-sm underline text-primary"
                    >
                      {formatDateGB(c.date)} · {slotNames[c.slot]}
                    </Link>
                    <span className="rounded bg-warning-muted px-2 py-1 text-xs font-medium">
                      {c.kind === "added"
                        ? "New recorded duty"
                        : c.kind === "removed"
                          ? "No longer listed"
                          : "Recorded details differ"}
                    </span>
                  </div>
                  <p className="text-xs mt-1 break-words">
                    {c.kind === "removed"
                      ? "Previously recorded slot now blank — confirm in CLWRota."
                      : data.days
                          .find((d) => d.date === c.date)
                          ?.slots[c.slot].map((x) => x.label + " (" + x.relationship + ")")
                          .join(" · ")}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Compared with {formatDateTimeGB(c.reviewedAt)} · check source before acting
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {!canSave && !storageError && ready && (
        <p className="text-xs text-muted-foreground">
          Saving requires a successful current read and at least one verified date with matching
          list links.
        </p>
      )}
    </section>
  );
}
