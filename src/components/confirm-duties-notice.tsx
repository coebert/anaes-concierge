import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { confirmationNeeded } from "@/features/duties/confirmation-needed";
import { dutyName, slotNames, type Slot } from "@/features/duties/display";
import { formatDateWithWeekdayGB } from "@/lib/utils";
import { QueryErrorNotice } from "./query-state-notice";
import { Button } from "./ui/button";

// Coordinator / admin dashboard only.
export function ConfirmDutiesNotice({ today }: { today: string }) {
  const query = useQuery(confirmationNeeded(today));
  const [expanded, setExpanded] = useState(false);
  if (query.error)
    return (
      <QueryErrorNotice
        what="duties held by inactive or departed staff"
        error="Check these in CLWRota."
        onRetry={() => void query.refetch()}
      />
    );
  if (!query.data?.length) return null;
  const shown = expanded ? query.data : query.data.slice(0, 5);
  return (
    <section
      aria-label="Duties needing confirmation"
      className="min-w-0 space-y-2 rounded-xl border border-warning/60 bg-warning-muted p-4 text-sm"
    >
      <h3 className="flex items-center gap-2 text-base font-semibold">
        <TriangleAlert aria-hidden className="size-4 shrink-0" />
        Coordinator confirmation needed ({query.data.length})
      </h3>
      <p>
        These duties from today onwards are assigned to people marked inactive or departed. They are
        not gaps in cover. Please confirm each one with the rota team.
      </p>
      <ul className="space-y-1">
        {shown.map((duty) => (
          <li key={duty.id} className="[overflow-wrap:anywhere]">
            <Link
              to="/calendar"
              search={{ date: duty.session_date, view: "day" }}
              className="inline-flex min-h-9 items-center font-medium text-primary underline underline-offset-4"
            >
              {formatDateWithWeekdayGB(duty.session_date)}
            </Link>{" "}
            · {slotNames[duty.session as Slot] ?? duty.session} · {dutyName(duty.duty_type)} ·{" "}
            {duty.name}
          </li>
        ))}
      </ul>
      {query.data.length > 5 && (
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 w-full text-primary"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer" : `Show all ${query.data.length}`}
        </Button>
      )}
    </section>
  );
}
