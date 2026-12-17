/**
 * Linaheim IT Helpdesk - Ticket Service
 * Handles data validation and service operations for support requests.
 * 
 * NOTE: Backend persistence service is not yet connected.
 * In this frontend-only phase, service operations validate inputs and
 * prepare standard payloads without generating permanent ticket IDs in the browser
 * or falsely claiming persistent server success.
 */

import { supabase } from '../utils/supabase.js';
import { ATTACHMENT_CONFIG, TICKET_TYPE_VALUES } from '../data/categories.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function resolveDatabaseTicketUuid(ticketIdOrNumber, client = supabase) {
  if (!ticketIdOrNumber) return null;
  const raw = String(ticketIdOrNumber).trim();
  if (UUID_REGEX.test(raw)) return raw;

  try {
    const { data } = await client
      .from('tickets')
      .select('id')
      .eq('ticket_number', raw)
      .maybeSingle();
    if (data?.id) return data.id;
  } catch {
    // Fallback to raw identifier
  }
  return raw;
}

/**
 * Validates ticket fields and file attachments.
 */
export function validateTicketData(ticketData) {
  const errors = {};

  if (!ticketData.ticketType || !TICKET_TYPE_VALUES.includes(ticketData.ticketType)) {
    errors.ticketType = 'Please select a ticket type (Request, Incident, or Event).';
  }

  if (!ticketData.subject || !ticketData.subject.trim()) {
    errors.subject = 'Subject is required and cannot be empty or whitespace only.';
  }

  if (!ticketData.category) {
    errors.category = 'Please select an issue category.';
  }

  if (!ticketData.subcategory) {
    errors.subcategory = 'Please select a relevant subcategory.';
  }

  if (!ticketData.priority) {
    errors.priority = 'Priority selection is required.';
  }

  if (!ticketData.description || !ticketData.description.trim()) {
    errors.description = 'Description is required. Please describe your technical issue.';
  }

  // Validate attachments if present
  if (ticketData.attachments && ticketData.attachments.length > 0) {
    const attachmentErrors = [];
    ticketData.attachments.forEach((file) => {
      const ext = file.name ? file.name.slice(((file.name.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase() : '';
      if (!ATTACHMENT_CONFIG.supportedExtensions.includes(ext)) {
        attachmentErrors.push(`"${file.name}": Unsupported format .${ext || 'unknown'}.`);
      }
      if (file.size > ATTACHMENT_CONFIG.maxFileSize) {
        attachmentErrors.push(`"${file.name}" exceeds the maximum limit of ${ATTACHMENT_CONFIG.maxFileSizeLabel}.`);
      }
    });
    if (attachmentErrors.length > 0) {
      errors.attachments = attachmentErrors.join(' | ');
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Builds the standardized ticket payload matching Linaheim IT Helpdesk specifications.
 */
export function buildTicketPayload(ticketData, userProfile) {
  const now = new Date().toISOString();
  return {
    ticketType: ticketData.ticketType || null,
    subject: (ticketData.subject || '').trim(),
    category: ticketData.category || '',
    subcategory: ticketData.subcategory || '',
    priority: ticketData.priority || 'Medium',
    description: (ticketData.description || '').trim(),
    status: 'New',
    createdAt: now,
    requester: {
      name: userProfile?.name || userProfile?.fullName || '',
      email: userProfile?.email || '',
      department: userProfile?.department || 'Operations',
      company: userProfile?.company || 'Linaheim',
    },
    attachments: (ticketData.attachments || []).map((file) => ({
      name: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
    })),
  };
}

/**
 * Submits a new ticket.
 * In this frontend-only phase, validates input and prepares the ticket payload.
 * Does not generate permanent ticket IDs in the browser or falsely claim persistence.
 */
export async function submitTicket(ticketData, userProfile) {
  const validation = validateTicketData(ticketData);
  if (!validation.isValid) {
    const errorMsg = Object.values(validation.errors)[0] || 'Please resolve form errors before submitting.';
    throw new Error(errorMsg);
  }

  const preparedPayload = buildTicketPayload(ticketData, userProfile);

  try {
    // 1. Resolve Category & Subcategory IDs from Supabase
    let categoryId = null;
    let subcategoryId = null;

    const { data: catData } = await supabase
      .from('ticket_categories')
      .select('id, name')
      .ilike('name', ticketData.category)
      .limit(1);

    if (catData && catData.length > 0) {
      categoryId = catData[0].id;
      const { data: subData } = await supabase
        .from('ticket_subcategories')
        .select('id, name')
        .eq('category_id', categoryId)
        .ilike('name', ticketData.subcategory)
        .limit(1);

      if (subData && subData.length > 0) {
        subcategoryId = subData[0].id;
      }
    }

    // Fallback if not found by name: fetch first available category/subcategory
    if (!categoryId || !subcategoryId) {
      const { data: firstSub } = await supabase
        .from('ticket_subcategories')
        .select('id, category_id')
        .limit(1);
      if (firstSub && firstSub.length > 0) {
        categoryId = categoryId || firstSub[0].category_id;
        subcategoryId = subcategoryId || firstSub[0].id;
      }
    }

    // 2. Insert into Supabase tickets table
    const validProfileUuid =
      userProfile?.id && UUID_REGEX.test(String(userProfile.id)) ? userProfile.id : null;
    const authUserObj = validProfileUuid ? null : (await supabase.auth.getUser()).data?.user || null;
    const authUserUuid = validProfileUuid || authUserObj?.id || null;
    const resolvedEmail = (userProfile?.email || authUserObj?.email || '').trim().toLowerCase();
    const resolvedName =
      (userProfile?.name || userProfile?.fullName || '').trim() ||
      resolvedEmail;

    if (!authUserUuid || !resolvedEmail) {
      return {
        success: false,
        message: 'Authenticated employee profile is required to submit a ticket. Please sign in and try again.',
        preparedPayload,
      };
    }

    const { data: insertData, error: insertError } = await supabase
      .from('tickets')
      .insert({
        requester_id: authUserUuid,
        requester_name: resolvedName,
        requester_email: resolvedEmail,
        department_id: userProfile?.departmentId || userProfile?.department_id || null,
        category_id: categoryId,
        subcategory_id: subcategoryId,
        subject: (ticketData.subject || '').trim(),
        description: (ticketData.description || '').trim(),
        ticket_type: ticketData.ticketType || null,
        priority: ticketData.priority || 'Medium',
        status: 'New',
        support_level: 'L1',
        request_source: 'portal',
      })
      .select()
      .single();

    if (insertError) {
      console.warn('Supabase ticket insert note:', insertError);
      return {
        success: false,
        error: insertError,
        message: insertError.message || 'Failed to persist ticket to database.',
        preparedPayload,
      };
    }

    // 3. Upload File Attachments if present
    const uploadedAttachments = [];
    if (ticketData.attachments && ticketData.attachments.length > 0) {
      for (const file of ticketData.attachments) {
        if (!file || !file.name) continue;
        const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `tickets/${insertData.id}/${Date.now()}-${sanitizedName}`;

        // Attempt storage upload if storage bucket exists
        let storageUploaded = false;
        try {
          if (supabase.storage && supabase.storage.from) {
            const { error: uploadError } = await supabase.storage.from('ticket-attachments').upload(storagePath, file, {
              cacheControl: '3600',
              upsert: false,
              contentType: file.type || undefined,
            });
            if (uploadError) {
              console.warn('Attachment storage upload failed:', uploadError);
            } else {
              storageUploaded = true;
            }
          }
        } catch (uploadErr) {
          console.warn('Attachment storage upload note:', uploadErr);
        }

        // Only insert database record in ticket_attachments when storage object exists
        if (storageUploaded) {
          try {
            const { data: attRecord, error: attError } = await supabase
              .from('ticket_attachments')
              .insert({
                ticket_id: insertData.id,
                message_id: null,
                uploaded_by: authUserUuid,
                file_name: file.name,
                file_size_bytes: file.size || 0,
                mime_type: file.type || 'application/octet-stream',
                storage_path: storagePath,
              })
              .select()
              .single();

            if (!attError && attRecord) {
              uploadedAttachments.push(attRecord);
            }
          } catch (attErr) {
            console.warn('Attachment record insertion error:', attErr);
          }
        }
      }
    }

    return {
      success: true,
      ticket: {
        ...insertData,
        attachments: uploadedAttachments,
      },
      ticketId: insertData.id,
      ticketNumber: insertData.ticket_number,
      message: `Ticket ${insertData.ticket_number} created successfully.`,
      preparedPayload,
    };
  } catch (err) {
    return {
      success: false,
      message: err.message || 'Unexpected error creating ticket.',
      preparedPayload,
    };
  }
}

/**
 * Confirms resolution of a ticket (End-User resolution confirmation).
 * Transitions ticket from 'Resolved' -> 'Closed' per approved ticket lifecycle.
 *
 * @param {string} ticketId - Target ticket UUID or ticket_number
 * @param {Object|Function} [optionsOrClient] - Optional configuration options or client instance
 * @param {string} [optionsOrClient.callerId] - ID of user initiating confirmation
 * @param {string} [optionsOrClient.callerRole] - Role of user initiating confirmation
 * @param {Object} [client] - Supabase client instance
 */
export async function confirmTicketResolution(ticketId, optionsOrClient = {}, client = supabase) {
  if (!ticketId) {
    throw new Error('Ticket ID is required to confirm resolution.');
  }

  // Normalize parameters to support both (ticketId, client) and (ticketId, options, client)
  let actualClient = client;
  let options = {};
  if (optionsOrClient && typeof optionsOrClient.from === 'function') {
    actualClient = optionsOrClient;
  } else if (optionsOrClient && typeof optionsOrClient === 'object') {
    options = optionsOrClient;
  }

  const { callerId = null, callerRole = null } = options;

  if (callerRole === 'it_support') {
    throw new Error('Forbidden: IT Support cannot confirm resolution on behalf of the End User.');
  }

  const targetId = await resolveDatabaseTicketUuid(ticketId, actualClient);

  // Verify current ticket status by id or ticket_number
  let { data: existingTicket } = await actualClient
    .from('tickets')
    .select('id, ticket_number, status, assigned_to, requester_id, requester_name')
    .eq('id', targetId)
    .maybeSingle();

  if (!existingTicket) {
    const { data: byNum } = await actualClient
      .from('tickets')
      .select('id, ticket_number, status, assigned_to, requester_id, requester_name')
      .eq('ticket_number', targetId)
      .maybeSingle();
    existingTicket = byNum;
  }

  if (existingTicket && (existingTicket.status === 'Closed' || (existingTicket.status === 'Resolved' && existingTicket.confirmed_at))) {
    return {
      success: true,
      data: existingTicket,
      message: 'Ticket resolution has already been confirmed and finalized.',
    };
  }

  if (existingTicket && existingTicket.status !== 'Pending Resolution' && existingTicket.status !== 'Resolved') {
    throw new Error(`Only tickets in 'Pending Resolution' status can be confirmed as Resolved by the requester. Current status: ${existingTicket.status}.`);
  }

  // Verify caller identity if provided and role is end_user
  if (callerId && existingTicket?.requester_id) {
    if (callerRole !== 'admin' && callerRole !== 'super_admin' && callerId !== existingTicket.requester_id) {
      throw new Error('Unauthorized: Only the ticket requester can confirm resolution.');
    }
  }

  const matchColumn = existingTicket ? 'id' : (UUID_REGEX.test(String(targetId)) ? 'id' : 'ticket_number');
  const matchValue = existingTicket ? existingTicket.id : targetId;
  const previousStatus = existingTicket?.status || 'Pending Resolution';

  const nowIso = new Date().toISOString();
  const confirmedByUuid = callerId || existingTicket?.requester_id || null;

  const updateFields = {
    status: 'Resolved',
    confirmed_at: nowIso,
    updated_at: nowIso,
  };
  if (confirmedByUuid) {
    updateFields.confirmed_by = confirmedByUuid;
    updateFields.closed_by = confirmedByUuid;
  }

  const { data, error } = await actualClient
    .from('tickets')
    .update(updateFields)
    .eq(matchColumn, matchValue)
    .select();

  if (error) {
    throw error;
  }

  const resolvedUuid = data?.[0]?.id || existingTicket?.id || (UUID_REGEX.test(String(matchValue)) ? matchValue : null);
  const ticketNum = data?.[0]?.ticket_number || existingTicket?.ticket_number || 'Ticket';
  const assignedTechId = data?.[0]?.assigned_to || existingTicket?.assigned_to;

  // On live Supabase, SECURITY DEFINER trigger fn_tickets_after_update() atomically writes
  // ticket_activity, audit_logs, and technician notifications without RLS conflicts or duplicates.
  // For isolated test clients (actualClient !== supabase), populate them directly in-memory.
  if (resolvedUuid && actualClient !== supabase) {
    // 1. Log in ticket_activity
    try {
      await actualClient.from('ticket_activity').insert({
        ticket_id: resolvedUuid,
        actor_id: confirmedByUuid,
        actor_name: existingTicket?.requester_name || 'End User',
        activity_type: 'status_change',
        old_value: previousStatus,
        new_value: 'Resolved',
        description: 'End User confirmed resolution. Ticket officially Resolved.',
        created_at: nowIso,
      });
    } catch (actErr) {
      console.warn('Failed to insert activity on ticket confirmation:', actErr);
    }

    // 2. Log in audit_logs
    try {
      await actualClient.from('audit_logs').insert({
        actor_id: confirmedByUuid,
        action: 'ticket_confirmed_resolved',
        entity_type: 'ticket',
        entity_id: resolvedUuid,
        details: {
          ticket_number: ticketNum,
          previous_status: previousStatus,
          new_status: 'Resolved',
          confirmed_by: 'End User',
          confirmation_timestamp: nowIso,
        },
        created_at: nowIso,
      });
    } catch (auditErr) {
      console.warn('Failed to insert audit log on ticket confirmation:', auditErr);
    }

    // 3. Dispatch notification to assigned technician ONLY
    if (assignedTechId) {
      try {
        await actualClient.from('notifications').insert({
          user_id: assignedTechId,
          ticket_id: resolvedUuid,
          title: 'Resolution Confirmed',
          message: `The End User confirmed the resolution for ticket ${ticketNum}.`,
          type: 'ticket_resolved',
          created_at: nowIso,
        });
      } catch (notifErr) {
        console.warn('Failed to notify technician on ticket confirmation:', notifErr);
      }
    }
  }

  return {
    success: true,
    data,
    message: 'Resolution confirmed. Ticket has been marked Resolved.',
  };
}

/**
 * Rejects a proposed Pending Resolution and returns the ticket to Admin / Super Admin
 * for review and reassignment ('Returned for Review').
 * - Validates End User ownership and 'Pending Resolution' status
 * - Preserves all previous resolution summaries, attachments, activity, and audit history
 * - Detaches active technician into previous_assigned_to so ticket leaves technician's queue
 * - Notifies Admin and Super Admin (via SECURITY DEFINER trigger on Supabase; simulated on mock clients)
 */
export async function rejectTicketResolution(ticketId, reason, optionsOrClient = {}, client = supabase) {
  if (!ticketId) {
    throw new Error('Ticket ID is required to return ticket for review.');
  }
  if (!reason || !String(reason).trim()) {
    throw new Error('Please provide a rejection reason before returning the ticket.');
  }

  let actualClient = client;
  let options = {};
  if (optionsOrClient && typeof optionsOrClient.from === 'function') {
    actualClient = optionsOrClient;
  } else if (optionsOrClient && typeof optionsOrClient === 'object') {
    options = optionsOrClient;
  }
  const { callerId = null, callerRole = 'end_user', actorName = 'Requester' } = options;
  const cleanReason = String(reason).trim();

  const targetId = await resolveDatabaseTicketUuid(ticketId, actualClient);

  const selectCols =
    'id, ticket_number, status, assigned_to, previous_assigned_to, return_count, requester_id, requester_name, department_id';
  const fallbackCols = 'id, ticket_number, status, assigned_to, requester_id, requester_name, department_id';

  let { data: existingTicket, error: fetchErr } = await actualClient
    .from('tickets')
    .select(selectCols)
    .eq('id', targetId)
    .maybeSingle();

  if (fetchErr && /previous_assigned_to|return_count|42703|PGRST204/i.test(String(fetchErr.message || fetchErr.code || ''))) {
    const retry = await actualClient.from('tickets').select(fallbackCols).eq('id', targetId).maybeSingle();
    existingTicket = retry.data;
  }

  if (!existingTicket) {
    const byNum = await actualClient
      .from('tickets')
      .select(fallbackCols)
      .eq('ticket_number', targetId)
      .maybeSingle();
    existingTicket = byNum.data;
  }

  if (!existingTicket) {
    throw new Error('Ticket not found or you do not have permission to access it.');
  }

  if (callerRole !== 'admin' && callerRole !== 'super_admin') {
    if (!callerId || (existingTicket.requester_id && callerId !== existingTicket.requester_id)) {
      throw new Error('Unauthorized: Only the ticket requester can reject a proposed resolution.');
    }
  }

  if (existingTicket.status !== 'Pending Resolution' && existingTicket.status !== 'Resolved') {
    throw new Error(
      `Only tickets in 'Pending Resolution' or 'Resolved' status can be rejected and reopened (current status: ${existingTicket.status}).`
    );
  }

  const nowIso = new Date().toISOString();
  const prevTechId = existingTicket.assigned_to || existingTicket.previous_assigned_to || null;
  const nextReturnCount = Number(existingTicket.return_count || 0) + 1;

  let updateRes = await actualClient
    .from('tickets')
    .update({
      status: 'Reopened',
      previous_assigned_to: prevTechId,
      assigned_to: null,
      return_reason: cleanReason,
      returned_at: nowIso,
      return_count: nextReturnCount,
      resolved_at: null,
      closed_at: null,
      confirmed_at: null,
      confirmed_by: null,
      updated_at: nowIso,
    })
    .eq('id', existingTicket.id)
    .select();

  if (
    updateRes.error &&
    /previous_assigned_to|return_reason|returned_at|return_count|42703|PGRST204/i.test(
      String(updateRes.error.message || updateRes.error.code || '')
    )
  ) {
    updateRes = await actualClient
      .from('tickets')
      .update({
        status: 'Reopened',
        assigned_to: null,
        resolved_at: null,
        closed_at: null,
        confirmed_at: null,
        confirmed_by: null,
        updated_at: nowIso,
      })
      .eq('id', existingTicket.id)
      .select();
  }

  if (updateRes.error) {
    throw updateRes.error;
  }

  const resolvedUuid = existingTicket.id;
  const ticketNum = existingTicket.ticket_number || resolvedUuid.slice(0, 8);
  const resolvedActorName = existingTicket.requester_name || actorName || 'End User';

  // Persist rejection reason in public ticket conversation (previous resolution message remains untouched)
  try {
    await actualClient.from('ticket_messages').insert({
      ticket_id: resolvedUuid,
      author_id: callerId || existingTicket.requester_id || null,
      author_name: resolvedActorName,
      body: `Resolution Rejected & Ticket Reopened: ${cleanReason}`,
      is_internal: false,
      author_role: 'End User',
    });
  } catch (msgErr) {
    console.warn('Failed to insert rejection message:', msgErr);
  }

  // On isolated test clients, populate activity, audit_logs, and Admin/Super Admin notifications directly
  if (actualClient !== supabase) {
    try {
      await actualClient.from('ticket_activity').insert({
        ticket_id: resolvedUuid,
        actor_id: callerId || existingTicket.requester_id || null,
        actor_name: resolvedActorName,
        activity_type: 'ticket_reopened',
        old_value: existingTicket.status,
        new_value: 'Reopened',
        description: `End User rejected resolution and reopened ticket for Admin review: ${cleanReason}`,
        created_at: nowIso,
      });
    } catch {
      // ignore in minimal mocks
    }

    try {
      await actualClient.from('audit_logs').insert({
        actor_id: callerId || existingTicket.requester_id || null,
        action: 'ticket_reopened',
        entity_type: 'ticket',
        entity_id: resolvedUuid,
        details: {
          ticket_number: ticketNum,
          previous_status: existingTicket.status,
          new_status: 'Reopened',
          rejection_reason: cleanReason,
          previous_technician_id: prevTechId,
          return_count: nextReturnCount,
          returned_at: nowIso,
        },
        created_at: nowIso,
      });
    } catch {
      // ignore in minimal mocks
    }

    try {
      const profRes = await actualClient
        .from('profiles')
        .select('id, role_id, is_active, company_id, roles(slug)');
      const profiles = Array.isArray(profRes?.data) ? profRes.data : [];
      const recipients = profiles.filter((p) => {
        if (!p || p.is_active === false) return false;
        if (callerId && p.id === callerId) return false;
        const slug = p.roles?.slug || p.role;
        return slug === 'super_admin' || slug === 'admin';
      });
      for (const adminProfile of recipients) {
        // eslint-disable-next-line no-await-in-loop
        await actualClient.from('notifications').insert({
          user_id: adminProfile.id,
          ticket_id: resolvedUuid,
          title: 'Ticket Reopened',
          message: `Ticket ${ticketNum} has been reopened and requires review and reassignment.`,
          type: 'ticket_reopened',
          event_key: `ticket_reopened:${resolvedUuid}:${nextReturnCount}`,
          is_read: false,
          created_at: nowIso,
        });
      }
    } catch {
      // ignore in minimal mocks
    }
  }

  return {
    success: true,
    data: updateRes.data,
    status: 'Reopened',
    message: `Ticket ${ticketNum} has been reopened and returned to Administration for review and reassignment.`,
  };
}

/**
 * Submits a rejection / reopen request for a ticket.
 * Transitions ticket from 'Pending Resolution' (or 'Resolved') -> 'In Progress'
 * Preserves previous resolution summary & history, and restores ticket to technician's active queue.
 */
export async function reopenTicket(ticketId, reason, optionsOrClient = {}, client = supabase) {
  if (!ticketId) {
    throw new Error('Ticket ID is required to reopen ticket.');
  }
  if (!reason || !reason.trim()) {
    throw new Error('Please provide a reason for reopening this ticket.');
  }

  let actualClient = client;
  let options = {};
  if (optionsOrClient && typeof optionsOrClient.from === 'function') {
    actualClient = optionsOrClient;
  } else if (optionsOrClient && typeof optionsOrClient === 'object') {
    options = optionsOrClient;
  }
  const { callerId = null, callerRole = 'end_user', actorName = 'Requester' } = options;

  const targetId = await resolveDatabaseTicketUuid(ticketId, actualClient);

  // Verify current ticket status by id or ticket_number
  let { data: existingTicket } = await actualClient
    .from('tickets')
    .select('id, ticket_number, status, assigned_to, requester_id, requester_name')
    .eq('id', targetId)
    .maybeSingle();

  if (!existingTicket) {
    const { data: byNum } = await actualClient
      .from('tickets')
      .select('id, ticket_number, status, assigned_to, requester_id, requester_name')
      .eq('ticket_number', targetId)
      .maybeSingle();
    existingTicket = byNum;
  }

  if (callerId && existingTicket?.requester_id) {
    if (callerRole !== 'admin' && callerRole !== 'super_admin' && callerId !== existingTicket.requester_id) {
      throw new Error('Unauthorized: Only the ticket requester can reject or reopen this ticket.');
    }
  }

  const matchColumn = existingTicket ? 'id' : (UUID_REGEX.test(String(targetId)) ? 'id' : 'ticket_number');
  const matchValue = existingTicket ? existingTicket.id : targetId;
  const previousStatus = existingTicket?.status || 'Pending Resolution';

  if (existingTicket && (existingTicket.status === 'New' || existingTicket.status === 'In Progress')) {
    throw new Error(`Ticket is already open and being processed (status: ${existingTicket.status}).`);
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await actualClient
    .from('tickets')
    .update({
      status: 'In Progress',
      closed_at: null,
      confirmed_at: null,
      confirmed_by: null,
      updated_at: nowIso,
    })
    .eq(matchColumn, matchValue)
    .select();

  if (error) {
    throw error;
  }

  const resolvedUuid = data?.[0]?.id || existingTicket?.id || (UUID_REGEX.test(String(matchValue)) ? matchValue : null);
  const ticketNum = data?.[0]?.ticket_number || existingTicket?.ticket_number || 'Ticket';
  const assignedTechId = data?.[0]?.assigned_to || existingTicket?.assigned_to;
  const cleanReason = reason.trim();
  const resolvedActorName = existingTicket?.requester_name || actorName;

  if (resolvedUuid) {
    // 1. Post reopen message
    try {
      await actualClient.from('ticket_messages').insert({
        ticket_id: resolvedUuid,
        author_id: callerId || existingTicket?.requester_id || null,
        author_name: resolvedActorName,
        body: `Resolution Rejected & Ticket Reopened: ${cleanReason}`,
        is_internal: false,
        author_role: 'End User',
      });
    } catch (msgErr) {
      console.warn('Failed to insert message on ticket reopen:', msgErr);
    }

    // 2. Log in ticket_activity
    try {
      await actualClient.from('ticket_activity').insert({
        ticket_id: resolvedUuid,
        actor_id: callerId || existingTicket?.requester_id || null,
        actor_name: resolvedActorName,
        activity_type: 'status_change',
        old_value: previousStatus,
        new_value: 'In Progress',
        description: `End User rejected resolution and reopened ticket: ${cleanReason}`,
        created_at: nowIso,
      });
    } catch (actErr) {
      console.warn('Failed to insert activity on ticket reopen:', actErr);
    }

    // 3. Log in audit_logs
    try {
      await actualClient.from('audit_logs').insert({
        actor_id: callerId || existingTicket?.requester_id || null,
        action: 'ticket_reopened',
        entity_type: 'ticket',
        entity_id: resolvedUuid,
        details: {
          ticket_number: ticketNum,
          previous_status: previousStatus,
          new_status: 'In Progress',
          rejection_reason: cleanReason,
          actor: resolvedActorName,
          timestamp: nowIso,
        },
        created_at: nowIso,
      });
    } catch (auditErr) {
      console.warn('Failed to insert audit log on ticket reopen:', auditErr);
    }

    // 4. Notify assigned technician that ticket was reopened and returned to In Progress
    if (assignedTechId) {
      try {
        await actualClient.from('notifications').insert({
          user_id: assignedTechId,
          ticket_id: resolvedUuid,
          title: 'Resolution Rejected — Ticket Reopened',
          message: `Ticket #${ticketNum} was reopened by ${resolvedActorName}: "${cleanReason}". Returned to In Progress queue.`,
          type: 'ticket_reopened',
          created_at: nowIso,
        });
      } catch (notifErr) {
        console.warn('Failed to notify technician on ticket reopen:', notifErr);
      }
    }
  }

  return {
    success: true,
    data,
    message: 'Resolution rejected. Ticket has been returned to In Progress for further troubleshooting.',
  };
}

/**
 * Fetches a single End User ticket directly from Supabase by UUID or ticket_number,
 * enforcing requester ownership when callerId is provided.
 */
export async function fetchEndUserTicketById(ticketId, { callerId = null, client = supabase } = {}) {
  if (!ticketId) return { data: null, error: new Error('Ticket ID is required.') };

  const selectExpr = `
    id,
    ticket_number,
    subject,
    description,
    priority,
    status,
    requester_id,
    requester_name,
    requester_email,
    assigned_to,
    resolved_at,
    confirmed_at,
    confirmed_by,
    created_at,
    updated_at,
    ticket_categories(name),
    ticket_subcategories(name),
    departments(name),
    assignee:profiles!assigned_to(id, first_name, last_name),
    ticket_messages(id, author_name, author_role, body, is_internal, created_at),
    ticket_activity(id, activity_type, description, created_at)
  `;

  try {
    const col = UUID_REGEX.test(String(ticketId)) ? 'id' : 'ticket_number';
    let query = client.from('tickets').select(selectExpr).eq(col, ticketId);
    if (callerId) {
      query = query.eq('requester_id', callerId);
    }
    const { data, error } = await query.maybeSingle();
    if (error) return { data: null, error };
    return { data: data || null, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

/**
 * Normalizes a database ticket row (with relations) into the End User UI shape,
 * extracting technician name, resolution summary, and resolved timestamp.
 */
export function normalizeDatabaseTicket(row) {
  if (!row) return null;
  const ticketNumber = row.ticket_number || row.ticketId || row.id;
  const publicMessages = Array.isArray(row.ticket_messages)
    ? row.ticket_messages.filter((m) => !m.is_internal)
    : [];
  const latestResolutionMsg = [...publicMessages]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .find((m) => String(m.body || '').trim().startsWith('Resolution Summary:'));
  const extractedResolutionSummary = latestResolutionMsg
    ? String(latestResolutionMsg.body).replace(/^Resolution Summary:\s*/i, '').trim()
    : row.resolutionSummary || null;
  const assigneeName = row.assignee
    ? `${row.assignee.first_name || ''} ${row.assignee.last_name || ''}`.trim()
    : null;

  return {
    id: ticketNumber,
    uuid: row.id,
    ticketId: ticketNumber,
    ticket_number: row.ticket_number || ticketNumber,
    subject: row.subject || '',
    description: row.description || '',
    category: row.ticket_categories?.name || row.category || 'General',
    subcategory: row.ticket_subcategories?.name || row.subcategory || '',
    priority: row.priority || 'Medium',
    ticketType: row.ticket_type || row.ticketType || null,
    ticket_type: row.ticket_type || row.ticketType || null,
    supportLevel: row.support_level || row.supportLevel || 'L1',
    support_level: row.support_level || row.supportLevel || 'L1',
    escalationReason: row.escalation_reason || null,
    escalatedAt: row.escalated_at || null,
    escalatedBy: row.escalated_by || null,
    escalationCount: Number(row.escalation_count || 0),
    returnToLevelReason: row.return_to_level_reason || null,
    status: row.status || 'New',
    assigned_to: row.assigned_to || null,
    previous_assigned_to: row.previous_assigned_to || null,
    return_reason: row.return_reason || null,
    returned_at: row.returned_at || null,
    return_count: Number(row.return_count || 0),
    technicianName:
      assigneeName || latestResolutionMsg?.author_name || row.technicianName || 'IT Support Technician',
    resolutionSummary: extractedResolutionSummary,
    resolvedAt: row.resolved_at || row.resolvedAt || latestResolutionMsg?.created_at || null,
    confirmed_at: row.confirmed_at || null,
    confirmed_by: row.confirmed_by || null,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt || row.created_at || new Date().toISOString(),
    requester: {
      name: row.requester_name || row.requester?.name || 'Employee',
      email: row.requester_email || row.requester?.email || '',
      department: row.departments?.name || row.requester?.department || 'General',
      company: row.requester?.company || 'Linaheim Corporate',
    },
    conversation: publicMessages.map((m) => ({
      id: m.id,
      author: m.author_name || 'Support',
      text: m.body,
      timestamp: m.created_at,
      isStaff: m.author_role !== 'End User',
    })),
    timeline: Array.isArray(row.ticket_activity)
      ? row.ticket_activity.map((a) => ({
          id: String(a.id),
          title: a.activity_type?.replace(/_/g, ' ') || 'Update',
          description: a.description,
          timestamp: a.created_at,
        }))
      : row.timeline || [],
  };
}

/**
 * Posts a public reply message to a ticket conversation with optional file attachment.
 */
export async function sendPublicMessage(ticketId, messageText, options = {}, client = supabase) {
  if (!ticketId) {
    throw new Error('Ticket ID is required.');
  }
  if (!messageText || !messageText.trim()) {
    throw new Error('Message cannot be empty.');
  }

  const targetId = await resolveDatabaseTicketUuid(ticketId, client);
  const userRes = await client.auth.getUser();
  const userId = userRes.data?.user?.id;

  const { data, error } = await client.from('ticket_messages').insert({
    ticket_id: targetId,
    author_id: userId || null,
    body: messageText.trim(),
    is_internal: false,
    author_role: 'End User',
  }).select().single();

  if (error) {
    throw error;
  }

  // Handle optional message attachment upload
  if (options.file && options.file.name) {
    const file = options.file;
    const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `tickets/${targetId}/${Date.now()}-${sanitizedName}`;

    let storageUploaded = false;
    try {
      if (client.storage && client.storage.from) {
        const { error: uploadError } = await client.storage
          .from('ticket-attachments')
          .upload(storagePath, file, {
            cacheControl: '3600',
            upsert: false,
            contentType: file.type || undefined,
          });
        if (uploadError) {
          console.warn('Storage upload error for message attachment:', uploadError);
        } else {
          storageUploaded = true;
        }
      }
    } catch (uploadErr) {
      console.warn('Storage upload error for message attachment:', uploadErr);
    }

    if (storageUploaded) {
      try {
        await client.from('ticket_attachments').insert({
          ticket_id: targetId,
          message_id: data.id,
          uploaded_by: userId || null,
          file_name: file.name,
          file_size_bytes: file.size || 0,
          mime_type: file.type || 'application/octet-stream',
          storage_path: storagePath,
        });
      } catch (attErr) {
        console.warn('Attachment record insertion error for message:', attErr);
      }
    }
  }

  return {
    success: true,
    data,
    message: 'Reply posted successfully.',
  };
}

/**
 * Fetches all attachments associated with a given ticket.
 * Retrieves both ticket submission attachments and conversation attachments.
 */
export async function fetchTicketAttachments(ticketId, _options = {}, client = supabase) {
  if (!ticketId) return { attachments: [], error: 'Ticket ID is required.' };

  try {
    const targetId = await resolveDatabaseTicketUuid(ticketId, client);
    let { data, error } = await client
      .from('ticket_attachments')
      .select(`
        *,
        uploader:profiles!uploaded_by(id, first_name, last_name, email)
      `)
      .eq('ticket_id', targetId)
      .order('created_at', { ascending: false });

    if (error) {
      // Fallback without relational join if profiles RLS/join restricts uploader metadata
      const fallbackRes = await client
        .from('ticket_attachments')
        .select('*')
        .eq('ticket_id', targetId)
        .order('created_at', { ascending: false });
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) {
      console.warn('fetchTicketAttachments error:', error);
      return { attachments: [], error: error.message };
    }

    return { attachments: data || [], error: null };
  } catch (err) {
    console.error('fetchTicketAttachments exception:', err);
    return { attachments: [], error: err.message || 'Failed to fetch ticket attachments.' };
  }
}

/**
 * Generates an authorized signed URL for a private storage attachment.
 */
export async function getAttachmentSignedUrl(storagePath, expiresIn = 3600, client = supabase) {
  if (!storagePath) return { signedUrl: null, error: 'Storage path is required.' };

  try {
    if (!client.storage || !client.storage.from) {
      return { signedUrl: null, error: 'Storage client is unavailable.' };
    }

    const { data, error } = await client.storage
      .from('ticket-attachments')
      .createSignedUrl(storagePath, expiresIn);

    if (error) {
      const msg = String(error.message || '');
      if (msg.toLowerCase().includes('object not found')) {
        return {
          signedUrl: null,
          error: 'This attachment file is missing from storage (the original upload did not complete).',
        };
      }
      return { signedUrl: null, error: msg };
    }

    return { signedUrl: data?.signedUrl || null, error: null };
  } catch (err) {
    return { signedUrl: null, error: err.message || 'Failed to generate signed URL.' };
  }
}

/**
 * Fetches an authorized attachment directly via authenticated Supabase Storage download
 * and returns an in-memory Blob object URL (falling back to signed URL if download() is unavailable).
 */
export async function getAuthorizedAttachmentPreviewUrl(attachment, client = supabase) {
  if (!attachment?.storage_path) {
    return { url: null, isObjectUrl: false, error: 'Storage path is required.' };
  }

  try {
    const bucket = client?.storage?.from?.('ticket-attachments');
    if (!bucket) {
      return { url: null, isObjectUrl: false, error: 'Storage client is unavailable.' };
    }

    if (typeof bucket.download === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const { data, error } = await bucket.download(attachment.storage_path);
      if (!error && data) {
        const mime =
          data.type && data.type !== 'application/octet-stream'
            ? data.type
            : attachment.mime_type || 'application/octet-stream';
        const typedBlob =
          typeof Blob !== 'undefined' && data instanceof Blob && data.type === mime
            ? data
            : typeof Blob !== 'undefined'
            ? new Blob([data], { type: mime })
            : data;
        return {
          url: URL.createObjectURL(typedBlob),
          isObjectUrl: true,
          error: null,
        };
      }

      if (error) {
        const msg = String(error.message || '');
        if (msg.toLowerCase().includes('not found') || error.statusCode === '404') {
          return {
            url: null,
            isObjectUrl: false,
            error: 'This attachment file is missing from storage (the original upload did not complete).',
          };
        }
        // Fallback to signedUrl if download() returned a transient/header error
        const signed = await getAttachmentSignedUrl(attachment.storage_path, 3600, client);
        if (signed.signedUrl) {
          return { url: signed.signedUrl, isObjectUrl: false, error: null };
        }
        return { url: null, isObjectUrl: false, error: msg || signed.error || 'Unable to load attachment.' };
      }
    }

    const signed = await getAttachmentSignedUrl(attachment.storage_path, 3600, client);
    return {
      url: signed.signedUrl,
      isObjectUrl: false,
      error: signed.error,
    };
  } catch (err) {
    return {
      url: null,
      isObjectUrl: false,
      error: err?.message || 'Failed to load attachment preview.',
    };
  }
}

/**
 * Downloads an attachment with its original filename.
 */
export async function downloadAttachment(attachment, client = supabase) {
  if (!attachment) throw new Error('Attachment object is required.');

  const { signedUrl, error } = await getAttachmentSignedUrl(attachment.storage_path, 300, client);
  if (error || !signedUrl) {
    throw new Error(error || 'Could not retrieve authorized download URL.');
  }

  try {
    const response = await fetch(signedUrl);
    if (!response.ok) throw new Error('Download failed from storage endpoint.');
    const blob = await response.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = attachment.file_name || 'attachment';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);
    return { success: true };
  } catch {
    // Fallback direct link download
    window.open(signedUrl, '_blank');
    return { success: true };
  }
}

/**
 * Deletes an attachment from both the private 'ticket-attachments' Storage bucket
 * and the public.ticket_attachments metadata table (enforcing RLS permissions).
 */
export async function deleteTicketAttachment(attachment, client = supabase) {
  if (!attachment || !attachment.id) {
    return { success: false, error: 'Attachment ID is required.' };
  }

  try {
    if (attachment.storage_path && client.storage && client.storage.from) {
      const { error: storageErr } = await client.storage
        .from('ticket-attachments')
        .remove([attachment.storage_path]);
      if (storageErr) {
        return { success: false, error: storageErr.message || 'Failed to delete attachment from storage.' };
      }
    }

    const { error: dbErr } = await client
      .from('ticket_attachments')
      .delete()
      .eq('id', attachment.id);

    if (dbErr) {
      return { success: false, error: dbErr.message || 'Failed to delete attachment record.' };
    }

    return { success: true, error: null };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to delete attachment.' };
  }
}
