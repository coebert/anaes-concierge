import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Standard page header used at the top of every route.
 *
 * - `title` sets the H1 for the page (semantic + typographic anchor).
 * - `description` renders a muted subtitle when provided.
 * - `actions` sits on the right on desktop, wraps below on mobile.
 * - `children` (usually tab/segmented control) renders under the title row.
 *
 * Kept intentionally dumb: no layout responsibilities beyond spacing.
 */
export function PageHeader({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-4 space-y-3 md:mb-6", className)}>
      <div className="flex min-w-0 flex-col items-stretch gap-3 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
        <div className="min-w-0 space-y-1 break-words xl:flex-1 xl:basis-72">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-balance text-foreground md:text-3xl">
            {title}
          </h1>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? (
          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 xl:w-auto [&>div]:max-w-full [&>div]:flex-wrap [&_button]:max-w-full [&_button]:whitespace-normal">
            {actions}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}
