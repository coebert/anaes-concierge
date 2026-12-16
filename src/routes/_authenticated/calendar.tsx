import { calendarSearch } from "@/features/calendar/navigation";
import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/calendar")({
  validateSearch: calendarSearch,
  component: CalendarLayout,
});

function CalendarLayout() {
  return <Outlet />;
}
