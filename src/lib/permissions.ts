import { FeatureKey, UserPermissions, UserRole } from "@/types";

export interface FeatureDefinition {
  key: FeatureKey;
  label: string;
  labelBn: string;
  description: string;
  href: string;
  supportsEdit: boolean;
  editHint?: string;
}

/**
 * Single source of truth for assignable feature permissions.
 * Note: Managing Access Profiles (/access-profiles) is strictly reserved for `admin`.
 */
export const FEATURE_DEFINITIONS: FeatureDefinition[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    labelBn: "ড্যাশবোর্ড",
    description: "Group overview, today's meals, and balance summary.",
    href: "/",
    supportsEdit: false,
  },
  {
    key: "meals",
    label: "Daily Meal Entry",
    labelBn: "দৈনিক মিল এন্ট্রি",
    description: "View saved daily meals or add/update/delete attendance.",
    href: "/meals",
    supportsEdit: true,
    editHint: "Add, update, reset & delete meals",
  },
  {
    key: "members",
    label: "Members",
    labelBn: "সদস্য তালিকা",
    description: "View member roster & balances or add/edit/status toggle.",
    href: "/members",
    supportsEdit: true,
    editHint: "Add, edit, activate/deactivate & delete members",
  },
  {
    key: "deposits",
    label: "Deposit & Balance",
    labelBn: "জমা ও ব্যালেন্স",
    description: "View deposit logs or add/edit/delete payments.",
    href: "/deposits",
    supportsEdit: true,
    editHint: "Add, edit & delete deposits",
  },
  {
    key: "ledger",
    label: "Total Mill Ledger",
    labelBn: "মোট মিল খতিয়ান",
    description: "Full daily running balance, payments & member statements.",
    href: "/ledger",
    supportsEdit: false,
  },
  {
    key: "reports",
    label: "History & Reports",
    labelBn: "রিপোর্ট ও ইতিহাস",
    description: "Summary analytics and exportable reports.",
    href: "/reports",
    supportsEdit: false,
  },
  {
    key: "email_reports",
    label: "Email Reports",
    labelBn: "ইমেইল রিপোর্ট",
    description: "View delivery logs or dispatch/manage email reports.",
    href: "/email-reports",
    supportsEdit: true,
    editHint: "Send reports, toggle auto-email & manage logs",
  },
  {
    key: "trash",
    label: "Trash",
    labelBn: "ট্র্যাশ / ব্যাকআপ",
    description: "View 10-day deleted items or restore/permanently delete.",
    href: "/trash",
    supportsEdit: true,
    editHint: "Restore or permanently delete items",
  },
  {
    key: "settings",
    label: "Settings",
    labelBn: "সেটিংস",
    description: "View meal prices & app settings or update them.",
    href: "/settings",
    supportsEdit: true,
    editHint: "Update meal rates, schedule & app config",
  },
];

export const FEATURE_MAP: Record<FeatureKey, FeatureDefinition> = FEATURE_DEFINITIONS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<FeatureKey, FeatureDefinition>
);

export const FEATURE_KEYS: FeatureKey[] = FEATURE_DEFINITIONS.map((f) => f.key);

export interface PermissionPreset {
  id: string;
  label: string;
  labelBn: string;
  description: string;
  permissions: UserPermissions;
}

export const PERMISSION_PRESETS: PermissionPreset[] = [
  {
    id: "meal_manager",
    label: "Meal Manager",
    labelBn: "মিল ম্যানেজার",
    description: "Can enter/update daily meals & view dashboard, ledger, and reports.",
    permissions: {
      dashboard: { view: true, edit: false },
      meals: { view: true, edit: true },
      ledger: { view: true, edit: false },
      reports: { view: true, edit: false },
    },
  },
  {
    id: "accounts_manager",
    label: "Accounts / Treasurer",
    labelBn: "হিসাবরক্ষক",
    description: "Can manage deposits & view dashboard, members, ledger, and reports.",
    permissions: {
      dashboard: { view: true, edit: false },
      members: { view: true, edit: false },
      deposits: { view: true, edit: true },
      ledger: { view: true, edit: false },
      reports: { view: true, edit: false },
    },
  },
  {
    id: "full_viewer",
    label: "Read-Only Auditor",
    labelBn: "শুধু দেখার এক্সেস",
    description: "View-only access to all core mess features with zero edit rights.",
    permissions: {
      dashboard: { view: true, edit: false },
      meals: { view: true, edit: false },
      members: { view: true, edit: false },
      deposits: { view: true, edit: false },
      ledger: { view: true, edit: false },
      reports: { view: true, edit: false },
    },
  },
  {
    id: "co_manager",
    label: "Co-Manager",
    labelBn: "সহ-ম্যানেজার",
    description: "Can edit meals, members, and deposits, and view ledger/reports.",
    permissions: {
      dashboard: { view: true, edit: false },
      meals: { view: true, edit: true },
      members: { view: true, edit: true },
      deposits: { view: true, edit: true },
      ledger: { view: true, edit: false },
      reports: { view: true, edit: false },
      trash: { view: true, edit: false },
    },
  },
];

/**
 * Sanitizes incoming permissions JSON into a strict, normalized shape.
 * Guarantees:
 * - Unknown feature keys are stripped.
 * - Features with `supportsEdit === false` always have `edit: false`.
 * - Enabling `edit` automatically sets `view: true`.
 */
export function normalizePermissions(raw: unknown): UserPermissions {
  const result: UserPermissions = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return result;
  }

  const record = raw as Record<string, unknown>;
  for (const def of FEATURE_DEFINITIONS) {
    const entry = record[def.key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const perm = entry as { view?: unknown; edit?: unknown };
    const canEdit = def.supportsEdit && Boolean(perm.edit);
    const canView = Boolean(perm.view) || canEdit;
    if (canView || canEdit) {
      result[def.key] = {
        view: canView,
        edit: canEdit,
      };
    }
  }

  return result;
}

export function canViewFeature(
  role: UserRole | undefined | null,
  permissions: UserPermissions | undefined | null,
  feature: FeatureKey
): boolean {
  if (role === "admin") return true;
  if (role !== "custom") return false;
  const perm = permissions?.[feature];
  return Boolean(perm?.view || perm?.edit);
}

export function canEditFeature(
  role: UserRole | undefined | null,
  permissions: UserPermissions | undefined | null,
  feature: FeatureKey
): boolean {
  if (role === "admin") return true;
  if (role !== "custom") return false;
  const def = FEATURE_MAP[feature];
  if (!def?.supportsEdit) return false;
  return Boolean(permissions?.[feature]?.edit);
}

export function getFeatureForPath(pathname: string): FeatureKey | "access_profiles" | null {
  if (!pathname) return null;
  if (pathname === "/access-profiles") return "access_profiles";
  if (pathname === "/") return "dashboard";
  for (const def of FEATURE_DEFINITIONS) {
    if (def.href !== "/" && (pathname === def.href || pathname.startsWith(`${def.href}/`))) {
      return def.key;
    }
  }
  return null;
}

export function getAllowedPathsForCustomUser(permissions?: UserPermissions | null): string[] {
  const paths: string[] = [];
  for (const def of FEATURE_DEFINITIONS) {
    if (canViewFeature("custom", permissions, def.key)) {
      paths.push(def.href);
    }
  }
  return paths;
}

export function getFirstAllowedPath(
  role: UserRole | undefined | null,
  permissions?: UserPermissions | null
): string {
  if (role === "admin") return "/";
  if (role === "member" || role === "group_ledger_viewer") return "/";
  if (role === "custom") {
    const allowed = getAllowedPathsForCustomUser(permissions);
    return allowed[0] || "/";
  }
  return "/";
}

export function isPathAllowedForUser(
  role: UserRole | undefined | null,
  pathname: string,
  permissions?: UserPermissions | null
): boolean {
  if (!pathname) return true;
  if (role === "admin") return true;

  if (role === "member") {
    return ["/", "/my-meals", "/my-deposits", "/my-statement"].includes(pathname);
  }

  if (role === "group_ledger_viewer") {
    return ["/", "/reports"].includes(pathname);
  }

  if (role === "custom") {
    if (pathname === "/access-profiles") return false;
    const feature = getFeatureForPath(pathname);
    if (!feature || feature === "access_profiles") return false;
    return canViewFeature("custom", permissions, feature);
  }

  return false;
}

export function countGrantedPermissions(permissions?: UserPermissions | null): {
  viewCount: number;
  editCount: number;
  totalFeatures: number;
} {
  let viewCount = 0;
  let editCount = 0;
  for (const def of FEATURE_DEFINITIONS) {
    const perm = permissions?.[def.key];
    if (perm?.view || perm?.edit) viewCount += 1;
    if (def.supportsEdit && perm?.edit) editCount += 1;
  }
  return { viewCount, editCount, totalFeatures: FEATURE_DEFINITIONS.length };
}
