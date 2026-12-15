import { rotaDay, calendarDate } from "@/features/calendar/navigation";

import { PageHeader } from "@/components/page-header";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useState } from "react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, X, CalendarDays } from "lucide-react";

import {
  iso,
  GlobalWeekGrid,
  StaffPicker,
  ViewModeToggle,
  PeriodNav,
  SpecialtyLegend,
  DutyTypeLegend,
  buildDays,
  type ViewMode,
} from "@/components/rota-views";

export const Route = createFileRoute("/_authenticated/calendar/")({
  head: () => ({
    meta: [
      { title: "Global calendar — Salisbury Anaesthetics Rota" },
      {
        name: "description",
        content:
          "Department-wide theatre, duty, on-call and weekend calendar with staff-level rota views.",
      },
      { property: "og:title", content: "Global rota calendar" },
      {
        property: "og:description",
        content:
          "See the full department rota, including theatre sessions, duties, weekends, tutorials and medical examiner sessions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalendarPage,
});

function CalendarPage() {
  const navigate = useNavigate();
  const { date, view } = Route.useSearch();
  const anchor = useMemo(() => rotaDay(date), [date]);
  const mode = view ?? "week";
  function show(next: Date, period: ViewMode = mode) {
    if (!calendarDate(iso(next))) return;
    void navigate({
      to: "/calendar",
      search: { date: iso(next), view: period },
      replace: true,
      resetScroll: false,
    });
  }
  const [search, setSearch] = useState("");
  // Defer the value handed to the heavy grid so typing stays snappy even in
  // month view — React renders the input update at high priority and the
  // grid re-dims at low priority, coalescing bursts of keystrokes.
  const deferredSearch = useDeferredValue(search);

  const days = useMemo(() => buildDays(anchor, mode, true), [anchor, mode]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Global calendar"
        description="Select a name to see their rota for that date."
        actions={
          <>
            <StaffPicker
              onChange={(staffId) =>
                navigate({
                  to: "/calendar/staff/$staffId",
                  params: { staffId },
                  search: { date: iso(anchor), view: mode },
                })
              }
            />
            <ViewModeToggle mode={mode} onChange={(next) => show(anchor, next)} />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PeriodNav anchor={anchor} mode={mode} onChange={(d) => show(d)} />
        <label className="flex items-center gap-2 text-sm font-medium">
          <CalendarDays className="size-4 text-muted-foreground" aria-hidden /> Jump to
          <Input
            type="date"
            aria-label="Jump to date"
            className="min-h-11 w-auto min-w-0"
            value={iso(anchor)}
            onChange={(e) => {
              const day = calendarDate(e.target.value);
              if (day) show(rotaDay(day));
            }}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-0 max-w-lg flex-1 basis-60">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search the rota"
            placeholder="Name, theatre, specialty or duty…"
            className="min-h-11 pl-8 pr-11"
          />
          {search && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => setSearch("")}
              className="absolute right-0.5 top-1/2 h-10 w-10 -translate-y-1/2"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        <details className="group min-w-0 text-sm open:w-full">
          <summary className="cursor-pointer py-3 font-medium text-primary">Calendar key</summary>
          <div className="space-y-3 rounded-lg border bg-card p-3">
            <p className="text-xs">
              <strong>Bold names</strong> are consultants.{" "}
              <span className="text-blue-600 dark:text-blue-400">Blue names</span> are trainees. A
              solo badge marks a trainee listed solo.
            </p>
            <SpecialtyLegend />
            <DutyTypeLegend />
          </div>
        </details>
      </div>
      <GlobalWeekGrid weekStart={days[0]} days={days} searchQuery={deferredSearch} />
    </div>
  );
}
