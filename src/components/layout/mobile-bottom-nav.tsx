"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, LogOut, MoreHorizontal, X } from "lucide-react";
import { NavItem } from "@/config/navigation";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { UserRole } from "@/types";
import { cn } from "@/lib/utils";

interface MobileBottomNavProps {
  navItems: NavItem[];
  pathname: string;
  userRole: UserRole;
  roleTitle: string;
  roleBadge: string;
  missedMealsCount: number;
  latestMissedDate: string | null;
  onNavIntent: (href: string) => void;
  onLogout: () => void;
  isLoggingOut: boolean;
}

const ADMIN_PRIMARY_ORDER = ["/", "/meals", "/members", "/deposits"] as const;

const SHORT_LABELS: Record<string, string> = {
  "/": "Home",
  "/meals": "Meals",
  "/members": "Members",
  "/deposits": "Deposits",
  "/ledger": "Ledger",
  "/reports": "Reports",
  "/email-reports": "Emails",
  "/trash": "Trash",
  "/access-profiles": "Access",
  "/settings": "Settings",
  "/my-meals": "Meals",
  "/my-deposits": "Deposits",
  "/my-statement": "Statement",
};

function getShortLabel(item: NavItem): string {
  return SHORT_LABELS[item.href] || item.label.split(" ")[0];
}

const SHEET_EXIT_DURATION_MS = 240;

export function MobileBottomNav({
  navItems,
  pathname,
  userRole,
  roleTitle,
  roleBadge,
  missedMealsCount,
  latestMissedDate,
  onNavIntent,
  onLogout,
  isLoggingOut,
}: MobileBottomNavProps) {
  const [sheetMounted, setSheetMounted] = React.useState(false);
  const [sheetClosing, setSheetClosing] = React.useState(false);
  const closeTimerRef = React.useRef<number | null>(null);

  const openSheet = React.useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setSheetClosing(false);
    setSheetMounted(true);
  }, []);

  const closeSheet = React.useCallback(() => {
    if (!sheetMounted || sheetClosing) return;
    setSheetClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setSheetMounted(false);
      setSheetClosing(false);
      closeTimerRef.current = null;
    }, SHEET_EXIT_DURATION_MS);
  }, [sheetMounted, sheetClosing]);

  const toggleSheet = React.useCallback(() => {
    if (sheetMounted && !sheetClosing) {
      closeSheet();
    } else {
      openSheet();
    }
  }, [sheetMounted, sheetClosing, closeSheet, openSheet]);

  React.useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Lock background scroll & handle Escape while bottom sheet is open
  React.useEffect(() => {
    if (!sheetMounted || sheetClosing) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [sheetMounted, sheetClosing, closeSheet]);

  // Split existing navItems into primary dock items & More sheet items (zero duplicate config)
  const { primaryItems, secondaryItems } = React.useMemo(() => {
    if (userRole === "admin") {
      const byHref = new Map(navItems.map((item) => [item.href, item]));
      const primary: NavItem[] = [];
      for (const href of ADMIN_PRIMARY_ORDER) {
        const found = byHref.get(href);
        if (found) primary.push(found);
      }
      const primarySet = new Set(primary.map((p) => p.href));
      const secondary = navItems.filter((item) => !primarySet.has(item.href));
      return { primaryItems: primary, secondaryItems: secondary };
    }

    const primary = navItems.slice(0, 4);
    const primarySet = new Set(primary.map((p) => p.href));
    const secondary = navItems.filter((item) => !primarySet.has(item.href));
    return { primaryItems: primary, secondaryItems: secondary };
  }, [navItems, userRole]);

  const totalTabs = primaryItems.length + 1; // +1 for "More"
  const matchedPrimaryIndex = primaryItems.findIndex((item) => item.href === pathname);
  const isSheetOpen = sheetMounted && !sheetClosing;
  const isMoreRouteActive = secondaryItems.some((item) => item.href === pathname);
  const activeTabIndex =
    isSheetOpen || (matchedPrimaryIndex === -1 && isMoreRouteActive)
      ? primaryItems.length
      : matchedPrimaryIndex >= 0
      ? matchedPrimaryIndex
      : primaryItems.length;

  const resolveHref = (item: NavItem) => {
    if (item.href === "/meals" && missedMealsCount > 0 && latestMissedDate) {
      return `/meals?date=${latestMissedDate}#entry`;
    }
    return item.href;
  };

  return (
    <>
      {/* Animated Glassmorphism "More" Bottom Sheet */}
      {sheetMounted && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="More navigation options"
        >
          {/* Backdrop */}
          <div
            onClick={closeSheet}
            aria-hidden="true"
            className={cn(
              "fixed inset-0 bg-black/60 backdrop-blur-[3px]",
              sheetClosing ? "mob-backdrop-out" : "mob-backdrop-in"
            )}
          />

          {/* Glass Bottom Sheet Surface */}
          <div
            className={cn(
              "relative z-10 mx-auto w-full max-w-lg rounded-t-[28px] border-t border-x border-black/[0.08] dark:border-white/[0.1] bg-card/94 dark:bg-[#171310]/90 backdrop-blur-2xl shadow-[0_-20px_50px_-15px_rgba(0,0,0,0.45)] dark:shadow-[0_-24px_60px_-15px_rgba(0,0,0,0.75)] px-4 pt-2.5 safe-bottom-sheet",
              sheetClosing ? "mob-sheet-out" : "mob-sheet-in"
            )}
          >
            {/* Subtle warm top edge accent */}
            <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />

            {/* Grab Handle */}
            <div className="flex justify-center pb-3">
              <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-1 pb-3.5 border-b border-border/60">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground truncate">More Menu</h2>
                <p className="text-[11px] text-muted-foreground truncate">
                  {roleTitle} &bull; {roleBadge}
                </p>
              </div>
              <button
                type="button"
                onClick={closeSheet}
                aria-label="Close menu"
                className="h-8 w-8 rounded-full flex items-center justify-center bg-muted/70 text-muted-foreground hover:text-foreground hover:bg-muted active:scale-90 transition-all cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Secondary Navigation Routes */}
            {secondaryItems.length > 0 && (
              <div className="py-3 grid grid-cols-1 gap-1.5 max-h-[52vh] overflow-y-auto overscroll-contain">
                {secondaryItems.map((item, idx) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href;

                  return (
                    <Link
                      key={item.href}
                      href={resolveHref(item)}
                      prefetch={true}
                      onMouseEnter={() => onNavIntent(item.href)}
                      onTouchStart={() => onNavIntent(item.href)}
                      onClick={closeSheet}
                      style={{ animationDelay: `${40 + idx * 35}ms` }}
                      className={cn(
                        "mob-sheet-item flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl border transition-all active:scale-[0.98]",
                        isActive
                          ? "bg-primary/14 border-primary/25 text-foreground"
                          : "bg-foreground/[0.025] dark:bg-white/[0.03] border-border/50 dark:border-white/[0.06] text-foreground hover:bg-muted/70"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cn(
                            "h-9 w-9 rounded-xl flex items-center justify-center shrink-0 transition-colors",
                            isActive
                              ? "bg-primary text-primary-foreground shadow-[0_4px_14px_-4px_rgba(217,119,6,0.55)]"
                              : "bg-muted/80 dark:bg-white/[0.06] text-muted-foreground"
                          )}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </div>
                        <span
                          className={cn(
                            "text-sm truncate",
                            isActive ? "font-semibold text-foreground" : "font-medium"
                          )}
                        >
                          {item.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive && (
                          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                        )}
                        <ChevronRight
                          className={cn(
                            "h-4 w-4",
                            isActive ? "text-primary" : "text-muted-foreground/60"
                          )}
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            {/* Footer Controls: Theme & Logout */}
            <div className="mt-2 pt-3 border-t border-border/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground pl-1">
                <ThemeToggle />
                <span className="font-medium">Appearance</span>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  closeSheet();
                  onLogout();
                }}
                isLoading={isLoggingOut}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive gap-1.5"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Logout</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Glassmorphism Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed inset-x-3 z-40 safe-bottom-float pointer-events-none mob-dock-enter"
      >
        <div className="pointer-events-auto relative mx-auto max-w-[440px] rounded-[22px] border border-black/[0.08] dark:border-white/[0.09] bg-card/82 dark:bg-[#161310]/80 backdrop-blur-2xl shadow-[0_14px_38px_-10px_rgba(0,0,0,0.28)] dark:shadow-[0_18px_44px_-12px_rgba(0,0,0,0.72)] p-1.5">
          {/* Very subtle glass rim reflection */}
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/35 dark:via-white/18 to-transparent" />

          <div
            className="relative grid items-center"
            style={{ gridTemplateColumns: `repeat(${totalTabs}, minmax(0, 1fr))` }}
          >
            {/* Smooth Sliding Active Indicator Pill */}
            <div
              aria-hidden="true"
              className="mob-nav-indicator pointer-events-none absolute inset-y-0 left-0 p-0.5"
              style={{
                width: `${100 / totalTabs}%`,
                transform: `translate3d(${activeTabIndex * 100}%, 0, 0)`,
              }}
            >
              <div className="h-full w-full rounded-[16px] bg-primary/[0.12] dark:bg-primary/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]" />
            </div>

            {primaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = !isSheetOpen && item.href === pathname;
              const showBadge = item.href === "/meals" && missedMealsCount > 0;

              return (
                <Link
                  key={item.href}
                  href={resolveHref(item)}
                  prefetch={true}
                  aria-label={item.label}
                  aria-current={isActive ? "page" : undefined}
                  onMouseEnter={() => onNavIntent(item.href)}
                  onTouchStart={() => onNavIntent(item.href)}
                  onClick={() => {
                    if (isSheetOpen) closeSheet();
                  }}
                  className={cn(
                    "mob-nav-item relative z-10 flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-[16px] select-none active:scale-[0.92] min-w-0",
                    isActive
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <div className="relative flex items-center justify-center">
                    <Icon
                      className={cn(
                        "mob-nav-icon h-[19px] w-[19px]",
                        isActive
                          ? "scale-110 -translate-y-[1px] stroke-[2.3] drop-shadow-[0_2px_10px_rgba(217,119,6,0.38)]"
                          : "stroke-[1.8]"
                      )}
                    />
                    {showBadge && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-card dark:ring-[#161310]">
                        {missedMealsCount > 9 ? "9+" : missedMealsCount}
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-[10px] leading-none truncate max-w-full transition-colors duration-200",
                      isActive ? "font-semibold text-primary" : "font-medium"
                    )}
                  >
                    {getShortLabel(item)}
                  </span>
                </Link>
              );
            })}

            {/* More Button (opens animated glass bottom sheet) */}
            <button
              type="button"
              onClick={toggleSheet}
              aria-label="More navigation menu"
              aria-expanded={isSheetOpen}
              aria-haspopup="dialog"
              className={cn(
                "mob-nav-item relative z-10 flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-[16px] select-none active:scale-[0.92] cursor-pointer min-w-0",
                activeTabIndex === primaryItems.length
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <div className="relative flex items-center justify-center">
                <MoreHorizontal
                  className={cn(
                    "mob-nav-icon h-[19px] w-[19px]",
                    activeTabIndex === primaryItems.length
                      ? "scale-110 -translate-y-[1px] stroke-[2.3] drop-shadow-[0_2px_10px_rgba(217,119,6,0.38)]"
                      : "stroke-[1.8]"
                  )}
                />
                {isMoreRouteActive && !isSheetOpen && (
                  <span className="absolute -top-0.5 -right-1 h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </div>
              <span
                className={cn(
                  "text-[10px] leading-none transition-colors duration-200",
                  activeTabIndex === primaryItems.length
                    ? "font-semibold text-primary"
                    : "font-medium"
                )}
              >
                More
              </span>
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}
