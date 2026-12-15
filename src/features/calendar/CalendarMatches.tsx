import { useEffect, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function CalendarMatches({
  count,
  grid,
}: {
  count: number;
  grid: RefObject<HTMLDivElement | null>;
}) {
  const [selected, setSelected] = useState(-1);
  useEffect(() => {
    const container = grid.current;
    return () =>
      container
        ?.querySelectorAll("td[data-current]")
        .forEach((cell) => cell.removeAttribute("data-current"));
  }, [grid]);
  function step(direction: number) {
    const cells = grid.current?.querySelectorAll<HTMLElement>("td[data-match]");
    if (!cells?.length) return;
    const next =
      selected < 0
        ? direction === 1
          ? 0
          : cells.length - 1
        : (selected + direction + cells.length) % cells.length;
    cells.forEach((cell, i) => cell.toggleAttribute("data-current", i === next));
    cells[next].scrollIntoView({ block: "center", inline: "center" });
    setSelected(next);
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span role="status" className="mr-1 text-sm font-medium">
        {count === 0
          ? "No matching cells in this view"
          : (selected >= 0 ? selected + 1 + " of " : "") +
            count +
            (count === 1 ? " matching cell" : " matching cells")}
      </span>
      {count > 0 && (
        <>
          <Button
            type="button"
            className="size-11"
            variant="outline"
            size="icon"
            aria-label="Previous match"
            onClick={() => step(-1)}
          >
            <ChevronUp />
          </Button>
          <Button
            type="button"
            className="size-11"
            variant="outline"
            size="icon"
            aria-label="Next match"
            onClick={() => step(1)}
          >
            <ChevronDown />
          </Button>
        </>
      )}
    </div>
  );
}
