// =============================================================================
// Linaheim IT Helpdesk - Supabase Edge Function: admin-provision-user
// File: supabase/functions/admin-provision-user/index.ts
//
// Trusted server-side account & credential management using Supabase Auth Admin API
// and Web Crypto AES-256-GCM authenticated encryption:
//   - action: "provision"              -> admin_authorize_provision + auth.admin.createUser
//                                         + AES-256-GCM encryption + admin_complete_user_provisioning
//   - action: "get_temporary_password" -> admin_get_temporary_password (strict RBAC + audit log)
//                                         + AES-256-GCM server-side decryption
//   - action: "change_password"        -> change_user_password (verifies current password,
//                                         updates Auth password, clears encrypted temp password)
//   - action: "set_active_status"      -> admin_set_user_active_status + auth.admin.updateUserById (ban/unban)
//   - action: "delete_user"            -> admin_authorize_user_deletion + auth.admin.deleteUser
//                                         + admin_stamp_deletion_audit
//   - action: "reset_password"         -> resetPasswordForEmail OR temporary_password + AES-256-GCM
//
// SECURITY INVARIANTS:
//   - SUPABASE_SERVICE_ROLE_KEY and TEMP_PASSWORD_ENCRYPTION_KEY exist ONLY in the
//     Edge Function runtime and are NEVER exposed to frontend code or VITE_* variables.
//   - Temporary passwords are encrypted using authenticated encryption (AES-256-GCM)
//     with a unique 96-bit random IV and 128-bit authentication tag.
//   - Every request MUST carry the caller's Supabase session JWT in Authorization: Bearer <jwt>.
// =============================================================================

// @ts-ignore: Supabase Edge Runtime ESM URL import
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Ambient declarations for Deno runtime when inspected in standard editor / TypeScript environments
declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: {
    get: (key: string) => string | undefined;
  };
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type AppRole = 'super_admin' | 'admin' | 'it_support' | 'end_user';

interface ProvisionRequest {
  action?:
    | 'provision'
    | 'set_active_status'
    | 'delete_user'
    | 'reset_password'
    | 'get_temporary_password'
    | 'change_password';
  // For action = 'provision' (default if omitted)
  email?: string;
  password?: string;
  first_name?: string;
  last_name?: string;
  firstName?: string;
  lastName?: string;
  surname?: string;
  role_slug?: AppRole;
  department_id?: number | null;
  company_id?: number | null;
  phone_number?: string | null;
  // For action = 'set_active_status' | 'delete_user' | 'reset_password' | 'get_temporary_password'
  target_user_id?: string;
  target_email?: string;
  ticket_id?: string;
  ticketId?: string;
  is_active?: boolean;
  reason?: string | null;
  method?: 'recovery_link' | 'temporary_password' | 'custom_password';
  temporary_password?: string;
  // For action = 'change_password'
  current_password?: string;
  new_password?: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Derives a 256-bit AES-GCM CryptoKey from server-only secret material.
 * Never exposed to client code.
 */
async function deriveAes256GcmKey(secretMaterial: string): Promise<CryptoKey> {
  const encoded = new TextEncoder().encode(`linaheim-aes-256-gcm-v1:${secretMaterial}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return crypto.subtle.importKey(
    'raw',
    hashBuffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a temporary password using AES-256-GCM authenticated encryption
 * with a unique 12-byte (96-bit) cryptographically random IV and 128-bit auth tag.
 */
async function encryptTemporaryPasswordAes256Gcm(
  plaintext: string,
  secretMaterial: string
): Promise<{ ciphertext: string; iv: string; authTag: string }> {
  const key = await deriveAes256GcmKey(secretMaterial);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const plaintextBytes = new TextEncoder().encode(plaintext);
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer, tagLength: 128 },
    key,
    plaintextBytes.buffer as ArrayBuffer
  );

  const encryptedBytes = new Uint8Array(encryptedBuffer);
  const tagByteLength = 16; // 128-bit authentication tag
  const ciphertextBytes = encryptedBytes.slice(0, encryptedBytes.length - tagByteLength);
  const authTagBytes = encryptedBytes.slice(encryptedBytes.length - tagByteLength);

  return {
    ciphertext: bytesToBase64(ciphertextBytes),
    iv: bytesToBase64(iv),
    authTag: bytesToBase64(authTagBytes),
  };
}

/**
 * Decrypts and authenticates an AES-256-GCM encrypted temporary password payload.
 * Throws if ciphertext, IV, or authentication tag has been tampered with.
 */
async function decryptTemporaryPasswordAes256Gcm(
  payload: { ciphertext: string; iv: string; authTag: string },
  secretMaterial: string
): Promise<string> {
  const key = await deriveAes256GcmKey(secretMaterial);
  const ciphertextBytes = base64ToBytes(payload.ciphertext);
  const ivBytes = base64ToBytes(payload.iv);
  const authTagBytes = base64ToBytes(payload.authTag);

  const combined = new Uint8Array(ciphertextBytes.length + authTagBytes.length);
  combined.set(ciphertextBytes, 0);
  combined.set(authTagBytes, ciphertextBytes.length);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes.buffer as ArrayBuffer, tagLength: 128 },
    key,
    combined.buffer as ArrayBuffer
  );

  return new TextDecoder().decode(decryptedBuffer);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const encryptionSecret = Deno.env.get('TEMP_PASSWORD_ENCRYPTION_KEY') || serviceRoleKey;

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !encryptionSecret) {
    return jsonResponse(
      { error: 'Edge Function environment variables are missing.', code: 'server_misconfigured' },
      500
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonResponse(
      { error: 'Unauthorized: Missing caller Bearer token.', code: '42501' },
      401
    );
  }

  // Client scoped strictly to the caller's JWT (enforces RLS & auth.uid() inside RPCs)
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verify caller token with GoTrue before any operation
  const {
    data: { user: callerUser },
    error: callerAuthError,
  } = await callerClient.auth.getUser();

  if (callerAuthError || !callerUser) {
    return jsonResponse(
      { error: 'Unauthorized: Invalid or expired caller session.', code: '42501' },
      401
    );
  }

  let payload: ProvisionRequest;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.', code: '22023' }, 400);
  }

  const action = payload.action || 'provision';

  // Trusted service_role client ONLY for GoTrue Auth Admin API + service_role completion RPCs
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ---------------------------------------------------------------------------
  // ACTION 1: Account Provisioning (Super Admin -> Admin/Tech/User; Admin -> Tech/User)
  // ---------------------------------------------------------------------------
  if (action === 'provision') {
    const password = payload.password || '';
    if (password.length < 8) {
      return jsonResponse(
        { error: 'Temporary password must be at least 8 characters long.', code: '22023' },
        400
      );
    }

    const resolvedEmail = (payload.email || '').trim().toLowerCase();
    const resolvedFirstName = (payload.first_name || payload.firstName || '').trim();
    const resolvedLastName = (payload.last_name || payload.lastName || payload.surname || '').trim();

    // Step 1: Validate caller RBAC, role escalation rules, company/dept FKs, and email uniqueness
    const { data: authz, error: authzErr } = await callerClient.rpc('admin_authorize_provision', {
      p_email: resolvedEmail,
      p_first_name: resolvedFirstName,
      p_last_name: resolvedLastName,
      p_role_slug: payload.role_slug ?? null,
      p_department_id: payload.department_id ?? null,
      p_company_id: payload.company_id ?? null,
      p_phone_number: payload.phone_number ?? null,
    });

    if (authzErr || !authz?.authorized) {
      console.error('[admin-provision-user] Authorization failed:', {
        code: authzErr?.code,
        message: authzErr?.message,
      });
      const status = authzErr?.code === '42501' ? 403 : authzErr?.code === '23505' ? 409 : 400;
      return jsonResponse(
        {
          error: authzErr?.message || 'Account provisioning authorization failed.',
          code: authzErr?.code || '42501',
        },
        status
      );
    }

    const userMetadata = {
      first_name: authz.first_name,
      last_name: authz.last_name,
      full_name: `${authz.first_name} ${authz.last_name}`.trim(),
      role: authz.role_slug,
      department_id: authz.department_id,
      company_id: authz.company_id,
      must_change_password: true,
    };

    // Step 2: Encrypt temporary password using AES-256-GCM before persisting
    const encryptedTemp = await encryptTemporaryPasswordAes256Gcm(password, encryptionSecret);

    // Step 3: Create Auth user + email identity via official Supabase Auth Admin API
    //         email_confirm: true ensures NO confirmation or invitation email is sent.
    let newUserId: string | null = null;
    let createdFreshAuthUser = false;

    const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
      email: authz.email,
      password,
      email_confirm: true,
      user_metadata: userMetadata,
      app_metadata: {
        provider: 'email',
        providers: ['email'],
      },
    });

    if (createAuthErr || !createdAuth?.user?.id) {
      const lower = (createAuthErr?.message || '').toLowerCase();
      const isConflict = lower.includes('already') || lower.includes('registered');

      if (isConflict) {
        const { data: existingProf } = await supabaseAdmin
          .from('profiles')
          .select('id, role_id')
          .ilike('email', authz.email)
          .maybeSingle();

        if (existingProf?.id && existingProf.role_id === null) {
          const { error: reconcileAuthErr } = await supabaseAdmin.auth.admin.updateUserById(
            existingProf.id,
            {
              password,
              email_confirm: true,
              user_metadata: userMetadata,
            }
          );

          if (!reconcileAuthErr) {
            newUserId = existingProf.id;
            createdFreshAuthUser = false;
          }
        }
      }

      if (!newUserId) {
        console.error('[admin-provision-user] Auth Admin createUser failed:', {
          code: createAuthErr?.code || (isConflict ? '23505' : 'auth_admin_error'),
          message: createAuthErr?.message,
        });
        return jsonResponse(
          {
            error: isConflict
              ? `An account with email "${authz.email}" is already registered.`
              : createAuthErr?.message || 'Supabase Auth Admin createUser failed.',
            code: isConflict ? '23505' : 'auth_admin_error',
          },
          isConflict ? 409 : 400
        );
      }
    } else {
      newUserId = createdAuth.user.id;
      createdFreshAuthUser = true;
    }

    // Step 4: Atomically upsert public.profiles + encrypted temporary password + audit_logs
    let { data: syncData, error: syncErr } = await supabaseAdmin.rpc(
      'admin_complete_user_provisioning',
      {
        p_actor_id: callerUser.id,
        p_new_user_id: newUserId,
        p_email: authz.email,
        p_first_name: authz.first_name,
        p_last_name: authz.last_name,
        p_role_slug: authz.role_slug,
        p_department_id: authz.department_id,
        p_company_id: authz.company_id,
        p_phone_number: authz.phone_number,
        p_temp_password_ciphertext: encryptedTemp.ciphertext,
        p_temp_password_iv: encryptedTemp.iv,
        p_temp_password_auth_tag: encryptedTemp.authTag,
      }
    );

    // Backward-compatible fallback if DB still has the 9-parameter signature before Migration 16
    if (syncErr && (syncErr.code === 'PGRST202' || String(syncErr.message || '').includes('admin_complete_user_provisioning'))) {
      const legacySync = await supabaseAdmin.rpc('admin_complete_user_provisioning', {
        p_actor_id: callerUser.id,
        p_new_user_id: newUserId,
        p_email: authz.email,
        p_first_name: authz.first_name,
        p_last_name: authz.last_name,
        p_role_slug: authz.role_slug,
        p_department_id: authz.department_id,
        p_company_id: authz.company_id,
        p_phone_number: authz.phone_number,
      });
      syncData = legacySync.data;
      syncErr = legacySync.error;
    }

    if (syncErr) {
      console.error('[admin-provision-user] Profile synchronization failed:', {
        code: syncErr.code,
        message: syncErr.message,
        userId: newUserId,
      });
      if (createdFreshAuthUser) {
        await supabaseAdmin.auth.admin.deleteUser(newUserId);
      }
      return jsonResponse(
        {
          error: `Profile synchronization failed${createdFreshAuthUser ? ' and Auth user was rolled back safely' : ''}: ${syncErr.message}`,
          code: syncErr.code || 'profile_sync_failed',
        },
        500
      );
    }

    let employeeId = syncData?.employee_id || null;
    if (!employeeId) {
      const { data: profRecord } = await supabaseAdmin
        .from('profiles')
        .select('employee_id')
        .eq('id', newUserId)
        .maybeSingle();
      if (profRecord?.employee_id) {
        employeeId = profRecord.employee_id;
      }
    }

    return jsonResponse({
      ...syncData,
      employee_id: employeeId,
      user_id: newUserId,
      must_change_password: true,
      is_temporary_password: true,
    }, 201);
  }

  // ---------------------------------------------------------------------------
  // ACTION 2: Retrieve & Decrypt Temporary Password (Strict Admin / Super Admin RBAC)
  // ---------------------------------------------------------------------------
  if (action === 'get_temporary_password') {
    if (!payload.target_user_id) {
      return jsonResponse(
        { error: 'target_user_id is required to retrieve a temporary password.', code: '22023' },
        400
      );
    }

    // Verify caller RBAC, target account eligibility, must_change_password = true, and record audit log
    const { data: rpcData, error: rpcErr } = await callerClient.rpc('admin_get_temporary_password', {
      p_target_user_id: payload.target_user_id,
    });

    if (rpcErr || !rpcData?.success) {
      const httpStatus =
        rpcErr?.code === '42501'
          ? 403
          : rpcErr?.code === 'P0002'
          ? 404
          : 400;
      return jsonResponse(
        {
          error: rpcErr?.message || 'Unable to retrieve temporary password for this account.',
          code: rpcErr?.code || '42501',
        },
        httpStatus
      );
    }

    let decryptedPassword: string | null = rpcData.temporary_password || null;

    if (!decryptedPassword && rpcData.encryption_algorithm === 'AES-256-GCM') {
      if (!rpcData.ciphertext || !rpcData.iv || !rpcData.auth_tag) {
        return jsonResponse(
          { error: 'Encrypted temporary password metadata is incomplete.', code: 'P0002' },
          404
        );
      }

      try {
        decryptedPassword = await decryptTemporaryPasswordAes256Gcm(
          {
            ciphertext: rpcData.ciphertext,
            iv: rpcData.iv,
            authTag: rpcData.auth_tag,
          },
          encryptionSecret
        );
      } catch {
        return jsonResponse(
          { error: 'Failed to authenticate and decrypt temporary password.', code: 'decryption_failed' },
          500
        );
      }
    }

    if (!decryptedPassword) {
      return jsonResponse(
        { error: 'Temporary password is no longer available.', code: 'P0002' },
        404
      );
    }

    return jsonResponse(
      {
        success: true,
        user_id: rpcData.user_id,
        employee_id: rpcData.employee_id,
        email: rpcData.email,
        must_change_password: true,
        status: 'Password Change Required',
        temporary_password: decryptedPassword,
      },
      200
    );
  }

  // ---------------------------------------------------------------------------
  // ACTION 3: Self-Service Password Change (Authenticated Employee Only)
  // ---------------------------------------------------------------------------
  if (action === 'change_password') {
    const currentPassword = payload.current_password || '';
    const newPassword = payload.new_password || '';

    if (!currentPassword) {
      return jsonResponse({ error: 'Current password is required.', code: '22023' }, 400);
    }
    if (!newPassword || newPassword.length < 8) {
      return jsonResponse(
        { error: 'New password must be at least 8 characters long.', code: '22023' },
        400
      );
    }
    if (newPassword === currentPassword) {
      return jsonResponse(
        { error: 'New password must be different from your current password.', code: '22023' },
        400
      );
    }

    const { data: changeData, error: changeErr } = await callerClient.rpc('change_user_password', {
      p_current_password: currentPassword,
      p_new_password: newPassword,
    });

    if (changeErr) {
      const httpStatus =
        changeErr.code === '28P01' || changeErr.code === '42501' ? 403 : 400;
      return jsonResponse(
        {
          error: changeErr.message || 'Unable to change password.',
          code: changeErr.code || 'password_change_failed',
        },
        httpStatus
      );
    }

    return jsonResponse(changeData, 200);
  }

  // ---------------------------------------------------------------------------
  // ACTION 4: Account Deactivation / Reactivation (Preserves 100% of Ticket History)
  // ---------------------------------------------------------------------------
  if (action === 'set_active_status') {
    if (!payload.target_user_id || typeof payload.is_active !== 'boolean') {
      return jsonResponse(
        { error: 'target_user_id and boolean is_active are required.', code: '22023' },
        400
      );
    }

    const { data: statusData, error: statusErr } = await callerClient.rpc(
      'admin_set_user_active_status',
      {
        p_target_user_id: payload.target_user_id,
        p_is_active: payload.is_active,
        p_reason: payload.reason ?? null,
      }
    );

    if (statusErr) {
      const httpStatus =
        statusErr.code === '42501' ? 403 : statusErr.code === 'P0002' ? 404 : 400;
      return jsonResponse(
        { error: statusErr.message, code: statusErr.code || 'status_update_failed' },
        httpStatus
      );
    }

    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(
      payload.target_user_id,
      { ban_duration: payload.is_active ? 'none' : '876000h' }
    );

    if (banErr) {
      return jsonResponse(
        {
          ...statusData,
          warning: `Database access updated, but Auth ban sync returned: ${banErr.message}`,
        },
        200
      );
    }

    return jsonResponse(statusData, 200);
  }

  // ---------------------------------------------------------------------------
  // ACTION 5: Permanent Account Deletion (Super Admin & Admin [except Super Admin]; Preserves Ticket History via SET NULL)
  // ---------------------------------------------------------------------------
  if (action === 'delete_user') {
    if (!payload.target_user_id) {
      return jsonResponse({ error: 'target_user_id is required.', code: '22023' }, 400);
    }

    const { data: delAuthz, error: delAuthzErr } = await callerClient.rpc(
      'admin_authorize_user_deletion',
      {
        p_target_user_id: payload.target_user_id,
        p_reason: payload.reason ?? null,
      }
    );

    if (delAuthzErr || !delAuthz?.authorized) {
      const httpStatus =
        delAuthzErr?.code === 'P0001' || delAuthzErr?.code === '42501'
          ? 403
          : delAuthzErr?.code === 'P0002'
          ? 404
          : 400;
      return jsonResponse(
        {
          error: delAuthzErr?.message || 'You are not authorized to delete this profile.',
          code: delAuthzErr?.code || 'P0001',
        },
        httpStatus
      );
    }

    const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(payload.target_user_id);

    if (authDelErr) {
      return jsonResponse(
        {
          error: authDelErr.message || 'Supabase Auth Admin deleteUser failed.',
          code: 'auth_delete_failed',
        },
        500
      );
    }

    await supabaseAdmin.rpc('admin_stamp_deletion_audit', {
      p_actor_id: callerUser.id,
      p_deleted_user_id: payload.target_user_id,
      p_reason: payload.reason ?? null,
    });

    return jsonResponse(
      {
        success: true,
        deleted_user_id: payload.target_user_id,
        email: delAuthz.email,
        role: delAuthz.role,
      },
      200
    );
  }

  // ===========================================================================
  // ACTION 6: reset_password (Strict Super Admin & Admin ONLY)
  // Supports Method A: 'temporary_password' and Method B: 'custom_password'
  // Zero external email delivery. Updates password via Auth Admin API and encrypts credential.
  // ===========================================================================
  if (action === 'reset_password') {
    const targetEmail = (payload.email || payload.target_email || '').trim().toLowerCase();
    if (!targetEmail) {
      return jsonResponse({ error: 'Target email is required for password reset.', code: '22023' }, 400);
    }

    const { data: callerRole } = await callerClient.rpc('current_user_role');
    if (!callerRole || !['super_admin', 'admin'].includes(callerRole)) {
      return jsonResponse({ error: 'Forbidden: Insufficient privileges. Only Super Admin and Admin can execute password reset.', code: '42501' }, 403);
    }

    // Ticket lifecycle guard: enforce persisted status restrictions
    const targetTicketId = payload.ticket_id || payload.ticketId || null;
    if (targetTicketId) {
      const { data: ticketRecord } = await supabaseAdmin
        .from('tickets')
        .select('id, status, ticket_number')
        .eq('id', targetTicketId)
        .maybeSingle();

      if (ticketRecord) {
        if (ticketRecord.status === 'Resolved') {
          return jsonResponse({
            error: 'Cannot process password reset: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.',
            code: 'ticket_already_resolved',
          }, 400);
        }
        if (ticketRecord.status === 'Closed') {
          return jsonResponse({
            error: 'Cannot process password reset: Ticket is permanently Closed.',
            code: 'ticket_closed',
          }, 400);
        }
      }
    }

    const resetMethod = payload.method === 'custom_password' ? 'custom_password' : 'temporary_password';
    let targetUserId = payload.target_user_id || null;
    let employeeId: string | null = null;

    if (targetUserId) {
      try {
        const { data: authUserCheck } = await supabaseAdmin.auth.admin.getUserById(targetUserId);
        if (authUserCheck?.user?.id) {
          targetUserId = authUserCheck.user.id;
        } else {
          targetUserId = null;
        }
      } catch {
        targetUserId = null;
      }
    }

    const { data: profileRecord } = await supabaseAdmin
      .from('profiles')
      .select('id, employee_id, roles(name)')
      .ilike('email', targetEmail)
      .maybeSingle();

    let targetRoleName = Array.isArray((profileRecord as { roles?: { name?: string } | Array<{ name?: string }> } | null)?.roles)
      ? (profileRecord as { roles?: Array<{ name?: string }> })?.roles?.[0]?.name
      : (profileRecord as { roles?: { name?: string } } | null)?.roles?.name;

    if (profileRecord) {
      targetUserId = targetUserId || profileRecord.id;
      employeeId = profileRecord.employee_id || null;
    }

    if (!targetUserId) {
      const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
      const matched = authUsers?.users?.find(
        (u: { id?: string; email?: string }) => (u.email || '').toLowerCase() === targetEmail.toLowerCase()
      );
      if (matched?.id) {
        targetUserId = matched.id;
      }
    }

    if (!targetUserId) {
      return jsonResponse({ error: 'Target user account could not be resolved for password reset.', code: 'user_not_found' }, 404);
    }

    if (!targetRoleName && targetUserId) {
      const { data: targetRoleRow } = await supabaseAdmin
        .from('profiles')
        .select('roles(name)')
        .eq('id', targetUserId)
        .maybeSingle();
      targetRoleName = Array.isArray((targetRoleRow as { roles?: { name?: string } | Array<{ name?: string }> } | null)?.roles)
        ? (targetRoleRow as { roles?: Array<{ name?: string }> })?.roles?.[0]?.name
        : (targetRoleRow as { roles?: { name?: string } } | null)?.roles?.name;
    }

    if (callerRole === 'admin' && (targetRoleName === 'super_admin' || targetRoleName === 'admin')) {
      return jsonResponse(
        { error: 'Forbidden: Admins cannot reset passwords for Super Admin or other Admin accounts.', code: '42501' },
        403
      );
    }

    const passToApply = (payload.temporary_password || payload.password || payload.new_password)?.trim();
    if (!passToApply || passToApply.length < 8) {
      return jsonResponse({
        error: resetMethod === 'custom_password'
          ? 'Custom password must be at least 8 characters long.'
          : 'Temporary password must be at least 8 characters long.',
        code: '22023',
      }, 400);
    }

    // Encrypt temporary/custom password using AES-256-GCM
    const encryptedTemp = await encryptTemporaryPasswordAes256Gcm(passToApply, encryptionSecret);

    // Update password via Auth Admin API directly without sending email
    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
      password: passToApply,
      email_confirm: true,
      ban_duration: 'none',
      user_metadata: { must_change_password: true },
    });

    if (updateErr) {
      return jsonResponse({ error: updateErr.message, code: 'password_reset_failed' }, 500);
    }

    await supabaseAdmin
      .from('profiles')
      .update({
        must_change_password: true,
        is_temporary_password: true,
        password_changed_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId);

    try {
      await supabaseAdmin.rpc('admin_store_encrypted_temp_password', {
        p_actor_id: callerUser.id,
        p_target_user_id: targetUserId,
        p_ciphertext: encryptedTemp.ciphertext,
        p_iv: encryptedTemp.iv,
        p_auth_tag: encryptedTemp.authTag,
        p_algorithm: 'AES-256-GCM',
      });
    } catch (storeErr) {
      console.warn('[admin-provision-user] admin_store_encrypted_temp_password non-fatal error:', storeErr);
    }

    if (targetTicketId) {
      try {
        await supabaseAdmin
          .from('tickets')
          .update({
            status: 'Pending Resolution',
            resolved_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            password_reset_status: 'Pending User First Login',
            password_reset_method: resetMethod,
            password_reset_processed_by: callerUser.id,
            password_reset_processed_at: new Date().toISOString(),
          })
          .eq('id', targetTicketId);
      } catch (tktErr) {
        console.warn('[admin-provision-user] Ticket update non-fatal error:', tktErr);
      }
    }

    await supabaseAdmin.from('audit_logs').insert({
      actor_id: callerUser.id,
      action: 'password_reset_dispatched',
      entity_type: 'profiles',
      entity_id: targetUserId || null,
      details: {
        target_email: targetEmail,
        target_user_id: targetUserId,
        employee_id: employeeId,
        reset_method: resetMethod,
        method_label: resetMethod === 'custom_password' ? 'Custom Password Update' : 'Establish Temporary Password',
        initiated_by: callerUser.id,
        caller_role: callerRole,
        ticket_id: payload.ticket_id || null,
        must_change_password: true,
      },
    });

    return jsonResponse({
      success: true,
      email: targetEmail,
      method: resetMethod,
      message: resetMethod === 'custom_password'
        ? 'Custom password applied successfully. The employee must change this password after signing in.'
        : 'Temporary password established successfully. The employee must change this password after signing in.',
    }, 200);
  }

  return jsonResponse({ error: `Unsupported action: ${action}`, code: '22023' }, 400);
});
