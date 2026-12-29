"use client";

import * as React from "react";
import { FeatureKey, UserPermissions, UserRole } from "@/types";
import { canEditFeature, canViewFeature } from "@/lib/permissions";

interface PermissionsContextValue {
  userRole: UserRole;
  permissions: UserPermissions;
  displayName?: string | null;
  isAdmin: boolean;
  canView: (feature: FeatureKey) => boolean;
  canEdit: (feature: FeatureKey) => boolean;
  isReadOnly: (feature: FeatureKey) => boolean;
}

const PermissionsContext = React.createContext<PermissionsContextValue>({
  userRole: "admin",
  permissions: {},
  displayName: null,
  isAdmin: true,
  canView: () => true,
  canEdit: () => true,
  isReadOnly: () => false,
});

export function PermissionsProvider({
  userRole = "admin",
  permissions = {},
  displayName = null,
  children,
}: {
  userRole?: UserRole;
  permissions?: UserPermissions;
  displayName?: string | null;
  children: React.ReactNode;
}) {
  const value = React.useMemo<PermissionsContextValue>(() => {
    const isAdmin = userRole === "admin";
    return {
      userRole,
      permissions,
      displayName,
      isAdmin,
      canView: (feature: FeatureKey) => canViewFeature(userRole, permissions, feature),
      canEdit: (feature: FeatureKey) => canEditFeature(userRole, permissions, feature),
      isReadOnly: (feature: FeatureKey) =>
        userRole === "custom" &&
        canViewFeature(userRole, permissions, feature) &&
        !canEditFeature(userRole, permissions, feature),
    };
  }, [userRole, permissions, displayName]);

  return (
    <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>
  );
}

export function usePermissions(): PermissionsContextValue {
  return React.useContext(PermissionsContext);
}
