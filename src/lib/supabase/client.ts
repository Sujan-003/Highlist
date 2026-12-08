import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseConfig(): {
  url: string;
  publishableKey: string;
  allowedOwnerEmail: string;
  configured: boolean;
} {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '';
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
  const allowedOwnerEmail =
    process.env.NEXT_PUBLIC_OWNER_EMAIL?.trim().toLowerCase() ?? '';

  return {
    url,
    publishableKey,
    allowedOwnerEmail,
    configured: Boolean(url && publishableKey),
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().configured;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;

  if (!cachedClient) {
    cachedClient = createClient(cfg.url, cfg.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export function isOwnerEmailAllowed(email: string): boolean {
  const { allowedOwnerEmail } = getSupabaseConfig();
  if (!allowedOwnerEmail) return true;
  return email.trim().toLowerCase() === allowedOwnerEmail;
}
