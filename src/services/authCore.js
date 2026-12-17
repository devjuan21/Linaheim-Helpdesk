/**
 * Maps an authenticated role slug to its dedicated, separate dashboard URL.
 */
export function getRoleHomePath(role) {
  switch (role) {
    case 'super_admin':
      return '/super-admin/dashboard';
    case 'admin':
      return '/admin/dashboard';
    case 'it_support':
      return '/it-support/dashboard';
    case 'end_user':
      return '/dashboard';
    default:
      return '/login';
  }
}

/**
 * Extracts and maps verified role slug and human-readable role name.
 * Strictly adheres to database roles without arbitrary fallbacks to end_user.
 */
export function extractRoleInfo(record, authoritativeRoleSlug = null) {
  // 1. Authoritative role slug directly supplied (e.g. from PostgreSQL SECURITY DEFINER RPC)
  let slug =
    typeof authoritativeRoleSlug === 'string' && authoritativeRoleSlug.trim()
      ? authoritativeRoleSlug.trim().toLowerCase().replace(/-/g, '_')
      : null;

  // 2. Extract from joined 'roles' relationship (handles both PostgREST object and single-element array)
  if (!slug) {
    const roleRelation = Array.isArray(record?.roles)
      ? record.roles[0]
      : record?.roles;

    if (roleRelation && typeof roleRelation.slug === 'string') {
      slug = roleRelation.slug.trim().toLowerCase().replace(/-/g, '_');
    }
  }

  // 3. Fallback to explicit role_slug, role attribute, or standard role_id on record
  if (!slug && typeof record?.role_slug === 'string') {
    slug = record.role_slug.trim().toLowerCase().replace(/-/g, '_');
  }
  if (!slug && typeof record?.role === 'string') {
    const normalizedLegacy = record.role.trim().toLowerCase().replace(/-/g, '_');
    if (['super_admin', 'admin', 'it_support', 'end_user'].includes(normalizedLegacy)) {
      slug = normalizedLegacy;
    }
  }
  if (!slug && typeof record?.role_id === 'number') {
    const roleIdMap = {
      1: 'super_admin',
      2: 'admin',
      3: 'it_support',
      4: 'end_user',
    };
    if (roleIdMap[record.role_id]) {
      slug = roleIdMap[record.role_id];
    }
  }
  if (!slug && typeof record?.employee_id === 'string') {
    const empId = record.employee_id.trim().toUpperCase();
    if (empId.startsWith('LIN-SADM-')) slug = 'super_admin';
    else if (empId.startsWith('LIN-ADM-')) slug = 'admin';
    else if (empId.startsWith('LIN-ITS-')) slug = 'it_support';
    else if (empId.startsWith('LIN-EMP-')) slug = 'end_user';
  }

  // 4. Validate slug against authoritative system roles enum
  const validRoles = ['super_admin', 'admin', 'it_support', 'end_user'];
  if (!validRoles.includes(slug)) {
    return {
      slug: null,
      roleName: null,
      isValid: false,
    };
  }

  // 5. Map official human-readable role label
  let roleName = null;
  const roleRelation = Array.isArray(record?.roles) ? record.roles[0] : record?.roles;
  if (roleRelation && typeof roleRelation.name === 'string' && roleRelation.name.trim()) {
    roleName = roleRelation.name.trim();
  } else {
    switch (slug) {
      case 'super_admin':
        roleName = 'Super Admin';
        break;
      case 'admin':
        roleName = 'Admin';
        break;
      case 'it_support':
        roleName = 'IT Support';
        break;
      case 'end_user':
        roleName = 'End User';
        break;
      default:
        roleName = null;
    }
  }

  return {
    slug,
    roleName,
    isValid: true,
  };
}

/**
 * Normalizes database profile record into clean frontend profile object.
 * Does NOT assign a default role if unassigned or unverified.
 */
export function formatProfile(record, authoritativeRoleSlug = null) {
  if (!record) return null;

  const firstName = record.first_name || '';
  const lastName = record.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim() || record.email?.split('@')[0] || 'User';

  const { slug, roleName, isValid } = extractRoleInfo(record, authoritativeRoleSlug);

  // Normalize departments and companies (handles object or single-element array)
  const deptRelation = Array.isArray(record.departments) ? record.departments[0] : record.departments;
  const compRelation = Array.isArray(record.companies) ? record.companies[0] : record.companies;

  const employeeId = record.employee_id || record.employeeId || null;
  const mustChangePassword = Boolean(
    record.must_change_password ??
    record.mustChangePassword ??
    record.raw_user_meta_data?.must_change_password ??
    false
  );
  const passwordChangedAt = record.password_changed_at || record.passwordChangedAt || null;
  const isTemporaryPassword = Boolean(
    record.is_temporary_password ??
    record.isTemporaryPassword ??
    mustChangePassword
  );

  return {
    id: record.id,
    employeeId,
    employee_id: employeeId,
    email: record.email,
    firstName,
    lastName,
    name: fullName,
    fullName,
    role: slug, // NOTE: strictly null if unverified, never defaulted to 'end_user'
    roleName: roleName, // strictly null if unverified
    supportLevel: record.support_level || (slug === 'it_support' ? 'L1' : null),
    support_level: record.support_level || (slug === 'it_support' ? 'L1' : null),
    hasValidRole: isValid,
    department: deptRelation?.name || 'General',
    departmentId: record.department_id,
    company: compRelation?.name || 'Linaheim Corporate',
    companyId: record.company_id,
    phoneNumber: record.phone_number || '',
    isActive: record.is_active !== false,
    mustChangePassword,
    must_change_password: mustChangePassword,
    isTemporaryPassword,
    is_temporary_password: isTemporaryPassword,
    passwordChangedAt,
    password_changed_at: passwordChangedAt,
    avatarUrl: record.avatar_url || '',
    createdAt: record.created_at || null,
  };
}

/**
 * Classifies GoTrue / Supabase Auth errors (such as HTTP 400 from /auth/v1/token?grant_type=password)
 * using the actual error code and message returned by Supabase Auth without assuming a single cause.
 */
export function classifyAuthError(authError) {
  if (!authError) return null;

  const rawCode = (authError.code || authError.error_code || '').toLowerCase();
  const rawMessage =
    authError.message || authError.error_description || authError.msg || 'Authentication failed.';
  const lowerMsg = rawMessage.toLowerCase();
  const status = authError.status ?? null;

  let code = rawCode || 'auth_error';
  let userMessage = rawMessage;

  if (rawCode === 'invalid_credentials' || lowerMsg.includes('invalid login credentials')) {
    code = 'invalid_credentials';
    userMessage = 'Invalid email or password. Please verify your credentials.';
  } else if (rawCode === 'email_not_confirmed' || lowerMsg.includes('email not confirmed')) {
    code = 'email_not_confirmed';
    userMessage =
      'Your email address has not been confirmed yet. Please contact an IT Administrator.';
  } else if (rawCode === 'user_banned' || lowerMsg.includes('banned')) {
    code = 'user_banned';
    userMessage =
      'This account has been deactivated or suspended. Please contact an IT Administrator.';
  } else if (
    rawCode === 'email_provider_disabled' ||
    lowerMsg.includes('email logins are disabled')
  ) {
    code = 'email_provider_disabled';
    userMessage = 'Email password sign-in is currently disabled in Supabase Auth settings.';
  } else if (
    rawCode === 'over_request_rate_limit' ||
    status === 429 ||
    lowerMsg.includes('rate limit')
  ) {
    code = 'over_request_rate_limit';
    userMessage = 'Too many sign-in attempts. Please wait a moment before trying again.';
  } else if (lowerMsg.includes('database error querying schema')) {
    code = 'auth_schema_error';
    userMessage =
      'Authentication service encountered a schema error on this account record. Please contact an IT Administrator.';
  } else if (
    authError.name === 'AuthRetryableFetchError' ||
    status === 0 ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('fetch failed') ||
    lowerMsg.includes('networkerror') ||
    lowerMsg.includes('network request failed') ||
    lowerMsg.includes('load failed') ||
    lowerMsg.includes('timeout')
  ) {
    code = 'network_error';
    userMessage =
      'Unable to connect to the authentication service. Please check your connection and try again.';
  }

  const normalized = new Error(userMessage);
  normalized.code = code;
  normalized.status = status;
  normalized.rawMessage = rawMessage;
  return normalized;
}

/**
 * Fetch profile with authoritative joined role, department, and company.
 * Employs PostgreSQL SECURITY DEFINER RPC verification if relationship join is ambiguous.
 */
export async function fetchUserProfileWithClient(userId, client) {
  if (!userId || !client) return null;

  try {
    let queryResult = await client
      .from('profiles')
      .select(`
        id,
        employee_id,
        email,
        first_name,
        last_name,
        phone_number,
        role_id,
        department_id,
        company_id,
        avatar_url,
        is_active,
        must_change_password,
        roles:role_id (
          id,
          name,
          slug,
          description
        ),
        departments:department_id (
          id,
          name
        ),
        companies:company_id (
          id,
          name,
          code
        )
      `)
      .eq('id', userId)
      .maybeSingle();

    // Fallback 1 if employee_id or must_change_password column has not been added to profiles yet
    if (
      queryResult.error &&
      (queryResult.error.message?.includes('employee_id') ||
       queryResult.error.message?.includes('must_change_password') ||
       queryResult.error.code === '42703' ||
       queryResult.error.code === 'PGRST204')
    ) {
      queryResult = await client
        .from('profiles')
        .select(`
          id,
          email,
          first_name,
          last_name,
          phone_number,
          role_id,
          department_id,
          company_id,
          avatar_url,
          is_active,
          roles:role_id (
            id,
            name,
            slug,
            description
          ),
          departments:department_id (
            id,
            name
          ),
          companies:company_id (
            id,
            name,
            code
          )
        `)
        .eq('id', userId)
        .maybeSingle();
    }

    // Fallback 2: If relation joins fail for any reason, fetch standalone profile directly
    if (queryResult.error) {
      console.warn('Joined profile query returned error, falling back to standalone profiles query:', queryResult.error?.message);
      queryResult = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
    }

    const { data, error } = queryResult;

    if (error) {
      console.error('Error fetching user profile:', error.message);
      return null;
    }

    if (!data) {
      return null;
    }

    // Authoritative role verification:
    // If joined relation was missing or ambiguous, query PostgreSQL SECURITY DEFINER RPC 'current_user_role'
    let verifiedRoleSlug = null;
    const extracted = extractRoleInfo(data);
    if (extracted.isValid) {
      verifiedRoleSlug = extracted.slug;
    } else {
      try {
        const { data: rpcRole, error: rpcError } = await client.rpc('current_user_role');
        if (!rpcError && rpcRole) {
          verifiedRoleSlug = rpcRole;
        }
      } catch {
        // RPC fallback failed, continue checking
      }
    }

    // Secondary fallback: Direct roles query by role_id if present
    if (!verifiedRoleSlug && data.role_id) {
      try {
        const { data: directRole } = await client
          .from('roles')
          .select('id, name, slug')
          .eq('id', data.role_id)
          .maybeSingle();
        if (directRole?.slug) {
          verifiedRoleSlug = directRole.slug;
        }
      } catch {
        // Direct query failed
      }
    }

    return formatProfile(data, verifiedRoleSlug);
  } catch (err) {
    console.error('Unexpected error fetching user profile:', err);
    return null;
  }
}

/**
 * Sign in with email and password using Supabase Auth
 */
export async function signInWithClient({ email, password }, client) {
  if (!email || !email.trim() || !password) {
    const validationErr = new Error('Email and password are required.');
    validationErr.code = 'validation_failed';
    return { data: null, error: validationErr };
  }

  if (
    (typeof client?.supabaseUrl === 'string' &&
      client.supabaseUrl.includes('placeholder-project.supabase.co')) ||
    client?.supabaseKey === 'placeholder-publishable-key'
  ) {
    const configErr = new Error(
      'Authentication service is not configured for this deployment. Please set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) and redeploy.'
    );
    configErr.code = 'supabase_not_configured';
    return { data: null, error: configErr };
  }

  const cleanEmail = email.trim().toLowerCase();

  let authData = null;
  let authError = null;
  try {
    const res = await client.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    authData = res?.data ?? null;
    authError = res?.error ?? null;
  } catch (err) {
    return { data: null, error: classifyAuthError(err) };
  }

  if (authError) {
    return { data: null, error: classifyAuthError(authError) };
  }

  if (!authData?.user?.id) {
    const sessionErr = new Error('Authentication response did not include a valid user session.');
    sessionErr.code = 'invalid_session';
    return { data: null, error: sessionErr };
  }

  // Retrieve user profile and role from database
  const profile = await fetchUserProfileWithClient(authData.user.id, client);

  if (!profile) {
    await client.auth.signOut();
    const missingProfileErr = new Error(
      'Account authenticated, but user profile could not be loaded. Please contact IT Support.'
    );
    missingProfileErr.code = 'profile_missing';
    return { data: null, error: missingProfileErr };
  }

  if (!profile.isActive) {
    await client.auth.signOut();
    const inactiveErr = new Error(
      'This account has been deactivated. Please contact an IT Administrator.'
    );
    inactiveErr.code = 'account_deactivated';
    return { data: null, error: inactiveErr };
  }

  if (!profile.hasValidRole) {
    await client.auth.signOut();
    const invalidRoleErr = new Error(
      'Account authenticated, but no valid role assignment was found in the Linaheim Directory. Please contact an IT Administrator.'
    );
    invalidRoleErr.code = 'invalid_role_assignment';
    return { data: null, error: invalidRoleErr };
  }

  if (authData.user?.user_metadata?.must_change_password === true) {
    profile.mustChangePassword = true;
    profile.must_change_password = true;
  }

  return {
    data: {
      user: authData.user,
      session: authData.session,
      profile,
    },
    error: null,
  };
}

/**
 * Sign out of current session
 */
export async function signOutWithClient(client) {
  const { error } = await client.auth.signOut();
  return { error };
}

/**
 * Get current authenticated session and profile
 */
export async function getCurrentSessionWithClient(client) {
  const {
    data: { session },
    error,
  } = await client.auth.getSession();
  if (error || !session?.user) {
    return { session: null, profile: null };
  }

  const profile = await fetchUserProfileWithClient(session.user.id, client);
  if (profile && !profile.isActive) {
    await client.auth.signOut();
    return { session: null, profile: null };
  }

  if (profile && session.user?.user_metadata?.must_change_password === true && profile.mustChangePassword !== false) {
    profile.mustChangePassword = true;
    profile.must_change_password = true;
  }

  return { session, profile };
}

/**
 * Fetch active departments and companies for account provisioning dropdowns
 */
export async function fetchProvisioningMetadataWithClient(client) {
  const [deptResult, compResult] = await Promise.all([
    client
      .from('departments')
      .select('id, name, company_id')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    client
      .from('companies')
      .select('id, name, code')
      .order('id', { ascending: true }),
  ]);

  return {
    departments: deptResult.data || [],
    companies: compResult.data || [],
    error: deptResult.error || compResult.error || null,
  };
}

/**
 * Fetch directory profiles for Admin / Super Admin account management
 */
export async function fetchDirectoryUsersWithClient(client) {
  let { data, error } = await client
    .from('profiles')
    .select(`
      id,
      employee_id,
      email,
      first_name,
      last_name,
      phone_number,
      role_id,
      department_id,
      company_id,
      avatar_url,
      is_active,
      created_at,
      roles:role_id ( id, name, slug ),
      departments:department_id ( id, name ),
      companies:company_id ( id, name, code )
    `)
    .order('created_at', { ascending: false });

  if (
    error &&
    (error.message?.includes('employee_id') ||
     error.code === '42703' ||
     error.code === 'PGRST204')
  ) {
    const fallbackRes = await client
      .from('profiles')
      .select(`
        id,
        email,
        first_name,
        last_name,
        phone_number,
        role_id,
        department_id,
        company_id,
        avatar_url,
        is_active,
        must_change_password,
        is_temporary_password,
        password_changed_at,
        created_at,
        roles:role_id ( id, name, slug ),
        departments:department_id ( id, name ),
        companies:company_id ( id, name, code )
      `)
      .order('created_at', { ascending: false });
    data = fallbackRes.data;
    error = fallbackRes.error;
  }

  if (error) {
    return { data: [], error };
  }

  return {
    data: (data || []).map((row) => formatProfile(row)),
    error: null,
  };
}

/**
 * Extracts structured error details from Supabase Edge Function invoke errors
 */
async function parseEdgeFunctionError(fnError) {
  let code = fnError?.code || 'edge_function_error';
  let message = fnError?.message || 'Account management service request failed.';
  let status = fnError?.context?.status ?? fnError?.status ?? null;
  let isUnreachable =
    fnError?.name === 'FunctionsFetchError' ||
    status === 404 ||
    message.toLowerCase().includes('failed to send a request to the edge function');

  if (fnError?.context && typeof fnError.context.json === 'function') {
    try {
      const body = await fnError.context.clone().json();
      if (body?.error) message = body.error;
      if (body?.code) code = body.code;
      if (body?.error && status === 404 && body?.code === 'P0002') {
        isUnreachable = false;
      }
    } catch {
      // Response body was not JSON (e.g., gateway 404 when Edge Function is not deployed yet)
    }
  }

  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.isUnreachable = isUnreachable;
  err.rawError = fnError;
  return err;
}

/**
 * Admin Account Provisioning
 * Uses the trusted Supabase Edge Function (`admin-provision-user` -> Supabase Auth Admin API)
 * when `client.functions.invoke` is available; falls back to RPC for test mocks or diagnostics.
 */
export async function adminProvisionUserWithClient(
  {
    email,
    password,
    firstName,
    lastName,
    roleSlug,
    supportLevel = null,
    departmentId = null,
    companyId = null,
    phoneNumber = null,
  },
  client
) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanFirstName = (firstName || '').trim();
  const cleanLastName = (lastName || '').trim();

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const err = new Error('Please provide a valid corporate email address.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (!password || password.length < 8) {
    const err = new Error('Temporary password must be at least 8 characters long.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (!cleanFirstName || !cleanLastName) {
    const err = new Error('First name and surname are required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (!roleSlug || !['admin', 'it_support', 'end_user'].includes(roleSlug)) {
    const err = new Error(
      roleSlug === 'super_admin'
        ? 'Forbidden: Super Admin accounts cannot be created via standard provisioning.'
        : 'Invalid application role selected.'
    );
    err.code = roleSlug === 'super_admin' ? 'forbidden' : 'validation_failed';
    return { data: null, error: err };
  }

  const parsedDeptId =
    departmentId !== null && departmentId !== undefined && departmentId !== ''
      ? Number(departmentId)
      : null;
  const parsedCompId =
    companyId !== null && companyId !== undefined && companyId !== ''
      ? Number(companyId)
      : null;
  const normalizedDeptId = Number.isFinite(parsedDeptId) ? parsedDeptId : null;
  const normalizedCompId = Number.isFinite(parsedCompId) ? parsedCompId : null;
  const normalizedPhone = phoneNumber ? phoneNumber.trim() : null;

  if (typeof client?.functions?.invoke === 'function') {
    const { data: fnData, error: fnError } = await client.functions.invoke(
      'admin-provision-user',
      {
        body: {
          action: 'provision',
          email: cleanEmail,
          password,
          first_name: cleanFirstName,
          last_name: cleanLastName,
          role_slug: roleSlug,
          department_id: normalizedDeptId,
          company_id: normalizedCompId,
          phone_number: normalizedPhone,
        },
      }
    );

    if (!fnError) {
      const createdId = fnData?.user_id || fnData?.id || null;
      if (roleSlug === 'it_support' && createdId && typeof client?.from === 'function') {
        const normalizedLevel = supportLevel === 'L2' ? 'L2' : 'L1';
        try {
          await client.from('profiles').update({ support_level: normalizedLevel }).eq('id', createdId);
        } catch {
          // Non-fatal if migration 36 is not yet applied
        }
      }
      return { data: fnData, error: null };
    }

    const parsedFnErr = await parseEdgeFunctionError(fnError);
    if (!parsedFnErr.isUnreachable) {
      return { data: null, error: classifyProvisioningError(parsedFnErr) };
    }
    // Edge Function is not deployed yet or unreachable: fall through to server-side SQL RPC
  }

  const { data, error } = await client.rpc('admin_provision_user', {
    p_email: cleanEmail,
    p_password: password,
    p_first_name: cleanFirstName,
    p_last_name: cleanLastName,
    p_role_slug: roleSlug,
    p_department_id: normalizedDeptId,
    p_company_id: normalizedCompId,
    p_phone_number: normalizedPhone,
  });

  if (error) {
    const msg = error.message || '';

    if (
      error.code === 'PGRST202' ||
      msg.includes('Could not find the function') ||
      error.status === 404
    ) {
      const notFoundErr = new Error(
        'Provisioning RPC (public.admin_provision_user) is not deployed or its API schema cache is stale. Apply Migration 06 and Migration 13 in Supabase SQL Editor.'
      );
      notFoundErr.code = 'rpc_not_found';
      notFoundErr.rawError = error;
      return { data: null, error: notFoundErr };
    }

    return { data: null, error: classifyProvisioningError(error) };
  }

  const createdId = data?.user_id || data?.id || null;
  if (roleSlug === 'it_support' && createdId && typeof client?.from === 'function') {
    const normalizedLevel = supportLevel === 'L2' ? 'L2' : 'L1';
    try {
      await client.from('profiles').update({ support_level: normalizedLevel }).eq('id', createdId);
    } catch {
      // Non-fatal if migration 36 is not yet applied
    }
  }

  return { data, error: null };
}

/**
 * Classifies and formats server-side account provisioning errors so the frontend
 * displays accurate, actionable messages without masking the actual Supabase error code.
 */
export function classifyProvisioningError(rawError) {
  if (!rawError) return null;

  const code = String(rawError.code || '');
  const rawMsg = String(rawError.message || 'Failed to provision account.');
  const lower = rawMsg.toLowerCase();

  let friendlyMessage = rawMsg;
  let normalizedCode = code || 'provisioning_error';

  if (
    code === '23505' ||
    lower.includes('already been registered') ||
    lower.includes('already exists') ||
    lower.includes('already registered')
  ) {
    normalizedCode = '23505';
    friendlyMessage = rawMsg.includes('Conflict:')
      ? rawMsg
      : 'Conflict: This email address is already registered to an existing employee account.';
  } else if (
    code === 'over_email_send_rate_limit' ||
    lower.includes('email rate limit exceeded') ||
    lower.includes('rate limit')
  ) {
    normalizedCode = 'over_email_send_rate_limit';
    friendlyMessage =
      'Email rate limit exceeded: Public sign-up email sending was triggered. Apply the Migration 13 server-side provisioning SQL function in Supabase SQL Editor so accounts are created directly with email_confirm = true without sending confirmation emails.';
  } else if (code === '0A000') {
    normalizedCode = '0A000';
    friendlyMessage =
      'Server-side account provisioning SQL function is still on the Migration 06 stub. Run the Migration 13 SQL block in your Supabase SQL Editor to create accounts directly without confirmation emails.';
  } else if (
    code === '42501' ||
    code === 'forbidden' ||
    code === 'unauthorized' ||
    lower.includes('forbidden') ||
    lower.includes('unauthorized')
  ) {
    normalizedCode = code || '42501';
    friendlyMessage = rawMsg;
  } else if (
    code === '23503' ||
    lower.includes('department_id') ||
    lower.includes('company_id') ||
    lower.includes('foreign key')
  ) {
    normalizedCode = '23503';
    friendlyMessage = rawMsg;
  } else if (
    code === '22023' ||
    code === 'validation_failed' ||
    lower.includes('validation error') ||
    lower.includes('password') ||
    lower.includes('valid corporate email')
  ) {
    normalizedCode = code || '22023';
    friendlyMessage = rawMsg;
  } else if (code === 'profile_sync_failed') {
    normalizedCode = 'profile_sync_failed';
    friendlyMessage = rawMsg;
  } else if (code === 'auth_admin_error') {
    normalizedCode = 'auth_admin_error';
    friendlyMessage = rawMsg;
  }

  const classified = new Error(friendlyMessage);
  classified.code = normalizedCode;
  if (rawError.status) classified.status = rawError.status;
  classified.rawError = rawError;
  return classified;
}

/**
 * Preferred Account Deactivation / Reactivation Workflow (Preserves Ticket & Audit History)
 * Calls the Edge Function when deployed (updates DB + GoTrue ban_duration), or falls back
 * cleanly to the SQL RPC so database RLS lockout still takes effect immediately.
 */
export async function adminSetUserActiveStatusWithClient(
  { targetUserId, isActive, reason = null },
  client
) {
  if (!targetUserId || typeof isActive !== 'boolean') {
    const err = new Error('Target user ID and active status boolean are required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  const cleanReason = reason ? reason.trim() : null;

  if (typeof client?.functions?.invoke === 'function') {
    const { data: fnData, error: fnError } = await client.functions.invoke(
      'admin-provision-user',
      {
        body: {
          action: 'set_active_status',
          target_user_id: targetUserId,
          is_active: isActive,
          reason: cleanReason,
        },
      }
    );

    if (!fnError) {
      return { data: fnData, error: null };
    }

    const parsedFnErr = await parseEdgeFunctionError(fnError);
    if (!parsedFnErr.isUnreachable) {
      return { data: null, error: parsedFnErr };
    }
    // If Edge Function is not deployed yet, fall through to SQL RPC for immediate RLS lockout
  }

  const { data, error } = await client.rpc('admin_set_user_active_status', {
    p_target_user_id: targetUserId,
    p_is_active: isActive,
    p_reason: cleanReason,
  });

  if (error) {
    return { data: null, error };
  }

  return { data, error: null };
}



/**
 * Permanent Account Deletion (Super Admin & Admin [except targeting Super Admin] - Deletes Auth + Profile while keeping Ticket History via SET NULL)
 */
export async function adminDeleteUserWithClient({ targetUserId, reason = null }, client) {
  if (!targetUserId) {
    const err = new Error('Target user ID is required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  const cleanReason = reason ? reason.trim() : null;

  if (typeof client?.functions?.invoke === 'function') {
    const { data: fnData, error: fnError } = await client.functions.invoke(
      'admin-provision-user',
      {
        body: {
          action: 'delete_user',
          target_user_id: targetUserId,
          reason: cleanReason,
        },
      }
    );

    if (!fnError) {
      return { data: fnData, error: null };
    }

    const parsedFnErr = await parseEdgeFunctionError(fnError);
    if (!parsedFnErr.isUnreachable) {
      return { data: null, error: parsedFnErr };
    }
    // If Edge Function is not deployed yet, fall through to server-side SQL RPC admin_delete_user
  }

  const { data, error } = await client.rpc('admin_delete_user', {
    p_target_user_id: targetUserId,
    p_reason: cleanReason,
  });

  if (error) {
    return { data: null, error };
  }

  return { data, error: null };
}

/**
 * Update user account profile information (Admin / Super Admin)
 */
export async function adminUpdateUserAccountWithClient(
  { targetUserId, firstName, lastName, departmentId = null, companyId = null, roleSlug = null, supportLevel = null },
  client
) {
  if (!targetUserId) {
    const err = new Error('Target user ID is required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  // 1. Try RPC admin_update_user_account
  const { data: rpcData, error: rpcError } = await client.rpc('admin_update_user_account', {
    p_target_user_id: targetUserId,
    p_first_name: firstName?.trim() || null,
    p_last_name: lastName?.trim() || null,
    p_department_id: departmentId || null,
    p_company_id: companyId || null,
    p_role_slug: roleSlug || null,
  });

  if (!rpcError) {
    if (typeof client?.from === 'function' && (supportLevel === 'L1' || supportLevel === 'L2' || (roleSlug && roleSlug !== 'it_support'))) {
      const nextLevel = roleSlug && roleSlug !== 'it_support' ? null : supportLevel;
      try {
        await client.from('profiles').update({ support_level: nextLevel }).eq('id', targetUserId);
      } catch {
        // Non-fatal if migration 36 is not yet applied
      }
    }
    return { data: rpcData, error: null };
  }

  const rpcMsg = rpcError.message || '';
  const isRpcMissing =
    rpcError.code === 'PGRST202' ||
    rpcMsg.includes('Could not find the function') ||
    rpcMsg.includes('function admin_update_user_account') ||
    rpcError.status === 404;

  if (!isRpcMissing) {
    return { data: null, error: rpcError };
  }

  // If RPC is missing, fallback to direct profiles table update (subject to RLS profiles_admin_update & triggers)
  const updates = {
    first_name: firstName?.trim(),
    last_name: lastName?.trim(),
    department_id: departmentId || null,
    company_id: companyId || null,
    updated_at: new Date().toISOString(),
  };
  if (supportLevel === 'L1' || supportLevel === 'L2') {
    updates.support_level = supportLevel;
  } else if (roleSlug && roleSlug !== 'it_support') {
    updates.support_level = null;
  }

  const { data, error } = await client
    .from('profiles')
    .update(updates)
    .eq('id', targetUserId)
    .select();

  return { data, error };
}

/**
 * Generates a cryptographically strong, human-distinguishable temporary password.
 * Guaranteed uppercase, lowercase, numeric, and symbol characters without ambiguous glyphs.
 */
export function generateSecureTemporaryPassword(length = 14) {
  const uppercase = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lowercase = 'abcdefghijkmnopqrstuvwxyz';
  const numbers = '23456789';
  const special = '!@#$%^&*()-_=+';
  const all = uppercase + lowercase + numbers + special;

  const array = new Uint32Array(length);
  globalThis.crypto.getRandomValues(array);

  const chars = [
    uppercase[array[0] % uppercase.length],
    lowercase[array[1] % lowercase.length],
    numbers[array[2] % numbers.length],
    special[array[3] % special.length],
  ];

  for (let i = 4; i < length; i++) {
    chars.push(all[array[i] % all.length]);
  }

  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = array[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

/**
 * Initiates an authorized password reset procedure (Strict Super Admin & Admin)
 */
export async function adminInitiatePasswordResetWithClient({ email, targetUserId = null, ticketId = null, method = 'temporary_password', temporaryPassword = null }, client) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) {
    const err = new Error('Email address is required to initiate password reset.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  // 1. Attempt Edge Function first if available (supports temporary_password and custom_password via Auth Admin API)
  if (typeof client?.functions?.invoke === 'function') {
    const { data: fnData, error: fnError } = await client.functions.invoke(
      'admin-provision-user',
      {
        body: {
          action: 'reset_password',
          email: cleanEmail,
          target_user_id: targetUserId,
          ticket_id: ticketId,
          method,
          temporary_password: temporaryPassword,
        },
      }
    );

    if (!fnError) {
      return { data: fnData, error: null, executedViaEdgeFunction: true };
    }

    const parsedFnErr = await parseEdgeFunctionError(fnError);
    if (!parsedFnErr.isUnreachable) {
      return { data: null, error: parsedFnErr, isUnreachable: false };
    }

    return { data: null, error: parsedFnErr, isUnreachable: true };
  }

  return { data: null, error: new Error('Functions client not available'), isUnreachable: true };
}

/**
 * Process a password reset request ticket (Strict Super Admin & Admin ONLY)
 * Directly updates Supabase Auth password with Method A (Establish Temporary Password)
 * or Method B (Custom Password Update) without email delivery.
 */
export async function adminProcessPasswordResetTicketWithClient(
  {
    ticketId,
    resolutionNote = null,
    requesterEmail,
    targetUserId = null,
    method = 'temporary_password',
    temporaryPassword = null,
    verifiedIdentity = true,
  },
  client
) {
  if (!ticketId) {
    const err = new Error('Ticket ID is required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  const cleanMethod = method === 'custom_password' ? 'custom_password' : 'temporary_password';

  // If temporaryPassword not passed, generate a secure temporary password by default so legacy callers succeed
  const effectivePassword = temporaryPassword || (
    cleanMethod === 'custom_password'
      ? generateSecureTemporaryPassword(14)
      : generateEightDigitNumericPassword()
  );

  if (!effectivePassword || String(effectivePassword).length < 8) {
    const err = new Error(
      cleanMethod === 'custom_password'
        ? 'A valid custom password (minimum 8 characters) is required for Method B.'
        : 'A valid temporary password (minimum 8 characters) is required for Method A.'
    );
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  let resolvedTargetUserId = targetUserId || null;
  let resolvedEmail = (requesterEmail || '').trim().toLowerCase();

  // 0. Verify persisted ticket status (source of truth) and resolve missing requester metadata
  if (typeof client?.from === 'function') {
    try {
      const { data: ticketRecord } = await client
        .from('tickets')
        .select('id, status, ticket_number, requester_id, requester_email')
        .eq('id', ticketId)
        .maybeSingle();

      if (ticketRecord) {
        if (ticketRecord.status === 'Resolved') {
          const err = new Error(
            'Cannot process ticket: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.'
          );
          err.code = 'ticket_already_resolved';
          return { data: null, error: err };
        }
        if (ticketRecord.status === 'Closed') {
          const err = new Error(
            'Cannot process ticket: Ticket is permanently Closed.'
          );
          err.code = 'ticket_closed';
          return { data: null, error: err };
        }
        if (!resolvedTargetUserId && ticketRecord.requester_id) {
          resolvedTargetUserId = ticketRecord.requester_id;
        }
        if (!resolvedEmail && ticketRecord.requester_email) {
          resolvedEmail = ticketRecord.requester_email.trim().toLowerCase();
        }
      }
    } catch {
      // Continue if client query throws in unit mock environments
    }
  }

  // 1. Execute password reset action via Edge Function / Auth Admin API
  let authAdminUpdated = false;
  if (resolvedEmail) {
    try {
      const resetRes = await adminInitiatePasswordResetWithClient({
        email: resolvedEmail,
        targetUserId: resolvedTargetUserId,
        ticketId,
        method: cleanMethod,
        temporaryPassword: effectivePassword,
      }, client);

      if (!resetRes.error && resetRes.data) {
        authAdminUpdated = true;
      } else if (resetRes.error && !resetRes.isUnreachable) {
        return { data: null, error: resetRes.error };
      }
    } catch {
      // Proceed to RPC if Edge Function network call fails
    }
  }

  // 2. Execute PostgreSQL RPC admin_process_password_reset_ticket
  const rpcPayload = {
    p_ticket_id: ticketId,
    p_resolution_note: resolutionNote?.trim() || null,
    p_reset_method: cleanMethod,
    p_verified_identity: verifiedIdentity,
    p_temporary_password: effectivePassword,
  };

  let { data, error } = await client.rpc('admin_process_password_reset_ticket', rpcPayload);

  // Backward-compatibility ONLY if Edge Function already updated Supabase Auth password
  // and database still has the 4-parameter RPC signature without p_temporary_password
  if (
    authAdminUpdated &&
    error &&
    rpcPayload.p_temporary_password &&
    (error.code === 'PGRST202' || String(error.message || '').includes('admin_process_password_reset_ticket'))
  ) {
    const { p_temporary_password: _ignored, ...legacyPayload } = rpcPayload;
    const retryRes = await client.rpc('admin_process_password_reset_ticket', legacyPayload);
    data = retryRes.data;
    error = retryRes.error;
  }

  if (!error) {
    return { data, error: null };
  }

  // If RPC failed:
  // If Edge Function did NOT update the Supabase Auth password, we MUST NOT pretend the password reset succeeded!
  // Return the error so the ticket remains unresolved and the UI displays the error.
  if (!authAdminUpdated) {
    return { data: null, error };
  }

  // Fallback ONLY when Edge Function already confirmed the Supabase Auth password update:
  // Synchronize ticket state to 'Pending Resolution' with tracking metadata
  if (typeof client?.from === 'function') {
    try {
      const { data: tkt } = await client
        .from('tickets')
        .select('requester_id')
        .eq('id', ticketId)
        .maybeSingle();

      const targetUid = resolvedTargetUserId || tkt?.requester_id;
      if (targetUid) {
        await client
          .from('profiles')
          .update({
            must_change_password: true,
            is_temporary_password: true,
            password_changed_at: null,
          })
          .eq('id', targetUid);
      }
    } catch {
      // Continue if mock fails
    }
  }

  const { error: updateErr } = await client
    .from('tickets')
    .update({
      status: 'Pending Resolution',
      resolved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      password_reset_status: 'Pending User First Login',
      password_reset_method: cleanMethod,
      password_reset_processed_at: new Date().toISOString(),
      password_reset_verified_at: verifiedIdentity ? new Date().toISOString() : null,
    })
    .eq('id', ticketId);

  if (updateErr) {
    await client
      .from('tickets')
      .update({
        status: 'Pending Resolution',
        resolved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', ticketId);
  }

  const methodLabel = cleanMethod === 'custom_password' ? 'Custom Password Update' : 'Establish Temporary Password';
  const publicBody = resolutionNote?.trim() || (
    `A new temporary password has been established for your account via ${methodLabel}. Please log in and establish a new permanent password.`
  );

  await client.from('ticket_messages').insert([
    {
      ticket_id: ticketId,
      body: publicBody,
      is_internal: false,
      author_role: 'Admin',
    },
    {
      ticket_id: ticketId,
      body: `Password reset authorization processed via ${methodLabel}. Identity verification: ${verifiedIdentity ? 'Confirmed' : 'Pending'}. Supabase Auth password updated. No plaintext credentials stored in logs.`,
      is_internal: true,
      author_role: 'Admin',
    }
  ]);

  return {
    data: {
      success: true,
      status: 'Pending Resolution',
      password_reset_status: 'Pending User First Login',
      reset_method: cleanMethod,
    },
    error: null,
  };
}

/**
 * Generates a cryptographically secure 8-character alphanumeric temporary password.
 * - Exactly 8 characters in length.
 * - Contains uppercase letters (A–Z), lowercase letters (a–z), and numbers (0–9).
 * - Guaranteed to contain at least 1 uppercase letter, 1 lowercase letter, and 1 numeric digit.
 * - Character positions are randomized using a cryptographically secure Fisher-Yates shuffle.
 * - Uses Web Crypto API (crypto.getRandomValues) with rejection sampling (zero modulo bias).
 * - Never uses Math.random(), timestamps, or predictable counters.
 *
 * Example format: Lh7Kp2X9
 */
export function generateEightCharacterAlphanumericPassword() {
  const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
  const DIGITS = '0123456789';
  const ALL_CHARS = UPPERCASE + LOWERCASE + DIGITS; // 62 characters

  const buf = new Uint32Array(1);
  const getSecureRandomIndex = (max) => {
    const limit = 4294967296 - (4294967296 % max);
    while (true) {
      globalThis.crypto.getRandomValues(buf);
      const val = buf[0];
      if (val < limit) {
        return val % max;
      }
    }
  };

  const chars = [];
  // 1. Guarantee at least one uppercase letter (A-Z)
  chars.push(UPPERCASE[getSecureRandomIndex(UPPERCASE.length)]);

  // 2. Guarantee at least one lowercase letter (a-z)
  chars.push(LOWERCASE[getSecureRandomIndex(LOWERCASE.length)]);

  // 3. Guarantee at least one digit (0-9)
  chars.push(DIGITS[getSecureRandomIndex(DIGITS.length)]);

  // 4. Fill remaining 5 characters uniformly from full alphanumeric pool
  while (chars.length < 8) {
    chars.push(ALL_CHARS[getSecureRandomIndex(ALL_CHARS.length)]);
  }

  // 5. Randomize character positions using CSPRNG Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = getSecureRandomIndex(i + 1);
    const temp = chars[i];
    chars[i] = chars[j];
    chars[j] = temp;
  }

  return chars.join('');
}

/**
 * Generates a cryptographically secure 8-digit numeric temporary password.
 * Always generates exactly 8 digits ('00000000' - '99999999'), preserving leading zeros.
 * Uses Web Crypto API (crypto.getRandomValues) with rejection sampling to eliminate modulo bias.
 * Never uses Math.random(), timestamps, or predictable counters.
 */
export function generateEightDigitNumericPassword() {
  const digits = [];
  const buf = new Uint32Array(1);
  // Largest multiple of 10 less than 2^32 (4294967296) is 4294967290
  const maxUnbiased = 4294967290;

  while (digits.length < 8) {
    globalThis.crypto.getRandomValues(buf);
    const val = buf[0];
    if (val < maxUnbiased) {
      digits.push(String(val % 10));
    }
  }

  return digits.join('');
}

/**
 * Completes the mandatory first-login password change for newly provisioned employees.
 * Updates the user's password via server-verified RPC (or Supabase Auth) and clears
 * the database-backed must_change_password flag. Never logs plaintext passwords.
 */
export async function completeFirstLoginPasswordChangeWithClient(
  { currentPassword, newPassword, confirmPassword },
  client
) {
  if (currentPassword) {
    return changeOwnPasswordWithClient(
      { currentPassword, newPassword, confirmPassword },
      client
    );
  }

  if (!newPassword || newPassword.length < 8) {
    const err = new Error('New password must be at least 8 characters long.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    const err = new Error('New password and confirmation password do not match.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  // 1. Primary: Execute server-verified SECURITY DEFINER RPC
  const { data: rpcData, error: rpcError } = await client.rpc(
    'complete_first_login_password_change',
    { p_new_password: newPassword }
  );

  if (!rpcError) {
    return { data: rpcData, success: Boolean(rpcData?.success ?? true), error: null };
  }

  const msg = rpcError?.message || '';
  const isRpcMissing =
    rpcError?.code === 'PGRST202' ||
    msg.includes('Could not find the function') ||
    rpcError?.status === 404;

  if (!isRpcMissing) {
    return { data: null, success: false, error: rpcError };
  }

  // 2. Fallback if Migration 14 RPC has not been applied yet: use Supabase Auth updateUser
  if (typeof client?.auth?.updateUser === 'function') {
    const { data: authUpdate, error: authErr } = await client.auth.updateUser({
      password: newPassword,
      data: { must_change_password: false },
    });

    if (authErr) {
      return { data: null, success: false, error: authErr };
    }

    return {
      data: {
        success: true,
        user_id: authUpdate?.user?.id || null,
        must_change_password: false,
      },
      success: true,
      error: null,
    };
  }

  return { data: null, success: false, error: rpcError };
}

/**
 * Preview the number of ticket records that will be cleared across all ticket tables
 * and verify preserved system record counts before executing a reset.
 */
export async function adminPreviewTicketResetWithClient(client) {
  const { data, error } = await client.rpc('admin_preview_ticket_reset');
  if (!error && data) {
    return { data, preview: data, error: null };
  }
  return { data: null, preview: null, error };
}

/**
 * Execute a confirmed fresh ticket system reset inside a database transaction.
 * Requires explicit confirmation phrase 'RESET ALL TICKETS'.
 */
export async function adminExecuteTicketResetWithClient({ confirmPhrase }, client) {
  const cleanPhrase = (confirmPhrase || '').trim();
  if (cleanPhrase !== 'RESET ALL TICKETS') {
    const err = new Error('Explicit confirmation required: Type "RESET ALL TICKETS" to confirm.');
    err.code = 'validation_failed';
    return { data: null, result: null, error: err };
  }

  const { data, error } = await client.rpc('admin_execute_ticket_reset', {
    p_confirm_phrase: cleanPhrase,
  });

  if (error) {
    return { data: null, result: null, error };
  }

  return { data, result: data, error: null };
}

/**
 * Retrieve and decrypt an employee's temporary password (Strict Super Admin & Admin ONLY).
 * Calls the protected Edge Function (or server-side RPC fallback).
 * Every retrieval is logged in security audit logs without storing plaintext credentials.
 */
export async function adminGetTemporaryPasswordWithClient({ targetUserId }, client) {
  if (!targetUserId) {
    const err = new Error('Target user ID is required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  // 1. Attempt Edge Function first (performs AES-256-GCM authenticated decryption)
  if (typeof client?.functions?.invoke === 'function') {
    const { data: fnData, error: fnError } = await client.functions.invoke(
      'admin-provision-user',
      {
        body: {
          action: 'get_temporary_password',
          target_user_id: targetUserId,
        },
      }
    );

    if (!fnError && fnData?.success) {
      return { data: fnData, error: null };
    }

    if (fnError) {
      const parsedFnErr = await parseEdgeFunctionError(fnError);
      if (!parsedFnErr.isUnreachable) {
        return { data: null, error: parsedFnErr };
      }
    }
  }

  // 2. Fallback to PostgreSQL SECURITY DEFINER RPC admin_get_temporary_password
  const { data: rpcData, error: rpcError } = await client.rpc('admin_get_temporary_password', {
    p_target_user_id: targetUserId,
  });

  if (rpcError) {
    return { data: null, error: rpcError };
  }

  return { data: rpcData, error: null };
}

/**
 * End-User Self-Service Password Change (authenticated employee changing their own password).
 * Verifies the caller's current password, updates the password in Supabase Auth,
 * purges temporary credentials, sets must_change_password = false, and records an audit log.
 */
export async function changeOwnPasswordWithClient(
  { currentPassword, newPassword, confirmPassword },
  client
) {
  if (!currentPassword) {
    const err = new Error('Current password is required.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (!newPassword || newPassword.length < 8) {
    const err = new Error('New password must be at least 8 characters long.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    const err = new Error('New password and confirmation password do not match.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  if (newPassword === currentPassword) {
    const err = new Error('New password must be different from your current password.');
    err.code = 'validation_failed';
    return { data: null, error: err };
  }

  // 1. Primary: Execute server-verified SECURITY DEFINER RPC change_user_password
  const { data: rpcData, error: rpcError } = await client.rpc('change_user_password', {
    p_current_password: currentPassword,
    p_new_password: newPassword,
  });

  if (!rpcError && rpcData?.success) {
    if (typeof client?.from === 'function') {
      try {
        const uid = rpcData?.user_id || (typeof client?.auth?.getUser === 'function' ? (await client.auth.getUser())?.data?.user?.id : null);
        if (uid) {
          await client
            .from('tickets')
            .update({
              status: 'Resolved',
              password_reset_status: 'Resolved',
              confirmed_at: new Date().toISOString(),
              confirmed_by: uid,
              resolved_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq('requester_id', uid)
            .eq('status', 'Pending Resolution');
        }
      } catch {
        // Handled by database RPC trigger
      }
    }
    return { data: rpcData, success: true, error: null };
  }

  const rpcMsg = rpcError?.message || '';
  const isRpcMissing =
    rpcError?.code === 'PGRST202' ||
    rpcMsg.includes('Could not find the function') ||
    rpcMsg.includes('function change_user_password') ||
    rpcError?.status === 404;

  if (!isRpcMissing) {
    return { data: null, success: false, error: rpcError };
  }

  // 2. Fallback: Reauthenticate via GoTrue signInWithPassword, then updateUser
  let userEmail = null;
  let currentUserId = null;

  if (typeof client?.auth?.getSession === 'function') {
    const { data: sessionData } = await client.auth.getSession();
    userEmail = sessionData?.session?.user?.email;
    currentUserId = sessionData?.session?.user?.id;
  }

  if (!userEmail && typeof client?.auth?.getUser === 'function') {
    const { data: userData } = await client.auth.getUser();
    userEmail = userData?.user?.email;
    currentUserId = currentUserId || userData?.user?.id;
  }

  if (userEmail && typeof client?.auth?.signInWithPassword === 'function') {
    const { error: reauthErr } = await client.auth.signInWithPassword({
      email: userEmail,
      password: currentPassword,
    });

    if (reauthErr) {
      const invalidErr = new Error('Invalid current password. Please verify your existing password and try again.');
      invalidErr.code = '28P01';
      return { data: null, success: false, error: invalidErr };
    }

    const { data: authUpdate, error: updateErr } = await client.auth.updateUser({
      password: newPassword,
      data: { must_change_password: false },
    });

    if (updateErr) {
      return { data: null, success: false, error: updateErr };
    }

    // Call complete_first_login_password_change to purge temp credentials and set flags
    await client.rpc('complete_first_login_password_change', { p_new_password: newPassword });

    if (typeof client?.from === 'function') {
      const uid = authUpdate?.user?.id || currentUserId;
      if (uid) {
        await client
          .from('profiles')
          .update({
            must_change_password: false,
            is_temporary_password: false,
            password_changed_at: new Date().toISOString(),
          })
          .eq('id', uid);

        // Also confirm and transition any pending password reset ticket to Resolved
        await client
          .from('tickets')
          .update({
            status: 'Resolved',
            password_reset_status: 'Resolved',
            confirmed_at: new Date().toISOString(),
            confirmed_by: uid,
            resolved_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('requester_id', uid)
          .eq('status', 'Pending Resolution');
      }
    }

    return {
      data: {
        success: true,
        user_id: authUpdate?.user?.id || currentUserId,
        must_change_password: false,
        status: 'Password Updated',
      },
      success: true,
      error: null,
    };
  }

  return { data: null, success: false, error: rpcError };
}





