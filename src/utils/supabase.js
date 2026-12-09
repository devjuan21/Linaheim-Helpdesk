import { createClient } from '@supabase/supabase-js';

const getEnvVar = (key) => {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[key]) {
    const val = String(import.meta.env[key]).trim();
    if (val) return val;
  }
  if (typeof process !== 'undefined' && process.env && process.env[key]) {
    const val = String(process.env[key]).trim();
    if (val) return val;
  }
  return undefined;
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

const rawSupabaseUrl = normalizeSupabaseUrl(getEnvVar('VITE_SUPABASE_URL'));
const rawSupabaseKey =
  getEnvVar('VITE_SUPABASE_PUBLISHABLE_KEY') || getEnvVar('VITE_SUPABASE_ANON_KEY');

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

