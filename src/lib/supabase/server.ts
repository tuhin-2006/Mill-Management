import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cache } from "react";
import { getCurrentUserProfile } from "@/lib/services";

/**
 * Creates a server Supabase client with cookie access.
 * Safe to call in Server Components, Server Actions, and Route Handlers.
 * Memoized per-request using React.cache to avoid redundant client instantiations.
 */
export const createClient = cache(async () => {
  const cookieStore = await cookies();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Missing Supabase environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be configured."
    );
  }

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Can be safely ignored if called from a Server Component
        }
      },
    },
  });
});

/**
 * Per-request memoized authentication check.
 * Prefers fast JWT verification via getClaims() when available and falls back to getUser().
 */
export const getAuthenticatedUser = cache(async (supabase: SupabaseClient) => {
  if (typeof supabase.auth.getClaims === "function") {
    try {
      const { data, error } = await supabase.auth.getClaims();
      const claims = data?.claims;
      if (!error && claims?.sub) {
        return {
          id: claims.sub,
          email: typeof claims.email === "string" ? claims.email : undefined,
          user_metadata:
            claims.user_metadata && typeof claims.user_metadata === "object"
              ? (claims.user_metadata as Record<string, unknown>)
              : {},
          app_metadata:
            claims.app_metadata && typeof claims.app_metadata === "object"
              ? (claims.app_metadata as Record<string, unknown>)
              : {},
        };
      }
    } catch {
      // Fall back safely to getUser()
    }
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  return user;
});

/**
 * Per-request memoized user profile lookup shared across Layout and Page Server Components.
 */
export const getServerCurrentUserProfile = cache(
  async (
    supabase: SupabaseClient,
    user: { id: string; email?: string } | null
  ) => {
    if (!user) return null;
    return getCurrentUserProfile(supabase, user);
  }
);
