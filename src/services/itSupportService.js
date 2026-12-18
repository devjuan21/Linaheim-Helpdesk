/**
 * Linaheim IT Helpdesk — IT Support & Technician Service
 * Dedicated service for IT Technicians to manage assigned tickets, internal work notes,
 * public replies, resolution submissions, and technician notifications.
 *
 * Enforces strict role and assignment boundaries:
 * - Technicians can ONLY query, update, or post to tickets assigned to them.
 * - Technicians CANNOT assign/reassign tickets, change priority, or close tickets directly.
 */

import { supabase } from '../utils/supabase.js';
import { ATTACHMENT_CONFIG } from '../data/categories.js';
import { isPasswordChangeRequest } from './passwordTicketService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function resolveTicketUuid(ticketIdentifier, client = supabase) {
  if (!ticketIdentifier) return null;
  const raw = String(ticketIdentifier).trim();
  if (UUID_REGEX.test(raw)) return raw;
  try {
    const { data } = await client
      .from('tickets')
      .select('id')
      .eq('ticket_number', raw)
      .maybeSingle();
    return data?.id || null;
  } catch {
    return null;
  }
}

/**
 * Validates that an attachment meets size and extension criteria.
 */
export function validateAttachmentFile(file) {
  if (!file) return { isValid: false, error: 'File is required.' };
  const ext = file.name
    ? file.name.slice(((file.name.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase()
    : '';

  if (!ATTACHMENT_CONFIG.supportedExtensions.includes(ext)) {
    return {
      isValid: false,
      error: `Unsupported file format .${ext || 'unknown'}. Allowed: ${ATTACHMENT_CONFIG.supportedExtensions.join(', ')}`,
    };
  }

  if (file.size > ATTACHMENT_CONFIG.maxFileSize) {
    return {
      isValid: false,
      error: `File size exceeds the ${ATTACHMENT_CONFIG.maxFileSizeLabel} limit.`,
    };
  }

  return { isValid: true };
}

/**
 * Fetches dashboard workload statistics for the authenticated IT technician.
 * Strictly queries records assigned to the specified technicianId.
 */
export async function fetchTechnicianMetrics(technicianId, client = supabase) {
  if (!technicianId) {
    return {
      assigned: 0,
      newAssignments: 0,
      inProgress: 0,
      pendingResolution: 0,
      pending: 0,
      resolved: 0,
      closed: 0,
    };
  }

  try {
    const { data, error } = await client
      .from('tickets')
      .select('id, status, assigned_to, subject, description, request_source, ticket_categories(name), ticket_subcategories(name)')
      .eq('assigned_to', technicianId);

    if (error || !data) {
      return {
        assigned: 0,
        newAssignments: 0,
        inProgress: 0,
        pendingResolution: 0,
        pending: 0,
        resolved: 0,
        closed: 0,
      };
    }

    const eligibleTickets = data.filter((t) => !isPasswordChangeRequest(t));
    const assigned = eligibleTickets.length;
    const newAssignments = eligibleTickets.filter((t) => t.status === 'New').length;
    const reopened = eligibleTickets.filter((t) => t.status === 'Reopened').length;
    // In Progress strictly counts tickets actively in 'In Progress' status
    const inProgress = eligibleTickets.filter((t) => t.status === 'In Progress').length;
    // Pending Resolution: Count tickets awaiting End User confirmation (status 'Pending Resolution')
    const pendingResolution = eligibleTickets.filter((t) => t.status === 'Pending Resolution').length;
    // Resolved: Count tickets whose final status is Resolved (or legacy Closed)
    const resolved = eligibleTickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;
    const pending = eligibleTickets.filter((t) => t.status === 'Pending').length;

    return {
      assigned,
      newAssignments,
      reopened,
      inProgress,
      pendingResolution,
      pending,
      resolved,
      closed: 0,
    };
  } catch (err) {
    console.error('Error fetching technician metrics:', err);
    return {
      assigned: 0,
      newAssignments: 0,
      inProgress: 0,
      pendingResolution: 0,
      pending: 0,
      resolved: 0,
      closed: 0,
    };
  }
}

/**
 * Fetches assigned tickets for the technician with optional filtering.
 * Strictly filters by assigned_to = technicianId.
 */
export async function fetchTechnicianTickets(technicianId, filters = {}, client = supabase) {
  if (!technicianId) {
    return { tickets: [], error: 'Technician identifier is required.' };
  }

  try {
    let query = client
      .from('tickets')
      .select(`
        id,
        ticket_number,
        subject,
        description,
        status,
        priority,
        ticket_type,
        support_level,
        escalation_reason,
        escalated_at,
        escalation_count,
        return_to_level_reason,
        created_at,
        updated_at,
        resolved_at,
        closed_at,
        assigned_to,
        request_source,
        department_id,
        category_id,
        subcategory_id,
        ticket_categories(id, name),
        ticket_subcategories(id, name),
        departments(id, name),
        requester:profiles!requester_id(id, first_name, last_name, email, employee_id, company_id, companies(name))
      `)
      .eq('assigned_to', technicianId)
      .order('updated_at', { ascending: false });

    if (filters.status && filters.status !== 'All') {
      query = query.eq('status', filters.status);
    }

    if (filters.priority && filters.priority !== 'All') {
      query = query.eq('priority', filters.priority);
    }

    if (filters.categoryId && filters.categoryId !== 'All') {
      query = query.eq('category_id', filters.categoryId);
    }

    if (filters.ticketType && filters.ticketType !== 'All') {
      if (filters.ticketType === 'Unclassified') {
        query = query.is('ticket_type', null);
      } else {
        query = query.eq('ticket_type', filters.ticketType);
      }
    }

    if (filters.supportLevel && filters.supportLevel !== 'All') {
      query = query.eq('support_level', filters.supportLevel);
    }

    const { data, error } = await query;

    if (error) {
      return { tickets: [], error: error.message };
    }

    // Exclude Password Change Requests (restricted strictly to Super Admin & Admin)
    let result = (data || []).filter((t) => !isPasswordChangeRequest(t));

    // Client-side text search (ticket type, ticket number, requester name/email)
    if (filters.searchQuery && filters.searchQuery.trim()) {
      const q = filters.searchQuery.trim().toLowerCase();
      result = result.filter((t) => {
        const numMatch = (t.ticket_number || '').toLowerCase().includes(q);
        const typeMatch = (t.ticket_type || 'Unclassified').toLowerCase().includes(q);
        const reqName = t.requester
          ? `${t.requester.first_name || ''} ${t.requester.last_name || ''} ${t.requester.email || ''}`.toLowerCase()
          : '';
        return numMatch || typeMatch || reqName.includes(q);
      });
    }

    return { tickets: result, error: null };
  } catch (err) {
    console.error('Error fetching technician tickets:', err);
    return { tickets: [], error: err.message || 'Failed to fetch tickets.' };
  }
}

/**
 * Loads the full technical workspace for a single assigned ticket.
 * Verifies that the ticket is assigned to technicianId.
 */
export async function fetchTechnicianTicketWorkspace(ticketId, technicianId, client = supabase) {
  if (!ticketId) {
    return { isAuthorized: false, error: 'Ticket ID is required.' };
  }

  try {
    const [tRes, msgRes, actRes, attRes] = await Promise.all([
      client
        .from('tickets')
        .select(`
          *,
          ticket_categories(id, name),
          ticket_subcategories(id, name),
          departments(id, name),
          requester:profiles!requester_id(id, first_name, last_name, email, employee_id, company_id, departments(id, name), companies(id, name))
        `)
        .eq('id', ticketId)
        .single(),
      client
        .from('ticket_messages')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true }),
      client
        .from('ticket_activity')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: false }),
      client
        .from('ticket_attachments')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: false }),
    ]);

    if (tRes.error || !tRes.data) {
      return { isAuthorized: false, error: tRes.error?.message || 'Ticket not found.' };
    }

    const ticket = tRes.data;

    // Password change requests are restricted exclusively to Super Admin and Admin
    if (isPasswordChangeRequest(ticket)) {
      return {
        isAuthorized: false,
        ticket: null,
        error: 'Forbidden: Password change requests are restricted to Super Admin and Admin only.',
      };
    }

    // Strict assignment isolation: IT technician can only access tickets assigned to them
    if (technicianId && ticket.assigned_to !== technicianId) {
      return {
        isAuthorized: false,
        ticket: null,
        error: 'Forbidden: This ticket is not assigned to your account.',
      };
    }

    return {
      isAuthorized: true,
      ticket,
      messages: msgRes.data || [],
      activities: actRes.data || [],
      attachments: attRes.data || [],
      error: null,
    };
  } catch (err) {
    console.error('Error loading technician workspace:', err);
    return { isAuthorized: false, error: err.message || 'Failed to load ticket workspace.' };
  }
}

/**
 * Updates an assigned ticket's workflow status.
 * Technicians CAN: transition to 'In Progress', 'Pending', 'Resolved'.
 * Technicians CANNOT: directly transition to 'Closed' (requires End-User confirmation).
 */
export async function updateAssignedTicketStatus(
  ticketId,
  technicianId,
  newStatus,
  reason = '',
  client = supabase
) {
  if (!ticketId || !technicianId) {
    return { success: false, error: 'Ticket ID and technician ID are required.' };
  }

  const allowedStatuses = ['In Progress', 'Pending', 'Resolved'];
  if (!allowedStatuses.includes(newStatus)) {
    return {
      success: false,
      error: `Invalid status transition to '${newStatus}'. Technicians can only set status to In Progress, Pending, or Resolved. Direct closure requires End-User confirmation.`,
    };
  }

  try {
    // 1. Verify ticket is currently assigned to this technician and is NOT a password change request
    const { data: currentTicket, error: fetchError } = await client
      .from('tickets')
      .select('id, ticket_number, status, assigned_to, requester_id, subject, description, request_source, ticket_categories(name), ticket_subcategories(name)')
      .eq('id', ticketId)
      .single();

    if (fetchError || !currentTicket) {
      return { success: false, error: fetchError?.message || 'Ticket not found.' };
    }

    if (isPasswordChangeRequest(currentTicket)) {
      return {
        success: false,
        error: 'Forbidden: IT Support cannot process or update password change requests.',
      };
    }

    if (currentTicket.assigned_to !== technicianId) {
      return { success: false, error: 'Unauthorized: Ticket is not assigned to you.' };
    }

    const oldStatus = currentTicket.status;
    const updates = {
      status: newStatus,
      updated_at: new Date().toISOString(),
    };

    if (newStatus === 'Resolved') {
      updates.resolved_at = new Date().toISOString();
    }

    const { error: updateError } = await client
      .from('tickets')
      .update(updates)
      .eq('id', ticketId)
      .eq('assigned_to', technicianId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    // 2. Log activity
    await client.from('ticket_activity').insert({
      ticket_id: ticketId,
      actor_id: technicianId,
      activity_type: 'status_change',
      old_value: oldStatus,
      new_value: newStatus,
      description: reason
        ? `Status changed from ${oldStatus} to ${newStatus}: ${reason.trim()}`
        : `Status changed from ${oldStatus} to ${newStatus}`,
    });

    return { success: true, oldStatus, newStatus };
  } catch (err) {
    console.error('Error updating ticket status:', err);
    return { success: false, error: err.message || 'Failed to update status.' };
  }
}

/**
 * Submits a formal ticket resolution.
 * - Sets status = 'Resolved'
 * - Records public resolution summary
 * - Optionally records internal troubleshooting notes
 * - Records ticket activity
 * - Creates notification for End-User requesting resolution confirmation
 */
export async function submitTicketResolution(
  ticketId,
  technicianId,
  {
    resolutionSummary,
    internalNotes = '',
    technicianName = 'IT Support Technician',
    requesterId,
    ticketNumber,
    escalationCompleted = false,
    files = [],
  },
  client = supabase
) {
  if (!ticketId || !technicianId) {
    return { success: false, error: 'Ticket ID and technician ID are required.' };
  }

  if (!resolutionSummary || !resolutionSummary.trim()) {
    return { success: false, error: 'Resolution summary is required.' };
  }

  const fileList = Array.isArray(files) ? files.filter(Boolean) : [];
  for (const file of fileList) {
    const validation = validateAttachmentFile(file);
    if (!validation.isValid) {
      return { success: false, error: `${file.name || 'File'}: ${validation.error}` };
    }
  }

  try {
    // 1. Verify assignment and block password change requests
    const { data: ticket, error: tErr } = await client
      .from('tickets')
      .select('id, ticket_number, assigned_to, requester_id, status, subject, description, request_source, ticket_categories(name), ticket_subcategories(name)')
      .eq('id', ticketId)
      .single();

    if (tErr || !ticket) {
      return { success: false, error: tErr?.message || 'Ticket not found.' };
    }

    if (isPasswordChangeRequest(ticket)) {
      return {
        success: false,
        error: 'Forbidden: IT Support cannot resolve or process password change requests.',
      };
    }

    if (ticket.assigned_to !== technicianId) {
      return { success: false, error: 'Unauthorized: Ticket is not assigned to you.' };
    }

    // Escalated / Pending tickets must not be prematurely marked Resolved without verifying escalation work completion
    if (ticket.status === 'Pending' && !escalationCompleted) {
      return {
        success: false,
        error: 'Cannot mark escalated ticket as Resolved without verifying that third-party, vendor, or management escalation work has been completed.',
      };
    }

    // Resolved, Reopened (before Start Working), or already Pending Resolution tickets cannot receive duplicate resolution submissions
    if (
      ticket.status === 'Pending Resolution' ||
      ticket.status === 'Reopened' ||
      ticket.status === 'Resolved' ||
      ticket.status === 'Closed'
    ) {
      return {
        success: false,
        error:
          ticket.status === 'Pending Resolution'
            ? 'A resolution has already been submitted and is awaiting End-User confirmation.'
            : ticket.status === 'Reopened'
              ? 'Please select Start Working on this reopened ticket before submitting a new resolution.'
              : 'Ticket is already Resolved. Status cannot be modified.',
      };
    }

    const tktNum = ticketNumber || ticket.ticket_number || ticketId.slice(0, 8);
    const reqId = requesterId || ticket.requester_id;
    const nowIso = new Date().toISOString();

    // 2. Update status to Pending Resolution
    const { error: updateErr } = await client
      .from('tickets')
      .update({
        status: 'Pending Resolution',
        resolved_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', ticketId)
      .eq('assigned_to', technicianId);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    // 3. Post public resolution summary
    const insertQuery = client.from('ticket_messages').insert({
      ticket_id: ticketId,
      author_id: technicianId,
      author_name: technicianName,
      author_role: 'it_support',
      body: `Resolution Summary: ${resolutionSummary.trim()}`,
      is_internal: false,
    });
    const resMsgResult =
      insertQuery && typeof insertQuery.select === 'function'
        ? await insertQuery.select().single()
        : await insertQuery;
    const resolutionMessage = resMsgResult?.data || null;
    const resMsgErr = resMsgResult?.error || null;

    if (resMsgErr) {
      return { success: false, error: resMsgErr.message || 'Failed to record resolution summary.' };
    }

    // 4. If internal work notes provided, post as internal note
    if (internalNotes && internalNotes.trim()) {
      await client.from('ticket_messages').insert({
        ticket_id: ticketId,
        author_id: technicianId,
        author_name: technicianName,
        author_role: 'it_support',
        body: `[Internal Troubleshooting & Root Cause]\n${internalNotes.trim()}`,
        is_internal: true,
      });
    }

    // 5. Record activity & End-User notification on isolated mock clients
    //    (On live Supabase, SECURITY DEFINER trigger fn_tickets_after_update() persists activity,
    //     audit_logs, and the 'Ticket Resolution Ready' notification atomically.)
    if (client !== supabase) {
      await client.from('ticket_activity').insert({
        ticket_id: ticketId,
        actor_id: technicianId,
        activity_type: 'status_change',
        old_value: ticket.status,
        new_value: 'Pending Resolution',
        description: `Technician submitted resolution for ticket #${tktNum}. Awaiting End-User confirmation.`,
      });
    }

    // 6. Upload optional resolution evidence linked directly to this resolution message
    const uploadedAttachments = [];
    if (fileList.length > 0 && resolutionMessage?.id) {
      const failedFiles = [];
      let lastUploadError = '';
      for (const file of fileList) {
        const upRes = await uploadTicketAttachment(
          ticketId,
          technicianId,
          file,
          { isInternal: false, messageId: resolutionMessage.id },
          client
        );
        if (upRes.success && upRes.attachment) {
          uploadedAttachments.push(upRes.attachment);
        } else {
          failedFiles.push(file);
          lastUploadError = upRes.error || `Failed to upload "${file.name}".`;
        }
      }

      if (failedFiles.length > 0) {
        return {
          success: false,
          partialFailure: true,
          resolutionMessage,
          uploadedAttachments,
          failedFiles,
          error: `Resolution summary saved, but ${failedFiles.length} evidence file(s) failed to upload: ${lastUploadError}`,
        };
      }
    }

    // 7. Notify End-User to confirm resolution (mock client fallback; live DB handled by trigger)
    if (reqId && client !== supabase) {
      try {
        await client.from('notifications').insert({
          user_id: reqId,
          ticket_id: ticketId,
          type: 'ticket_pending_resolution',
          title: 'Ticket Resolution Ready',
          message: `Your ticket ${tktNum} has been resolved by IT Support. Please review and confirm the resolution.`,
          is_read: false,
        });
      } catch (notifErr) {
        console.warn('Notification insert note:', notifErr);
      }
    }

    return { success: true, resolutionMessage, uploadedAttachments };
  } catch (err) {
    console.error('Error submitting resolution:', err);
    return { success: false, error: err.message || 'Failed to submit resolution.' };
  }
}

/**
 * Posts a message or internal work note to an assigned ticket.
 */
export async function postTechnicianMessage(
  ticketId,
  technicianId,
  {
    body,
    isInternal = false,
    authorName = 'IT Support Technician',
    requesterId,
    ticketNumber,
  },
  client = supabase
) {
  if (!ticketId || !technicianId) {
    return { success: false, error: 'Ticket ID and technician ID are required.' };
  }

  if (!body || !body.trim()) {
    return { success: false, error: 'Message content cannot be empty.' };
  }

  try {
    // 1. Verify assignment
    const { data: ticket, error: tErr } = await client
      .from('tickets')
      .select('id, ticket_number, assigned_to, requester_id')
      .eq('id', ticketId)
      .single();

    if (tErr || !ticket) {
      return { success: false, error: tErr?.message || 'Ticket not found.' };
    }

    if (ticket.assigned_to !== technicianId) {
      return { success: false, error: 'Unauthorized: Ticket is not assigned to you.' };
    }

    const { data: msgData, error: msgError } = await client
      .from('ticket_messages')
      .insert({
        ticket_id: ticketId,
        author_id: technicianId,
        author_name: authorName,
        author_role: 'it_support',
        body: body.trim(),
        is_internal: Boolean(isInternal),
      })
      .select()
      .single();

    if (msgError) {
      return { success: false, error: msgError.message };
    }

    // 2. Update ticket updated_at
    await client
      .from('tickets')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', ticketId);

    // 3. Activity / Notification
    if (isInternal) {
      await client.from('ticket_activity').insert({
        ticket_id: ticketId,
        actor_id: technicianId,
        activity_type: 'work_note',
        description: 'Internal work note added by technician.',
      });
    } else {
      const reqId = requesterId || ticket.requester_id;
      const tktNum = ticketNumber || ticket.ticket_number || ticketId.slice(0, 8);
      if (reqId) {
        try {
          await client.from('notifications').insert({
            user_id: reqId,
            ticket_id: ticketId,
            type: 'reply_received',
            title: `New Reply on Ticket #${tktNum}`,
            message: `A technician has posted a reply to your support request #${tktNum}.`,
            is_read: false,
          });
        } catch {
          // notification ignore
        }
      }
    }

    return { success: true, message: msgData };
  } catch (err) {
    console.error('Error posting technician message:', err);
    return { success: false, error: err.message || 'Failed to post message.' };
  }
}

/**
 * Uploads an attachment to an assigned ticket.
 */
export async function uploadTicketAttachment(
  ticketId,
  technicianId,
  file,
  { isInternal = false, messageId = null } = {},
  client = supabase
) {
  const validation = validateAttachmentFile(file);
  if (!validation.isValid) {
    return { success: false, error: validation.error };
  }

  try {
    // 1. Verify assignment
    const { data: ticket, error: tErr } = await client
      .from('tickets')
      .select('id, assigned_to')
      .eq('id', ticketId)
      .single();

    if (tErr || !ticket) {
      return { success: false, error: tErr?.message || 'Ticket not found.' };
    }

    if (ticket.assigned_to !== technicianId) {
      return { success: false, error: 'Unauthorized: Ticket is not assigned to you.' };
    }

    const storagePath = `tickets/${ticketId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

    // Attempt storage upload if storage bucket exists
    if (client.storage && client.storage.from) {
      const { error: uploadErr } = await client.storage.from('ticket-attachments').upload(storagePath, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || undefined,
      });
      if (uploadErr) {
        return { success: false, error: uploadErr.message || 'Failed to upload file to storage.' };
      }
    }

    // 2. Insert record into ticket_attachments table
    const { data: attData, error: attError } = await client
      .from('ticket_attachments')
      .insert({
        ticket_id: ticketId,
        message_id: messageId,
        uploaded_by: technicianId,
        file_name: file.name,
        file_size_bytes: file.size,
        mime_type: file.type || 'application/octet-stream',
        storage_path: storagePath,
      })
      .select()
      .single();

    if (attError) {
      return { success: false, error: attError.message };
    }

    return { success: true, attachment: attData };
  } catch (err) {
    console.error('Error uploading ticket attachment:', err);
    return { success: false, error: err.message || 'Failed to upload attachment.' };
  }
}

/**
 * Fetches notifications for the authenticated technician.
 */
export async function fetchTechnicianNotifications(technicianId, client = supabase) {
  if (!technicianId) return { notifications: [], error: null };

  try {
    const { data, error } = await client
      .from('notifications')
      .select('*')
      .eq('user_id', technicianId)
      .order('created_at', { ascending: false });

    if (error) {
      return { notifications: [], error: error.message };
    }

    return { notifications: data || [], error: null };
  } catch (err) {
    return { notifications: [], error: err.message || 'Failed to fetch notifications.' };
  }
}

/**
 * Marks a single notification as read or unread.
 */
export async function markTechnicianNotificationRead(notificationId, isRead = true, client = supabase) {
  try {
    const { error } = await client
      .from('notifications')
      .update({ is_read: Boolean(isRead) })
      .eq('id', notificationId);

    return { success: !error, error: error?.message };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Marks all notifications for a technician as read.
 */
export async function markAllTechnicianNotificationsRead(technicianId, client = supabase) {
  if (!technicianId) return { success: false };
  try {
    const { error } = await client
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', technicianId)
      .eq('is_read', false);

    return { success: !error, error: error?.message };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Fetches active Level 2 IT Support technicians for L1 -> L2 escalation target selection.
 */
export async function fetchAvailableL2Technicians(client = supabase) {
  try {
    const { data, error } = await client
      .from('profiles')
      .select('id, first_name, last_name, email, employee_id, support_level, is_active, roles!inner(slug)')
      .eq('roles.slug', 'it_support')
      .eq('support_level', 'L2')
      .eq('is_active', true)
      .order('first_name', { ascending: true });

    if (error) return { technicians: [], error: error.message };
    return {
      technicians: (data || []).map((t) => ({
        id: t.id,
        name: `${t.first_name || ''} ${t.last_name || ''}`.trim() || t.email,
        email: t.email,
        employeeId: t.employee_id || null,
        supportLevel: t.support_level || 'L2',
      })),
      error: null,
    };
  } catch (err) {
    return { technicians: [], error: err.message || 'Failed to load Level 2 technicians.' };
  }
}

/**
 * Fetches unassigned tickets escalated to the Level 2 support queue.
 * Only Level 2 IT Support technicians are permitted by RLS to read these rows.
 */
export async function fetchL2QueueTickets(client = supabase) {
  try {
    const { data, error } = await client
      .from('tickets')
      .select(`
        id,
        ticket_number,
        subject,
        description,
        status,
        priority,
        ticket_type,
        support_level,
        escalation_reason,
        escalated_at,
        escalation_count,
        created_at,
        updated_at,
        assigned_to,
        request_source,
        ticket_categories(id, name),
        ticket_subcategories(id, name),
        departments(id, name),
        requester:profiles!requester_id(id, first_name, last_name, email, employee_id)
      `)
      .eq('support_level', 'L2')
      .is('assigned_to', null)
      .order('escalated_at', { ascending: false });

    if (error) return { tickets: [], error: error.message };
    return {
      tickets: (data || []).filter((t) => !isPasswordChangeRequest(t)),
      error: null,
    };
  } catch (err) {
    return { tickets: [], error: err.message || 'Failed to fetch L2 queue.' };
  }
}

/**
 * Escalates an assigned Level 1 ticket to Level 2 support via SECURITY DEFINER RPC.
 */
export async function escalateTicketToL2({ ticketId, reason, targetL2Id = null }, client = supabase) {
  if (!ticketId) return { success: false, error: 'Ticket identifier is required.' };
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) return { success: false, error: 'Escalation reason is required.' };

  try {
    const targetUuid = await resolveTicketUuid(ticketId, client);
    const { data, error } = await client.rpc('escalate_ticket_to_l2', {
      p_ticket_id: targetUuid || ticketId,
      p_reason: cleanReason,
      p_target_l2_id: targetL2Id || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to escalate ticket to Level 2.' };
  }
}

/**
 * Claims an unassigned ticket from the Level 2 queue for the authenticated L2 technician.
 */
export async function claimL2Ticket(ticketId, client = supabase) {
  if (!ticketId) return { success: false, error: 'Ticket identifier is required.' };
  try {
    const targetUuid = await resolveTicketUuid(ticketId, client);
    const { data, error } = await client.rpc('claim_l2_ticket', {
      p_ticket_id: targetUuid || ticketId,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to claim Level 2 ticket.' };
  }
}

/**
 * Returns a Level 2 ticket back to Level 1 support with a required reason.
 */
export async function returnTicketToL1({ ticketId, reason, targetL1Id = null }, client = supabase) {
  if (!ticketId) return { success: false, error: 'Ticket identifier is required.' };
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) return { success: false, error: 'Return reason is required.' };

  try {
    const targetUuid = await resolveTicketUuid(ticketId, client);
    const { data, error } = await client.rpc('return_ticket_to_l1', {
      p_ticket_id: targetUuid || ticketId,
      p_reason: cleanReason,
      p_target_l1_id: targetL1Id || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to return ticket to Level 1.' };
  }
}

