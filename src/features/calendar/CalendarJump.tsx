import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { rotaDay } from "@/features/calendar/navigation";

export default function CalendarJump({
  day,
  label,
  onChange,
}: {
  day: Date;
  label: string;
  onChange: (d: Date) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          title="Jump to date"
          aria-label={"Jump to date, " + label}
          className="min-h-11 h-auto min-w-0 flex-1 gap-1 whitespace-normal px-2 text-xs tabular-nums sm:min-w-48"
        >
          <CalendarDays aria-hidden />
          <span aria-live="polite">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-auto p-0">
        <Calendar
          mode="single"
          weekStartsOn={1}
          today={rotaDay()}
          autoFocus
          selected={day}
          defaultMonth={day}
          captionLayout="dropdown"
          startMonth={new Date(day.getFullYear() - 10, 0, 1)}
          endMonth={new Date(day.getFullYear() + 10, 11, 1)}
          onSelect={(date) => {
            if (date) onChange(date);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
