"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  RotateCcw,
  Save,
  Trash2,
  Sun,
  Moon,
  Info,
  Plus,
  Minus,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Check,
  X,
  Edit2,
  CalendarDays,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  UtensilsCrossed,
  Clock,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getMembers,
  getSettings,
  getMealsForDate,
  getMealEntryCoverage,
  saveDailyMeals,
  deleteDailyMeals,
  DEFAULT_SETTINGS,
  getCachedItem,
} from "@/lib/services";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";
import { useRealtime } from "@/lib/realtime/realtime-provider";
import {
  addDaysToDateString,
  getTodayInDhaka,
  getWeekdayName,
  isFridayDate,
  isValidDateString,
  formatDate,
  formatShortDate,
  formatFullDate,
  formatBDT,
} from "@/lib/date";
import { Member, MealEntry, Settings, MealEntryCoverage } from "@/types";
import { PageHeader } from "@/components/layout/page-header";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { usePermissions } from "@/components/providers/permissions-provider";
import { SkippedMealsBanner } from "@/components/meals/skipped-meals-banner";
import { MealEntryCalendar } from "@/components/meals/meal-entry-calendar";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type MemberMealSelection = { lunch: number; dinner: number };
type SavedMealPriceMap = Record<string, { lunch?: number; dinner?: number }>;

function buildInitialMealSelections(
  targetDate: string,
  memberList: Member[],
  mealsList: MealEntry[]
): {
  selections: Record<string, MemberMealSelection>;
  unitPrices: SavedMealPriceMap;
  memberNames: Record<string, string>;
  foundAny: boolean;
} {
  const isFri = isFridayDate(targetDate);
  const initialMap: Record<string, MemberMealSelection> = {};
  const unitPrices: SavedMealPriceMap = {};
  const memberNames: Record<string, string> = {};

  for (const m of memberList) {
    initialMap[m.id] = { lunch: 0, dinner: 0 };
    memberNames[m.id] = m.name;
  }

  const foundAny = mealsList.length > 0;
  for (const entry of mealsList) {
    if (!initialMap[entry.member_id]) {
      initialMap[entry.member_id] = { lunch: 0, dinner: 0 };
    }
    if (!unitPrices[entry.member_id]) {
      unitPrices[entry.member_id] = {};
    }
    if (entry.member?.name) {
      memberNames[entry.member_id] = entry.member.name;
    }
    if (entry.session === "lunch") {
      initialMap[entry.member_id].lunch = entry.quantity;
      if (entry.unit_price > 0) {
        unitPrices[entry.member_id].lunch = Number(entry.unit_price);
      }
    }
    if (entry.session === "dinner") {
      initialMap[entry.member_id].dinner = isFri ? 0 : entry.quantity;
      if (entry.unit_price > 0) {
        unitPrices[entry.member_id].dinner = Number(entry.unit_price);
      }
    }
  }

  return { selections: initialMap, unitPrices, memberNames, foundAny };
}

function getCachedMealsForDate(targetDate: string): MealEntry[] | null {
  const direct = getCachedItem<MealEntry[]>(`meals_date_${targetDate}`);
  if (direct) return direct;
  const rawAll = getCachedItem<MealEntry[]>("meal_entries_raw");
  if (rawAll) return rawAll.filter((m) => m.meal_date === targetDate);
  return null;
}

function computeInitialMealHydration(targetDate: string): {
  ready: boolean;
  selections: Record<string, MemberMealSelection>;
  unitPrices: SavedMealPriceMap;
  memberNames: Record<string, string>;
  foundAny: boolean;
} {
  const cachedMembers = getCachedItem<Member[]>("members");
  const cachedMeals = getCachedMealsForDate(targetDate);
  if (cachedMembers && cachedMembers.length > 0 && cachedMeals !== null) {
    const built = buildInitialMealSelections(targetDate, cachedMembers, cachedMeals);
    return {
      ready: true,
      selections: built.selections,
      unitPrices: built.unitPrices,
      memberNames: built.memberNames,
      foundAny: built.foundAny,
    };
  }
  return {
    ready: false,
    selections: {},
    unitPrices: {},
    memberNames: {},
    foundAny: false,
  };
}

export default function DailyMealEntryPage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-20 text-center text-sm text-muted-foreground flex flex-col items-center justify-center gap-2">
          <div className="h-6 w-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span>Loading daily meal entry...</span>
        </div>
      }
    >
      <DailyMealEntryContent />
    </React.Suspense>
  );
}

function DailyMealEntryContent() {
  const { canEdit, isReadOnly } = usePermissions();
  const canEditMeals = canEdit("meals");
  const readOnlyMeals = isReadOnly("meals");
  const searchParams = useSearchParams();
  const { broadcastGroupSync } = useRealtime();
  const today = getTodayInDhaka();
  const dateParam = searchParams?.get("date");
  const selectedDate = isValidDateString(dateParam) ? dateParam! : today;

  const [manualMonth, setManualMonth] = React.useState<{
    month: string;
    forDate: string;
  } | null>(null);
  const calendarMonth =
    manualMonth && manualMonth.forDate === selectedDate
      ? manualMonth.month
      : selectedDate.slice(0, 7);
  const [isDesktopCalendarOpen, setIsDesktopCalendarOpen] = React.useState(true);
  const [isMobileCalendarOpen, setIsMobileCalendarOpen] = React.useState(false);

  const [members, setMembers] = React.useState<Member[]>(() => {
    return getCachedItem<Member[]>("members") || [];
  });
  const [settings, setSettings] = React.useState<Settings>(() => {
    return getCachedItem<Settings>("settings") || DEFAULT_SETTINGS;
  });
  const [coverage, setCoverage] = React.useState<MealEntryCoverage | null>(() => {
    return getCachedItem<MealEntryCoverage>("meal_coverage");
  });
  const [initialHydration] = React.useState(() =>
    computeInitialMealHydration(selectedDate)
  );

  const [isLoading, setIsLoading] = React.useState(!initialHydration.ready);
  const [isSaving, setIsSaving] = React.useState(false);
  const [hasExistingRecord, setHasExistingRecord] = React.useState(initialHydration.foundAny);
  const [isEditingExisting, setIsEditingExisting] = React.useState(false);

  // Meal selections: member_id -> { lunch: 0 | 1 | 2..., dinner: 0 | 1 | 2... }
  const [mealSelections, setMealSelections] = React.useState<
    Record<string, MemberMealSelection>
  >(() => initialHydration.selections);
  const [savedSelections, setSavedSelections] = React.useState<
    Record<string, MemberMealSelection>
  >(() => initialHydration.selections);
  const [savedUnitPrices, setSavedUnitPrices] = React.useState<SavedMealPriceMap>(
    () => initialHydration.unitPrices
  );
  const [savedMemberNames, setSavedMemberNames] = React.useState<Record<string, string>>(
    () => initialHydration.memberNames
  );
  const [expandedDetailDate, setExpandedDetailDate] = React.useState<string | null>(null);

  // Safety & UX states
  const [isConfirmOpen, setIsConfirmOpen] = React.useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = React.useState(false);
  const [hoveredMemberId, setHoveredMemberId] = React.useState<string | null>(null);

  const weekday = getWeekdayName(selectedDate);
  const isFriday = isFridayDate(selectedDate);
  const isToday = selectedDate === today;
  const isSelectedDateSkipped = Boolean(
    coverage?.skipped_dates.some((item) => item.meal_date === selectedDate)
  );
  const nextSkippedDate = React.useMemo(() => {
    if (!coverage) return null;
    return coverage.skipped_dates.find((item) => item.meal_date !== selectedDate) || null;
  }, [coverage, selectedDate]);

  // Check if there are unsaved changes
  const isDirty = React.useMemo(() => {
    if (Object.keys(savedSelections).length === 0) return false;
    return JSON.stringify(mealSelections) !== JSON.stringify(savedSelections);
  }, [mealSelections, savedSelections]);

  const isEntryCompleted = (hasExistingRecord && !isEditingExisting) || !canEditMeals;
  const showAttendanceSection = canEditMeals && (!hasExistingRecord || isEditingExisting);
  const isDetailsExpanded = expandedDetailDate === selectedDate;

  const toggleDetailsExpanded = () => {
    setExpandedDetailDate((prev) => (prev === selectedDate ? null : selectedDate));
  };

  // Keep activeDateRef synced for async race-condition safety
  const activeDateRef = React.useRef(selectedDate);
  React.useEffect(() => {
    activeDateRef.current = selectedDate;
  }, [selectedDate]);

  const loadDateMeals = React.useCallback(
    async (targetDate: string, currentMembers: Member[]) => {
      if (currentMembers.length === 0) return;

      // Apply synchronous cache if available before network check
      const cachedMeals = getCachedMealsForDate(targetDate);
      if (cachedMeals !== null && activeDateRef.current === targetDate) {
        const { selections, unitPrices, memberNames, foundAny } = buildInitialMealSelections(
          targetDate,
          currentMembers,
          cachedMeals
        );
        setMealSelections(selections);
        setSavedSelections(selections);
        setSavedUnitPrices(unitPrices);
        setSavedMemberNames(memberNames);
        setHasExistingRecord(foundAny);
        setIsEditingExisting(false);
      }

      try {
        const supabase = createClient();
        const existingMeals: MealEntry[] = await getMealsForDate(supabase, targetDate);
        if (activeDateRef.current !== targetDate) return;
        const { selections, unitPrices, memberNames, foundAny } = buildInitialMealSelections(
          targetDate,
          currentMembers,
          existingMeals
        );

        setMealSelections(selections);
        setSavedSelections(selections);
        setSavedUnitPrices(unitPrices);
        setSavedMemberNames(memberNames);
        setHasExistingRecord(foundAny);
        setIsEditingExisting(false);
      } catch (err: unknown) {
        console.error("Failed to load date meals:", err);
      }
    },
    []
  );

  // 1. Initial Load: Load members, settings, initial meals, and skipped-date coverage in parallel
  const initialDateRef = React.useRef(selectedDate);
  const loadedInitialDateRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    let isMounted = true;
    const targetDate = initialDateRef.current;
    async function loadInitial() {
      try {
        const supabase = createClient();
        const [membersData, settingsData, existingMeals, coverageData] = await Promise.all([
          getMembers(supabase),
          getSettings(supabase),
          getMealsForDate(supabase, targetDate),
          getMealEntryCoverage(supabase),
        ]);

        if (!isMounted) return;
        loadedInitialDateRef.current = targetDate;
        setMembers(membersData);
        setSettings(settingsData);
        setCoverage(coverageData);

        if (activeDateRef.current === targetDate) {
          const { selections, unitPrices, memberNames, foundAny } = buildInitialMealSelections(
            targetDate,
            membersData,
            existingMeals
          );

          setMealSelections(selections);
          setSavedSelections(selections);
          setSavedUnitPrices(unitPrices);
          setSavedMemberNames(memberNames);
          setHasExistingRecord(foundAny);
          setIsEditingExisting(false);
        }
      } catch (err: unknown) {
        toast.error("Error loading data: " + (err instanceof Error ? err.message : ""));
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadInitial();
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. When selectedDate changes (after mount) — skip redundant reload triggered by initial setMembers()
  const isInitialMount = React.useRef(true);
  const lastFetchedDateRef = React.useRef<string>(selectedDate);
  React.useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (loadedInitialDateRef.current === selectedDate && lastFetchedDateRef.current === selectedDate) {
      return;
    }
    lastFetchedDateRef.current = selectedDate;
    void loadDateMeals(selectedDate, members);
  }, [selectedDate, loadDateMeals, members]);

  // Real-time synchronization for meals, members, and coverage
  useRealtimeSync(["meals", "members", "all"], () => {
    if (isSaving) return;
    const supabase = createClient();
    void getMealEntryCoverage(supabase)
      .then(setCoverage)
      .catch(() => {});
    if (!isDirty && !isEditingExisting && members.length > 0) {
      void loadDateMeals(selectedDate, members);
    }
  });

  // Scroll smoothly straight to the meal entry card
  const scrollToEntry = React.useCallback(() => {
    window.requestAnimationFrame(() => {
      document.getElementById("entry")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, []);

  // Auto-scroll straight to entry when arriving via deep link (#entry or ?date=...)
  React.useEffect(() => {
    if (window.location.hash === "#entry" || Boolean(dateParam)) {
      const timer = window.setTimeout(() => {
        scrollToEntry();
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [dateParam, scrollToEntry]);

  // Date Change with unsaved changes guard, instant URL sync, and direct focus on entry
  const handleDateChange = (newDate: string, options?: { scroll?: boolean; closeMobileCal?: boolean }) => {
    if (!isValidDateString(newDate)) return;
    if (newDate === selectedDate) {
      if (options?.closeMobileCal) setIsMobileCalendarOpen(false);
      if (options?.scroll) scrollToEntry();
      return;
    }
    if (isDirty) {
      if (
        !confirm(
          "⚠️ আপনার এই তারিখের পরিবর্তনগুলো এখনও সেভ করা হয়নি। আপনি কি পরিবর্তনগুলো বাতিল করে অন্য তারিখে যেতে চান?"
        )
      ) {
        return;
      }
    }
    setIsEditingExisting(false);
    setManualMonth(null);
    if (options?.closeMobileCal) {
      setIsMobileCalendarOpen(false);
    }
    const nextUrl = newDate === today ? "/meals" : `/meals?date=${newDate}`;
    window.history.replaceState(null, "", nextUrl);
    if (options?.scroll) {
      scrollToEntry();
    }
  };

  const handleCancelEdit = () => {
    if (Object.keys(savedSelections).length > 0) {
      const restored = Object.fromEntries(
        Object.entries(savedSelections).map(([id, val]) => [id, { ...val }])
      );
      setMealSelections(restored);
    }
    setIsEditingExisting(false);
  };

  // Handle set meal quantity (supports 0, 1, 2+ guest meals)
  const handleSetQuantity = (memberId: string, session: "lunch" | "dinner", qty: number) => {
    if (!canEditMeals) return;
    if (session === "dinner" && isFriday) {
      toast.warning("Friday Dinner is automatically disabled according to meal schedule.");
      return;
    }

    const nextVal = Math.max(0, Math.min(10, qty));
    setMealSelections((prev) => {
      const current = prev[memberId] || { lunch: 0, dinner: 0 };
      return {
        ...prev,
        [memberId]: {
          ...current,
          [session]: nextVal,
        },
      };
    });
  };

  // Quick batch actions
  const handleQuickSetAll = (session: "lunch" | "dinner" | "both") => {
    if (!canEditMeals) return;
    setMealSelections((prev) => {
      const next = { ...prev };
      for (const m of activeMembers) {
        const cur = { ...(next[m.id] || { lunch: 0, dinner: 0 }) };
        if (session === "lunch" || session === "both") {
          cur.lunch = 1;
        }
        if ((session === "dinner" || session === "both") && !isFriday) {
          cur.dinner = 1;
        }
        next[m.id] = cur;
      }
      return next;
    });
    toast.info(
      session === "both"
        ? "All active members set to 1 lunch & 1 dinner."
        : session === "lunch"
        ? "All active members set to 1 lunch."
        : "All active members set to 1 dinner."
    );
  };

  // Helper to wipe local selections to 0 for active members (preserves historical inactive entries)
  const executeReset = () => {
    setMealSelections((prev) => {
      const resetMap = { ...prev };
      for (const m of activeMembers) {
        resetMap[m.id] = { lunch: 0, dinner: 0 };
      }
      return resetMap;
    });
  };

  // Effective meal price based on day (Friday lunch = friday_meal_price, other days = meal_price)
  const effectiveMealPrice = isFriday
    ? (settings.friday_meal_price || 120)
    : (settings.meal_price || 60);

  // Group Live Calculations
  const activeMembers = members.filter((m) => m.status === "active");
  const memberById = React.useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  // Inactive members who already had saved meals on this specific date.
  // They stay hidden on new/empty days, but appear during Update Mode because they were active on that day.
  const historicalInactiveMemberIds = new Set<string>();
  for (const [memberId, sel] of Object.entries(savedSelections)) {
    const member = memberById.get(memberId);
    if (member && member.status === "active") continue;
    const savedLunch = sel?.lunch || 0;
    const savedDinner = isFriday ? 0 : sel?.dinner || 0;
    if (savedLunch > 0 || savedDinner > 0) {
      historicalInactiveMemberIds.add(memberId);
    }
  }

  // Rows displayed in the attendance table/cards (active members + inactive members who ate on this date)
  const attendanceMembers = members.filter(
    (m) => m.status === "active" || historicalInactiveMemberIds.has(m.id)
  );
  const historicalInactiveCount = attendanceMembers.length - activeMembers.length;

  // Inactive (or unlisted) members who currently have meals on this date (for totals, details & safety).
  const inactiveRecordedMembers = React.useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      status: Member["status"];
      lunch: number;
      dinner: number;
      totalMeals: number;
      cost: number;
    }> = [];

    for (const [memberId, sel] of Object.entries(mealSelections)) {
      const member = memberById.get(memberId);
      if (member && member.status === "active") continue;

      const lunch = sel?.lunch || 0;
      const dinner = isFriday ? 0 : sel?.dinner || 0;
      const totalMeals = lunch + dinner;
      if (totalMeals <= 0) continue;

      const prices = savedUnitPrices[memberId];
      const lunchPrice = prices?.lunch ?? effectiveMealPrice;
      const dinnerPrice = prices?.dinner ?? effectiveMealPrice;
      const cost = lunch * lunchPrice + dinner * dinnerPrice;

      list.push({
        id: memberId,
        name: member?.name || savedMemberNames[memberId] || "Inactive Member",
        status: member?.status || "inactive",
        lunch,
        dinner,
        totalMeals,
        cost,
      });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [mealSelections, memberById, isFriday, savedUnitPrices, savedMemberNames, effectiveMealPrice]);

  const activeTotalLunch = activeMembers.reduce(
    (sum, m) => sum + (mealSelections[m.id]?.lunch || 0),
    0
  );
  const activeTotalDinner = isFriday
    ? 0
    : activeMembers.reduce((sum, m) => sum + (mealSelections[m.id]?.dinner || 0), 0);
  const activeTotalMeals = activeTotalLunch + activeTotalDinner;
  const activeTotalCost = activeMembers.reduce((sum, m) => {
    const sel = mealSelections[m.id];
    const lunch = sel?.lunch || 0;
    const dinner = isFriday ? 0 : sel?.dinner || 0;
    if (isEntryCompleted) {
      const prices = savedUnitPrices[m.id];
      const lunchPrice = prices?.lunch ?? effectiveMealPrice;
      const dinnerPrice = prices?.dinner ?? effectiveMealPrice;
      return sum + lunch * lunchPrice + dinner * dinnerPrice;
    }
    return sum + (lunch + dinner) * effectiveMealPrice;
  }, 0);

  const inactiveTotalLunch = inactiveRecordedMembers.reduce((sum, m) => sum + m.lunch, 0);
  const inactiveTotalDinner = inactiveRecordedMembers.reduce((sum, m) => sum + m.dinner, 0);
  const inactiveTotalMeals = inactiveTotalLunch + inactiveTotalDinner;
  const inactiveTotalCost = inactiveRecordedMembers.reduce((sum, m) => sum + m.cost, 0);

  const totalLunch = activeTotalLunch + inactiveTotalLunch;
  const totalDinner = activeTotalDinner + inactiveTotalDinner;
  const totalDailyMeals = totalLunch + totalDinner;
  const totalDailyCost = activeTotalCost + inactiveTotalCost;

  // Complete per-member breakdown for the saved-day expandable details panel
  const dayMealBreakdown = React.useMemo(() => {
    const rows: Array<{
      member_id: string;
      member_name: string;
      status: Member["status"];
      lunch: number;
      dinner: number;
      total_meals: number;
      cost: number;
    }> = [];

    for (const m of members) {
      if (m.status !== "active") continue;
      const sel = mealSelections[m.id];
      const lunch = sel?.lunch || 0;
      const dinner = isFriday ? 0 : sel?.dinner || 0;
      const totalMeals = lunch + dinner;
      if (totalMeals <= 0) continue;

      const prices = savedUnitPrices[m.id];
      const lunchPrice = isEntryCompleted ? (prices?.lunch ?? effectiveMealPrice) : effectiveMealPrice;
      const dinnerPrice = isEntryCompleted ? (prices?.dinner ?? effectiveMealPrice) : effectiveMealPrice;

      rows.push({
        member_id: m.id,
        member_name: m.name,
        status: m.status,
        lunch,
        dinner,
        total_meals: totalMeals,
        cost: lunch * lunchPrice + dinner * dinnerPrice,
      });
    }

    for (const m of inactiveRecordedMembers) {
      rows.push({
        member_id: m.id,
        member_name: m.name,
        status: m.status,
        lunch: m.lunch,
        dinner: m.dinner,
        total_meals: m.totalMeals,
        cost: m.cost,
      });
    }

    return rows.sort((a, b) => a.member_name.localeCompare(b.member_name));
  }, [
    members,
    inactiveRecordedMembers,
    mealSelections,
    isFriday,
    isEntryCompleted,
    savedUnitPrices,
    effectiveMealPrice,
  ]);

  // Safe Reset Click handler - asks confirmation if there are meals selected
  const handleResetClick = () => {
    if (activeTotalMeals === 0) {
      toast.info(
        inactiveTotalMeals > 0
          ? "সক্রিয় মেম্বারদের মিল ইতিমধ্যেই ০ (Off) করা রয়েছে।"
          : "সব মেম্বারের মিল ইতিমধ্যেই ০ (Off) করা রয়েছে।"
      );
      return;
    }
    setIsResetConfirmOpen(true);
  };

  // Confirmed reset action
  const handleConfirmReset = () => {
    executeReset();
    setIsResetConfirmOpen(false);
    toast.info("সকল মেম্বারের মিল রিসেট করে ০ করা হয়েছে।");
  };

  // Open review confirmation modal
  const handleSave = () => {
    if (!canEditMeals) return;
    if (attendanceMembers.length === 0) {
      toast.warning("No active members found. Activate a member in the Members page first.");
      return;
    }
    setIsConfirmOpen(true);
  };

  // Actually execute database upsert
  const handleExecuteSave = async () => {
    if (!canEditMeals) return;
    try {
      setIsSaving(true);
      const supabase = createClient();

      const activePayload = activeMembers.map((m) => ({
        member_id: m.id,
        lunch: mealSelections[m.id]?.lunch || 0,
        dinner: isFriday ? 0 : mealSelections[m.id]?.dinner || 0,
      }));

      if (activePayload.length > 0) {
        await saveDailyMeals(supabase, selectedDate, activePayload, effectiveMealPrice);
      }

      // Persist edits made to historical inactive members using their original saved unit price
      const changedInactiveMembers = attendanceMembers.filter((m) => {
        if (m.status === "active") return false;
        const cur = mealSelections[m.id] || { lunch: 0, dinner: 0 };
        const prev = savedSelections[m.id] || { lunch: 0, dinner: 0 };
        return (
          cur.lunch !== prev.lunch ||
          (isFriday ? 0 : cur.dinner) !== (isFriday ? 0 : prev.dinner)
        );
      });

      for (const m of changedInactiveMembers) {
        const prices = savedUnitPrices[m.id];
        const unitPrice = prices?.lunch ?? prices?.dinner ?? effectiveMealPrice;
        await saveDailyMeals(
          supabase,
          selectedDate,
          [
            {
              member_id: m.id,
              lunch: mealSelections[m.id]?.lunch || 0,
              dinner: isFriday ? 0 : mealSelections[m.id]?.dinner || 0,
            },
          ],
          unitPrice
        );
      }

      const updatedCoverage = await getMealEntryCoverage(supabase);

      const snapshot = Object.fromEntries(
        Object.entries(mealSelections).map(([id, val]) => [id, { ...val }])
      );
      setSavedSelections(snapshot);
      setSavedUnitPrices((prev) => {
        const next: SavedMealPriceMap = { ...prev };
        for (const m of activeMembers) {
          next[m.id] = { lunch: effectiveMealPrice, dinner: effectiveMealPrice };
        }
        for (const m of changedInactiveMembers) {
          const existing = prev[m.id];
          const unitPrice = existing?.lunch ?? existing?.dinner ?? effectiveMealPrice;
          next[m.id] = { lunch: unitPrice, dinner: unitPrice };
        }
        return next;
      });
      setCoverage(updatedCoverage);
      setHasExistingRecord(true);
      setIsEditingExisting(false);
      setIsConfirmOpen(false);
      broadcastGroupSync();
      toast.success(
        isToday
          ? `Today's meal entered successfully! (${totalDailyMeals} meals, ${formatBDT(totalDailyCost)})`
          : `Daily meals for ${formatDate(selectedDate)} saved successfully! (${totalDailyMeals} meals, ${formatBDT(totalDailyCost)})`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save daily meals.";
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Delete daily meals (moves to 10-day Trash)
  const handleDelete = async () => {
    if (!canEditMeals) return;
    if (!confirm(`Move all meal records for ${formatDate(selectedDate)} to Trash? (Backed up for 10 days)`)) {
      return;
    }

    try {
      setIsSaving(true);
      const supabase = createClient();
      await deleteDailyMeals(supabase, selectedDate);
      const updatedCoverage = await getMealEntryCoverage(supabase);

      // Reset local and saved state cleanly
      const resetMap: Record<string, { lunch: number; dinner: number }> = {};
      for (const m of members) {
        resetMap[m.id] = { lunch: 0, dinner: 0 };
      }
      setMealSelections(resetMap);
      setSavedSelections(resetMap);
      setSavedUnitPrices({});
      setExpandedDetailDate(null);
      setCoverage(updatedCoverage);
      setHasExistingRecord(false);
      setIsEditingExisting(false);
      broadcastGroupSync();
      toast.success(`Meal records for ${formatDate(selectedDate)} moved to Trash (10-day backup).`);
    } catch (err: unknown) {
      toast.error("Failed to move meals to Trash: " + (err instanceof Error ? err.message : ""));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Daily Meal Entry"
        description="Track lunch and dinner attendance with instant missed-day jumping."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!isToday && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleDateChange(today, { scroll: true })}
                className="h-8.5 text-xs gap-1.5"
              >
                <Clock className="h-3.5 w-3.5 text-primary" />
                <span>Today</span>
              </Button>
            )}
            {/* Mobile / Tablet Calendar Toggle (default collapsed so entry form stays full-width above the fold) */}
            <Button
              type="button"
              variant={isMobileCalendarOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setIsMobileCalendarOpen((prev) => !prev)}
              className="xl:hidden h-8.5 text-xs gap-1.5 whitespace-nowrap shrink-0"
            >
              <CalendarDays className="h-3.5 w-3.5 text-primary" />
              <span>{isMobileCalendarOpen ? "Close Calendar" : "Calendar"}</span>
              {coverage && coverage.skipped_dates.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                  {coverage.skipped_dates.length}
                </span>
              )}
            </Button>
            {/* Desktop Side Panel Toggle */}
            <Button
              type="button"
              variant={isDesktopCalendarOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setIsDesktopCalendarOpen((prev) => !prev)}
              className="hidden xl:inline-flex h-8.5 text-xs gap-1.5 whitespace-nowrap shrink-0"
            >
              <CalendarDays className="h-3.5 w-3.5 text-primary" />
              <span>{isDesktopCalendarOpen ? "Hide Calendar" : "Show Calendar"}</span>
              {!isDesktopCalendarOpen && coverage && coverage.skipped_dates.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                  {coverage.skipped_dates.length}
                </span>
              )}
            </Button>
          </div>
        }
      />

      {readOnlyMeals && <ReadOnlyBanner featureLabel="Daily Meal Entry" />}

      {/* Action-First Responsive Workspace (Left: Entry Form • Right: Sticky Calendar on xl+) */}
      <div
        className={
          isDesktopCalendarOpen
            ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start"
            : "space-y-4"
        }
      >
        {/* Primary Column: Unified Toolbar + Attendance Form + Summary */}
        <div className="space-y-4 min-w-0">
          {/* Unified Date Control & Compact Missed Pills Toolbar */}
          <Card className="border-border/80 shadow-2xs">
            <CardContent className="p-3.5 sm:p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {/* Date Stepper (< [Date] >) + Weekday Meta */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-border bg-card p-0.5 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => handleDateChange(addDaysToDateString(selectedDate, -1))}
                      aria-label="Previous day"
                      title="Previous day"
                      className="h-8 w-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <input
                      id="meal-date-picker"
                      type="date"
                      value={selectedDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="h-8 px-2 bg-transparent text-foreground text-xs sm:text-sm font-semibold focus:outline-none cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => handleDateChange(addDaysToDateString(selectedDate, 1))}
                      aria-label="Next day"
                      title="Next day"
                      className="h-8 w-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge variant={isFriday ? "secondary" : "outline"} className="text-[11px] font-semibold">
                      {weekday}
                    </Badge>
                    {isToday && (
                      <Badge variant="outline" className="border-primary/35 bg-primary/5 text-primary text-[11px]">
                        Today
                      </Badge>
                    )}
                    {isFriday && (
                      <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                        <Info className="h-3 w-3 shrink-0" />
                        <span>Lunch only</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Live Entry Status Pill */}
                <div className="flex items-center gap-2 self-start sm:self-center">
                  {isEntryCompleted ? (
                    <Badge
                      variant="success"
                      className="border border-emerald-500/30 text-[11px] px-2.5 py-1 gap-1 font-semibold"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Entered</span>
                    </Badge>
                  ) : hasExistingRecord && isEditingExisting ? (
                    <Badge variant="outline" className="border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] px-2.5 py-1">
                      {isDirty ? "Unsaved changes" : "Editing"}
                    </Badge>
                  ) : isSelectedDateSkipped ? (
                    <Badge variant="destructive" className="text-[11px] px-2.5 py-1 gap-1 font-semibold">
                      <AlertTriangle className="h-3 w-3" />
                      <span>Missed Entry</span>
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground text-[11px] px-2.5 py-1">
                      {isToday ? "Today Pending" : "New Entry"}
                    </Badge>
                  )}
                </div>
              </div>

              {/* Integrated Ultra-Compact Missed Date Quick-Jump Pills */}
              {coverage && (coverage.skipped_dates.length > 0 || !coverage.is_today_entered) && (
                <SkippedMealsBanner
                  variant="strip"
                  skippedDates={coverage.skipped_dates}
                  isTodayEntered={coverage.is_today_entered}
                  todayDate={coverage.today_date}
                  selectedDate={selectedDate}
                  onSelectDate={(d) => handleDateChange(d, { scroll: true })}
                  showTodayPending={coverage.skipped_dates.length > 0}
                />
              )}
            </CardContent>
          </Card>

          {/* Mobile / Tablet Collapsible Calendar (opens right under toolbar when toggled) */}
          {isMobileCalendarOpen && coverage && (
            <div className="xl:hidden animate-in fade-in slide-in-from-top-1 duration-150">
              <MealEntryCalendar
                coverage={coverage}
                selectedDate={selectedDate}
                viewedMonth={calendarMonth}
                onMonthChange={(nextMonth) =>
                  setManualMonth({ month: nextMonth, forDate: selectedDate })
                }
                onSelectDate={(d) => handleDateChange(d, { scroll: true, closeMobileCal: true })}
              />
            </div>
          )}

          {/* Direct Jump Anchor for One-Click Navigation (#entry) */}
          <div id="entry" className="scroll-mt-20 space-y-4">
      {/* Entered Successfully State (Hides Attendance Table until Update is clicked) */}
      {isEntryCompleted && (
        <Card className="border-border border-l-4 border-l-emerald-500 bg-card shadow-2xs animate-in fade-in slide-in-from-top-1">
          <CardContent className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div
                role="button"
                tabIndex={0}
                onClick={toggleDetailsExpanded}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleDetailsExpanded();
                  }
                }}
                aria-expanded={isDetailsExpanded}
                className="flex items-start gap-3.5 min-w-0 flex-1 rounded-xl -m-2 p-2 hover:bg-muted/40 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="h-11 w-11 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-5.5 w-5.5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-foreground">
                    {!hasExistingRecord
                      ? `No meals recorded for ${formatDate(selectedDate)}`
                      : isToday
                      ? "Today's meals recorded"
                      : `Meals saved for ${formatDate(selectedDate)}`}
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {!hasExistingRecord
                      ? "এই তারিখে এখনো কোনো মিল এন্ট্রি করা হয়নি।"
                      : totalDailyMeals === 0
                      ? "Off Day — এই তারিখে কোনো মিল চলেনি হিসেবে সংরক্ষিত রয়েছে।"
                      : `${totalDailyMeals} meal${totalDailyMeals === 1 ? "" : "s"} (${totalLunch} lunch, ${isFriday ? 0 : totalDinner} dinner) • ${formatBDT(totalDailyCost)}`}
                  </p>
                  <p className="text-[11px] font-medium text-primary inline-flex items-center gap-1 pt-0.5">
                    <span>
                      {isDetailsExpanded
                        ? "Hide day breakdown"
                        : `Click to view details (${dayMealBreakdown.length} ate${inactiveRecordedMembers.length > 0 ? `, incl. ${inactiveRecordedMembers.length} inactive` : ""})`}
                    </span>
                    {isDetailsExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 w-full sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={toggleDetailsExpanded}
                  aria-expanded={isDetailsExpanded}
                  className="gap-1.5 h-9 text-xs shrink-0 whitespace-nowrap flex-1 sm:flex-initial"
                >
                  <span>{isDetailsExpanded ? "Hide Details" : "Details"}</span>
                  {isDetailsExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </Button>

                {canEditMeals && nextSkippedDate ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => handleDateChange(nextSkippedDate.meal_date, { scroll: true })}
                    className="gap-1.5 h-9 text-xs shadow-2xs shrink-0 whitespace-nowrap flex-1 sm:flex-initial"
                  >
                    <span>
                      Next Missed: {formatShortDate(nextSkippedDate.meal_date)} ({nextSkippedDate.day_name.slice(0, 3)})
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : canEditMeals && coverage && !coverage.is_today_entered && !isToday ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => handleDateChange(today, { scroll: true })}
                    className="gap-1.5 h-9 text-xs shadow-2xs shrink-0 whitespace-nowrap flex-1 sm:flex-initial"
                  >
                    <span>Enter Today ({formatShortDate(today)})</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Expandable Member Meal Attendance Breakdown */}
            {isDetailsExpanded && (
              <div className="pt-4 border-t border-border/70 animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="p-3.5 sm:p-4 rounded-xl bg-muted/25 border border-border/70 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground pb-2 border-b border-border/60">
                    <span className="flex items-center gap-1.5">
                      <UtensilsCrossed className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span>
                        Member Meal Attendance ({dayMealBreakdown.length} ate)
                      </span>
                    </span>
                    <span>Cost Added</span>
                  </div>

                  {dayMealBreakdown.length > 0 ? (
                    <>
                      <div className="divide-y divide-border/50">
                        {dayMealBreakdown.map((mm) => (
                          <div
                            key={mm.member_id}
                            className="flex items-center justify-between gap-3 py-2 text-xs sm:text-sm"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`h-7 w-7 rounded-full font-bold flex items-center justify-center text-[10px] shrink-0 border ${
                                  mm.status === "inactive"
                                    ? "bg-muted text-muted-foreground border-border"
                                    : "bg-primary/10 text-primary border-primary/20"
                                }`}
                              >
                                {mm.member_name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-semibold text-foreground truncate">
                                  {mm.member_name}
                                </span>
                                {mm.status === "inactive" && (
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px] px-1.5 py-0 h-4 shrink-0"
                                  >
                                    Inactive
                                  </Badge>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 tabular-nums">
                              <span className="text-[11px] sm:text-xs text-muted-foreground whitespace-nowrap">
                                L:{mm.lunch} D:{mm.dinner} ({mm.total_meals} meal{mm.total_meals === 1 ? "" : "s"})
                              </span>
                              <span className="font-bold text-foreground min-w-[46px] text-right">
                                {formatBDT(mm.cost)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-border/70 text-xs sm:text-sm font-bold">
                        <span className="text-foreground">Total</span>
                        <div className="flex items-center gap-2.5 sm:gap-3 tabular-nums">
                          <span className="text-[11px] sm:text-xs font-semibold text-muted-foreground whitespace-nowrap">
                            L:{totalLunch} D:{isFriday ? 0 : totalDinner} ({totalDailyMeals} meal{totalDailyMeals === 1 ? "" : "s"})
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 min-w-[46px] text-right">
                            {formatBDT(totalDailyCost)}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-muted-foreground py-2 text-center">
                      No members took meals on this day (Off Day).
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Editing Mode Header Bar */}
      {hasExistingRecord && isEditingExisting && !isDirty && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-primary/5 border border-primary/25 text-xs shadow-xs animate-in fade-in">
          <div className="flex items-center gap-2 text-foreground">
            <Edit2 className="h-4 w-4 text-primary shrink-0" />
            <span>
              <strong>Update Mode:</strong> সদস্যদের মিল পরিবর্তন করে নিচের &quot;Update Daily Meals&quot; বাটনে ক্লিক করুন।
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCancelEdit}
            className="h-8 text-xs gap-1 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            <span>Cancel Update</span>
          </Button>
        </div>
      )}

      {/* Unsaved Changes Banner */}
      {showAttendanceSection && isDirty && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs shadow-xs animate-in fade-in slide-in-from-top-1">
          <div className="flex items-start sm:items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-bold">
                ⚠️ আপনার পরিবর্তনগুলো এখনও সেভ করা হয়নি! (Unsaved Changes)
              </span>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                ভুল এড়াতে নিচের &quot;{hasExistingRecord ? "Update Daily Meals" : "Save Daily Meals"}&quot; বাটনে ক্লিক করে নিশ্চিত করুন।
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={handleSave}
            className="h-8 text-xs px-3.5 shadow-xs shrink-0 w-full sm:w-auto"
          >
            <Save className="h-3.5 w-3.5 mr-1" />
            <span>Review & Save</span>
          </Button>
        </div>
      )}

      {/* Members Meal Entry Table (Shown for new entries or when Update is clicked) */}
      {showAttendanceSection && (
      <Card>
        <CardHeader className="flex flex-col gap-3 p-4 sm:p-5 pb-3 border-b border-border/60">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <CardTitle className="text-base font-semibold">Group Members Attendance</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isFriday ? (
                  <span>
                    Friday Special Rate: <strong>{formatBDT(effectiveMealPrice)}</strong>/meal (Dinner closed). Click or use + / - for guest meals.
                  </span>
                ) : (
                  <span>
                    Regular Rate: <strong>{formatBDT(effectiveMealPrice)}</strong>/meal. Click or use + / - for guest meals.
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Quick Batch Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground mr-1">দ্রুত সেট:</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleQuickSetAll("both")}
              className="h-7 text-xs px-2.5 font-medium whitespace-nowrap"
              title="সকল মেম্বারের জন্য ১ লাঞ্চ ও ১ ডিনার সিলেক্ট করুন"
            >
              সবাই খেয়েছে (All Ate)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleQuickSetAll("lunch")}
              className="h-7 text-xs px-2.5 font-medium whitespace-nowrap"
              title="সকল মেম্বারের জন্য শুধু ১ লাঞ্চ সিলেক্ট করুন"
            >
              সবাই লাঞ্চ
            </Button>
            {!isFriday && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleQuickSetAll("dinner")}
                className="h-7 text-xs px-2.5 font-medium whitespace-nowrap"
                title="সকল মেম্বারের জন্য শুধু ১ ডিনার সিলেক্ট করুন"
              >
                সবাই ডিনার
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-3 sm:p-5">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Loading members and settings...
            </div>
          ) : members.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No members found. Please run the SQL migration or add members in the Members page.
            </div>
          ) : attendanceMembers.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No active members found. Activate a member in the Members page to record daily meals.
            </div>
          ) : (
            <>
              {/* Desktop / Tablet Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-[11px] uppercase tracking-wider bg-muted/50 text-muted-foreground border-b border-border">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">Member</th>
                      <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <Sun className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          <span>Lunch</span>
                        </div>
                      </th>
                      <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <Moon className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                          <span>Dinner</span>
                        </div>
                      </th>
                      <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Meals</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {attendanceMembers.map((member, index) => {
                      const current = mealSelections[member.id] || { lunch: 0, dinner: 0 };
                      const memberTotalMeals = current.lunch + (isFriday ? 0 : current.dinner);
                      const isInactive = member.status === "inactive";
                      const prices = savedUnitPrices[member.id];
                      const memberCost = isInactive
                        ? current.lunch * (prices?.lunch ?? effectiveMealPrice) +
                          (isFriday ? 0 : current.dinner) * (prices?.dinner ?? effectiveMealPrice)
                        : memberTotalMeals * effectiveMealPrice;
                      const isHovered = hoveredMemberId === member.id;
                      const hasMeals = memberTotalMeals > 0;

                      return (
                        <tr
                          key={member.id}
                          onMouseEnter={() => setHoveredMemberId(member.id)}
                          onMouseLeave={() => setHoveredMemberId(null)}
                          className={`transition-colors border-l-2 ${
                            isHovered
                              ? "bg-primary/10 border-l-primary"
                              : hasMeals
                              ? isInactive
                                ? "bg-muted/25 border-l-muted-foreground/50"
                                : "bg-primary/5 border-l-primary/60"
                              : "border-l-transparent hover:bg-muted/20"
                          }`}
                        >
                          <td className="py-3 px-3 font-medium text-foreground">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-[11px] text-muted-foreground w-4 text-right shrink-0 tabular-nums">
                                #{index + 1}
                              </span>
                              <div
                                className={`h-8 w-8 rounded-full font-bold flex items-center justify-center text-xs shrink-0 border ${
                                  isInactive
                                    ? "bg-muted text-muted-foreground border-border"
                                    : "bg-primary/10 text-primary border-primary/20"
                                }`}
                              >
                                {member.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-foreground text-sm truncate">
                                    {member.name}
                                  </span>
                                  {isInactive && (
                                    <Badge
                                      variant="secondary"
                                      className="text-[10px] px-1.5 py-0 h-4 shrink-0"
                                    >
                                      Inactive
                                    </Badge>
                                  )}
                                </div>
                                <span className="text-[11px] text-muted-foreground block truncate">
                                  {memberTotalMeals > 0
                                    ? `${memberTotalMeals} meal${memberTotalMeals > 1 ? "s" : ""} ${isInactive ? "recorded" : "selected"}`
                                    : isInactive
                                    ? "Removed from this date (will save 0)"
                                    : "No meals today"}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Lunch Button / Counter */}
                          <td className="py-3 px-2.5 text-center whitespace-nowrap">
                            {current.lunch === 0 ? (
                              <button
                                type="button"
                                onClick={() => handleSetQuantity(member.id, "lunch", 1)}
                                className="inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-semibold bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground border border-border transition-all cursor-pointer"
                              >
                                0 (Off)
                              </button>
                            ) : (
                              <div className="inline-flex items-center rounded-lg bg-amber-600 text-white shadow-xs p-0.5 border border-amber-500">
                                <button
                                  type="button"
                                  onClick={() => handleSetQuantity(member.id, "lunch", current.lunch - 1)}
                                  className="h-7.5 w-6.5 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer"
                                  title="Decrease (-1 meal/guest)"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <div className="px-2 py-0.5 text-xs font-bold flex items-center gap-1 min-w-[70px] justify-center select-none">
                                  <span>{current.lunch} Meal{current.lunch > 1 ? "s" : ""}</span>
                                  {current.lunch > 1 && (
                                    <span className="text-[10px] bg-black/30 px-1.5 py-0.2 rounded-full font-medium">
                                      +{current.lunch - 1} Guest
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSetQuantity(member.id, "lunch", current.lunch + 1)}
                                  className="h-7.5 w-6.5 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer"
                                  title="Add Guest / Extra Meal (+1)"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </td>

                          {/* Dinner Button / Counter (Disabled on Friday) */}
                          <td className="py-3 px-2.5 text-center whitespace-nowrap">
                            {isFriday ? (
                              <span className="inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-medium text-muted-foreground/50 bg-muted/30 border border-border/40 select-none">
                                Closed (Friday)
                              </span>
                            ) : current.dinner === 0 ? (
                              <button
                                type="button"
                                onClick={() => handleSetQuantity(member.id, "dinner", 1)}
                                className="inline-flex items-center justify-center h-8.5 px-3 rounded-lg text-xs font-semibold bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground border border-border transition-all cursor-pointer"
                              >
                                0 (Off)
                              </button>
                            ) : (
                              <div className="inline-flex items-center rounded-lg bg-indigo-600 text-white shadow-xs p-0.5 border border-indigo-500">
                                <button
                                  type="button"
                                  onClick={() => handleSetQuantity(member.id, "dinner", current.dinner - 1)}
                                  className="h-7.5 w-6.5 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer"
                                  title="Decrease (-1 meal/guest)"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <div className="px-2 py-0.5 text-xs font-bold flex items-center gap-1 min-w-[70px] justify-center select-none">
                                  <span>{current.dinner} Meal{current.dinner > 1 ? "s" : ""}</span>
                                  {current.dinner > 1 && (
                                    <span className="text-[10px] bg-black/30 px-1.5 py-0.2 rounded-full font-medium">
                                      +{current.dinner - 1} Guest
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSetQuantity(member.id, "dinner", current.dinner + 1)}
                                  className="h-7.5 w-6.5 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer"
                                  title="Add Guest / Extra Meal (+1)"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </td>

                          {/* Total Meals for Member */}
                          <td className="py-3 px-2.5 text-center font-bold text-foreground whitespace-nowrap tabular-nums">
                            {memberTotalMeals}
                          </td>

                          {/* Cost for Member */}
                          <td className="py-3 px-3 text-right font-medium text-muted-foreground whitespace-nowrap tabular-nums">
                            {formatBDT(memberCost)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Phone Dedicated Card Layout */}
              <div className="md:hidden space-y-3">
                {attendanceMembers.map((member, index) => {
                  const current = mealSelections[member.id] || { lunch: 0, dinner: 0 };
                  const memberTotalMeals = current.lunch + (isFriday ? 0 : current.dinner);
                  const isInactive = member.status === "inactive";
                  const prices = savedUnitPrices[member.id];
                  const memberRate = isInactive
                    ? prices?.lunch ?? prices?.dinner ?? effectiveMealPrice
                    : effectiveMealPrice;
                  const memberCost = isInactive
                    ? current.lunch * (prices?.lunch ?? effectiveMealPrice) +
                      (isFriday ? 0 : current.dinner) * (prices?.dinner ?? effectiveMealPrice)
                    : memberTotalMeals * effectiveMealPrice;
                  const hasMeals = memberTotalMeals > 0;

                  return (
                    <div
                      key={member.id}
                      className={`p-3.5 rounded-xl border transition-colors space-y-3 ${
                        hasMeals
                          ? isInactive
                            ? "border-border bg-muted/25"
                            : "border-primary/40 bg-primary/5"
                          : "border-border bg-card/60"
                      }`}
                    >
                      {/* Member Header */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`h-8 w-8 rounded-full font-bold flex items-center justify-center text-xs shrink-0 border ${
                              isInactive
                                ? "bg-muted text-muted-foreground border-border"
                                : "bg-primary/10 text-primary border-primary/20"
                            }`}
                          >
                            {member.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-foreground text-sm truncate">
                                {member.name}
                              </span>
                              {isInactive && (
                                <Badge
                                  variant="secondary"
                                  className="text-[10px] px-1.5 py-0 h-4 shrink-0"
                                >
                                  Inactive
                                </Badge>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground block truncate">
                              #{index + 1} • {memberTotalMeals} meal{memberTotalMeals !== 1 ? "s" : ""} {isInactive ? "recorded" : "selected"}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="font-bold text-foreground text-sm block">
                            {formatBDT(memberCost)}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {memberTotalMeals} × {formatBDT(memberRate)}
                          </span>
                        </div>
                      </div>

                      {/* Lunch & Dinner Controls (2 columns on mobile) */}
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/50">
                        {/* Lunch Control */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                            <Sun className="h-3 w-3 text-amber-500 shrink-0" />
                            <span>Lunch (দুপুর)</span>
                          </div>
                          {current.lunch === 0 ? (
                            <button
                              type="button"
                              onClick={() => handleSetQuantity(member.id, "lunch", 1)}
                              className="w-full h-9 rounded-lg text-xs font-semibold bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground border border-border transition-all cursor-pointer flex items-center justify-center"
                            >
                              0 (Off)
                            </button>
                          ) : (
                            <div className="flex items-center justify-between w-full rounded-lg bg-amber-600 text-white shadow-xs p-0.5 border border-amber-500 h-9">
                              <button
                                type="button"
                                onClick={() => handleSetQuantity(member.id, "lunch", current.lunch - 1)}
                                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer shrink-0"
                                title="Decrease (-1)"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <div className="px-1 text-xs font-bold flex flex-col items-center justify-center leading-tight select-none flex-1 truncate">
                                <span>{current.lunch} Meal{current.lunch > 1 ? "s" : ""}</span>
                                {current.lunch > 1 && (
                                  <span className="text-[9px] opacity-90">+{current.lunch - 1} Guest</span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSetQuantity(member.id, "lunch", current.lunch + 1)}
                                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer shrink-0"
                                title="Increase (+1)"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Dinner Control */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                            <Moon className="h-3 w-3 text-indigo-400 shrink-0" />
                            <span>Dinner (রাত)</span>
                          </div>
                          {isFriday ? (
                            <span className="flex items-center justify-center w-full h-9 rounded-lg text-xs font-medium text-muted-foreground/60 bg-muted/40 border border-border/40 select-none">
                              Closed (Friday)
                            </span>
                          ) : current.dinner === 0 ? (
                            <button
                              type="button"
                              onClick={() => handleSetQuantity(member.id, "dinner", 1)}
                              className="w-full h-9 rounded-lg text-xs font-semibold bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground border border-border transition-all cursor-pointer flex items-center justify-center"
                            >
                              0 (Off)
                            </button>
                          ) : (
                            <div className="flex items-center justify-between w-full rounded-lg bg-indigo-600 text-white shadow-xs p-0.5 border border-indigo-500 h-9">
                              <button
                                type="button"
                                onClick={() => handleSetQuantity(member.id, "dinner", current.dinner - 1)}
                                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer shrink-0"
                                title="Decrease (-1)"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <div className="px-1 text-xs font-bold flex flex-col items-center justify-center leading-tight select-none flex-1 truncate">
                                <span>{current.dinner} Meal{current.dinner > 1 ? "s" : ""}</span>
                                {current.dinner > 1 && (
                                  <span className="text-[9px] opacity-90">+{current.dinner - 1} Guest</span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSetQuantity(member.id, "dinner", current.dinner + 1)}
                                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-black/20 text-white font-bold transition-colors cursor-pointer shrink-0"
                                title="Increase (+1)"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
      )}

      {/* Live Group Calculation Summary & Actions (Clean 2-row layout, never wraps or overflows) */}
      <Card className="border-primary/25 bg-primary/[0.04] shadow-2xs">
        <CardContent className="p-4 sm:p-5 space-y-4">
          {/* Row 1: 4 Equal-Width Metric Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="px-3.5 py-2.5 bg-card rounded-xl border border-border min-w-0">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap block">
                Lunch
              </span>
              <p className="text-lg sm:text-xl font-bold text-foreground mt-0.5 tabular-nums">
                {totalLunch}
              </p>
            </div>

            <div className="px-3.5 py-2.5 bg-card rounded-xl border border-border min-w-0">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap block">
                Dinner
              </span>
              <p className="text-lg sm:text-xl font-bold text-foreground mt-0.5 tabular-nums">
                {isFriday ? 0 : totalDinner}
              </p>
            </div>

            <div className="px-3.5 py-2.5 bg-card rounded-xl border border-border min-w-0">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap block">
                Total Meals
              </span>
              <p className="text-lg sm:text-xl font-bold text-primary mt-0.5 tabular-nums">
                {totalDailyMeals}
              </p>
            </div>

            <div className="px-3.5 py-2.5 bg-card rounded-xl border border-border min-w-0">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap block">
                Daily Cost
              </span>
              <p className="text-lg sm:text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums truncate">
                {formatBDT(totalDailyCost)}
              </p>
            </div>
          </div>

          {/* Row 2: Helper Note + Crisp Single-Line Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3.5 border-t border-primary/15">
            <p className="text-[11px] sm:text-xs text-muted-foreground min-w-0">
              {!isEntryCompleted && !hasExistingRecord && totalDailyMeals === 0
                ? "0 meals selected — saving marks this date as an Off Day."
                : historicalInactiveCount > 0 || inactiveRecordedMembers.length > 0
                ? isEntryCompleted
                  ? `Rate: ${formatBDT(effectiveMealPrice)}/meal • ${activeMembers.length} active + ${inactiveRecordedMembers.length} inactive recorded`
                  : `Rate: ${formatBDT(effectiveMealPrice)}/meal • ${activeMembers.length} active + ${Math.max(historicalInactiveCount, inactiveRecordedMembers.length)} inactive (ate on this day)`
                : `Rate: ${formatBDT(effectiveMealPrice)}/meal • ${activeMembers.length} active member${activeMembers.length === 1 ? "" : "s"}`}
            </p>

            {canEditMeals && isEntryCompleted ? (
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleDelete}
                  disabled={isSaving}
                  className="gap-1.5 h-9 px-3.5 text-xs whitespace-nowrap shrink-0 flex-1 sm:flex-initial"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Delete Entry</span>
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setExpandedDetailDate(null);
                    setIsEditingExisting(true);
                  }}
                  disabled={isSaving}
                  className="gap-1.5 h-9 px-4 text-xs font-semibold shadow-2xs whitespace-nowrap shrink-0 flex-1 sm:flex-initial"
                >
                  <Edit2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Update Meals</span>
                </Button>
              </div>
            ) : canEditMeals ? (
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 w-full sm:w-auto">
                {hasExistingRecord && isEditingExisting && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCancelEdit}
                    disabled={isSaving}
                    className="gap-1.5 h-9 px-3 text-xs whitespace-nowrap shrink-0 flex-1 sm:flex-initial"
                  >
                    <X className="h-3.5 w-3.5 shrink-0" />
                    <span>Cancel</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetClick}
                  disabled={isSaving}
                  className="gap-1.5 h-9 px-3.5 text-xs whitespace-nowrap shrink-0 flex-1 sm:flex-initial"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span>Reset</span>
                </Button>

                {hasExistingRecord && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={handleDelete}
                    disabled={isSaving}
                    className="gap-1.5 h-9 px-3.5 text-xs whitespace-nowrap shrink-0 flex-1 sm:flex-initial"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Delete</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleSave}
                  isLoading={isSaving}
                  className="gap-1.5 h-9 px-5 text-xs font-semibold shadow-2xs whitespace-nowrap shrink-0 w-full sm:w-auto"
                >
                  <Save className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {hasExistingRecord
                      ? "Update Daily Meals"
                      : totalDailyMeals === 0
                      ? "Save Off Day (0)"
                      : "Save Daily Meals"}
                  </span>
                </Button>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
          </div>
        </div>

        {/* Sticky Desktop Right Sidebar: Minimalist Monthly Calendar + Missed Queue */}
        {isDesktopCalendarOpen && (
          <aside className="hidden xl:block xl:sticky xl:top-20 self-start min-w-0">
            {coverage ? (
              <MealEntryCalendar
                coverage={coverage}
                selectedDate={selectedDate}
                viewedMonth={calendarMonth}
                onMonthChange={(nextMonth) =>
                  setManualMonth({ month: nextMonth, forDate: selectedDate })
                }
                onSelectDate={(d) => handleDateChange(d, { scroll: true })}
              />
            ) : (
              <Card className="border-border/80 shadow-2xs">
                <CardContent className="p-4 text-center text-xs text-muted-foreground py-12">
                  Loading calendar...
                </CardContent>
              </Card>
            )}
          </aside>
        )}
      </div>

      {/* Review & Confirmation Modal */}
      {isConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <Card className="w-full max-w-lg shadow-2xl border-border max-h-[90vh] flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-border shrink-0">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-primary" />
                  <span>{hasExistingRecord ? "মিল আপডেট নিশ্চিতকরণ" : "মিল এন্ট্রি নিশ্চিতকরণ"}</span>
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {formatFullDate(selectedDate)} ({weekday})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsConfirmOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </CardHeader>

            <CardContent className="pt-4 space-y-4 overflow-y-auto flex-1">
              <div className="p-3 rounded-lg bg-muted/60 border border-border text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 text-primary shrink-0" />
                  {hasExistingRecord
                    ? "আপনি পূর্বের সংরক্ষিত রেকর্ডের ওপর তথ্য আপডেট করতে যাচ্ছেন।"
                    : "অনুগ্রহ করে সেভ করার পূর্বে মেম্বারদের মিলের হিসাব মিলিয়ে নিন:"}
                </p>
                <p className="pl-5.5">
                  মিল রেট: <strong>{formatBDT(effectiveMealPrice)}</strong>/মিল
                  {isFriday ? " (শুক্রবার বিশেষ রেট)" : ""}
                </p>
                {totalDailyMeals === 0 && (
                  <p className="pl-5.5 text-amber-700 dark:text-amber-400 font-medium">
                    কোনো মিল চালু না থাকায় এই তারিখের সব মেম্বারের মিল ০ হিসেবে সেভ/আপডেট করা হবে।
                  </p>
                )}
              </div>

              {/* Members summary table */}
              <div className="rounded-lg border border-border overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[280px]">
                  <thead className="bg-muted/70 text-muted-foreground font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">মেম্বার</th>
                      <th className="py-2.5 px-2 text-center">লাঞ্চ</th>
                      <th className="py-2.5 px-2 text-center">ডিনার</th>
                      <th className="py-2.5 px-2 text-center">মোট মিল</th>
                      <th className="py-2.5 px-3 text-right">খরচ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {attendanceMembers.map((m) => {
                      const cur = mealSelections[m.id] || { lunch: 0, dinner: 0 };
                      const mTotal = cur.lunch + (isFriday ? 0 : cur.dinner);
                      const isInactive = m.status === "inactive";
                      const prices = savedUnitPrices[m.id];
                      const mCost = isInactive
                        ? cur.lunch * (prices?.lunch ?? effectiveMealPrice) +
                          (isFriday ? 0 : cur.dinner) * (prices?.dinner ?? effectiveMealPrice)
                        : mTotal * effectiveMealPrice;
                      return (
                        <tr
                          key={m.id}
                          className={
                            mTotal > 0
                              ? isInactive
                                ? "bg-muted/30"
                                : "bg-card"
                              : "bg-muted/20 opacity-60"
                          }
                        >
                          <td className="py-2 px-3 font-medium text-foreground">
                            <span className="inline-flex items-center gap-1.5 flex-wrap">
                              <span>{m.name}</span>
                              {isInactive && (
                                <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4">
                                  Inactive
                                </Badge>
                              )}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-center">
                            {cur.lunch > 0 ? (
                              <span className="font-bold text-amber-600 dark:text-amber-400">
                                {cur.lunch}
                                {cur.lunch > 1 && (
                                  <span className="text-[10px] ml-1 bg-amber-500/10 px-1 py-0.2 rounded-sm">
                                    +{cur.lunch - 1} গেস্ট
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/60">0</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {isFriday ? (
                              <span className="text-muted-foreground/50 text-[10px]">বন্ধ</span>
                            ) : cur.dinner > 0 ? (
                              <span className="font-bold text-indigo-600 dark:text-indigo-400">
                                {cur.dinner}
                                {cur.dinner > 1 && (
                                  <span className="text-[10px] ml-1 bg-indigo-500/10 px-1 py-0.2 rounded-sm">
                                    +{cur.dinner - 1} গেস্ট
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/60">0</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-bold text-foreground">
                            {mTotal}
                          </td>
                          <td className="py-2 px-3 text-right font-medium text-foreground">
                            {formatBDT(mCost)}
                          </td>
                        </tr>
                      );
                    })}
                    {inactiveRecordedMembers
                      .filter((m) => !attendanceMembers.some((am) => am.id === m.id))
                      .map((m) => (
                        <tr key={m.id} className="bg-muted/30">
                          <td className="py-2 px-3 font-medium text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5 flex-wrap">
                              <span>{m.name}</span>
                              <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4">
                                Inactive
                              </Badge>
                            </span>
                          </td>
                          <td className="py-2 px-2 text-center font-semibold text-amber-600/80 dark:text-amber-400/80">
                            {m.lunch}
                          </td>
                          <td className="py-2 px-2 text-center font-semibold text-indigo-600/80 dark:text-indigo-400/80">
                            {isFriday ? (
                              <span className="text-muted-foreground/50 text-[10px]">বন্ধ</span>
                            ) : (
                              m.dinner
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-bold text-muted-foreground">
                            {m.totalMeals}
                          </td>
                          <td className="py-2 px-3 text-right font-medium text-muted-foreground">
                            {formatBDT(m.cost)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot className="bg-primary/10 font-bold border-t border-border text-foreground">
                    <tr>
                      <td className="py-2 px-3">সর্বমোট</td>
                      <td className="py-2 px-2 text-center text-amber-600 dark:text-amber-400">{totalLunch}</td>
                      <td className="py-2 px-2 text-center text-indigo-600 dark:text-indigo-400">{isFriday ? 0 : totalDinner}</td>
                      <td className="py-2 px-2 text-center text-primary">{totalDailyMeals}</td>
                      <td className="py-2 px-3 text-right text-emerald-600 dark:text-emerald-400">{formatBDT(totalDailyCost)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsConfirmOpen(false)}
                  disabled={isSaving}
                  className="w-full sm:w-auto"
                >
                  ফিরে গিয়ে পরিবর্তন করুন (Back)
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleExecuteSave}
                  isLoading={isSaving}
                  className="gap-1.5 shadow-sm w-full sm:w-auto"
                >
                  <Check className="h-4 w-4" />
                  <span>{hasExistingRecord ? "হ্যাঁ, আপডেট নিশ্চিত করুন" : "হ্যাঁ, সেভ নিশ্চিত করুন"}</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Reset Confirmation Modal */}
      {isResetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <Card className="w-full max-w-md shadow-2xl border-amber-500/30 max-h-[90vh] overflow-y-auto">
            <CardHeader className="flex flex-row items-start gap-3 pb-3 border-b border-border">
              <div className="p-2.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                <RotateCcw className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <CardTitle className="text-base text-foreground">
                  রিসেট নিশ্চিতকরণ (Confirm Reset)
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  সব মেম্বারের মিল শূন্য (০) করার পূর্ব সতর্কতা
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-300 space-y-1.5">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  সতর্কবার্তা:
                </p>
                <p>
                  আপনি কি নিশ্চিত যে <strong>{formatDate(selectedDate)}</strong> তারিখের সব মেম্বারের মিল নির্বাচন মুছে ফেলে ০ (Reset) করতে চান?
                </p>
                <p className="text-muted-foreground text-[11px]">
                  বর্তমান নির্বাচিত সক্রিয় মিল: <strong>{activeTotalMeals} টি</strong>
                  {inactiveTotalMeals > 0 && (
                    <span>
                      {" "}• ইনঅ্যাক্টিভ মেম্বারের পূর্ববর্তী {inactiveTotalMeals} টি মিল অপরিবর্তিত থাকবে।
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsResetConfirmOpen(false)}
                  className="w-full sm:w-auto"
                >
                  বাতিল করুন (Cancel)
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmReset}
                  className="gap-1.5 shadow-sm w-full sm:w-auto"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>হ্যাঁ, রিসেট করুন</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
