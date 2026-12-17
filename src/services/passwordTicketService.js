/**
 * Linaheim IT Helpdesk - Password Ticket Request Service
 *
 * Handles step validation, payload construction, duplicate-submission prevention,
 * and Supabase database persistence for End-User Change Password Requests.
 */

import { supabase } from '../utils/supabase.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Track in-flight submissions by email to prevent accidental double-click duplicate tickets
const inFlightRequests = new Set();

export const PASSWORD_REQUEST_TYPES = [
  {
    value: 'Password Change Request',
    label: 'Standard Password Change Request',
    subcategory: 'Password or Login Issue',
    description: 'Request an authorized administrator to reset or update your account password.',
  },
  {
    value: 'Forgot Password / Locked Out',
    label: 'Forgot Password or Account Locked Out',
    subcategory: 'Account Locked',
    description: 'Unable to sign in due to forgotten credentials or temporary account lockout.',
  },
  {
    value: 'Temporary Password Expired',
    label: 'Temporary Password Issue',
    subcategory: 'Password or Login Issue',
    description: 'Need a new temporary password issued by an IT Administrator.',
  },
];

/**
 * Fetches active corporate departments from Supabase database.
 * Table: public.departments (id, name, company_id, is_active)
 * RLS: "departments_read_all" policy grants SELECT access to both anon and authenticated users.
 *
 * @param {Object} [client=supabase]
 * @returns {Promise<{ departments: Array<{ id: number, name: string, company_id: number|null }>, error: Error|null }>}
 */
export async function fetchActiveDepartments(client = supabase) {
  try {
    if (!client || typeof client.from !== 'function') {
      return { departments: [], error: null };
    }

    const { data, error } = await client
      .from('departments')
      .select('id, name, company_id, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) {
      console.error('[passwordTicketService] Error fetching departments from Supabase:', error.message);
      return { departments: [], error };
    }

    const cleanDepts = Array.isArray(data)
      ? data
          .filter((d) => d && typeof d === 'object' && d.id !== null && d.id !== undefined && Boolean(d.name))
          .map((d) => ({
            id: Number(d.id),
            name: String(d.name).trim(),
            company_id: d.company_id !== null && d.company_id !== undefined ? Number(d.company_id) : null,
          }))
      : [];

    return { departments: cleanDepts, error: null };
  } catch (err) {
    console.error('[passwordTicketService] Unexpected exception fetching departments:', err);
    return { departments: [], error: err };
  }
}

/**
 * Validates requester input fields for password change requests (full form or step-specific).
 *
 * @param {Object} input
 * @param {string} input.fullName - Requester's full name (required)
 * @param {string} input.companyEmail - Requester's company email address (required)
 * @param {string} input.department - Requester's corporate department (required)
 * @param {string} [input.reason] - Reason for request (validated on Step 2 / full submit when provided)
 * @param {number} [step] - Optional wizard step (1, 2, or 3)
 * @returns {Object} { isValid: boolean, errors: Object }
 */
export function validatePasswordChangeInput(input = {}, step = null) {
  const { fullName, companyEmail, department, reason, requestType } = input;
  const errors = {};

  // Step 1 or Full Validation: Identity & Department
  if (step === null || step === 1 || step === 3) {
    if (!fullName || !String(fullName).trim()) {
      errors.fullName = 'Full Name is required to identify your corporate account.';
    } else if (String(fullName).trim().length > 150) {
      errors.fullName = 'Full Name must not exceed 150 characters.';
    }

    if (!companyEmail || !String(companyEmail).trim()) {
      errors.companyEmail = 'Company Email Address is required.';
    } else if (!EMAIL_REGEX.test(String(companyEmail).trim())) {
      errors.companyEmail = 'Please provide a valid company email address (e.g. user@example.com).';
    }

    if (!department || !String(department).trim()) {
      errors.department = 'Department is required to route your ticket.';
    }
  }

  // Step 2 Validation: Request Type & Reason
  if (step === 2) {
    if (requestType !== undefined && (!requestType || !String(requestType).trim())) {
      errors.requestType = 'Please select a password request type.';
    }
    if (!reason || !String(reason).trim()) {
      errors.reason = 'Please provide a brief reason or context for your password change request.';
    } else if (String(reason).trim().length < 5) {
      errors.reason = 'Please enter at least 5 characters describing your password request.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Classifies errors from Supabase RPC or table insert into clear, user-actionable messages.
 */
export function classifyPasswordRequestError(rawError) {
  if (!rawError) return 'Unable to submit password change request. Please try again.';
  const code = String(rawError.code || '');
  const msg = String(rawError.message || rawError.error_description || '');
  const lower = msg.toLowerCase();

  if (code === '42501' || lower.includes('jwt expired') || lower.includes('unauthorized')) {
    return 'Your authentication session has expired or lacks permission. Please sign in again or submit from the Forgot Password page.';
  }
  if (code === '22023' || lower.includes('required') || lower.includes('valid company email')) {
    return msg || 'Please verify that all required fields and your company email address are valid.';
  }
  if (code === '23503' || lower.includes('foreign key')) {
    return 'The selected department or ticket category reference could not be verified. Please refresh and try again.';
  }
  if (code === '23505' || lower.includes('duplicate')) {
    return 'A duplicate password change request was detected. Please check your existing tickets.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('load failed')) {
    return 'Network connection interrupted while submitting your request. Your form entries have been preserved—please try again.';
  }
  return msg || 'Failed to submit password change ticket to IT Support.';
}

/**
 * Constructs the standardized system-ticket payload matching Linaheim IT Helpdesk specifications.
 * Never includes plaintext passwords.
 */
export function buildPasswordChangeTicketPayload({
  fullName,
  companyEmail,
  department,
  reason,
  requestType,
  requestSource,
} = {}) {
  const cleanName = (fullName || '').trim();
  const cleanEmail = (companyEmail || '').trim().toLowerCase();
  const cleanDept = (department || '').trim();
  const cleanType = (requestType || 'Password Change Request').trim();
  const cleanReason =
    (reason || '').trim() || 'I forgot my password and need assistance accessing my account.';
  const timestamp = new Date().toISOString();

  const sourceLabel = requestSource || 'Forgot Password Page';

  const descriptionLines = [
    `System-generated password change request submitted via ${sourceLabel}.`,
    '',
    `Request Type: ${cleanType}`,
    `Requester Full Name: ${cleanName}`,
    `Company Email Address: ${cleanEmail}`,
    cleanDept ? `Department: ${cleanDept}` : 'Department: Not Specified',
    '',
    'Reason for Request:',
    cleanReason,
    '',
    'Workflow Notice: Authorized Admin or Super Admin must verify employee identity through approved corporate channels before processing any credential change.',
  ];

  return {
    ticketType: 'System-Generated Request',
    category: 'Account/Access',
    subcategory: 'Password or Login Issue',
    subject: 'Password Change Request',
    requesterName: cleanName,
    requesterEmail: cleanEmail,
    department: cleanDept || undefined,
    reason: cleanReason,
    requestType: cleanType,
    description: descriptionLines.join('\n'),
    priority: 'Medium',
    status: 'Pending IT Support',
    requestSource: sourceLabel,
    createdAt: timestamp,
    requester: {
      name: cleanName,
      email: cleanEmail,
      department: cleanDept || 'General Staff',
      company: 'Linaheim',
    },
  };
}

/**
 * Fallback direct insert into public.tickets if the RPC is unavailable in a custom environment.
 */
async function fallbackInsertPasswordTicket(formData, preparedPayload, client) {
  let categoryId = null;
  let subcategoryId = null;
  let departmentId = formData.departmentId || null;
  let requesterId =
    formData.requesterId && UUID_REGEX.test(String(formData.requesterId))
      ? formData.requesterId
      : null;

  try {
    if (!requesterId && typeof client?.auth?.getUser === 'function') {
      const { data: authData } = await client.auth.getUser();
      if (authData?.user?.id && UUID_REGEX.test(authData.user.id)) {
        requesterId = authData.user.id;
      }
    }
  } catch {
    // Ignore auth lookup errors when unauthenticated
  }

  try {
    const { data: catData } = await client
      .from('ticket_categories')
      .select('id, name')
      .ilike('name', 'Account/Access')
      .limit(1);

    if (Array.isArray(catData) && catData.length > 0) {
      categoryId = catData[0].id;
      const { data: subData } = await client
        .from('ticket_subcategories')
        .select('id, name')
        .eq('category_id', categoryId)
        .ilike('name', 'Password or Login Issue')
        .limit(1);

      if (Array.isArray(subData) && subData.length > 0) {
        subcategoryId = subData[0].id;
      }
    }

    if (!categoryId || !subcategoryId) {
      const { data: firstSub } = await client
        .from('ticket_subcategories')
        .select('id, category_id')
        .limit(1);
      if (Array.isArray(firstSub) && firstSub.length > 0) {
        categoryId = categoryId || firstSub[0].category_id;
        subcategoryId = subcategoryId || firstSub[0].id;
      }
    }

    if (!departmentId && formData.department) {
      const { data: deptData } = await client
        .from('departments')
        .select('id, name')
        .ilike('name', formData.department.trim())
        .limit(1);
      if (Array.isArray(deptData) && deptData.length > 0) {
        departmentId = deptData[0].id;
      }
    }
  } catch {
    // Ignore metadata lookup errors
  }

  const insertPayload = {
    requester_id: requesterId,
    requester_name: preparedPayload.requesterName,
    requester_email: preparedPayload.requesterEmail,
    department_id: departmentId,
    category_id: categoryId,
    subcategory_id: subcategoryId,
    ticket_type: 'Request',
    subject: 'Password Change Request',
    description: preparedPayload.description,
    priority: 'Medium',
    status: 'New',
    request_source: 'forgot_password',
  };

  const { data: inserted, error: insertError } = await client
    .from('tickets')
    .insert(insertPayload)
    .select()
    .single();

  if (insertError) {
    return { data: null, error: insertError };
  }

  return {
    data: {
      ticket_id: inserted.id,
      ticket_number: inserted.ticket_number || inserted.id,
      status: inserted.status || 'New',
      ticket: inserted,
    },
    error: null,
  };
}

/**
 * Submits the password change system ticket request.
 * Prevents duplicate concurrent requests, executes the SECURITY DEFINER RPC
 * `submit_forgot_password_request` (with safe fallback to direct ticket insert),
 * and returns the created ticket details.
 *
 * @param {Object} formData
 * @param {Object} [client]
 * @returns {Promise<Object>} Submission result
 */
export async function submitPasswordChangeTicket(formData = {}, client = supabase) {
  const normalizedData = {
    ...formData,
    fullName: formData.fullName ?? formData.name ?? '',
    companyEmail: formData.companyEmail ?? formData.email ?? '',
    department: formData.department ?? '',
    reason: formData.reason ?? '',
    requestType: formData.requestType ?? 'Password Change Request',
  };

  const validation = validatePasswordChangeInput(normalizedData);
  if (!validation.isValid) {
    return {
      success: false,
      validationErrors: validation.errors,
      message: Object.values(validation.errors)[0] || 'Please resolve form errors before submitting.',
    };
  }

  const lockKey = `${normalizedData.companyEmail.trim().toLowerCase()}::password_request`;
  if (inFlightRequests.has(lockKey)) {
    return {
      success: false,
      isDuplicateInFlight: true,
      message: 'Your password change request is already being submitted. Please wait.',
    };
  }

  inFlightRequests.add(lockKey);

  // Construct official payload (never contains plaintext passwords)
  const preparedPayload = buildPasswordChangeTicketPayload(normalizedData);

  try {
    const cleanReasonWithType =
      normalizedData.requestType &&
      normalizedData.requestType !== 'Password Change Request' &&
      !normalizedData.reason.includes(normalizedData.requestType)
        ? `[${normalizedData.requestType}] ${normalizedData.reason.trim()}`
        : normalizedData.reason.trim() || null;

    let rpcResult = await client.rpc('submit_forgot_password_request', {
      p_full_name: normalizedData.fullName.trim(),
      p_email: normalizedData.companyEmail.trim().toLowerCase(),
      p_department_name: normalizedData.department.trim() || null,
      p_reason: cleanReasonWithType,
    });

    // If RPC is missing or fails when authenticated, attempt direct tickets table insert fallback
    if (rpcResult.error && typeof client?.from === 'function') {
      const fallbackRes = await fallbackInsertPasswordTicket(
        normalizedData,
        preparedPayload,
        client
      );
      if (!fallbackRes.error && fallbackRes.data) {
        rpcResult = fallbackRes;
      }
    }

    const { data, error } = rpcResult;

    if (error) {
      return {
        success: false,
        error,
        message: classifyPasswordRequestError(error),
        preparedPayload,
      };
    }

    const createdRecord = Array.isArray(data) ? data[0] : data;
    const ticketId = createdRecord?.ticket_id || createdRecord?.id;
    const ticketNumber = createdRecord?.ticket_number || 'REQ-SUBMITTED';

    if (!ticketId) {
      return {
        success: false,
        message: 'Unexpected server response: Ticket ID was not returned. Please try again.',
        preparedPayload,
      };
    }

    const normalizedTicket = {
      id: ticketNumber,
      uuid: ticketId,
      ticketId: ticketNumber,
      ticket_number: ticketNumber,
      subject: 'Password Change Request',
      description: preparedPayload.description,
      category: 'Account/Access',
      subcategory: 'Password or Login Issue',
      priority: createdRecord?.priority || 'Medium',
      status: createdRecord?.status || 'New',
      createdAt: createdRecord?.created_at || preparedPayload.createdAt,
      updatedAt: createdRecord?.created_at || preparedPayload.createdAt,
      requester: {
        name: preparedPayload.requesterName,
        email: preparedPayload.requesterEmail,
        department: preparedPayload.department || 'General',
        company: 'Linaheim Corporate',
      },
    };

    return {
      success: true,
      ticket: normalizedTicket,
      ticketId,
      ticketNumber,
      message: `Password change request submitted successfully as ticket #${ticketNumber}. An Admin or Super Admin will review your request and process your credentials for ${normalizedData.companyEmail.trim().toLowerCase()}.`,
      preparedPayload,
    };
  } catch (err) {
    return {
      success: false,
      error: err,
      message: classifyPasswordRequestError(err),
      preparedPayload,
    };
  } finally {
    inFlightRequests.delete(lockKey);
  }
}

// Alias for callers using submitPasswordChangeRequest
export const submitPasswordChangeRequest = submitPasswordChangeTicket;

/**
 * Determines whether a ticket is a Password Change / Reset Request.
 * Password Change Requests must be handled exclusively by Super Admin and Admin,
 * and must never be assigned to or accessible by IT Support.
 *
 * @param {Object|null|undefined} ticket
 * @returns {boolean}
 */
export function isPasswordChangeRequest(ticket) {
  if (!ticket || typeof ticket !== 'object') return false;

  const categoryName = (
    ticket.ticket_categories?.name ||
    ticket.category?.name ||
    (typeof ticket.category === 'string' ? ticket.category : '') ||
    ''
  ).toLowerCase();

  const subcategoryName = (
    ticket.ticket_subcategories?.name ||
    ticket.subcategory?.name ||
    (typeof ticket.subcategory === 'string' ? ticket.subcategory : '') ||
    ''
  ).toLowerCase();

  const subject = String(ticket.subject || '').toLowerCase();
  const description = String(ticket.description || '').toLowerCase();
  const requestSource = String(ticket.request_source || '').toLowerCase();

  if (requestSource.includes('forgot password') || requestSource.includes('password')) {
    return true;
  }
  if (categoryName.includes('account')) {
    return true;
  }
  if (subcategoryName.includes('password') || subcategoryName.includes('account locked')) {
    return true;
  }
  if (subject.includes('password') || description.includes('password')) {
    return true;
  }

  return false;
}
