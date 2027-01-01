import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { filterNavForUser, toolSearchValue } from "@/lib/navigation";
import { groupWorkspaces, WORKSPACES } from "@/lib/workspace-navigation";
import { commandPaletteFilter } from "@/lib/command-palette-filter";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { hasRole, grade } = useAuth();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const items = filterNavForUser({ hasRole, grade });
  const grouped = groupWorkspaces(items);

  const run = (to: string) => {
    setOpen(false);
    void navigate({ to });
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Meta+K Control+K"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="h-11 sm:h-9 min-w-0 max-[350px]:px-2 justify-start gap-2 text-muted-foreground sm:w-64"
      >
        <Search className="h-4 w-4" />
        <span className="flex-1 text-left">
          Search<span className="max-[350px]:sr-only"> tools</span>…
        </span>
        <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] sm:inline">
          Ctrl / ⌘ K
        </kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} filter={commandPaletteFilter}>
        <CommandInput aria-label="Search tools" placeholder="Search by tool, duty or task…" />
        <CommandList>
          <CommandEmpty>No matching tools. Try “rota”, “leave” or “Excel”.</CommandEmpty>
          {WORKSPACES.map((g, i) => {
            const groupItems = grouped.get(g.id) ?? [];
            if (groupItems.length === 0) return null;
            return (
              <div key={g.id}>
                {i > 0 && <CommandSeparator />}
                <CommandGroup heading={g.label}>
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <CommandItem
                        key={item.id}
                        value={toolSearchValue(item)}
                        onSelect={() => run(item.to)}
                      >
                        <Icon className="mr-2 h-4 w-4" />
                        {item.label}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </div>
            );
          })}
        </CommandList>
      </CommandDialog>
    </>
  );
}
