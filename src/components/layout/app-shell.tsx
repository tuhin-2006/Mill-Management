"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Wheat,
  Menu,
  X,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  LayoutDashboard,
  UtensilsCrossed,
  Users,
  Wallet,
  Receipt,
  BarChart3,
  LayoutGrid,
} from "lucide-react";
import { navigationConfig, getNavigationForRole, NavItem } from "@/config/navigation";
import { siteConfig } from "@/config/site";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { RealtimeProvider, useRealtime } from "@/lib/realtime/realtime-provider";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import {
  getCachedItem,
  getFromCache,
  getMealEntryCoverage,
  invalidateCache,
  warmClientDataForRole,
  warmRouteData,
} from "@/lib/services";
import { useInactivityLogout } from "@/hooks/use-inactivity-logout";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";
import { PermissionsProvider } from "@/components/providers/permissions-provider";
import {
  canViewFeature,
  getFirstAllowedPath,
  isPathAllowedForUser,
} from "@/lib/permissions";
import { MealEntryCoverage, UserPermissions, UserRole } from "@/types";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export interface AppShellProps {
  children: React.ReactNode;
  userRole?: UserRole;
  userEmail?: string;
  memberName?: string;
  memberId?: string | null;
  displayName?: string | null;
  permissions?: UserPermissions;
}

function RealtimeStatusBadge() {
  const { connectionState } = useRealtime();

  if (connectionState === "connected") {
    return (
      <div
        className="flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
        title="Real-time live sync connected"
      >
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
        </span>
        <span className="hidden sm:inline">Live</span>
      </div>
    );
  }

  if (connectionState === "connecting") {
    return (
      <div
        className="flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
        title="Connecting to real-time sync..."
      >
        <span className="inline-flex rounded-full h-2 w-2 bg-amber-500 animate-pulse"></span>
        <span className="hidden sm:inline">Syncing</span>
      </div>
    );
  }

  return (
    <div
      className="flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border"
      title="Offline / Reconnecting"
    >
      <span className="inline-flex rounded-full h-2 w-2 bg-muted-foreground/60"></span>
      <span className="hidden sm:inline">Offline</span>
    </div>
  );
}

export function AppShell({
  children,
  userRole = "admin",
  userEmail,
  memberName,
  memberId,
  displayName,
  permissions = {},
}: AppShellProps) {
  return (
    <PermissionsProvider
      userRole={userRole}
      permissions={permissions}
      displayName={displayName}
    >
      <RealtimeProvider
        userRole={userRole}
        memberId={memberId}
        userEmail={userEmail}
      >
        <AppShellInner
          userRole={userRole}
          userEmail={userEmail}
          memberName={memberName}
          memberId={memberId}
          displayName={displayName}
          permissions={permissions}
        >
          {children}
        </AppShellInner>
      </RealtimeProvider>
    </PermissionsProvider>
  );
}

function AppShellInner({
  children,
  userRole = "admin",
  userEmail,
  memberName,
  memberId,
  displayName,
  permissions = {},
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [isCollapsed, setIsCollapsed] = React.useState(false);
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);
  const canViewMeals = canViewFeature(userRole, permissions, "meals");
  const [missedInfo, setMissedInfo] = React.useState<{
    count: number;
    latestDate: string | null;
  }>(() => {
    if (!canViewMeals) return { count: 0, latestDate: null };
    const cached = getCachedItem<MealEntryCoverage>("meal_coverage");
    return {
      count: cached?.skipped_dates.length || 0,
      latestDate: cached?.skipped_dates[0]?.meal_date || null,
    };
  });

  const navItems: NavItem[] = React.useMemo(() => {
    return getNavigationForRole(userRole, permissions);
  }, [userRole, permissions]);

  const refreshSkippedMealsCount = React.useCallback(async () => {
    if (!canViewMeals) return;
    try {
      const supabase = createClient();
      const cov = await getMealEntryCoverage(supabase);
      setMissedInfo({
        count: cov.skipped_dates.length,
        latestDate: cov.skipped_dates[0]?.meal_date || null,
      });
    } catch {
      // Keep UI resilient if tables are not initialized yet
    }
  }, [canViewMeals]);

  React.useEffect(() => {
    if (!canViewMeals) return;
    // Skip redundant meal_entries scan when fresh coverage was already seeded by SSR
    if (getFromCache<MealEntryCoverage>("meal_coverage")) return;
    const timer = window.setTimeout(() => {
      void refreshSkippedMealsCount();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [canViewMeals, refreshSkippedMealsCount]);

  useRealtimeSync(
    ["meals", "all"],
    () => {
      void refreshSkippedMealsCount();
    },
    canViewMeals
  );

  // Pre-warm permitted Next.js routes and data cache once idle (never competes with initial load)
  React.useEffect(() => {
    if (typeof window === "undefined") return;

    const runRoutePrefetch = () => {
      for (const item of navItems) {
        if (item.href !== pathname) {
          router.prefetch(item.href);
        }
      }
    };

    const routeTimer = window.setTimeout(() => {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof win.requestIdleCallback === "function") {
        win.requestIdleCallback(runRoutePrefetch, { timeout: 2500 });
      } else {
        runRoutePrefetch();
      }
    }, 1500);

    const dataTimer = window.setTimeout(() => {
      const supabase = createClient();
      warmClientDataForRole(supabase, userRole, memberId, permissions);
    }, 1800);

    return () => {
      window.clearTimeout(routeTimer);
      window.clearTimeout(dataTimer);
    };
  }, [navItems, router, userRole, memberId, permissions, pathname]);

  const handleNavIntent = React.useCallback(
    (href: string) => {
      router.prefetch(href);
      const supabase = createClient();
      warmRouteData(supabase, href, userRole, memberId);
    },
    [router, userRole, memberId]
  );

  // Automatic logout on inactivity (15 mins with 1 min advance alert)
  useInactivityLogout();

  // Automated background schedule guard (deferred so it never competes with login/dashboard load)
  React.useEffect(() => {
    if (userRole !== "admin") return;
    const lastCheck = sessionStorage.getItem("mill_cron_checked_at");
    const now = Date.now();
    // Only check once every 5 minutes per browser session
    if (lastCheck && now - Number(lastCheck) < 5 * 60 * 1000) return;

    const timer = window.setTimeout(() => {
      sessionStorage.setItem("mill_cron_checked_at", String(Date.now()));
      fetch("/api/cron/weekly-report?secret=mill_sec_9e21a4f08c3d7b6a12e5f804", { method: "GET" })
        .then((res) => res.json())
        .then((data) => {
          if (data && data.status === "dispatched") {
            toast.success(`সাপ্তাহিক রিপোর্ট স্বয়ংক্রিয়ভাবে প্রেরিত হয়েছে (${data.sentCount} জন পেয়েছেন)!`, {
              duration: 6000,
            });
          }
        })
        .catch(() => {});
    }, 15000);

    return () => window.clearTimeout(timer);
  }, [userRole]);

  // Client-side route guard for non-admin roles
  const fallbackPath = React.useMemo(
    () => getFirstAllowedPath(userRole, permissions),
    [userRole, permissions]
  );

  const isUnauthorized = React.useMemo(() => {
    return !isPathAllowedForUser(userRole, pathname, permissions);
  }, [userRole, pathname, permissions]);

  React.useEffect(() => {
    if (isUnauthorized && fallbackPath !== pathname) {
      toast.error(
        userRole === "member"
          ? "Access restricted. Redirecting to personal dashboard..."
          : userRole === "group_ledger_viewer"
          ? "Access restricted. Redirecting to aggregate dashboard..."
          : "Access restricted for this profile. Redirecting..."
      );
      router.replace(fallbackPath);
    }
  }, [isUnauthorized, userRole, fallbackPath, pathname, router]);

  // Dynamic, role-aware mobile bottom dock items (zero duplicates across all roles)
  const mobileDockItems = React.useMemo(() => {
    if (userRole === "admin") {
      return [
        { key: "home", label: "Home", href: "/", matchPath: "/", icon: LayoutDashboard },
        {
          key: "meals",
          label: "Meals",
          href:
            missedInfo.count > 0 && missedInfo.latestDate
              ? `/meals?date=${missedInfo.latestDate}#entry`
              : "/meals",
          matchPath: "/meals",
          icon: UtensilsCrossed,
          badge: missedInfo.count > 0 ? missedInfo.count : 0,
        },
        { key: "deposits", label: "Deposits", href: "/deposits", matchPath: "/deposits", icon: Wallet },
        { key: "members", label: "Members", href: "/members", matchPath: "/members", icon: Users },
      ];
    }

    if (userRole === "custom") {
      return navItems.slice(0, 4).map((item) => ({
        key: item.href,
        label: item.href === "/" ? "Home" : item.label.split(" ")[0],
        href:
          item.href === "/meals" && missedInfo.count > 0 && missedInfo.latestDate
            ? `/meals?date=${missedInfo.latestDate}#entry`
            : item.href,
        matchPath: item.href,
        icon: item.icon,
        badge: item.href === "/meals" && missedInfo.count > 0 ? missedInfo.count : 0,
      }));
    }

    if (userRole === "member") {
      return [
        { key: "home", label: "Home", href: "/", matchPath: "/", icon: LayoutDashboard },
        { key: "my-meals", label: "Meals", href: "/my-meals", matchPath: "/my-meals", icon: UtensilsCrossed },
        { key: "my-deposits", label: "Deposits", href: "/my-deposits", matchPath: "/my-deposits", icon: Wallet },
        { key: "my-statement", label: "Statement", href: "/my-statement", matchPath: "/my-statement", icon: Receipt },
      ];
    }

    return [
      { key: "home", label: "Overview", href: "/", matchPath: "/", icon: LayoutDashboard },
      { key: "reports", label: "Reports", href: "/reports", matchPath: "/reports", icon: BarChart3 },
    ];
  }, [userRole, navItems, missedInfo.count, missedInfo.latestDate]);

  const totalDockTabs = mobileDockItems.length + 1; // +1 for Menu button
  const matchedDockIndex = mobileDockItems.findIndex((item) => item.matchPath === pathname);
  const activeDockIndex = mobileOpen
    ? mobileDockItems.length
    : matchedDockIndex >= 0
    ? matchedDockIndex
    : mobileDockItems.length; // Highlight Menu when on a secondary route (e.g. Ledger, Settings)

  const handleLogout = async () => {
    try {
      setIsLoggingOut(true);
      invalidateCache();
      const supabase = createClient();
      await supabase.auth.signOut();
      toast.success("Logged out successfully");
      router.push("/login");
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to logout";
      toast.error(message);
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Helper for role label in header
  const roleDisplay = React.useMemo(() => {
    switch (userRole) {
      case "admin":
        return {
          title: "Admin Private Session",
          badge: "Administrator",
          color: "text-emerald-600 dark:text-emerald-400",
        };
      case "custom":
        return {
          title: displayName ? `${displayName} (Custom Profile)` : "Custom Access Profile",
          badge: "Custom Access",
          color: "text-amber-600 dark:text-amber-400",
        };
      case "group_ledger_viewer":
        return {
          title: "Group Ledger Audit Session",
          badge: "Aggregate Viewer",
          color: "text-blue-600 dark:text-blue-400",
        };
      case "member":
      default:
        return {
          title: memberName ? `${memberName}'s Member Portal` : "Member Portal",
          badge: "Member",
          color: "text-primary",
        };
    }
  }, [userRole, memberName, displayName]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row w-full overflow-x-clip">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          "hidden md:flex md:flex-col md:fixed md:inset-y-0 border-r border-border bg-card z-30 transition-all duration-200",
          isCollapsed ? "md:w-20" : "md:w-64"
        )}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-border">
          <Link
            href="/"
            prefetch={true}
            onMouseEnter={() => handleNavIntent("/")}
            onTouchStart={() => handleNavIntent("/")}
            className={cn(
              "flex items-center gap-2.5 overflow-hidden transition-all",
              isCollapsed ? "justify-center w-full" : "justify-start"
            )}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Wheat className="h-5 w-5" />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="font-bold text-sm tracking-tight text-foreground truncate">
                  {siteConfig.name}
                </span>
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                  Mill Manager
                </span>
              </div>
            )}
          </Link>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            const isMealsItem = item.href === "/meals";
            const badgeCount = isMealsItem && missedInfo.count > 0 ? missedInfo.count : 0;
            const latestSkippedHref =
              isMealsItem && missedInfo.latestDate
                ? `/meals?date=${missedInfo.latestDate}#entry`
                : item.href;

            if (isCollapsed) {
              return (
                <Link
                  key={item.href}
                  href={badgeCount > 0 ? latestSkippedHref : item.href}
                  prefetch={true}
                  onMouseEnter={() => handleNavIntent(item.href)}
                  onFocus={() => handleNavIntent(item.href)}
                  onTouchStart={() => handleNavIntent(item.href)}
                  title={
                    badgeCount > 0
                      ? `${item.label} (${badgeCount} missed — click to jump)`
                      : item.label
                  }
                  className={cn(
                    "flex items-center justify-center px-2 py-2 text-sm font-medium rounded-lg transition-colors group relative",
                    isActive
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 transition-transform group-hover:scale-105" />
                  {badgeCount > 0 && (
                    <span className="absolute top-1.5 right-2 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-card" />
                  )}
                </Link>
              );
            }

            return (
              <div
                key={item.href}
                className={cn(
                  "flex items-center justify-between gap-1 rounded-lg transition-colors group pr-2",
                  isActive
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Link
                  href={item.href}
                  prefetch={true}
                  onMouseEnter={() => handleNavIntent(item.href)}
                  onFocus={() => handleNavIntent(item.href)}
                  onTouchStart={() => handleNavIntent(item.href)}
                  className="flex items-center gap-3 px-3 py-2 text-sm font-medium flex-1 min-w-0"
                >
                  <Icon className="h-4 w-4 shrink-0 transition-transform group-hover:scale-105" />
                  <span className="truncate">{item.label}</span>
                </Link>
                {badgeCount > 0 && (
                  <Link
                    href={latestSkippedHref}
                    prefetch={true}
                    onMouseEnter={() => handleNavIntent("/meals")}
                    title={`Jump straight to ${missedInfo.latestDate} (${badgeCount} missed)`}
                    className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/35 hover:bg-rose-500 hover:text-white transition-colors shrink-0"
                  >
                    {badgeCount}
                  </Link>
                )}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer with Collapse & Logout Buttons */}
        <div className="p-3 border-t border-border space-y-2">
          {/* Collapse Toggle */}
          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className={cn(
              "flex w-full items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-colors cursor-pointer",
              isCollapsed && "justify-center"
            )}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>

          {/* Logout Button */}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            isLoading={isLoggingOut}
            className={cn(
              "w-full text-destructive hover:bg-destructive/10 hover:text-destructive gap-2 text-xs",
              isCollapsed && "justify-center px-0"
            )}
            title="Log out"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!isCollapsed && <span>Logout</span>}
          </Button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <div className="md:hidden sticky top-0 z-40 flex h-14 sm:h-16 items-center justify-between border-b border-border bg-card/95 backdrop-blur-md px-3.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileOpen(true)}
            aria-label="Open mobile menu"
            className="text-foreground -ml-1 h-9 w-9"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <Link href="/" className="flex items-center gap-2 text-primary font-bold text-sm">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Wheat className="h-4 w-4" />
            </div>
            <span className="text-foreground font-semibold truncate text-sm">
              {siteConfig.name}
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <RealtimeStatusBadge />
          <ThemeToggle />
        </div>
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />

          {/* Slide-over panel */}
          <div className="relative w-72 max-w-[85vw] flex flex-col bg-card border-r border-border p-5 shadow-2xl z-10 animate-in slide-in-from-left duration-200">
            <div className="flex items-center justify-between pb-3.5 border-b border-border">
              <div className="flex items-center gap-2 text-primary font-bold text-sm">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Wheat className="h-4 w-4" />
                </div>
                <div className="flex flex-col">
                  <span className="text-foreground font-bold">{siteConfig.name}</span>
                  <span className="text-[10px] text-muted-foreground uppercase font-medium">Mill Manager</span>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                aria-label="Close mobile menu"
                className="h-8 w-8 -mr-1"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>

            <nav className="mt-3 flex-1 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                const isMealsItem = item.href === "/meals";
                const badgeCount = isMealsItem && missedInfo.count > 0 ? missedInfo.count : 0;
                const latestSkippedHref =
                  isMealsItem && missedInfo.latestDate
                    ? `/meals?date=${missedInfo.latestDate}#entry`
                    : item.href;
                return (
                  <div
                    key={item.href}
                    className={cn(
                      "flex items-center justify-between gap-1 rounded-lg transition-colors pr-2",
                      isActive
                        ? "bg-primary/10 text-primary font-semibold"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <Link
                      href={item.href}
                      prefetch={true}
                      onMouseEnter={() => handleNavIntent(item.href)}
                      onTouchStart={() => handleNavIntent(item.href)}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 text-sm font-medium flex-1 min-w-0"
                    >
                      <Icon className="h-4.5 w-4.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                    {badgeCount > 0 && (
                      <Link
                        href={latestSkippedHref}
                        prefetch={true}
                        onClick={() => setMobileOpen(false)}
                        title={`Jump to ${missedInfo.latestDate}`}
                        className="inline-flex items-center justify-center min-w-[22px] h-5.5 px-1.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/35 hover:bg-rose-500 hover:text-white transition-colors shrink-0"
                      >
                        {badgeCount}
                      </Link>
                    )}
                  </div>
                );
              })}
            </nav>

            <div className="pt-3.5 border-t border-border space-y-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                <span>Theme Mode</span>
                <ThemeToggle />
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                isLoading={isLoggingOut}
                className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive justify-start gap-2 text-xs h-9"
              >
                <LogOut className="h-4 w-4" />
                <span>Logout Session</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Floating Animated Navigation Dock (Dynamic & Role Aware) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed left-3 right-3 z-40 safe-bottom-float pointer-events-none"
      >
        <div className="pointer-events-auto relative mx-auto max-w-md rounded-2xl border border-border/80 bg-card/88 dark:bg-card/82 backdrop-blur-xl shadow-[0_12px_36px_-8px_rgba(0,0,0,0.28)] dark:shadow-[0_16px_40px_-8px_rgba(0,0,0,0.65)] ring-1 ring-white/10 dark:ring-white/5 p-1.5 overflow-hidden">
          {/* Subtle top sheen highlight */}
          <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent" />

          <div
            className="relative grid items-center"
            style={{ gridTemplateColumns: `repeat(${totalDockTabs}, minmax(0, 1fr))` }}
          >
            {/* GPU-accelerated sliding active pill indicator */}
            <div
              aria-hidden="true"
              className="nav-spring pointer-events-none absolute inset-y-0 left-0 p-0.5"
              style={{
                width: `${100 / totalDockTabs}%`,
                transform: `translate3d(${activeDockIndex * 100}%, 0, 0)`,
              }}
            >
              <div className="relative h-full w-full rounded-xl bg-primary/14 dark:bg-primary/20 border border-primary/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]">
                <span className="absolute -top-[1px] left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-full bg-primary shadow-[0_0_10px_rgba(217,119,6,0.75)]" />
              </div>
            </div>

            {mobileDockItems.map((item) => {
              const Icon = item.icon;
              const isActive = !mobileOpen && matchedDockIndex >= 0 && item.matchPath === pathname;
              const badgeCount = "badge" in item && item.badge ? item.badge : 0;

              return (
                <Link
                  key={item.key}
                  href={item.href}
                  prefetch={true}
                  onMouseEnter={() => handleNavIntent(item.matchPath)}
                  onTouchStart={() => handleNavIntent(item.matchPath)}
                  className={cn(
                    "relative z-10 flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl select-none active:scale-90 nav-spring min-w-0",
                    isActive
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <div className="relative">
                    <Icon
                      className={cn(
                        "h-[19px] w-[19px] nav-spring",
                        isActive
                          ? "-translate-y-0.5 scale-110 stroke-[2.4] drop-shadow-[0_2px_8px_rgba(217,119,6,0.45)]"
                          : "stroke-[1.9]"
                      )}
                    />
                    {badgeCount > 0 && (
                      <span className="nav-badge-pulse absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-card shadow-xs">
                        {badgeCount > 9 ? "9+" : badgeCount}
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-[10px] leading-tight truncate max-w-full nav-spring",
                      isActive ? "font-bold tracking-tight" : "font-medium opacity-85"
                    )}
                  >
                    {item.label}
                  </span>
                </Link>
              );
            })}

            {/* Dynamic Menu Trigger */}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              className={cn(
                "relative z-10 flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-xl select-none active:scale-90 nav-spring cursor-pointer min-w-0",
                activeDockIndex === mobileDockItems.length
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid
                className={cn(
                  "h-[19px] w-[19px] nav-spring",
                  activeDockIndex === mobileDockItems.length
                    ? "-translate-y-0.5 scale-110 stroke-[2.4] drop-shadow-[0_2px_8px_rgba(217,119,6,0.45)]"
                    : "stroke-[1.9]"
                )}
              />
              <span
                className={cn(
                  "text-[10px] leading-tight nav-spring",
                  activeDockIndex === mobileDockItems.length
                    ? "font-bold tracking-tight"
                    : "font-medium opacity-85"
                )}
              >
                Menu
              </span>
            </button>
          </div>
        </div>
      </nav>

      {/* Main Content Area */}
      <div
        className={cn(
          "flex-1 flex flex-col min-h-screen transition-all duration-200 min-w-0 w-full",
          isCollapsed ? "md:pl-20" : "md:pl-64"
        )}
      >
        {/* Desktop Header */}
        <header className="hidden md:flex h-16 items-center justify-between px-6 lg:px-8 border-b border-border bg-card/60 backdrop-blur-xs sticky top-0 z-20">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className={cn("h-4 w-4", roleDisplay.color)} />
            <span className="font-semibold text-foreground">{roleDisplay.title}</span>
            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-primary/10 text-primary border border-primary/20">
              {roleDisplay.badge}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <RealtimeStatusBadge />
            <ThemeToggle />
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto pb-24 md:pb-8 min-w-0">
          {isUnauthorized ? (
            <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-3">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
              <p className="text-sm text-muted-foreground font-medium">
                Redirecting to authorized dashboard...
              </p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
