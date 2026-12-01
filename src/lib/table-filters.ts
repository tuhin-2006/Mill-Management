import { formatDate } from "@/lib/date";

export type DailySortOrder = "newest" | "oldest" | "cost_desc" | "meals_desc";
export type DailyActivityFilter = "all" | "with_meals" | "with_payments" | "friday" | "regular";
export type DepositSortOrder = "newest" | "oldest" | "amount_desc" | "amount_asc";
export type MemberSortOrder = "name_asc" | "balance_asc" | "balance_desc" | "cost_desc" | "meals_desc";
export type MemberBalanceFilter = "all" | "advance" | "due";
export type DateDirection = "newest" | "oldest";

export interface DailySortableRow {
  meal_date: string;
  day_name?: string;
  is_friday?: boolean;
  total_meals: number;
  total_cost?: number;
  cost?: number;
  daily_deposit?: number;
  total_deposit?: number;
}

export interface DepositSortableRow {
  deposit_date: string;
  amount?: number;
  total_amount?: number;
  note?: string | null;
  member?: { name?: string | null } | null;
  member_name?: string | null;
  member_id?: string;
}

export function filterAndSortDailyRows<T extends DailySortableRow>(
  rows: T[],
  options: {
    sortOrder: DailySortOrder;
    activityFilter: DailyActivityFilter;
    searchQuery?: string;
  }
): T[] {
  const q = (options.searchQuery || "").trim().toLowerCase();

  const filtered = rows.filter((row) => {
    const isFri = Boolean(row.is_friday ?? row.day_name === "Friday");
    const paymentAmt = row.daily_deposit ?? row.total_deposit ?? 0;

    if (options.activityFilter === "with_meals" && row.total_meals <= 0) {
      return false;
    }
    if (options.activityFilter === "with_payments" && paymentAmt === 0) {
      return false;
    }
    if (options.activityFilter === "friday" && !isFri) {
      return false;
    }
    if (options.activityFilter === "regular" && isFri) {
      return false;
    }

    if (q) {
      const formatted = formatDate(row.meal_date).toLowerCase();
      const dayText = (row.day_name || "").toLowerCase();
      const fridayTag = isFri ? "friday" : "";
      if (
        !row.meal_date.toLowerCase().includes(q) &&
        !formatted.includes(q) &&
        !dayText.includes(q) &&
        !fridayTag.includes(q)
      ) {
        return false;
      }
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (options.sortOrder === "oldest") {
      return a.meal_date.localeCompare(b.meal_date);
    }
    if (options.sortOrder === "cost_desc") {
      const aCost = a.total_cost ?? a.cost ?? 0;
      const bCost = b.total_cost ?? b.cost ?? 0;
      return bCost - aCost || b.meal_date.localeCompare(a.meal_date);
    }
    if (options.sortOrder === "meals_desc") {
      return b.total_meals - a.total_meals || b.meal_date.localeCompare(a.meal_date);
    }
    return b.meal_date.localeCompare(a.meal_date);
  });

  return sorted;
}

export function filterAndSortDeposits<T extends DepositSortableRow>(
  rows: T[],
  options: {
    sortOrder: DepositSortOrder;
    searchQuery?: string;
    memberId?: string;
    startDate?: string;
    endDate?: string;
  }
): T[] {
  const q = (options.searchQuery || "").trim().toLowerCase();

  const filtered = rows.filter((row) => {
    if (options.memberId && options.memberId !== "all" && row.member_id !== options.memberId) {
      return false;
    }
    if (options.startDate && row.deposit_date < options.startDate) {
      return false;
    }
    if (options.endDate && row.deposit_date > options.endDate) {
      return false;
    }
    if (q) {
      const memberName = (row.member_name || row.member?.name || "").toLowerCase();
      const noteText = (row.note || "").toLowerCase();
      const dateStr = row.deposit_date.toLowerCase();
      const formatted = formatDate(row.deposit_date).toLowerCase();
      const amtStr = String(row.amount ?? row.total_amount ?? "");
      if (
        !memberName.includes(q) &&
        !noteText.includes(q) &&
        !dateStr.includes(q) &&
        !formatted.includes(q) &&
        !amtStr.includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    const aAmt = a.amount ?? a.total_amount ?? 0;
    const bAmt = b.amount ?? b.total_amount ?? 0;

    if (options.sortOrder === "oldest") {
      return a.deposit_date.localeCompare(b.deposit_date);
    }
    if (options.sortOrder === "amount_desc") {
      return bAmt - aAmt || b.deposit_date.localeCompare(a.deposit_date);
    }
    if (options.sortOrder === "amount_asc") {
      return aAmt - bAmt || b.deposit_date.localeCompare(a.deposit_date);
    }
    return b.deposit_date.localeCompare(a.deposit_date);
  });

  return sorted;
}

export function filterAndSortMembers<T extends { name: string }>(
  rows: T[],
  options: {
    sortOrder: MemberSortOrder;
    statusFilter: MemberBalanceFilter;
    searchQuery?: string;
    getBalance: (row: T) => number;
    getCost: (row: T) => number;
    getMeals: (row: T) => number;
  }
): T[] {
  const q = (options.searchQuery || "").trim().toLowerCase();

  const filtered = rows.filter((row) => {
    const bal = options.getBalance(row);
    if (options.statusFilter === "advance" && bal < 0) return false;
    if (options.statusFilter === "due" && bal >= 0) return false;
    if (q && !row.name.toLowerCase().includes(q)) return false;
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (options.sortOrder === "balance_asc") {
      return options.getBalance(a) - options.getBalance(b) || a.name.localeCompare(b.name);
    }
    if (options.sortOrder === "balance_desc") {
      return options.getBalance(b) - options.getBalance(a) || a.name.localeCompare(b.name);
    }
    if (options.sortOrder === "cost_desc") {
      return options.getCost(b) - options.getCost(a) || a.name.localeCompare(b.name);
    }
    if (options.sortOrder === "meals_desc") {
      return options.getMeals(b) - options.getMeals(a) || a.name.localeCompare(b.name);
    }
    return a.name.localeCompare(b.name);
  });

  return sorted;
}
