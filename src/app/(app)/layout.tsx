import { redirect } from "next/navigation";
import { headers } from "next/headers";
import {
  createClient,
  getAuthenticatedUser,
  getServerCurrentUserProfile,
} from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/app-shell";
import { getFirstAllowedPath, isPathAllowedForUser } from "@/lib/permissions";
import { UserPermissions, UserRole } from "@/types";

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let userRole: UserRole = "admin";
  let userEmail: string | undefined;
  let memberName: string | undefined;
  let memberId: string | null = null;
  let displayName: string | null = null;
  let permissions: UserPermissions = {};

  try {
    const supabase = await createClient();
    const user = await getAuthenticatedUser(supabase);

    if (!user) {
      redirect("/login");
    }

    userEmail = user.email;
    const profile = await getServerCurrentUserProfile(supabase, user);
    if (profile) {
      userRole = profile.role;
      memberName = profile.member_name;
      memberId = profile.member_id || null;
      displayName = profile.display_name || null;
      permissions = profile.permissions || {};
    }

    // Server-Side Role & Custom Permission Route Guard
    const headerList = await headers();
    const pathname = headerList.get("x-pathname") || "";

    if (pathname && !isPathAllowedForUser(userRole, pathname, permissions)) {
      const fallback = getFirstAllowedPath(userRole, permissions);
      if (fallback !== pathname) {
        redirect(fallback);
      }
    }
  } catch (err: unknown) {
    // If it is the Next.js redirect throw, rethrow it so Next.js redirects
    if (
      err &&
      typeof err === "object" &&
      "digest" in err &&
      typeof (err as { digest: string }).digest === "string" &&
      (err as { digest: string }).digest.startsWith("NEXT_REDIRECT")
    ) {
      throw err;
    }

    // If Supabase environment variables are missing during initial setup, allow access to view setup status
    const message = err instanceof Error ? err.message : "";
    if (message.includes("Missing Supabase environment variables")) {
      return <AppShell userRole="admin">{children}</AppShell>;
    }

    // Otherwise redirect to login for security
    redirect("/login");
  }

  return (
    <AppShell
      userRole={userRole}
      userEmail={userEmail}
      memberName={memberName}
      memberId={memberId}
      displayName={displayName}
      permissions={permissions}
    >
      {children}
    </AppShell>
  );
}
