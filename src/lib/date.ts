/**
 * Date and currency helper utilities for Asia/Dhaka timezone.
 */

export const DHAKA_TIMEZONE = "Asia/Dhaka";

/**
 * Returns today's date in YYYY-MM-DD formatted specifically in Asia/Dhaka timezone.
 */
export function getTodayInDhaka(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: DHAKA_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

/**
 * Safely parses any date string (YYYY-MM-DD, ISO 8601 timestamp, or Date) in Dhaka timezone.
 */
export function parseDateSafely(dateString?: string | null): Date | null {
  if (!dateString) return null;
  const str = dateString.trim();
  // 1. Pure YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [year, month, day] = str.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  // 2. ISO or standard date
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return parsed;
  }
  // 3. Fallback extraction of YYYY-MM-DD
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return null;
}

/**
 * Formats a YYYY-MM-DD string or ISO timestamp into a readable date (e.g. "15 Nov 2026").
 */
export function formatDate(dateString?: string | null): string {
  if (!dateString) return "";
  const date = parseDateSafely(dateString);
  if (!date || isNaN(date.getTime())) return dateString;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: DHAKA_TIMEZONE,
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return dateString;
  }
}

/**
 * Formats a YYYY-MM-DD string or ISO timestamp into full date format (e.g. "Sunday, 15 November 2026").
 */
export function formatFullDate(dateString?: string | null): string {
  if (!dateString) return "";
  const date = parseDateSafely(dateString);
  if (!date || isNaN(date.getTime())) return dateString;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: DHAKA_TIMEZONE,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  } catch {
    return dateString;
  }
}

/**
 * Formats an ISO timestamp or date-time into a readable date + time (e.g. "16 Nov 2026, 09:30 PM").
 */
export function formatDateTime(dateString?: string | null): string {
  if (!dateString) return "";
  const date = parseDateSafely(dateString);
  if (!date || isNaN(date.getTime())) return dateString;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: DHAKA_TIMEZONE,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  } catch {
    return dateString;
  }
}

/**
 * Returns the weekday name (e.g. "Friday", "Saturday") for a given date in Dhaka.
 */
export function getWeekdayName(dateString?: string | null): string {
  if (!dateString) return "";
  const date = parseDateSafely(dateString);
  if (!date || isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: DHAKA_TIMEZONE,
      weekday: "long",
    }).format(date);
  } catch {
    return "";
  }
}

/**
 * Checks if the given date is a Friday in Dhaka.
 */
export function isFridayDate(dateString: string): boolean {
  return getWeekdayName(dateString).toLowerCase() === "friday";
}

/**
 * Formats an amount into BDT (e.g. ৳60 or ৳1,200).
 */
export function formatBDT(amount: number): string {
  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);
  const formatted = new Intl.NumberFormat("en-BD", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(absAmount);

  return isNegative ? `-৳${formatted}` : `৳${formatted}`;
}

export type DatePreset = "this_week" | "this_month" | "last_month" | "all";

/**
 * Returns startDate and endDate strings in YYYY-MM-DD for a chosen preset.
 */
export function getPresetDateRange(preset: DatePreset): {
  startDate: string;
  endDate: string;
} {
  const today = getTodayInDhaka();
  const [yearStr, monthStr, dayStr] = today.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  if (preset === "all") {
    return { startDate: "", endDate: "" };
  }

  if (preset === "this_month") {
    const start = `${yearStr}-${String(month).padStart(2, "0")}-01`;
    return { startDate: start, endDate: today };
  }

  if (preset === "last_month") {
    let lastMonthYear = year;
    let lastMonth = month - 1;
    if (lastMonth < 1) {
      lastMonth = 12;
      lastMonthYear = year - 1;
    }
    const lastDayOfLastMonth = new Date(lastMonthYear, lastMonth, 0).getDate();
    const start = `${lastMonthYear}-${String(lastMonth).padStart(2, "0")}-01`;
    const end = `${lastMonthYear}-${String(lastMonth).padStart(2, "0")}-${String(lastDayOfLastMonth).padStart(2, "0")}`;
    return { startDate: start, endDate: end };
  }

  if (preset === "this_week") {
    const now = new Date(year, month - 1, day);
    const past7 = new Date(now);
    past7.setDate(past7.getDate() - 6);
    const pYear = past7.getFullYear();
    const pMonth = String(past7.getMonth() + 1).padStart(2, "0");
    const pDay = String(past7.getDate()).padStart(2, "0");
    return {
      startDate: `${pYear}-${pMonth}-${pDay}`,
      endDate: today,
    };
  }

  return { startDate: "", endDate: "" };
}

const BANGLA_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

const BANGLA_WEEKDAYS: Record<string, string> = {
  saturday: "শনিবার",
  sunday: "রবিবার",
  monday: "সোমবার",
  tuesday: "মঙ্গলবার",
  wednesday: "বুধবার",
  thursday: "বৃহস্পতিবার",
  friday: "শুক্রবার",
};

/**
 * Converts ASCII digits to Bengali digits (e.g. "20:00" -> "২০:০০").
 */
export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

/**
 * Returns the Bengali weekday name for an English weekday (e.g. "Friday" -> "শুক্রবার").
 */
export function getBanglaWeekdayName(dayName?: string | null): string {
  if (!dayName) return "শুক্রবার";
  return BANGLA_WEEKDAYS[dayName.trim().toLowerCase()] || dayName;
}

function parse24HourTime(time24?: string | null): { hour: number; minute: number } {
  const parts = (time24 || "20:00").trim().split(":");
  const parsedH = parseInt(parts[0] || "20", 10);
  const parsedM = parseInt(parts[1] || "0", 10);
  const hour = Number.isFinite(parsedH) ? ((parsedH % 24) + 24) % 24 : 20;
  const minute = Number.isFinite(parsedM) ? Math.max(0, Math.min(59, parsedM)) : 0;
  return { hour, minute };
}

/**
 * Formats a 24-hour HH:MM string into 12-hour format (e.g. "20:00" -> "8:00 PM").
 */
export function formatTime12Hour(time24?: string | null): string {
  const { hour, minute } = parse24HourTime(time24);
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/**
 * Formats a 24-hour HH:MM string into natural Bengali time (e.g. "20:00" -> "রাত ৮:০০ টায়").
 */
export function formatBanglaTime(time24?: string | null): string {
  const { hour, minute } = parse24HourTime(time24);
  const hour12 = hour % 12 || 12;

  let period = "রাত";
  if (hour >= 4 && hour < 6) {
    period = "ভোর";
  } else if (hour >= 6 && hour < 12) {
    period = "সকাল";
  } else if (hour >= 12 && hour < 16) {
    period = "দুপুর";
  } else if (hour >= 16 && hour < 18) {
    period = "বিকাল";
  } else if (hour >= 18 && hour < 20) {
    period = "সন্ধ্যা";
  }

  return `${period} ${toBanglaDigits(hour12)}:${toBanglaDigits(String(minute).padStart(2, "0"))} টায়`;
}

/**
 * Computes human-readable remaining backup time before automatic deletion.
 */
export function formatTrashRemainingTime(expiresAt: string): {
  label: string;
  banglaLabel: string;
  daysLeft: number;
  isExpiringSoon: boolean;
  isCritical: boolean;
} {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (isNaN(diffMs) || diffMs <= 0) {
    return {
      label: "Expiring now",
      banglaLabel: "শীঘ্রই মুছে যাবে",
      daysLeft: 0,
      isExpiringSoon: true,
      isCritical: true,
    };
  }

  const totalHours = Math.ceil(diffMs / (1000 * 60 * 60));
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (totalHours < 24) {
    return {
      label: `${totalHours} hour${totalHours === 1 ? "" : "s"} left`,
      banglaLabel: `${toBanglaDigits(totalHours)} ঘণ্টা বাকি`,
      daysLeft: 0,
      isExpiringSoon: true,
      isCritical: true,
    };
  }

  return {
    label: `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`,
    banglaLabel: `${toBanglaDigits(daysLeft)} দিন বাকি`,
    daysLeft,
    isExpiringSoon: daysLeft <= 3,
    isCritical: daysLeft <= 1,
  };
}

/**
 * Validates whether a string is a strictly valid YYYY-MM-DD calendar date.
 */
export function isValidDateString(dateString?: string | null): boolean {
  if (!dateString) return false;
  const trimmed = dateString.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Adds or subtracts whole calendar days to a YYYY-MM-DD date string safely in UTC.
 */
export function addDaysToDateString(dateString: string, deltaDays: number): string {
  const [y, m, d] = dateString.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Computes exact whole calendar days between two YYYY-MM-DD dates (toDate - fromDate).
 */
export function diffCalendarDays(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Formats a YYYY-MM-DD date string into a compact label (e.g. "18 Dec").
 */
export function formatShortDate(dateString?: string | null): string {
  if (!dateString) return "";
  if (isValidDateString(dateString)) {
    const [y, m, d] = dateString.trim().split("-").map(Number);
    const noonUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: DHAKA_TIMEZONE,
      day: "numeric",
      month: "short",
    }).format(noonUtc);
  }
  return formatDate(dateString);
}

/**
 * Returns bilingual relative age labels for a past day offset.
 */
export function formatDaysAgoLabel(daysAgo: number): { en: string; bn: string } {
  if (daysAgo <= 0) return { en: "Today", bn: "আজ" };
  if (daysAgo === 1) return { en: "Yesterday", bn: "গতকাল" };
  return {
    en: `${daysAgo} days ago`,
    bn: `${toBanglaDigits(daysAgo)} দিন আগে`,
  };
}

/**
 * Shifts a YYYY-MM month key by deltaMonths.
 */
export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Formats a YYYY-MM month key into "December 2026".
 */
export function getMonthTitle(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m) return yearMonth;
  const noonUtc = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: DHAKA_TIMEZONE,
    month: "long",
    year: "numeric",
  }).format(noonUtc);
}

/**
 * Generates Sunday-start calendar grid dates and leading blank count for a YYYY-MM month.
 */
export function getMonthCalendarGrid(yearMonth: string): {
  leadingBlanks: number;
  dates: string[];
} {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m) return { leadingBlanks: 0, dates: [] };
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const leadingBlanks = firstDay.getUTCDay(); // 0 = Sun ... 6 = Sat
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    dates.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return { leadingBlanks, dates };
}

