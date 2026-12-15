import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { leaveMarker } from "@/features/leave/department-leave";
import { addDaysIso } from "@/features/leave/leave-count";
import {
  formatDateWithWeekdayGB,
  londonDateISO,
  parseDateLocal,
  toISODateLocal,
} from "@/lib/utils";
import type { LeaveRow } from "@/features/leave/tabs/shared";

export default function LeaveDayPicker({
  rows,
  day,
  select,
}: {
  rows: LeaveRow[];
  day: string;
  select: (day: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const marker = useMemo(() => leaveMarker(rows), [rows]);
  const date = parseDateLocal(day)!;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        aria-label="Previous day"
        variant="outline"
        className="size-11"
        size="icon"
        onClick={() => select(addDaysIso(day, -1))}
      >
        <ChevronLeft />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="min-h-11 px-2 text-sm tabular-nums"
            aria-label={"Choose date, " + formatDateWithWeekdayGB(day)}
          >
            <CalendarDays />
            {formatDateWithWeekdayGB(day)}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="center" className="w-auto p-0">
          <Calendar
            mode="single"
            weekStartsOn={1}
            selected={date}
            defaultMonth={date}
            today={parseDateLocal(londonDateISO())!}
            autoFocus
            onSelect={(d) => {
              if (d) select(toISODateLocal(d));
              setOpen(false);
            }}
            modifiers={{ hasLeave: (d) => marker(toISODateLocal(d)) }}
            modifiersClassNames={{
              hasLeave:
                "relative after:pointer-events-none after:absolute after:bottom-1 after:left-1/2 after:size-1 after:rounded-full after:bg-current after:content-['']",
            }}
          />
          <p className="px-3 pb-3 text-xs text-muted-foreground">
            Dots mark approved or pending leave.
          </p>
        </PopoverContent>
      </Popover>
      <Button
        aria-label="Next day"
        variant="outline"
        className="size-11"
        size="icon"
        onClick={() => select(addDaysIso(day, 1))}
      >
        <ChevronRight />
      </Button>
      <Button variant="secondary" className="min-h-11 px-3" onClick={() => select(londonDateISO())}>
        Today
      </Button>
    </div>
  );
}
