import { createClient } from '@supabase/supabase-js';

const cleanEnv = (value) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/^["']|["']$/g, '').trim();
  return trimmed ? trimmed : undefined;
};

const readStaticEnv = () => {
  const hasImportMetaEnv = typeof import.meta !== 'undefined' && Boolean(import.meta.env);
  const hasProcessEnv = typeof process !== 'undefined' && Boolean(process.env);

  const url =
    cleanEnv(hasImportMetaEnv ? import.meta.env.VITE_SUPABASE_URL : undefined) ||
    cleanEnv(hasProcessEnv ? process.env.VITE_SUPABASE_URL : undefined);

  const publishableKey =
    cleanEnv(hasImportMetaEnv ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY : undefined) ||
    cleanEnv(hasProcessEnv ? process.env.VITE_SUPABASE_PUBLISHABLE_KEY : undefined);

  const anonKey =
    cleanEnv(hasImportMetaEnv ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined) ||
    cleanEnv(hasProcessEnv ? process.env.VITE_SUPABASE_ANON_KEY : undefined);

  return { url, key: publishableKey || anonKey };
};

const normalizeSupabaseUrl = (raw) => {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    // Strip accidental /rest/v1 or /auth/v1 path if pasted from API docs
    if (/^\/(rest|auth)\/v1(\/.*)?$/i.test(parsed.pathname)) {
      return parsed.origin;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
};

const staticEnv = readStaticEnv();
const rawSupabaseUrl = normalizeSupabaseUrl(staticEnv.url);
const rawSupabaseKey = staticEnv.key;

export const isSupabaseConfigured = Boolean(
  rawSupabaseUrl &&
    rawSupabaseKey &&
    !rawSupabaseUrl.includes('placeholder-project.supabase.co') &&
    rawSupabaseKey !== 'placeholder-publishable-key'
);

if (!isSupabaseConfigured && typeof window !== 'undefined') {
  console.error(
    '[Supabase] Production configuration missing: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in your deployment environment variables and redeploy.'
  );
}

const supabaseUrl = (rawSupabaseUrl || 'https://placeholder-project.supabase.co').replace(/\/+$/, '');
const supabaseKey = rawSupabaseKey || 'placeholder-publishable-key';

export const supabase = createClient(supabaseUrl, supabaseKey);

