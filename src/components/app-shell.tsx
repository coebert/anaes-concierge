import { ConnectionNotice } from "@/components/connection-notice";
import { commandPaletteFilter } from "@/lib/command-palette-filter";
import { Link, useLocation, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  ChevronRight,
  Search,
  X,
  Home,
  CalendarDays,
  CalendarClock,
  LineChart,
  Grid3x3,
  Star,
} from "lucide-react";
import { UserMenu } from "@/components/user-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { AppLogo } from "@/components/app-logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
  filterNavForUser,
  activeTool,
  detailLabel,
  toolSearchValue,
  type NavItem,
} from "@/lib/navigation";
import {
  groupWorkspaces,
  WORKSPACES,
  workspaceFor,
  mobileDestination,
  recentToolIds,
} from "@/lib/workspace-navigation";
import { CommandPalette } from "@/components/command-palette";

export function AppShell({ children }: { children: ReactNode }) {
  const { user, roles, hasRole, grade, fullName } = useAuth();
  const location = useLocation();

  const isAdmin = hasRole("admin");
  const visibleItems = useMemo(() => filterNavForUser({ hasRole, grade }), [hasRole, grade]);

  const roleLabel = isAdmin
    ? "Admin"
    : roles.includes("rota_coordinator")
      ? "Coordinator"
      : grade === "trainee"
        ? "Trainee"
        : grade === "consultant"
          ? "Consultant"
          : grade === "sas"
            ? "SAS"
            : "Staff";

  const identityLine = fullName || user?.email || "Signed in";

  return (
    <SidebarProvider>
      <a href="#main-content" className="skip-to-content">
        Skip to content
      </a>
      <Sidebar collapsible="icon">
        <SidebarHeader className="border-b pt-[env(safe-area-inset-top)]">
          <div className="flex items-center gap-2 px-2 py-1 max-md:pr-10 group-data-[collapsible=icon]:px-0">
            <AppLogo className="h-8 w-8 rounded-md" />
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <div className="truncate text-sm font-semibold">Anaesthesia Rota Ally</div>
              <div className="truncate text-xs text-muted-foreground">Salisbury DGH</div>
            </div>
          </div>
        </SidebarHeader>

        <SidebarNavBody key={user?.id ?? "anonymous"} visibleItems={visibleItems} />

        <SidebarFooter className="border-t">
          <div className="px-2 py-1 group-data-[collapsible=icon]:hidden">
            <div className="truncate text-sm font-medium">{identityLine}</div>
            <div className="text-xs text-muted-foreground">{roleLabel}</div>
          </div>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0">
        <header className="safe-top sticky top-0 z-30 flex items-center gap-2 border-b bg-card/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-card/70">
          <SidebarTrigger aria-label="Toggle navigation" className="size-11 sm:size-9" />
          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2 max-md:[&>button]:min-h-11 max-md:[&>button]:min-w-11">
            <CommandPalette />
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <ConnectionNotice />
        <MobileLinks
          items={visibleItems}
          pathname={location.pathname}
          trainee={grade === "trainee"}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto min-w-0 w-full max-w-7xl scroll-mt-20 p-3 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-4 sm:pt-4 md:p-8 focus:outline-none"
        >
          <Breadcrumbs pathname={location.pathname} items={visibleItems} />
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

const mobileIcons = {
  home: Home,
  rota: CalendarDays,
  planning: CalendarClock,
  insights: LineChart,
  more: Grid3x3,
};

function MobileLinks({
  items,
  pathname,
  trainee,
}: {
  items: NavItem[];
  pathname: string;
  trainee: boolean;
}) {
  const current = activeTool(items, pathname);
  const activeWorkspace = current && workspaceFor(current);
  const { setOpenMobile } = useSidebar();
  const style = (active: boolean) =>
    cn(
      "flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 border-t-2 text-xs font-medium",
      active
        ? "border-primary text-primary bg-primary/5"
        : "border-transparent text-muted-foreground hover:bg-muted",
    );
  return (
    <nav
      aria-label="Mobile workspaces"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      {WORKSPACES.map(({ id, label }) => {
        const Icon = mobileIcons[id];
        if (id === "more")
          return (
            <button
              key={id}
              type="button"
              className={style(activeWorkspace === id)}
              onClick={() => setOpenMobile(true)}
              aria-label="More tools and all workspaces"
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </button>
          );
        const destination = mobileDestination(items, id, trainee);
        if (!destination) return null;
        return (
          <Link
            key={id}
            to={destination.to}
            className={style(activeWorkspace === id)}
            aria-current={activeWorkspace === id ? "page" : undefined}
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarNavBody({ visibleItems }: { visibleItems: NavItem[] }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [query, setQuery] = useState("");
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  const q = collapsed ? "" : query.trim();
  const active = activeTool(visibleItems, pathname);
  const [pinned, setPinned] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const activeId = active?.id;
  // The parent is keyed to the authenticated account. Only static tool IDs
  // are stored, in memory, and every render re-intersects with the visible menu.
  useEffect(() => {
    if (activeId) setRecent((previous) => recentToolIds(previous, activeId, visibleItems));
  }, [activeId, visibleItems]);

  const filteredItems = useMemo(
    () =>
      q
        ? visibleItems.filter((i) => commandPaletteFilter(toolSearchValue(i), q) > 0)
        : visibleItems,
    [visibleItems, q],
  );
  const grouped = useMemo(() => groupWorkspaces(filteredItems), [filteredItems]);
  const hasResults = filteredItems.length > 0;

  return (
    <SidebarContent aria-label="All tools" role="navigation">
      {/* Quick search — collapses away when the sidebar is in icon-only mode
          but stays visible on mobile (drawer) and expanded desktop. */}
      <div className="px-2 pt-2 pb-1 group-data-[collapsible=icon]:hidden">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            role="searchbox"
            aria-label="Search menu"
            placeholder="Search menu…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                e.stopPropagation();
                setQuery("");
              }
            }}
            className="h-11 sm:h-9 w-full rounded-md border border-input bg-background pl-7 pr-10 text-base sm:text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {!hasResults && q ? (
        <div className="px-3 py-4 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          No matches for &ldquo;{query}&rdquo;.
        </div>
      ) : null}

      {!q && !collapsed && (
        <div className="space-y-2 px-2 group-data-[collapsible=icon]:hidden">
          {active && active.id !== "home" && (
            <button
              type="button"
              className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted"
              aria-pressed={pinned.includes(active.id)}
              onClick={() =>
                setPinned((ids) =>
                  ids.includes(active.id)
                    ? ids.filter((id) => id !== active.id)
                    : [...ids, active.id].slice(-8),
                )
              }
            >
              <Star
                className={cn("size-4", pinned.includes(active.id) && "fill-current text-primary")}
              />
              {pinned.includes(active.id) ? "Unpin current tool" : "Pin current tool"}
            </button>
          )}
          {(
            [
              ["Favourites", pinned],
              ["Recent tools", recent.filter((id) => id !== activeId)],
            ] as const
          ).map(([label, ids]) => {
            const links = ids
              .map((id) => visibleItems.find((item) => item.id === id))
              .filter((item): item is NavItem => !!item);
            return links.length > 0 ? (
              <details
                key={label}
                open={label === "Favourites" || undefined}
                className="rounded-md border px-2 py-1"
              >
                <summary className="cursor-pointer py-2 text-xs font-medium">{label}</summary>
                <div className="flex flex-col">
                  {links.map((item) => (
                    <Link
                      key={item.id}
                      to={item.to}
                      onClick={() => isMobile && setOpenMobile(false)}
                      className="min-h-10 rounded px-2 py-2 text-xs hover:bg-muted"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </details>
            ) : null;
          })}
        </div>
      )}
      {WORKSPACES.map((group) => {
        const items = grouped.get(group.id) ?? [];
        if (items.length === 0) return null;
        return (
          <NavSectionGroup
            key={group.id + (active && workspaceFor(active) === group.id ? active.id : "")}
            group={group}
            items={items}
            pathname={active?.to ?? ""}
            forceOpen={Boolean(q) || collapsed}
          />
        );
      })}
    </SidebarContent>
  );
}

function isActive(pathname: string, to: string) {
  return pathname === to;
}

function NavSectionGroup({
  group,
  items,
  pathname,
  forceOpen = false,
}: {
  group: { label: string; defaultOpen: boolean };
  items: NavItem[];
  pathname: string;
  /** When true (e.g. an active search), the group and its rare bucket
   *  are forced open so every matching item is visible without extra clicks. */
  forceOpen?: boolean;
}) {
  const common = items.filter((i) => !i.rare);
  const rare = items.filter((i) => i.rare);
  const hasActiveCommon = common.some((i) => isActive(pathname, i.to));
  const hasActiveRare = rare.some((i) => isActive(pathname, i.to));
  const defaultOpen = group.defaultOpen ?? true;
  const open = forceOpen || hasActiveCommon || hasActiveRare || defaultOpen;

  return (
    <Collapsible key={forceOpen ? "open" : "auto"} defaultOpen={open} className="group/collapsible">
      <SidebarGroup>
        <SidebarGroupLabel asChild>
          <CollapsibleTrigger className="flex w-full items-center justify-between max-md:min-h-11">
            <span>{group.label}</span>
            <ChevronRight className="h-3.5 w-3.5 transition-transform group-data-[state=open]/collapsible:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <SidebarMenu>
              {common.map((item) => (
                <NavLeaf key={item.id} item={item} pathname={pathname} />
              ))}
              {rare.length > 0 ? (
                <RareItems
                  items={rare}
                  pathname={pathname}
                  expandedByDefault={forceOpen || hasActiveRare}
                />
              ) : null}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

function RareItems({
  items,
  pathname,
  expandedByDefault,
}: {
  items: NavItem[];
  pathname: string;
  expandedByDefault: boolean;
}) {
  return (
    <Collapsible asChild defaultOpen={expandedByDefault} className="group/rare">
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton tooltip="More" className="text-muted-foreground max-md:min-h-11">
            <ChevronRight className="h-4 w-4 transition-transform group-data-[state=open]/rare:rotate-90" />
            <span>More</span>
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenu>
            {items.map((item) => (
              <NavLeaf key={item.id} item={item} pathname={pathname} />
            ))}
          </SidebarMenu>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function NavLeaf({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = isActive(pathname, item.to);
  const { isMobile, setOpenMobile } = useSidebar();
  const handleClick = () => {
    // Auto-close the mobile drawer when a nav link is tapped, so the user
    // sees the destination page instead of the sheet.
    if (isMobile) setOpenMobile(false);
  };
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
        <Link
          to={item.to}
          aria-label={item.label}
          activeOptions={{ exact: true, includeSearch: false }}
          onClick={handleClick}
          aria-current={active ? "page" : undefined}
          className={cn("flex items-center gap-2 max-md:min-h-11")}
        >
          <Icon className="h-4 w-4" />
          <span>{item.label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function Breadcrumbs({ pathname, items }: { pathname: string; items: NavItem[] }) {
  if (pathname === "/") return null;

  const match = activeTool(items, pathname);
  const groupLabel = match ? WORKSPACES.find((g) => g.id === workspaceFor(match))?.label : null;
  const itemLabel = match?.label ?? detailLabel(pathname);
  const extraSegments =
    match && pathname.replace(/\/+$/, "") !== match.to ? [detailLabel(pathname)] : [];

  return (
    <nav
      aria-label="Breadcrumb"
      className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground md:mb-4"
    >
      <Link to="/" activeOptions={{ exact: true }} className="hover:text-foreground">
        Home
      </Link>
      {groupLabel ? (
        <>
          <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{groupLabel}</span>
        </>
      ) : null}
      <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      {match ? (
        <Link
          to={match.to}
          activeOptions={{ exact: true, includeSearch: false }}
          className={cn(
            "truncate hover:text-foreground",
            extraSegments.length === 0 && "text-foreground",
          )}
          aria-current={extraSegments.length === 0 ? "page" : undefined}
        >
          {itemLabel}
        </Link>
      ) : (
        <span className="truncate text-foreground" aria-current="page">
          {itemLabel}
        </span>
      )}
      {extraSegments.map((seg, i) => {
        const isLast = i === extraSegments.length - 1;
        return (
          <span key={i} className="flex items-center gap-1.5">
            <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span
              className={cn("truncate", isLast && "text-foreground")}
              aria-current={isLast ? "page" : undefined}
            >
              {seg}
            </span>
          </span>
        );
      })}
    </nav>
  );
}
