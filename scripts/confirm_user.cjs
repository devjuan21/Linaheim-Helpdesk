/**
 * =============================================================================
 * Linaheim IT Helpdesk - Server-Side Auth Admin Email Confirmation Script
 * File: scripts/confirm_user.cjs
 * 
 * Safely confirms a Supabase Auth user's email using the official GoTrue
 * Auth Admin API: supabase.auth.admin.updateUserById(userId, { email_confirm: true })
 * 
 * SECURITY INVARIANTS:
 * - Requires SUPABASE_SERVICE_ROLE_KEY provided securely via environment or CLI arg.
 * - NEVER reads or writes service_role keys to frontend code or client .env.
 * - Does NOT modify database tables, RLS policies, profiles, or passwords.
 * =============================================================================
 */

const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

const TARGET_USER_ID = process.env.TARGET_USER_ID || 'ebe05853-9fbf-434f-b610-a6771e532a74';
const TARGET_EMAIL = process.env.TARGET_EMAIL || 'sadmin@linaheim.com';

function resolveSupabaseUrl() {
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL.trim();
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(/VITE_SUPABASE_URL\s*=\s*(.+)/);
    if (match) return match[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return 'https://eolvthtpaokonaogbahg.supabase.co';
}

const supabaseUrl = resolveSupabaseUrl();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.argv[2];

if (!serviceRoleKey) {
  console.error(`
[ERROR] SUPABASE_SERVICE_ROLE_KEY is required to invoke the Supabase Auth Admin API.
Usage:
  node scripts/confirm_user.cjs <SUPABASE_SERVICE_ROLE_KEY>
or:
  set SUPABASE_SERVICE_ROLE_KEY=your_secret_key
  node scripts/confirm_user.cjs
`);
  process.exit(1);
}

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

async function run() {
  console.log(`[INFO] Connecting to Supabase project: ${supabaseUrl}`);
  console.log(`[INFO] Confirming target account: ${TARGET_EMAIL} (ID: ${TARGET_USER_ID})`);

  const { data, error } = await supabaseAdmin.auth.admin.updateUserById(TARGET_USER_ID, {
    email_confirm: true,
  });

  if (error) {
    console.error('[ERROR] Failed to update user via Auth Admin API:', error.message);
    process.exit(1);
  }

  console.log('[SUCCESS] Account email confirmation updated successfully!');
  console.log('User Details:');
  console.log(' - User ID:           ', data.user.id);
  console.log(' - Email:             ', data.user.email);
  console.log(' - Email Confirmed At:', data.user.email_confirmed_at);
  console.log(' - Role:              ', data.user.role);
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});

