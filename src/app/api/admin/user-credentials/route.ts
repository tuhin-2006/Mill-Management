import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { getCurrentUserProfile, invalidateCache } from "@/lib/services";

export interface CredentialDetail {
  userId: string;
  email: string;
  displayUsername: string;
  displayPassword: string | null;
  role: string;
  createdAt: string;
  lastSignInAt: string | null;
}

interface CachedCredentials {
  credentialsMap: Record<string, CredentialDetail>;
  viewerCredentials: CredentialDetail[];
  timestamp: number;
}

let credentialsCache: CachedCredentials | null = null;
const CREDENTIALS_CACHE_TTL_MS = 30_000; // 30 seconds

export function invalidateCredentialsCache(): void {
  credentialsCache = null;
}

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createAdminClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function formatCredentialDetail(
  user: {
    id: string;
    email?: string;
    created_at: string;
    last_sign_in_at?: string | null;
    user_metadata?: Record<string, unknown>;
  },
  fallbackEmail: string,
  role: string,
  fallbackName?: string
): CredentialDetail {
  const rawEmail = user.email || fallbackEmail || "";
  const metaUsername =
    typeof user.user_metadata?.display_username === "string"
      ? user.user_metadata.display_username
      : "";
  const metaPassword =
    typeof user.user_metadata?.display_password === "string" &&
    user.user_metadata.display_password.length > 0
      ? user.user_metadata.display_password
      : null;

  const cleanFallback = fallbackName ? fallbackName.toLowerCase().replace(/\s+/g, "") : "";
  const displayUsername =
    metaUsername ||
    (rawEmail.endsWith("@mill.local") ? rawEmail.replace(/@mill\.local$/i, "") : rawEmail) ||
    cleanFallback;

  return {
    userId: user.id,
    email: rawEmail,
    displayUsername,
    displayPassword: metaPassword,
    role,
    createdAt: user.created_at,
    lastSignInAt: user.last_sign_in_at || null,
  };
}

export async function GET(req: Request) {
  try {
    const supabase = await createServerClient();
    const callerProfile = await getCurrentUserProfile(supabase);

    if (!callerProfile || callerProfile.role !== "admin") {
      return NextResponse.json(
        { error: "Forbidden: Only administrators can view user credentials." },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const memberId = url.searchParams.get("memberId");
    const roleFilter = url.searchParams.get("role");

    let credentialsMap: Record<string, CredentialDetail>;
    let viewerCredentials: CredentialDetail[];

    if (
      credentialsCache &&
      Date.now() - credentialsCache.timestamp < CREDENTIALS_CACHE_TTL_MS
    ) {
      credentialsMap = credentialsCache.credentialsMap;
      viewerCredentials = credentialsCache.viewerCredentials;
    } else {
      const supabaseAdmin = getSupabaseAdminClient();
      if (!supabaseAdmin) {
        return NextResponse.json(
          { error: "Server misconfiguration: SUPABASE_SERVICE_ROLE_KEY missing." },
          { status: 500 }
        );
      }

      const [
        { data: userList, error: listErr },
        { data: profiles, error: profErr },
        { data: members, error: memErr },
      ] = await Promise.all([
        supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        supabaseAdmin.from("profiles").select("*"),
        supabaseAdmin.from("members").select("*"),
      ]);

      if (listErr) {
        return NextResponse.json({ error: listErr.message }, { status: 500 });
      }
      if (profErr) {
        return NextResponse.json({ error: profErr.message }, { status: 500 });
      }
      if (memErr) {
        return NextResponse.json({ error: memErr.message }, { status: 500 });
      }

      const users = userList?.users || [];
      const profs = profiles || [];
      const mems = members || [];

      credentialsMap = {};

      for (const m of mems) {
        const linkedProf = profs.find((p) => p.member_id === m.id);
        const user = users.find(
          (u) => (m.user_id && u.id === m.user_id) || (linkedProf && u.id === linkedProf.id)
        );

        if (user) {
          credentialsMap[m.id] = formatCredentialDetail(
            user,
            linkedProf?.email || "",
            linkedProf?.role || "member",
            m.name
          );
        }
      }

      const usersById = new Map(users.map((u) => [u.id, u]));
      viewerCredentials = profs
        .filter((p) => p.role === "group_ledger_viewer")
        .map((p) => {
          const user = usersById.get(p.id);
          if (user) {
            return formatCredentialDetail(user, p.email || "", "group_ledger_viewer");
          }
          const rawEmail = p.email || "";
          return {
            userId: p.id,
            email: rawEmail,
            displayUsername: rawEmail.endsWith("@mill.local")
              ? rawEmail.replace(/@mill\.local$/i, "")
              : rawEmail,
            displayPassword: null,
            role: "group_ledger_viewer",
            createdAt: p.created_at || "",
            lastSignInAt: null,
          };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      credentialsCache = {
        credentialsMap,
        viewerCredentials,
        timestamp: Date.now(),
      };
    }

    if (memberId) {
      return NextResponse.json({
        success: true,
        credentials: credentialsMap[memberId] || null,
      });
    }

    if (roleFilter === "group_ledger_viewer") {
      return NextResponse.json({
        success: true,
        viewers: viewerCredentials,
      });
    }

    return NextResponse.json({
      success: true,
      credentials: credentialsMap,
      viewers: viewerCredentials,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal Server Error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const supabase = await createServerClient();
    const callerProfile = await getCurrentUserProfile(supabase);

    if (!callerProfile || callerProfile.role !== "admin") {
      return NextResponse.json(
        { error: "Forbidden: Only administrators can delete viewer credentials." },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const userId = (url.searchParams.get("userId") || "").trim();

    if (!userId) {
      return NextResponse.json({ error: "Missing required parameter 'userId'." }, { status: 400 });
    }

    if (userId === callerProfile.id) {
      return NextResponse.json(
        { error: "You cannot delete your own active administrator account." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdminClient();
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: "Server misconfiguration: SUPABASE_SERVICE_ROLE_KEY missing." },
        { status: 500 }
      );
    }

    const { data: targetProfile, error: profErr } = await supabaseAdmin
      .from("profiles")
      .select("id, role, email")
      .eq("id", userId)
      .maybeSingle();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    if (!targetProfile || targetProfile.role !== "group_ledger_viewer") {
      return NextResponse.json(
        { error: "Only viewer login accounts can be removed from this panel." },
        { status: 400 }
      );
    }

    const { error: deleteAuthErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteAuthErr) {
      return NextResponse.json(
        { error: `Failed to delete viewer account: ${deleteAuthErr.message}` },
        { status: 500 }
      );
    }

    await supabaseAdmin.from("profiles").delete().eq("id", userId);

    invalidateCredentialsCache();
    invalidateCache("user_credentials");
    invalidateCache("user_profile_");

    return NextResponse.json({
      success: true,
      message: `Viewer account (${targetProfile.email}) removed successfully.`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal Server Error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
