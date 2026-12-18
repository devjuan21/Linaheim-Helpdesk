import { supabase } from '../../utils/supabase.js';
import { isPasswordChangeRequest } from '../passwordTicketService.js';
import { resolveTicketType } from '../../data/categories.js';

/**
 * Fetch operational and system statistics for Super Admin and Admin dashboards.
 * Falls back to local/cached metrics if running in offline or mock environments.
 *
 * @param {string|Object} roleOrOptions - User role ('super_admin' | 'admin') or options object
 * @param {number|string|null} [companyIdParam] - Admin's scoped company ID
 * @param {Object} [client] - Supabase client instance
 * @returns {Promise<Object>} Aggregated metrics object
 */
export async function fetchDashboardMetrics(roleOrOptions, companyIdParam = null, client = supabase) {
  let role = 'super_admin';
  let companyId = companyIdParam;
  let activeClient = client;

  if (typeof roleOrOptions === 'object' && roleOrOptions !== null) {
    role = roleOrOptions.role || 'super_admin';
    companyId = roleOrOptions.companyId ?? companyIdParam;
    activeClient = roleOrOptions.client || client;
  } else if (typeof roleOrOptions === 'string') {
    role = roleOrOptions;
  }

  try {
    // 1. Fetch live tickets for count aggregation with department and company info
    const { data: tickets, error: ticketError } = await activeClient
      .from('tickets')
      .select('id, status, priority, ticket_type, support_level, escalation_count, department_id, assigned_to, created_at, departments(id, company_id), requester:profiles!requester_id(id, company_id)');

    // 2. Fetch profiles count by role if authorized
    let profileCounts = {
      totalEmployees: 0,
      itSupportCount: 0,
      l1SupportCount: 0,
      l2SupportCount: 0,
      adminCount: 0,
    };

    if (role === 'super_admin' || role === 'admin') {
      const { data: profiles } = await activeClient
        .from('profiles')
        .select('id, role_id, support_level, is_active, company_id, roles(slug)');

      if (profiles && profiles.length > 0) {
        let scopedProfiles = profiles;
        if (role === 'admin' && companyId) {
          const targetCompId = Number(companyId);
          scopedProfiles = scopedProfiles.filter((p) => p.company_id === targetCompId);
        }

        profileCounts.totalEmployees = scopedProfiles.filter((p) => p.is_active).length;
        const activeSupport = scopedProfiles.filter(
          (p) => p.roles?.slug === 'it_support' && p.is_active
        );
        profileCounts.itSupportCount = activeSupport.length;
        profileCounts.l1SupportCount = activeSupport.filter((p) => (p.support_level || 'L1') === 'L1').length;
        profileCounts.l2SupportCount = activeSupport.filter((p) => p.support_level === 'L2').length;
        profileCounts.adminCount = scopedProfiles.filter(
          (p) => (p.roles?.slug === 'admin' || p.roles?.slug === 'super_admin') && p.is_active
        ).length;
      }
    }

    if (!ticketError && tickets) {
      let scopedTickets = tickets;
      if (role === 'admin' && companyId) {
        const targetCompId = Number(companyId);
        scopedTickets = scopedTickets.filter(
          (t) => t.departments?.company_id === targetCompId || t.requester?.company_id === targetCompId
        );
      }

      const total = scopedTickets.length;
      const newCount = scopedTickets.filter((t) => t.status === 'New').length;
      const inProgress = scopedTickets.filter((t) => t.status === 'In Progress').length;
      // Pending Resolution: Count tickets awaiting End User confirmation (status 'Pending Resolution')
      const pendingResolution = scopedTickets.filter((t) => t.status === 'Pending Resolution').length;
      const reopened = scopedTickets.filter((t) => t.status === 'Reopened').length;
      // Resolved: Count tickets confirmed by End Users (status 'Resolved' or legacy 'Closed')
      const resolved = scopedTickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;
      const unassigned = scopedTickets.filter((t) => !t.assigned_to && t.status !== 'Resolved' && t.status !== 'Closed').length;
      const assigned = total - unassigned;

      // Priority counts
      const criticalCount = scopedTickets.filter((t) => t.priority === 'Critical').length;
      const highCount = scopedTickets.filter((t) => t.priority === 'High').length;
      const mediumCount = scopedTickets.filter((t) => t.priority === 'Medium').length;
      const lowCount = scopedTickets.filter((t) => t.priority === 'Low').length;

      // Ticket type & support level breakdowns
      const ticketTypeBreakdown = {
        Request: scopedTickets.filter((t) => t.ticket_type === 'Request').length,
        Incident: scopedTickets.filter((t) => t.ticket_type === 'Incident').length,
        Event: scopedTickets.filter((t) => t.ticket_type === 'Event').length,
        Unclassified: scopedTickets.filter((t) => !t.ticket_type).length,
      };
      const supportLevelBreakdown = {
        L1: scopedTickets.filter((t) => (t.support_level || 'L1') === 'L1').length,
        L2: scopedTickets.filter((t) => t.support_level === 'L2').length,
        escalated: scopedTickets.filter((t) => Number(t.escalation_count || 0) > 0).length,
        resolvedByL1: scopedTickets.filter(
          (t) => (t.status === 'Resolved' || t.status === 'Closed') && (t.support_level || 'L1') === 'L1'
        ).length,
        resolvedByL2: scopedTickets.filter(
          (t) => (t.status === 'Resolved' || t.status === 'Closed') && t.support_level === 'L2'
        ).length,
      };

      // Fetch genuine return/reopen workflow events for current calendar year (UTC+8)
      const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
      const currentManilaYear = new Date(Date.now() + MANILA_OFFSET_MS).getUTCFullYear();
      let activityRows = [];
      try {
        const actQuery = activeClient
          .from('ticket_activity')
          .select('id, ticket_id, activity_type, old_value, new_value, description, created_at')
          .in('activity_type', ['ticket_returned', 'ticket_reopened', 'status_change', 'status_changed']);
        const actRes = typeof actQuery?.order === 'function'
          ? await actQuery.order('created_at', { ascending: false })
          : await actQuery;
        if (Array.isArray(actRes?.data)) activityRows = actRes.data;
      } catch {
        // Optional in minimal mock clients
      }

      const reopenStats = computeReopenEventsMetrics(activityRows, scopedTickets, {
        year: currentManilaYear,
        role,
        companyId,
      });

      return {
        total,
        new: newCount,
        inProgress,
        pendingResolution,
        reopened,
        totalReopenEvents: reopenStats.totalReopenEvents,
        reopenedMonthlyTrend: reopenStats.monthlyTrend,
        resolved,
        closed: 0,
        unassigned,
        assigned,
        priorities: {
          critical: criticalCount,
          high: highCount,
          medium: mediumCount,
          low: lowCount,
        },
        ticketTypeBreakdown,
        supportLevelBreakdown,
        ...profileCounts,
        isRealtime: true,
      };
    }
  } catch (err) {
    console.warn('Supabase metrics fetch skipped, using standard initial aggregation:', err);
  }

  // Baseline initial metrics when table is empty or initial connection
  return {
    total: 0,
    new: 0,
    inProgress: 0,
    pendingResolution: 0,
    reopened: 0,
    totalReopenEvents: 0,
    reopenedMonthlyTrend: [],
    resolved: 0,
    closed: 0,
    unassigned: 0,
    assigned: 0,
    totalEmployees: 0,
    itSupportCount: 0,
    l1SupportCount: 0,
    l2SupportCount: 0,
    adminCount: 0,
    priorities: { critical: 0, high: 0, medium: 0, low: 0 },
    ticketTypeBreakdown: { Request: 0, Incident: 0, Event: 0, Unclassified: 0 },
    supportLevelBreakdown: { L1: 0, L2: 0, escalated: 0, resolvedByL1: 0, resolvedByL2: 0 },
    isRealtime: false,
  };
}

/**
 * Pure aggregation function to compute 12-month grouped ticket statistics.
 *
 * @param {Array} tickets - Array of ticket records from Supabase
 * @param {Object} options
 * @param {number} [options.year] - Target calendar year
 * @param {string} [options.role] - User role ('super_admin' or 'admin')
 * @param {number|string|null} [options.companyId] - Admin's authorized company scope
 * @returns {Array} Array of exactly 12 monthly metric objects (Jan through Dec)
 */
export function computeMonthlyTicketMetrics(
  tickets = [],
  { year = new Date().getFullYear(), role = 'super_admin', companyId = null } = {}
) {
  const monthDefs = [
    { month: 'Jan', fullName: 'January' },
    { month: 'Feb', fullName: 'February' },
    { month: 'Mar', fullName: 'March' },
    { month: 'Apr', fullName: 'April' },
    { month: 'May', fullName: 'May' },
    { month: 'Jun', fullName: 'June' },
    { month: 'Jul', fullName: 'July' },
    { month: 'Aug', fullName: 'August' },
    { month: 'Sep', fullName: 'September' },
    { month: 'Oct', fullName: 'October' },
    { month: 'Nov', fullName: 'November' },
    { month: 'Dec', fullName: 'December' },
  ];

  let scopedTickets = Array.isArray(tickets) ? tickets : [];

  // Scoped Admin: filter by company if companyId is provided
  if (role === 'admin' && companyId) {
    const targetCompId = Number(companyId);
    scopedTickets = scopedTickets.filter(
      (t) => t.departments?.company_id === targetCompId || t.requester?.company_id === targetCompId
    );
  }

  const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

  return monthDefs.map((m, index) => {
    const monthTickets = scopedTickets.filter((t) => {
      if (!t || !t.created_at) return false;
      const d = new Date(t.created_at);
      if (isNaN(d.getTime())) return false;
      const manila = new Date(d.getTime() + MANILA_OFFSET_MS);
      return manila.getUTCFullYear() === year && manila.getUTCMonth() === index;
    });

    const total = monthTickets.length;
    const inProgress = monthTickets.filter((t) => t.status === 'In Progress').length;
    const pendingResolution = monthTickets.filter((t) => t.status === 'Pending Resolution').length;
    // Resolved: Count tickets created during that month whose final status is Resolved (or legacy Closed)
    const resolved = monthTickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;

    return {
      monthIndex: index,
      month: m.month,
      fullName: m.fullName,
      year,
      inProgress,
      total,
      pendingResolution,
      resolved,
      closed: 0,
    };
  });
}

/**
 * Calculates dynamic Y-axis scaling and evenly spaced ticks for the Monthly Ticket Overview chart.
 * Uses approximately 150% of the highest bar, then rounds UP to a clean, readable tick interval.
 *
 * @param {number} maxVal - Highest bar series value across all 12 months (inProgress, total, resolved)
 * @returns {{ yMax: number, yTicks: number[], tickInterval: number }}
 */
export function calculateYAxisScale(maxVal = 0) {
  const safeMax = typeof maxVal === 'number' && !isNaN(maxVal) ? Math.max(0, maxVal) : 0;

  // Sensible default for empty or zero datasets
  if (safeMax === 0) {
    return {
      yMax: 10,
      yTicks: [0, 5, 10],
      tickInterval: 5,
    };
  }

  const target = safeMax * 1.5;

  // Determine clean, readable tick interval
  // Prefer intervals of 5 for smaller ticket counts (target <= 45, i.e., safeMax <= 30)
  let interval;
  if (target <= 45) {
    interval = 5;
  } else if (target <= 100) {
    interval = 10;
  } else if (target <= 250) {
    interval = 25;
  } else if (target <= 500) {
    interval = 50;
  } else if (target <= 1000) {
    interval = 100;
  } else {
    const power = Math.pow(10, Math.floor(Math.log10(target / 5)));
    const fraction = target / (power * 5);
    if (fraction <= 1) interval = power;
    else if (fraction <= 2) interval = power * 2;
    else if (fraction <= 5) interval = power * 5;
    else interval = power * 10;
  }

  // Round target UP to a clean, readable tick interval, with minimum 10
  let yMax = Math.max(10, Math.ceil(target / interval) * interval);

  // Guarantee that yMax is strictly greater than safeMax so the highest bar never touches the top boundary
  if (yMax <= safeMax) {
    yMax += interval;
  }

  // Generate clean, evenly spaced integer ticks starting from zero
  const yTicks = [];
  for (let val = 0; val <= yMax; val += interval) {
    yTicks.push(val);
  }

  return { yMax, yTicks, tickInterval: interval };
}

/**
 * Fetch monthly ticket overview statistics dynamically from Supabase.
 * Respects RLS and scopes data to Admin company if applicable.
 * Always returns exactly 12 month entries (Jan - Dec).
 */
export async function fetchMonthlyTicketMetrics({
  role = 'super_admin',
  companyId = null,
  year = new Date().getFullYear(),
  client = supabase,
} = {}) {
  try {
    // Generous 24h timezone buffer around local calendar year boundaries
    const localStart = new Date(year, 0, 1, 0, 0, 0, 0);
    const localEnd = new Date(year, 11, 31, 23, 59, 59, 999);
    const startDate = new Date(localStart.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const endDate = new Date(localEnd.getTime() + 24 * 60 * 60 * 1000).toISOString();

    let query = client
      .from('tickets')
      .select(`
        id,
        status,
        created_at,
        department_id,
        departments (
          id,
          company_id
        )
      `)
      .gte('created_at', startDate)
      .lte('created_at', endDate);

    const { data: tickets, error } = await query;
    if (error) throw error;

    const monthlyData = computeMonthlyTicketMetrics(tickets || [], {
      year,
      role,
      companyId,
    });

    return { data: monthlyData, error: null, year };
  } catch (err) {
    console.warn('Supabase monthly ticket overview fetch skipped, returning zero baseline:', err);
    const zeroData = computeMonthlyTicketMetrics([], { year, role, companyId });
    return { data: zeroData, error: err, year };
  }
}


/**
 * Fetch all tickets with rich requester, technician, and department relations.
 */
export async function fetchAdminTickets({ status, priority, ticketType, supportLevel, categoryId, departmentId, assignedTo, companyId } = {}, client = supabase) {
  const buildQuery = (includeReturnFields) => {
    const selectFields = includeReturnFields
      ? `
        id,
        ticket_number,
        ticket_type,
        subject,
        description,
        status,
        priority,
        ticket_type,
        support_level,
        escalated_from_level,
        escalated_by,
        escalated_at,
        escalation_reason,
        escalation_count,
        returned_to_level_by,
        returned_to_level_at,
        return_to_level_reason,
        category_id,
        subcategory_id,
        department_id,
        requester_id,
        requester_name,
        requester_email,
        assigned_to,
        previous_assigned_to,
        return_reason,
        returned_at,
        return_count,
        created_at,
        updated_at,
        resolved_at,
        closed_at,
        ticket_categories(id, name),
        ticket_subcategories(id, name),
        departments(id, name, company_id),
        requester:profiles!requester_id(id, company_id),
        assignee:profiles!assigned_to(id, first_name, last_name, email, support_level),
        previous_assignee:profiles!previous_assigned_to(id, first_name, last_name, email)
      `
      : `
        id,
        ticket_number,
        subject,
        description,
        status,
        priority,
        category_id,
        subcategory_id,
        department_id,
        requester_id,
        requester_name,
        requester_email,
        assigned_to,
        created_at,
        updated_at,
        resolved_at,
        closed_at,
        ticket_categories(id, name),
        ticket_subcategories(id, name),
        departments(id, name, company_id),
        requester:profiles!requester_id(id, company_id),
        assignee:profiles!assigned_to(id, first_name, last_name, email)
      `;

    let query = client
      .from('tickets')
      .select(selectFields)
      .order('created_at', { ascending: false });

    if (status && status !== 'All') {
      if (status === 'Resolved') {
        query = query.in('status', ['Resolved', 'Closed']);
      } else {
        query = query.eq('status', status);
      }
    }
    if (priority && priority !== 'All') query = query.eq('priority', priority);
    if (includeReturnFields && ticketType && ticketType !== 'All') {
      if (ticketType === 'Unclassified') {
        query = query.is('ticket_type', null);
      } else {
        query = query.eq('ticket_type', ticketType);
      }
    }
    if (includeReturnFields && supportLevel && supportLevel !== 'All') {
      query = query.eq('support_level', supportLevel);
    }
    if (categoryId && categoryId !== 'All') query = query.eq('category_id', categoryId);
    if (departmentId && departmentId !== 'All') query = query.eq('department_id', departmentId);
    if (assignedTo && assignedTo !== 'All') {
      if (assignedTo === 'unassigned') {
        query = query.is('assigned_to', null);
      } else {
        query = query.eq('assigned_to', assignedTo);
      }
    }
    return query;
  };

  try {
    let { data, error } = await buildQuery(true);
    if (
      error &&
      /previous_assigned_to|return_reason|returned_at|return_count|previous_assignee|ticket_type|support_level|escalated_|returned_to_level|return_to_level|42703|PGRST200|PGRST204/i.test(
        String(error.message || error.code || '')
      )
    ) {
      const retry = await buildQuery(false);
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    let rows = (data || []).map((t) => ({
      ...t,
      ticket_type: resolveTicketType(t.ticket_type, t.ticket_number),
    }));
    if (companyId) {
      const targetComp = String(companyId);
      rows = rows.filter(
        (t) =>
          String(t.departments?.company_id ?? '') === targetComp ||
          String(t.requester?.company_id ?? '') === targetComp
      );
    }
    return { data: rows, error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Assign or reassign a ticket to an IT Support technician.
 * - Preserves 'New' status on new assignments until the technician clicks Start Working.
 * - When reassigning a 'Returned for Review' ticket, transitions status -> 'New' so it leaves
 *   the Admin Returned Queue and enters the newly assigned technician's My Assignments.
 * - Enforces business rule: Password Change Requests cannot be assigned to IT Support.
 */
export async function assignTicket(ticketId, technicianId, options = {}, client = supabase) {
  try {
    const { actorId = null, actorName = 'Administrator' } = options || {};
    let ticketRecord = null;

    const fullCols = `
      id,
      ticket_number,
      status,
      assigned_to,
      previous_assigned_to,
      subject,
      description,
      request_source,
      ticket_categories(name),
      ticket_subcategories(name)
    `;
    const baseCols = `
      id,
      ticket_number,
      status,
      assigned_to,
      subject,
      description,
      request_source,
      ticket_categories(name),
      ticket_subcategories(name)
    `;

    let fetchRes = await client.from('tickets').select(fullCols).eq('id', ticketId).maybeSingle();
    if (
      fetchRes.error &&
      /previous_assigned_to|42703|PGRST204/i.test(String(fetchRes.error.message || fetchRes.error.code || ''))
    ) {
      fetchRes = await client.from('tickets').select(baseCols).eq('id', ticketId).maybeSingle();
    }
    if (fetchRes.error) throw fetchRes.error;
    ticketRecord = fetchRes.data;

    if (technicianId && ticketRecord && isPasswordChangeRequest(ticketRecord)) {
      return {
        data: null,
        error: new Error(
          'Forbidden: Password change requests cannot be assigned to IT Support and must be handled exclusively by Super Admin or Admin.'
        ),
      };
    }

    const nowIso = new Date().toISOString();
    const wasReopened = ticketRecord?.status === 'Reopened';
    const prevTechId =
      ticketRecord?.assigned_to || ticketRecord?.previous_assigned_to || null;

    const updates = {
      assigned_to: technicianId || null,
      updated_at: nowIso,
    };

    if (technicianId) {
      try {
        const { data: techProfile } = await client
          .from('profiles')
          .select('support_level')
          .eq('id', technicianId)
          .maybeSingle();
        if (techProfile?.support_level === 'L1' || techProfile?.support_level === 'L2') {
          updates.support_level = techProfile.support_level;
        }
      } catch {
        // Ignore if support_level column is unavailable in minimal mocks
      }
    }

    // Keep Reopened status on reassignment so technician sees 'Reopened' in My Assignments
    // and must explicitly click Start Working before transitioning.
    if (wasReopened && technicianId) {
      updates.previous_assigned_to = prevTechId;
    } else if (ticketRecord?.assigned_to && ticketRecord.assigned_to !== technicianId) {
      updates.previous_assigned_to = ticketRecord.assigned_to;
    }

    let updateRes = await client
      .from('tickets')
      .update(updates)
      .eq('id', ticketId)
      .select();

    if (
      updateRes.error &&
      /previous_assigned_to|support_level|42703|PGRST204/i.test(
        String(updateRes.error.message || updateRes.error.code || '')
      )
    ) {
      const fallbackUpdates = { ...updates };
      delete fallbackUpdates.previous_assigned_to;
      delete fallbackUpdates.support_level;
      updateRes = await client
        .from('tickets')
        .update(fallbackUpdates)
        .eq('id', ticketId)
        .select();
    }

    if (updateRes.error) throw updateRes.error;

    // On isolated test clients, record assignment activity, audit log, and technician notification
    // (On live Supabase, SECURITY DEFINER trigger fn_tickets_after_update() writes them atomically.)
    if (client !== supabase && ticketRecord) {
      const tktNum = ticketRecord.ticket_number || String(ticketId).slice(0, 8);
      try {
        await client.from('ticket_activity').insert({
          ticket_id: ticketId,
          actor_id: actorId,
          actor_name: actorName,
          activity_type: 'assigned',
          old_value: prevTechId,
          new_value: technicianId || null,
          description: wasReopened && technicianId
            ? `Admin reviewed reopened ticket and assigned to technician.`
            : technicianId
              ? 'Ticket assigned to technician.'
              : 'Ticket unassigned.',
          created_at: nowIso,
        });
      } catch {
        // ignore in minimal mocks
      }

      try {
        await client.from('audit_logs').insert({
          actor_id: actorId,
          action: wasReopened && technicianId
            ? 'reopened_ticket_reassigned'
            : technicianId && prevTechId
              ? 'ticket_reassigned'
              : technicianId
                ? 'ticket_assigned'
                : 'ticket_unassigned',
          entity_type: 'ticket',
          entity_id: ticketId,
          details: {
            ticket_number: tktNum,
            previous_status: ticketRecord.status,
            new_status: updates.status || ticketRecord.status,
            previous_technician_id: prevTechId,
            new_technician_id: technicianId || null,
            reviewed_by: actorName,
          },
          created_at: nowIso,
        });
      } catch {
        // ignore in minimal mocks
      }

      if (technicianId && (!actorId || technicianId !== actorId)) {
        try {
          await client.from('notifications').insert({
            user_id: technicianId,
            ticket_id: ticketId,
            title: 'New Ticket Assigned',
            message: `Ticket ${tktNum} has been assigned to you.`,
            type: 'ticket_assigned',
            event_key: `ticket_assigned:${ticketId}:${technicianId}:${Date.now()}`,
            is_read: false,
            created_at: nowIso,
          });
        } catch {
          // ignore in minimal mocks
        }
      }
    }

    return { data: updateRes.data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

/**
 * Change ticket priority (Admin / Super Admin only).
 */
export async function updateTicketPriority(ticketId, newPriority) {
  try {
    const { data, error } = await supabase
      .from('tickets')
      .update({
        priority: newPriority,
        updated_at: new Date().toISOString(),
      })
      .eq('id', ticketId)
      .select();

    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

/**
 * Fetch IT Support staff list for ticket assignment and team management.
 */
export async function fetchITSupportTeam() {
  try {
    let { data, error } = await supabase
      .from('profiles')
      .select(`
        id,
        employee_id,
        first_name,
        last_name,
        email,
        phone_number,
        avatar_url,
        support_level,
        company_id,
        department_id,
        is_active,
        created_at,
        departments(id, name),
        companies(id, name),
        roles!inner(slug)
      `)
      .eq('roles.slug', 'it_support')
      .order('first_name', { ascending: true });

    if (
      error &&
      (error.message?.includes('employee_id') ||
       error.message?.includes('support_level') ||
       error.code === '42703' ||
       error.code === 'PGRST204')
    ) {
      const fallbackRes = await supabase
        .from('profiles')
        .select(`
          id,
          first_name,
          last_name,
          email,
          phone_number,
          is_active,
          created_at,
          departments(id, name),
          companies(id, name),
          roles!inner(slug)
        `)
        .eq('roles.slug', 'it_support')
        .order('first_name', { ascending: true });
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) throw error;
    return { data: data || [], error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Fetch system audit logs (Super Admin and Admin).
 */
export async function fetchAuditLogs({ limit = 50, offset = 0, action = null } = {}) {
  try {
    let query = supabase
      .from('audit_logs')
      .select(`
        id,
        actor_id,
        action,
        entity_type,
        entity_id,
        details,
        created_at,
        profiles:actor_id(first_name, last_name, email)
      `)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (action && action !== 'All') {
      query = query.eq('action', action);
    }

    const { data, error } = await query;
    if (error) throw error;
    let rows = (data || []).map((t) => ({
      ...t,
      ticket_type: resolveTicketType(t.ticket_type, t.ticket_number),
    }));
    if (companyId) {
      const targetComp = String(companyId);
      rows = rows.filter(
        (t) =>
          String(t.departments?.company_id ?? '') === targetComp ||
          String(t.requester?.company_id ?? '') === targetComp
      );
    }
    return { data: rows, error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Fetch companies and departments.
 */
export async function fetchOrganizationData() {
  try {
    const [compRes, deptRes] = await Promise.all([
      supabase.from('companies').select('*').order('name'),
      supabase.from('departments').select('*, companies(name, code)').order('name'),
    ]);

    return {
      companies: compRes.data || [],
      departments: deptRes.data || [],
      error: compRes.error || deptRes.error || null,
    };
  } catch (err) {
    return { companies: [], departments: [], error: err };
  }
}

/**
 * Fetch categories and subcategories.
 * @param {{ activeOnly?: boolean }} [options]
 */
export async function fetchCategoriesWithSubcategories({ activeOnly = false } = {}, client = supabase) {
  try {
    let query = client
      .from('ticket_categories')
      .select(`
        id,
        name,
        description,
        is_active,
        display_order,
        ticket_subcategories(id, category_id, name, description, is_active, display_order)
      `)
      .order('display_order', { ascending: true });

    if (activeOnly) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query;

    if (error) throw error;
    const normalized = (data || []).map((cat) => ({
      ...cat,
      ticket_subcategories: (cat.ticket_subcategories || [])
        .filter((sub) => (activeOnly ? sub.is_active !== false : true))
        .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.id - b.id),
    }));
    return { data: normalized, error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Fetch categories with subcategories derived dynamically from Knowledge Base Article Titles.
 * Category Management category = ticket_categories.
 * Category Management subcategory = knowledge_base_articles.title grouped under that category.
 */
export async function fetchCategoriesWithArticleSubcategories({ activeOnly = false } = {}, client = supabase) {
  try {
    let catQuery = client
      .from('ticket_categories')
      .select('id, name, description, is_active, display_order')
      .order('display_order', { ascending: true });

    if (activeOnly) {
      catQuery = catQuery.eq('is_active', true);
    }

    let kbQuery = client
      .from('knowledge_base_articles')
      .select('id, title, status, category_id, category')
      .order('title', { ascending: true });

    const [catRes, kbResInitial] = await Promise.all([catQuery, kbQuery]);
    if (catRes.error) throw catRes.error;

    let kbArticles = kbResInitial.data;
    let kbErr = kbResInitial.error;

    if (kbErr && String(kbErr.message || '').toLowerCase().includes('category_id')) {
      const legacyKbRes = await client
        .from('knowledge_base_articles')
        .select('id, title, status, category')
        .order('title', { ascending: true });
      kbArticles = legacyKbRes.data;
      kbErr = legacyKbRes.error;
    }

    if (kbErr) throw kbErr;

    const categories = catRes.data || [];
    const articles = Array.isArray(kbArticles) ? kbArticles : [];

    const enriched = categories.map((cat) => {
      const catNameLower = String(cat.name || '').trim().toLowerCase();
      const matchingArticles = articles.filter((art) => {
        if (!art || !String(art.title || '').trim()) return false;
        if (art.category_id != null) {
          return Number(art.category_id) === Number(cat.id);
        }
        return String(art.category || '').trim().toLowerCase() === catNameLower;
      });

      // Deduplicate identical titles within the same category
      const seenTitles = new Map();
      for (const art of matchingArticles) {
        const cleanTitle = String(art.title).trim();
        const key = cleanTitle.toLowerCase();
        if (!seenTitles.has(key)) {
          seenTitles.set(key, {
            id: art.id,
            name: cleanTitle,
            status: art.status || 'published',
            articleCount: 1,
          });
        } else {
          const existing = seenTitles.get(key);
          existing.articleCount += 1;
          if (art.status === 'published') existing.status = 'published';
        }
      }

      return {
        ...cat,
        articleSubcategories: Array.from(seenTitles.values()),
      };
    });

    return { data: enriched, error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

export async function createTicketCategory({ name, description = null, displayOrder = 0 }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Category name is required.');
    const { data, error } = await client
      .from('ticket_categories')
      .insert({
        name: cleanName,
        description: description ? String(description).trim() : null,
        display_order: displayOrder,
        is_active: true,
      })
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function updateTicketCategory(categoryId, { name, description = null }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Category name is required.');
    const { data, error } = await client
      .from('ticket_categories')
      .update({
        name: cleanName,
        description: description ? String(description).trim() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', categoryId)
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function setTicketCategoryActiveStatus(categoryId, isActive, client = supabase) {
  try {
    const { data, error } = await client
      .from('ticket_categories')
      .update({
        is_active: Boolean(isActive),
        updated_at: new Date().toISOString(),
      })
      .eq('id', categoryId)
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function deleteTicketCategory(categoryId, client = supabase) {
  try {
    const { count: ticketCount, error: ticketErr } = await client
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', categoryId);

    if (ticketErr) throw ticketErr;

    if ((ticketCount || 0) > 0) {
      return {
        data: null,
        blockedByDependencies: true,
        ticketCount,
        error: new Error(
          `Cannot delete this category because ${ticketCount} existing ${ticketCount === 1 ? 'ticket references' : 'tickets reference'} it. Archive it instead to hide it from new tickets while preserving historical records.`
        ),
      };
    }

    const { data: subs, error: subErr } = await client
      .from('ticket_subcategories')
      .select('id')
      .eq('category_id', categoryId);

    if (subErr) throw subErr;

    const subIds = (subs || []).map((s) => s.id).filter(Boolean);
    if (subIds.length > 0) {
      const { count: subTicketCount, error: subTicketErr } = await client
        .from('tickets')
        .select('id', { count: 'exact', head: true })
        .in('subcategory_id', subIds);
      if (subTicketErr) throw subTicketErr;
      if ((subTicketCount || 0) > 0) {
        return {
          data: null,
          blockedByDependencies: true,
          ticketCount: subTicketCount,
          error: new Error(
            `Cannot delete this category because ${subTicketCount} existing ${subTicketCount === 1 ? 'ticket references' : 'tickets reference'} its subcategories. Archive it instead.`
          ),
        };
      }
    }

    const { count: kbByIdCount, error: kbByIdErr } = await client
      .from('knowledge_base_articles')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', categoryId);

    if (!kbByIdErr && (kbByIdCount || 0) > 0) {
      return {
        data: null,
        blockedByDependencies: true,
        ticketCount: 0,
        kbCount: kbByIdCount,
        error: new Error(
          `Cannot delete this category because ${kbByIdCount} Knowledge Base ${kbByIdCount === 1 ? 'article references' : 'articles reference'} it. Archive it instead to hide it from new items while preserving existing articles.`
        ),
      };
    }

    if (kbByIdErr) {
      const { data: catRow } = await client
        .from('ticket_categories')
        .select('name')
        .eq('id', categoryId)
        .single();
      if (catRow?.name) {
        const { count: kbByNameCount } = await client
          .from('knowledge_base_articles')
          .select('id', { count: 'exact', head: true })
          .eq('category', catRow.name);
        if ((kbByNameCount || 0) > 0) {
          return {
            data: null,
            blockedByDependencies: true,
            ticketCount: 0,
            kbCount: kbByNameCount,
            error: new Error(
              `Cannot delete this category because ${kbByNameCount} Knowledge Base ${kbByNameCount === 1 ? 'article references' : 'articles reference'} it. Archive it instead.`
            ),
          };
        }
      }
    }

    const { error: delErr } = await client
      .from('ticket_categories')
      .delete()
      .eq('id', categoryId);

    if (delErr) throw delErr;
    return { data: { id: categoryId }, blockedByDependencies: false, ticketCount: 0, error: null };
  } catch (err) {
    return { data: null, blockedByDependencies: false, ticketCount: 0, error: err };
  }
}

export async function createTicketSubcategory({ categoryId, name, description = null, displayOrder = 0 }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Subcategory name is required.');
    const { data, error } = await client
      .from('ticket_subcategories')
      .insert({
        category_id: categoryId,
        name: cleanName,
        description: description ? String(description).trim() : null,
        display_order: displayOrder,
        is_active: true,
      })
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function updateTicketSubcategory(subcategoryId, { name, description = null }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Subcategory name is required.');
    const { data, error } = await client
      .from('ticket_subcategories')
      .update({
        name: cleanName,
        description: description ? String(description).trim() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', subcategoryId)
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function setTicketSubcategoryActiveStatus(subcategoryId, isActive, client = supabase) {
  try {
    const { data, error } = await client
      .from('ticket_subcategories')
      .update({
        is_active: Boolean(isActive),
        updated_at: new Date().toISOString(),
      })
      .eq('id', subcategoryId)
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function deleteTicketSubcategory(subcategoryId, client = supabase) {
  try {
    const { count: ticketCount, error: ticketErr } = await client
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('subcategory_id', subcategoryId);

    if (ticketErr) throw ticketErr;

    if ((ticketCount || 0) > 0) {
      return {
        data: null,
        blockedByDependencies: true,
        ticketCount,
        error: new Error(
          `Cannot delete this subcategory because ${ticketCount} existing ${ticketCount === 1 ? 'ticket references' : 'tickets reference'} it. Archive it instead.`
        ),
      };
    }

    const { count: kbByIdCount, error: kbByIdErr } = await client
      .from('knowledge_base_articles')
      .select('id', { count: 'exact', head: true })
      .eq('subcategory_id', subcategoryId);

    if (!kbByIdErr && (kbByIdCount || 0) > 0) {
      return {
        data: null,
        blockedByDependencies: true,
        ticketCount: 0,
        kbCount: kbByIdCount,
        error: new Error(
          `Cannot delete this subcategory because ${kbByIdCount} Knowledge Base ${kbByIdCount === 1 ? 'article references' : 'articles reference'} it. Archive it instead.`
        ),
      };
    }

    if (kbByIdErr) {
      const { data: subRow } = await client
        .from('ticket_subcategories')
        .select('name')
        .eq('id', subcategoryId)
        .single();
      if (subRow?.name) {
        const { count: kbByNameCount } = await client
          .from('knowledge_base_articles')
          .select('id', { count: 'exact', head: true })
          .eq('subcategory', subRow.name);
        if ((kbByNameCount || 0) > 0) {
          return {
            data: null,
            blockedByDependencies: true,
            ticketCount: 0,
            kbCount: kbByNameCount,
            error: new Error(
              `Cannot delete this subcategory because ${kbByNameCount} Knowledge Base ${kbByNameCount === 1 ? 'article references' : 'articles reference'} it. Archive it instead.`
            ),
          };
        }
      }
    }

    const { error: delErr } = await client
      .from('ticket_subcategories')
      .delete()
      .eq('id', subcategoryId);

    if (delErr) throw delErr;
    return { data: { id: subcategoryId }, blockedByDependencies: false, ticketCount: 0, error: null };
  } catch (err) {
    return { data: null, blockedByDependencies: false, ticketCount: 0, error: err };
  }
}

export async function ensureTicketSubcategory({ categoryId, name, description = null }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!categoryId) throw new Error('Parent category is required.');
    if (!cleanName) throw new Error('Subcategory name is required.');

    const { data: existingList, error: fetchErr } = await client
      .from('ticket_subcategories')
      .select('id, category_id, name, description, is_active, display_order')
      .eq('category_id', Number(categoryId));

    if (fetchErr) throw fetchErr;

    const matched = (existingList || []).find(
      (s) => String(s.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    );

    if (matched) {
      return { data: matched, created: false, error: null };
    }

    const nextOrder = (existingList || []).length + 1;
    const { data, error } = await client
      .from('ticket_subcategories')
      .insert({
        category_id: Number(categoryId),
        name: cleanName,
        description: description ? String(description).trim() : null,
        display_order: nextOrder,
        is_active: true,
      })
      .select()
      .single();

    if (error) throw error;
    return { data, created: true, error: null };
  } catch (err) {
    return { data: null, created: false, error: err };
  }
}

export async function updateCompanyEntity(companyId, { name, code = null }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Company name is required.');
    const { data, error } = await client
      .from('companies')
      .update({
        name: cleanName,
        code: code ? String(code).trim().toUpperCase() : null,
      })
      .eq('id', companyId)
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function deleteCompanyEntity(companyId, client = supabase) {
  try {
    const [{ count: deptCount, error: deptErr }, { count: userCount, error: userErr }] = await Promise.all([
      client.from('departments').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
      client.from('profiles').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    ]);
    if (deptErr) throw deptErr;
    if (userErr) throw userErr;

    if ((deptCount || 0) > 0 || (userCount || 0) > 0) {
      return {
        data: null,
        blockedByDependencies: true,
        error: new Error(
          `Cannot delete this company because it still has ${deptCount || 0} department(s) and ${userCount || 0} user profile(s) linked to it.`
        ),
      };
    }

    const { error: delErr } = await client.from('companies').delete().eq('id', companyId);
    if (delErr) throw delErr;
    return { data: { id: companyId }, blockedByDependencies: false, error: null };
  } catch (err) {
    return { data: null, blockedByDependencies: false, error: err };
  }
}

export async function updateDepartmentEntity(departmentId, { name, companyId }, client = supabase) {
  try {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Department name is required.');
    const { data, error } = await client
      .from('departments')
      .update({
        name: cleanName,
        company_id: companyId || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', departmentId)
      .select()
      .single();
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

export async function deleteDepartmentEntity(departmentId, client = supabase) {
  try {
    const [{ count: ticketCount, error: ticketErr }, { count: userCount, error: userErr }] = await Promise.all([
      client.from('tickets').select('id', { count: 'exact', head: true }).eq('department_id', departmentId),
      client.from('profiles').select('id', { count: 'exact', head: true }).eq('department_id', departmentId),
    ]);
    if (ticketErr) throw ticketErr;
    if (userErr) throw userErr;

    if ((ticketCount || 0) > 0 || (userCount || 0) > 0) {
      return {
        data: null,
        blockedByDependencies: true,
        error: new Error(
          `Cannot delete this department because it is referenced by ${ticketCount || 0} ticket(s) and ${userCount || 0} user profile(s). Deactivate it instead.`
        ),
      };
    }

    const { error: delErr } = await client.from('departments').delete().eq('id', departmentId);
    if (delErr) throw delErr;
    return { data: { id: departmentId }, blockedByDependencies: false, error: null };
  } catch (err) {
    return { data: null, blockedByDependencies: false, error: err };
  }
}

/**
 * Fetch global system settings.
 */
export async function fetchSystemSettings() {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('*')
      .order('setting_group', { ascending: true });

    if (error) throw error;
    return { data: data || [], error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Update system setting value.
 */
export async function updateSystemSetting(settingKey, settingValue) {
  try {
    const { data, error } = await supabase
      .from('system_settings')
      .update({
        setting_value: String(settingValue),
        updated_at: new Date().toISOString(),
      })
      .eq('setting_key', settingKey)
      .select();

    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: err };
  }
}

/**
 * Predefined static ticket categories in fixed order (1 to 8).
 * Used for consistent, static dashboard category analytics.
 */
export const FIXED_TICKET_CATEGORIES = [
  { id: 1, name: 'Hardware', color: '#ED1C24' }, // Linaheim Brand Red
  { id: 2, name: 'Software', color: '#2563EB' }, // Blue
  { id: 3, name: 'Network/Internet', color: '#F59E0B' }, // Amber
  { id: 4, name: 'Email/Outlook', color: '#10B981' }, // Emerald Green
  { id: 5, name: 'Account/Access', color: '#8B5CF6' }, // Purple
  { id: 6, name: 'Printer', color: '#06B6D4' }, // Cyan
  { id: 7, name: 'System/Application', color: '#EC4899' }, // Pink
  { id: 8, name: 'Other', color: '#64748B' }, // Slate Gray
];

/**
 * Palette for category distribution charts.
 * Features Linaheim red as first accent, followed by distinguishable, accessible colors.
 */
export const CATEGORY_CHART_COLORS = FIXED_TICKET_CATEGORIES.map((c) => c.color);

export const UNCATEGORISED_COLOR = '#64748B'; // Slate Gray for Uncategorised / Other

/**
 * Normalizes and maps any ticket record to one of the 8 fixed categories.
 *
 * @param {Object} ticket
 * @returns {string} One of the 8 fixed category names
 */
export function matchFixedCategory(ticket = {}) {
  const catId = Number(ticket.category_id || ticket.ticket_categories?.id);
  const rawName = String(
    ticket.ticket_categories?.name || ticket.category_name || ''
  ).trim().toLowerCase();

  // Match by category_id directly if 1 to 8
  if (catId === 1) return 'Hardware';
  if (catId === 2) return 'Software';
  if (catId === 3) return 'Network/Internet';
  if (catId === 4) return 'Email/Outlook';
  if (catId === 5) return 'Account/Access';
  if (catId === 6) return 'Printer';
  if (catId === 7) return 'System/Application';
  if (catId === 8) return 'Other';

  // Match by normalized category name
  if (rawName === 'hardware') return 'Hardware';
  if (rawName === 'software') return 'Software';
  if (rawName.includes('network') || rawName.includes('internet')) return 'Network/Internet';
  if (rawName.includes('email') || rawName.includes('outlook')) return 'Email/Outlook';
  if (rawName.includes('account') || rawName.includes('access')) return 'Account/Access';
  if (rawName.includes('printer')) return 'Printer';
  if (rawName.includes('system') || rawName.includes('application')) return 'System/Application';
  return 'Other';
}

/**
 * Calculates start and end timestamps for a week in Asia/Manila (UTC+8) timezone.
 * Week begins on Monday 00:00:00 and ends on Sunday 23:59:59.999.
 *
 * @param {Object} [options]
 * @param {'this_week'|'last_week'|'select_week'} [options.filterType='this_week']
 * @param {string|Date|null} [options.selectedDate=null] - Date within target week (YYYY-MM-DD or Date)
 * @param {number} [options.offsetWeeks=0] - Additional week offset (positive or negative)
 * @returns {Object} Object containing startDate (ISO), endDate (ISO), startLocal, endLocal, formattedRange
 */
export function getWeekDateRange({
  filterType = 'this_week',
  selectedDate = null,
  offsetWeeks = 0,
} = {}) {
  const now = new Date();
  let baseDate;
  if (selectedDate) {
    if (typeof selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      const [y, m, d] = selectedDate.split('-').map(Number);
      baseDate = new Date(Date.UTC(y, m - 1, d, 4, 0, 0)); // Midday Manila
    } else {
      baseDate = new Date(selectedDate);
    }
  } else {
    baseDate = now;
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  });

  const parts = formatter.formatToParts(baseDate);
  const partMap = {};
  parts.forEach((p) => {
    partMap[p.type] = p.value;
  });

  const mYear = parseInt(partMap.year, 10);
  const mMonth = parseInt(partMap.month, 10) - 1;
  const mDay = parseInt(partMap.day, 10);
  const weekdayStr = partMap.weekday;

  const weekdayMap = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  const currentDayOfWeek = weekdayMap[weekdayStr] || 1;

  let weekShift = offsetWeeks;
  if (filterType === 'last_week') {
    weekShift -= 1;
  }

  const daysToMonday = currentDayOfWeek - 1 - weekShift * 7;

  // Manila 00:00:00 on Monday in UTC (subtract 8 hours)
  const targetMondayUTC = Date.UTC(mYear, mMonth, mDay - daysToMonday, 0, 0, 0, 0) - 8 * 3600000;
  const targetSundayUTC = targetMondayUTC + 7 * 24 * 3600000 - 1;

  const startDateISO = new Date(targetMondayUTC).toISOString();
  const endDateISO = new Date(targetSundayUTC).toISOString();

  // Local Manila dates for display
  const monDate = new Date(targetMondayUTC + 8 * 3600000);
  const sunDate = new Date(targetSundayUTC + 8 * 3600000);

  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const formattedRange = `${monthNames[monDate.getUTCMonth()]} ${monDate.getUTCDate()}, ${monDate.getUTCFullYear()} – ${monthNames[sunDate.getUTCMonth()]} ${sunDate.getUTCDate()}, ${sunDate.getUTCFullYear()}`;

  const pad = (n) => String(n).padStart(2, '0');
  const startLocal = `${monDate.getUTCFullYear()}-${pad(monDate.getUTCMonth() + 1)}-${pad(monDate.getUTCDate())}`;
  const endLocal = `${sunDate.getUTCFullYear()}-${pad(sunDate.getUTCMonth() + 1)}-${pad(sunDate.getUTCDate())}`;

  return {
    filterType,
    startDate: startDateISO,
    endDate: endDateISO,
    startLocal,
    endLocal,
    formattedRange,
    monDate,
    sunDate,
    weekShift,
  };
}

/**
 * Pure aggregation function to compute ticket category distribution.
 *
 * @param {Array} tickets - Array of ticket records
 * @param {Object} [options]
 * @param {string} [options.role='super_admin']
 * @param {number|string|null} [options.companyId=null]
 * @returns {{ categories: Array, totalTickets: number }}
 */
export function computeCategoryDistribution(
  tickets = [],
  { role = 'super_admin', companyId = null } = {}
) {
  let scopedTickets = Array.isArray(tickets) ? tickets : [];

  // Scoped Admin: filter by company if companyId is provided
  if (role === 'admin' && companyId) {
    const targetCompId = Number(companyId);
    scopedTickets = scopedTickets.filter(
      (t) => t.departments?.company_id === targetCompId || t.requester?.company_id === targetCompId
    );
  }

  // Pre-seed ticket counts for each of the 8 fixed helpdesk categories
  const counts = {
    'Hardware': 0,
    'Software': 0,
    'Network/Internet': 0,
    'Email/Outlook': 0,
    'Account/Access': 0,
    'Printer': 0,
    'System/Application': 0,
    'Other': 0,
  };

  scopedTickets.forEach((t) => {
    const catName = matchFixedCategory(t);
    counts[catName] = (counts[catName] || 0) + 1;
  });

  const totalTickets = scopedTickets.length;

  // Always return all 8 fixed categories in predefined order (1 to 8)
  const categories = FIXED_TICKET_CATEGORIES.map((catDef) => {
    const count = counts[catDef.name] || 0;
    const percentage = totalTickets > 0 ? Number(((count / totalTickets) * 100).toFixed(1)) : 0;

    return {
      id: catDef.id,
      name: catDef.name,
      count,
      percentage,
      color: catDef.color,
    };
  });

  return {
    categories,
    totalTickets,
  };
}

/**
 * Fetch tickets within date range and compute category distribution.
 *
 * @param {Object} params
 * @param {string} [params.role='super_admin']
 * @param {number|string|null} [params.companyId=null]
 * @param {string} params.startDate - ISO start string
 * @param {string} params.endDate - ISO end string
 * @param {Object} [params.client=supabase]
 * @returns {Promise<{ data: Object, error: any }>}
 */
export async function fetchCategoryDistribution({
  role = 'super_admin',
  companyId = null,
  startDate,
  endDate,
  client = supabase,
} = {}) {
  try {
    let query = client
      .from('tickets')
      .select(
        `
        id,
        status,
        created_at,
        category_id,
        department_id,
        ticket_categories(id, name),
        departments(id, company_id),
        requester:profiles!requester_id(id, company_id)
      `
      )
      .order('created_at', { ascending: false });

    if (startDate) {
      query = query.gte('created_at', startDate);
    }
    if (endDate) {
      query = query.lte('created_at', endDate);
    }

    const { data: tickets, error } = await query;

    if (error) throw error;

    const distribution = computeCategoryDistribution(tickets || [], { role, companyId });
    return { data: distribution, error: null };
  } catch (err) {
    console.error('Failed to fetch category distribution:', err);
    return {
      data: { categories: [], totalTickets: 0 },
      error: err,
    };
  }
}



/**
 * ============================================================================
 * REPORTS & ANALYTICS AGGREGATION ENGINE (UTC+8 Asia/Manila)
 * ============================================================================
 */

export const ANALYTICS_STATUS_CONFIG = [
  { key: 'New', label: 'New', color: '#2563EB' },
  { key: 'In Progress', label: 'In Progress', color: '#D97706' },
  { key: 'Pending Resolution', label: 'Pending Resolution', color: '#7C3AED' },
  { key: 'Reopened', label: 'Reopened', color: '#E11D48' },
  { key: 'Resolved', label: 'Resolved', color: '#16A34A' },
];

export const ANALYTICS_PRIORITY_CONFIG = [
  { key: 'High / Critical', label: 'High / Critical', color: '#ED1C24' },
  { key: 'Medium', label: 'Medium', color: '#0284C7' },
  { key: 'Low', label: 'Low', color: '#64748B' },
];

function formatManilaYmd(utcMs) {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function manilaBoundsToUtcIso(startYmd, endYmd) {
  return {
    startUtcIso: new Date(`${startYmd}T00:00:00.000+08:00`).toISOString(),
    endUtcIso: new Date(`${endYmd}T23:59:59.999+08:00`).toISOString(),
    startDateStr: startYmd,
    endDateStr: endYmd,
  };
}

/**
 * Computes consistent UTC+8 (Asia/Manila) date boundaries for Reports & Analytics.
 * Supports: 'this_week', 'last_week', 'this_month', 'last_month', 'this_year', 'custom'.
 */
export function getAnalyticsDateRange({
  preset = 'this_month',
  customStart = null,
  customEnd = null,
  now = new Date(),
} = {}) {
  if (preset === 'this_week' || preset === 'last_week') {
    const wk = getWeekDateRange({ filterType: preset, selectedDate: now });
    return {
      ...wk,
      preset,
      startUtcIso: wk.startDate,
      endUtcIso: wk.endDate,
      startDateStr: wk.startLocal,
      endDateStr: wk.endLocal,
      label: wk.formattedRange,
    };
  }

  const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
  const manilaNowMs = now.getTime() + MANILA_OFFSET_MS;
  const manilaNow = new Date(manilaNowMs);
  const year = manilaNow.getUTCFullYear();
  const month = manilaNow.getUTCMonth();

  if (preset === 'this_month') {
    const startMs = Date.UTC(year, month, 1);
    const endMs = Date.UTC(year, month + 1, 0);
    const startYmd = formatManilaYmd(startMs);
    const endYmd = formatManilaYmd(endMs);
    const bounds = manilaBoundsToUtcIso(startYmd, endYmd);
    const label = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(startMs));
    return { ...bounds, label, preset };
  }

  if (preset === 'last_month') {
    const startMs = Date.UTC(year, month - 1, 1);
    const endMs = Date.UTC(year, month, 0);
    const startYmd = formatManilaYmd(startMs);
    const endYmd = formatManilaYmd(endMs);
    const bounds = manilaBoundsToUtcIso(startYmd, endYmd);
    const label = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(startMs));
    return { ...bounds, label, preset };
  }

  if (preset === 'this_year') {
    const startYmd = `${year}-01-01`;
    const endYmd = `${year}-12-31`;
    const bounds = manilaBoundsToUtcIso(startYmd, endYmd);
    return { ...bounds, label: `Year ${year}`, preset };
  }

  if (preset === 'custom' && customStart && customEnd) {
    const cleanStart = String(customStart).slice(0, 10);
    const cleanEnd = String(customEnd).slice(0, 10);
    const [orderedStart, orderedEnd] =
      cleanStart <= cleanEnd ? [cleanStart, cleanEnd] : [cleanEnd, cleanStart];
    const bounds = manilaBoundsToUtcIso(orderedStart, orderedEnd);
    return { ...bounds, label: `${orderedStart} to ${orderedEnd}`, preset: 'custom' };
  }

  // Fallback to this_month
  const startMs = Date.UTC(year, month, 1);
  const endMs = Date.UTC(year, month + 1, 0);
  const bounds = manilaBoundsToUtcIso(formatManilaYmd(startMs), formatManilaYmd(endMs));
  return { ...bounds, label: 'Current Month', preset: 'this_month' };
}

/**
 * Filters ticket records by role company scope (Admin) and optional UTC+8 date bounds.
 */
export function filterTicketsByScopeAndDate(
  tickets = [],
  { role = 'super_admin', companyId = null, startUtcIso = null, endUtcIso = null } = {}
) {
  const list = Array.isArray(tickets) ? tickets : [];
  const startMs = startUtcIso ? new Date(startUtcIso).getTime() : null;
  const endMs = endUtcIso ? new Date(endUtcIso).getTime() : null;

  return list.filter((t) => {
    if (!t) return false;
    if (role === 'admin' && companyId) {
      const targetCompId = Number(companyId);
      const deptComp = t.departments?.company_id != null ? Number(t.departments.company_id) : null;
      const reqComp = t.requester?.company_id != null ? Number(t.requester.company_id) : null;
      if (deptComp !== targetCompId && reqComp !== targetCompId) {
        return false;
      }
    }

    if (startMs !== null || endMs !== null) {
      if (!t.created_at) return false;
      const createdMs = new Date(t.created_at).getTime();
      if (Number.isNaN(createdMs)) return false;
      if (startMs !== null && createdMs < startMs) return false;
      if (endMs !== null && createdMs > endMs) return false;
    }

    return true;
  });
}

/**
 * Computes genuine Returned / Reopened event counts and monthly trends from append-only
 * ticket_activity records. A ticket returned multiple times contributes multiple events,
 * while simultaneous duplicate log rows within 5s for the same ticket are deduplicated.
 */
export function computeReopenEventsMetrics(
  activities = [],
  tickets = [],
  {
    startUtcIso = null,
    endUtcIso = null,
    startDateStr = null,
    endDateStr = null,
    year = null,
    role = 'super_admin',
    companyId = null,
  } = {}
) {
  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

  const ticketList = Array.isArray(tickets) ? tickets : [];
  const scopedTicketIds = new Set();
  for (const t of ticketList) {
    if (!t?.id) continue;
    if (role === 'admin' && companyId) {
      const targetCompId = Number(companyId);
      const deptComp = t.departments?.company_id != null ? Number(t.departments.company_id) : null;
      const reqComp = t.requester?.company_id != null ? Number(t.requester.company_id) : null;
      if (deptComp !== targetCompId && reqComp !== targetCompId) continue;
    }
    scopedTicketIds.add(String(t.id));
  }

  const startMs = startUtcIso ? new Date(startUtcIso).getTime() : null;
  const endMs = endUtcIso ? new Date(endUtcIso).getTime() : null;

  // Filter & deduplicate genuine return/reopen activity events
  const rawEvents = (Array.isArray(activities) ? activities : []).filter((act) => {
    if (!act || !act.created_at) return false;
    if (ticketList.length > 0 && act.ticket_id && !scopedTicketIds.has(String(act.ticket_id))) {
      return false;
    }
    const type = String(act.activity_type || '').toLowerCase().trim();
    const newVal = String(act.new_value || '').trim();
    const desc = String(act.description || '').trim();

    const isGenuineReturnOrReopen =
      type === 'ticket_reopened' ||
      type === 'ticket_returned' ||
      ((type === 'status_change' || type === 'status_changed') &&
        (newVal === 'Reopened' ||
          newVal === 'Returned for Review' ||
          /^End User rejected resolution/i.test(desc)));

    if (!isGenuineReturnOrReopen) return false;

    const ts = new Date(act.created_at).getTime();
    if (Number.isNaN(ts)) return false;
    if (startMs !== null && !Number.isNaN(startMs) && ts < startMs) return false;
    if (endMs !== null && !Number.isNaN(endMs) && ts > endMs) return false;
    if (year !== null && startMs === null && endMs === null) {
      const manilaYear = new Date(ts + MANILA_OFFSET_MS).getUTCFullYear();
      if (manilaYear !== Number(year)) return false;
    }
    return true;
  });

  // Sort chronologically and deduplicate identical/simultaneous trigger+client writes within 5s
  const sorted = [...rawEvents].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  const seenIds = new Set();
  const lastByTicket = new Map();
  const dedupedEvents = [];

  for (const ev of sorted) {
    if (ev.id != null) {
      const idKey = String(ev.id);
      if (seenIds.has(idKey)) continue;
      seenIds.add(idKey);
    }
    const tId = String(ev.ticket_id || '');
    const ts = new Date(ev.created_at).getTime();
    const prevTs = lastByTicket.get(tId);
    if (tId && prevTs !== undefined && Math.abs(ts - prevTs) < 5000) {
      continue;
    }
    if (tId) lastByTicket.set(tId, ts);
    dedupedEvents.push(ev);
  }

  // Build monthly buckets matching either [startDateStr..endDateStr] or 12 months of `year`
  const parseYm = (ymd) => {
    if (!ymd || typeof ymd !== 'string') return null;
    const m = ymd.match(/^(\d{4})-(\d{2})/);
    if (!m) return null;
    return { year: Number(m[1]), monthIndex: Number(m[2]) - 1 };
  };

  let startYm = parseYm(startDateStr);
  let endYm = parseYm(endDateStr);
  if (!startYm || !endYm) {
    const targetYear =
      year != null
        ? Number(year)
        : new Date(Date.now() + MANILA_OFFSET_MS).getUTCFullYear();
    startYm = { year: targetYear, monthIndex: 0 };
    endYm = { year: targetYear, monthIndex: 11 };
  }

  const fromIdx = Math.min(startYm.year * 12 + startYm.monthIndex, endYm.year * 12 + endYm.monthIndex);
  const toIdx = Math.max(startYm.year * 12 + startYm.monthIndex, endYm.year * 12 + endYm.monthIndex);
  const multiYear = Math.floor(fromIdx / 12) !== Math.floor(toIdx / 12);

  const monthlyTrend = [];
  const bucketMap = new Map();
  for (let m = fromIdx; m <= toIdx; m++) {
    const y = Math.floor(m / 12);
    const mIdx = m % 12;
    const key = `${y}-${String(mIdx + 1).padStart(2, '0')}`;
    const bucket = {
      monthKey: key,
      monthIndex: mIdx,
      month: multiYear ? `${MONTH_SHORT[mIdx]} '${String(y).slice(-2)}` : MONTH_SHORT[mIdx],
      fullName: MONTH_FULL[mIdx],
      year: y,
      reopenEvents: 0,
    };
    monthlyTrend.push(bucket);
    bucketMap.set(key, bucket);
  }

  for (const ev of dedupedEvents) {
    const manila = new Date(new Date(ev.created_at).getTime() + MANILA_OFFSET_MS);
    const key = `${manila.getUTCFullYear()}-${String(manila.getUTCMonth() + 1).padStart(2, '0')}`;
    const bucket = bucketMap.get(key);
    if (bucket) bucket.reopenEvents += 1;
  }

  return {
    totalReopenEvents: dedupedEvents.length,
    events: dedupedEvents,
    monthlyTrend,
  };
}

/**
 * Computes comprehensive analytics datasets from genuine Supabase ticket, department,
 * and IT Support profile records. Never fabricates metrics or counts Pending Resolution as Resolved.
 */
export function computeReportsAnalytics(
  tickets = [],
  {
    departments = [],
    technicians = [],
    activities = [],
    range = null,
    role = 'super_admin',
    companyId = null,
  } = {}
) {
  const scopedTickets = filterTicketsByScopeAndDate(tickets, { role, companyId });
  const totalVolume = scopedTickets.length;

  // 1. KPIs (Strict business rule: only status === 'Resolved' counts as Resolved)
  const resolvedCount = scopedTickets.filter((t) => t.status === 'Resolved').length;
  const reopenedCount = scopedTickets.filter((t) => t.status === 'Reopened').length;
  const pendingBacklog = scopedTickets.filter((t) => t.status !== 'Resolved').length;
  const resolutionRate = totalVolume > 0 ? Math.round((resolvedCount / totalVolume) * 100) : 0;
  const hardwarePrinterCount = scopedTickets.filter((t) => {
    const catName = (t.ticket_categories?.name || '').toLowerCase();
    return catName.includes('printer') || catName.includes('hardware');
  }).length;

  const reopenMetrics = computeReopenEventsMetrics(activities, tickets, {
    startUtcIso: range?.startUtcIso || null,
    endUtcIso: range?.endUtcIso || null,
    startDateStr: range?.startDateStr || null,
    endDateStr: range?.endDateStr || null,
    role,
    companyId,
  });

  // 2. Status Distribution (New, In Progress, Pending Resolution, Reopened, Resolved — zero Closed)
  const statusCounts = {
    New: 0,
    'In Progress': 0,
    'Pending Resolution': 0,
    Reopened: 0,
    Resolved: 0,
  };
  scopedTickets.forEach((t) => {
    if (t.status === 'New') statusCounts.New += 1;
    else if (t.status === 'In Progress') statusCounts['In Progress'] += 1;
    else if (t.status === 'Pending Resolution') statusCounts['Pending Resolution'] += 1;
    else if (t.status === 'Reopened') statusCounts.Reopened += 1;
    else if (t.status === 'Resolved') statusCounts.Resolved += 1;
  });

  const statusItems = ANALYTICS_STATUS_CONFIG.map((cfg) => {
    const count = statusCounts[cfg.key] || 0;
    const percentage = totalVolume > 0 ? Math.round((count / totalVolume) * 1000) / 10 : 0;
    return {
      ...cfg,
      count,
      percentage,
    };
  });

  // 3. Priority Distribution (High / Critical, Medium, Low)
  let criticalCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;

  scopedTickets.forEach((t) => {
    const p = (t.priority || 'Medium').toLowerCase().trim();
    if (p === 'critical') criticalCount += 1;
    else if (p === 'high') highCount += 1;
    else if (p === 'low') lowCount += 1;
    else mediumCount += 1;
  });

  const priorityCounts = {
    'High / Critical': highCount + criticalCount,
    Medium: mediumCount,
    Low: lowCount,
  };

  const priorityItems = ANALYTICS_PRIORITY_CONFIG.map((cfg) => {
    const count = priorityCounts[cfg.key] || 0;
    const percentage = totalVolume > 0 ? Math.round((count / totalVolume) * 1000) / 10 : 0;
    return {
      ...cfg,
      count,
      percentage,
      ...(cfg.key === 'High / Critical' ? { highCount, criticalCount } : {}),
    };
  });

  // 4. Departmental Ticket Comparison (include all scoped departments, even with 0 tickets)
  let scopedDepartments = Array.isArray(departments) ? departments : [];
  if (role === 'admin' && companyId) {
    const targetCompId = Number(companyId);
    scopedDepartments = scopedDepartments.filter(
      (d) => d && (d.company_id == null || Number(d.company_id) === targetCompId)
    );
  }

  const deptTotals = new Map();
  scopedDepartments.forEach((d) => {
    if (d?.name) {
      deptTotals.set(d.name, { departmentId: d.id ?? null, name: d.name, count: 0 });
    }
  });

  scopedTickets.forEach((t) => {
    const dName = t.departments?.name || 'General Operations';
    if (!deptTotals.has(dName)) {
      deptTotals.set(dName, { departmentId: t.department_id ?? null, name: dName, count: 0 });
    }
    deptTotals.get(dName).count += 1;
  });

  const departmentComparison = Array.from(deptTotals.values())
    .map((item) => ({
      ...item,
      percentage: totalVolume > 0 ? Math.round((item.count / totalVolume) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // 5. IT Support Workload (actual IT Support accounts only, scoped by company for Admin)
  let scopedTechs = Array.isArray(technicians) ? technicians : [];
  if (role === 'admin' && companyId) {
    const targetCompId = Number(companyId);
    scopedTechs = scopedTechs.filter(
      (tech) =>
        tech &&
        (tech.company_id == null ||
          Number(tech.company_id) === targetCompId ||
          Number(tech.companies?.id) === targetCompId)
    );
  }

  const techMap = new Map();
  scopedTechs.forEach((tech) => {
    if (!tech?.id) return;
    const fullName =
      `${tech.first_name || ''} ${tech.last_name || ''}`.trim() || tech.email || 'IT Support';
    techMap.set(tech.id, {
      id: tech.id,
      name: fullName,
      email: tech.email || '',
      supportLevel: tech.support_level || 'L1',
      assigned: 0,
      inProgress: 0,
      pendingResolution: 0,
      resolved: 0,
    });
  });

  scopedTickets.forEach((t) => {
    if (!t.assigned_to || !techMap.has(t.assigned_to)) return;
    const entry = techMap.get(t.assigned_to);
    entry.assigned += 1;
    if (t.status === 'In Progress') entry.inProgress += 1;
    else if (t.status === 'Pending Resolution') entry.pendingResolution += 1;
    else if (t.status === 'Resolved') entry.resolved += 1;
  });

  const technicianWorkload = Array.from(techMap.values()).sort(
    (a, b) => b.assigned - a.assigned || a.name.localeCompare(b.name)
  );

  const categoryDistribution = computeCategoryDistribution(scopedTickets, { role, companyId });

  // 6. Ticket Type Distribution (Request, Incident, Event, Unclassified)
  const typeCounts = { Request: 0, Incident: 0, Event: 0, Unclassified: 0 };
  scopedTickets.forEach((t) => {
    if (t.ticket_type === 'Request') typeCounts.Request += 1;
    else if (t.ticket_type === 'Incident') typeCounts.Incident += 1;
    else if (t.ticket_type === 'Event') typeCounts.Event += 1;
    else typeCounts.Unclassified += 1;
  });
  const ticketTypeDistribution = {
    total: totalVolume,
    items: [
      { key: 'Request', label: 'Request', color: '#2563eb', count: typeCounts.Request },
      { key: 'Incident', label: 'Incident', color: '#ed1c24', count: typeCounts.Incident },
      { key: 'Event', label: 'Event', color: '#7c3aed', count: typeCounts.Event },
      { key: 'Unclassified', label: 'Unclassified', color: '#6b7280', count: typeCounts.Unclassified },
    ].map((item) => ({
      ...item,
      percentage: totalVolume > 0 ? Math.round((item.count / totalVolume) * 1000) / 10 : 0,
    })),
  };

  // 7. Support Level Distribution (Level 1 vs Level 2 + Escalations)
  const l1Tickets = scopedTickets.filter((t) => (t.support_level || 'L1') === 'L1');
  const l2Tickets = scopedTickets.filter((t) => t.support_level === 'L2');
  const escalatedCount = scopedTickets.filter((t) => Number(t.escalation_count || 0) > 0).length;
  const resolvedByL1 = l1Tickets.filter((t) => t.status === 'Resolved').length;
  const resolvedByL2 = l2Tickets.filter((t) => t.status === 'Resolved').length;
  const supportLevelDistribution = {
    total: totalVolume,
    L1: l1Tickets.length,
    L2: l2Tickets.length,
    escalated: escalatedCount,
    resolvedByL1,
    resolvedByL2,
    items: [
      {
        key: 'L1',
        label: 'Level 1 (L1)',
        color: '#0284c7',
        count: l1Tickets.length,
        resolved: resolvedByL1,
        percentage: totalVolume > 0 ? Math.round((l1Tickets.length / totalVolume) * 1000) / 10 : 0,
      },
      {
        key: 'L2',
        label: 'Level 2 (L2)',
        color: '#7c3aed',
        count: l2Tickets.length,
        resolved: resolvedByL2,
        percentage: totalVolume > 0 ? Math.round((l2Tickets.length / totalVolume) * 1000) / 10 : 0,
      },
    ],
  };

  return {
    kpis: {
      totalVolume,
      resolvedCount,
      resolutionRate,
      pendingBacklog,
      hardwarePrinterCount,
      reopenedCount,
      totalReopenEvents: reopenMetrics.totalReopenEvents,
      escalatedCount,
    },
    reopenedMonthlyTrend: reopenMetrics.monthlyTrend,
    statusDistribution: {
      total: totalVolume,
      items: statusItems,
    },
    priorityDistribution: {
      total: totalVolume,
      items: priorityItems,
    },
    ticketTypeDistribution,
    supportLevelDistribution,
    departmentComparison,
    technicianWorkload,
    categoryDistribution,
    tickets: scopedTickets,
  };
}

export function computeMonthlyTicketTrends(
  tickets = [],
  { startDateStr = null, endDateStr = null, role = 'super_admin', companyId = null } = {}
) {
  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

  const list = Array.isArray(tickets) ? tickets : [];
  const seenIds = new Set();
  const scopedTickets = [];

  for (const t of list) {
    if (!t || !t.created_at) continue;
    if (t.id != null) {
      if (seenIds.has(t.id)) continue;
      seenIds.add(t.id);
    }
    if (role === 'admin' && companyId) {
      const targetCompId = Number(companyId);
      const deptComp = t.departments?.company_id != null ? Number(t.departments.company_id) : null;
      const reqComp = t.requester?.company_id != null ? Number(t.requester.company_id) : null;
      if (deptComp !== targetCompId && reqComp !== targetCompId) continue;
    }
    const parsed = new Date(t.created_at);
    if (Number.isNaN(parsed.getTime())) continue;
    scopedTickets.push(t);
  }

  const parseYmdYearMonth = (ymd) => {
    if (!ymd || typeof ymd !== 'string') return null;
    const match = ymd.match(/^(\d{4})-(\d{2})/);
    if (!match) return null;
    const y = Number(match[1]);
    const mIdx = Number(match[2]) - 1;
    if (mIdx < 0 || mIdx > 11) return null;
    return { year: y, monthIndex: mIdx };
  };

  let startYm = parseYmdYearMonth(startDateStr);
  let endYm = parseYmdYearMonth(endDateStr);

  if (!startYm || !endYm) {
    const manilaNow = new Date(Date.now() + MANILA_OFFSET_MS);
    const currentYear = manilaNow.getUTCFullYear();
    startYm = { year: currentYear, monthIndex: 0 };
    endYm = { year: currentYear, monthIndex: 11 };
  }

  const startTotalMonths = startYm.year * 12 + startYm.monthIndex;
  const endTotalMonths = endYm.year * 12 + endYm.monthIndex;
  const [fromIdx, toIdx] = startTotalMonths <= endTotalMonths
    ? [startTotalMonths, endTotalMonths]
    : [endTotalMonths, startTotalMonths];

  const multiYear = Math.floor(fromIdx / 12) !== Math.floor(toIdx / 12);
  const buckets = [];
  const bucketMap = new Map();

  for (let m = fromIdx; m <= toIdx; m++) {
    const y = Math.floor(m / 12);
    const mIdx = m % 12;
    const key = `${y}-${String(mIdx + 1).padStart(2, '0')}`;
    const entry = {
      monthKey: key,
      monthIndex: mIdx,
      month: multiYear ? `${MONTH_SHORT[mIdx]} '${String(y).slice(-2)}` : MONTH_SHORT[mIdx],
      fullName: MONTH_FULL[mIdx],
      year: y,
      total: 0,
      inProgress: 0,
      pendingResolution: 0,
      resolved: 0,
    };
    buckets.push(entry);
    bucketMap.set(key, entry);
  }

  for (const t of scopedTickets) {
    const d = new Date(t.created_at);
    const manila = new Date(d.getTime() + MANILA_OFFSET_MS);
    const key = `${manila.getUTCFullYear()}-${String(manila.getUTCMonth() + 1).padStart(2, '0')}`;
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    bucket.total += 1;
    if (t.status === 'In Progress') bucket.inProgress += 1;
    else if (t.status === 'Pending Resolution') bucket.pendingResolution += 1;
    else if (t.status === 'Resolved' || t.status === 'Closed') bucket.resolved += 1;
  }

  return buckets;
}

/**
 * Fetches live tickets, departments, and IT Support personnel from Supabase
 * and computes scoped analytics for the selected UTC+8 date range.
 */
export async function fetchReportsAnalyticsData(
  {
    role = 'super_admin',
    companyId = null,
    preset = 'this_month',
    customStart = null,
    customEnd = null,
  } = {},
  client = supabase
) {
  try {
    const range = getAnalyticsDateRange({ preset, customStart, customEnd });

    let ticketQuery = client
      .from('tickets')
      .select(`
        id,
        ticket_number,
        ticket_type,
        subject,
        status,
        priority,
        ticket_type,
        support_level,
        escalation_count,
        category_id,
        department_id,
        requester_id,
        assigned_to,
        created_at,
        resolved_at,
        ticket_categories(id, name),
        departments(id, name, company_id),
        requester:profiles!requester_id(id, company_id)
      `)
      .order('created_at', { ascending: false });

    if (range.startUtcIso) ticketQuery = ticketQuery.gte('created_at', range.startUtcIso);
    if (range.endUtcIso) ticketQuery = ticketQuery.lte('created_at', range.endUtcIso);

    const deptQuery = client
      .from('departments')
      .select('id, name, company_id, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    const techQuery = client
      .from('profiles')
      .select(`
        id,
        first_name,
        last_name,
        email,
        support_level,
        company_id,
        is_active,
        companies(id, name),
        roles!inner(slug)
      `)
      .eq('roles.slug', 'it_support')
      .order('first_name', { ascending: true });

    // All scoped tickets (regardless of created_at) needed to compute live 'Returned for Review' queue count
    // and scope ticket_activity events created within the reporting period
    const allTicketsQuery = client
      .from('tickets')
      .select(`
        id,
        status,
        department_id,
        requester_id,
        departments(id, company_id),
        requester:profiles!requester_id(id, company_id)
      `);

    let activityQuery = client
      .from('ticket_activity')
      .select('id, ticket_id, activity_type, old_value, new_value, description, created_at')
      .in('activity_type', ['ticket_returned', 'ticket_reopened', 'status_change', 'status_changed'])
      .order('created_at', { ascending: false });

    if (range.startUtcIso) activityQuery = activityQuery.gte('created_at', range.startUtcIso);
    if (range.endUtcIso) activityQuery = activityQuery.lte('created_at', range.endUtcIso);

    const [tRes, dRes, techRes, allTRes, actRes] = await Promise.all([
      ticketQuery,
      deptQuery,
      techQuery,
      allTicketsQuery,
      activityQuery,
    ]);

    if (tRes.error) throw tRes.error;

    const allTicketsList = Array.isArray(allTRes?.data) ? allTRes.data : tRes.data || [];
    const activityList = Array.isArray(actRes?.data) ? actRes.data : [];

    const computed = computeReportsAnalytics(tRes.data || [], {
      departments: dRes.data || [],
      technicians: techRes.data || [],
      activities: activityList,
      range,
      role,
      companyId,
    });

    // Live Reopened count uses ALL currently active Reopened tickets in scope
    const liveScopedAll = filterTicketsByScopeAndDate(allTicketsList, { role, companyId });
    const liveReopenedCount = liveScopedAll.filter((t) => t.status === 'Reopened').length;
    const reopenMetrics = computeReopenEventsMetrics(activityList, allTicketsList, {
      startUtcIso: range?.startUtcIso || null,
      endUtcIso: range?.endUtcIso || null,
      startDateStr: range?.startDateStr || null,
      endDateStr: range?.endDateStr || null,
      role,
      companyId,
    });

    const reopenByMonth = new Map(
      (reopenMetrics.monthlyTrend || []).map((m) => [m.monthKey, m.reopenEvents])
    );

    const monthlyTrends = computeMonthlyTicketTrends(computed.tickets, {
      startDateStr: range?.startDateStr,
      endDateStr: range?.endDateStr,
      role,
      companyId,
    }).map((m) => ({
      ...m,
      reopenEvents: reopenByMonth.get(m.monthKey) || 0,
    }));

    return {
      data: {
        ...computed,
        kpis: {
          ...computed.kpis,
          reopenedCount: liveReopenedCount,
          totalReopenEvents: reopenMetrics.totalReopenEvents,
        },
        reopenedMonthlyTrend: reopenMetrics.monthlyTrend,
        monthlyTrends,
        range,
      },
      error: null,
    };
  } catch (err) {
    console.error('Failed to fetch reports analytics:', err);
    return {
      data: null,
      error: err,
    };
  }
}

/**
 * Fetch ticket activity logs strictly for tickets CREATED by the specified user.
 * Enforces Admin/Super Admin authorization and Admin company isolation.
 * Does NOT include tickets merely assigned to the user unless they created them.
 */
export async function fetchUserCreatedTicketActivityLogs({
  userId,
  callerRole,
  callerCompanyId = null,
  client = supabase,
} = {}) {
  if (callerRole !== 'super_admin' && callerRole !== 'admin') {
    const authErr = new Error('Access denied: only Admin or Super Admin can view user ticket activity logs.');
    authErr.code = 'forbidden';
    return { data: [], error: authErr };
  }

  if (!userId) {
    return { data: [], error: null };
  }

  try {
    const { data: ticketRows, error: ticketError } = await client
      .from('tickets')
      .select(`
        id,
        ticket_number,
        ticket_type,
        subject,
        status,
        priority,
        requester_id,
        assigned_to,
        created_at,
        updated_at,
        ticket_categories(id, name),
        departments(id, name, company_id),
        requester:profiles!requester_id(id, company_id),
        assignee:profiles!assigned_to(id, first_name, last_name, email)
      `)
      .eq('requester_id', userId)
      .order('created_at', { ascending: false });

    if (ticketError) {
      throw ticketError;
    }

    let scopedTickets = Array.isArray(ticketRows) ? ticketRows : [];

    // Enforce company isolation for non-Super-Admin administrators
    if (callerRole === 'admin' && callerCompanyId) {
      const targetCompId = Number(callerCompanyId);
      scopedTickets = scopedTickets.filter((t) => {
        const compId = t.departments?.company_id ?? t.requester?.company_id;
        return compId != null && Number(compId) === targetCompId;
      });
    }

    if (scopedTickets.length === 0) {
      return { data: [], error: null };
    }

    const ticketIds = scopedTickets.map((t) => t.id).filter(Boolean);
    const latestActivityByTicket = new Map();

    if (ticketIds.length > 0) {
      try {
        const { data: activityRows, error: actErr } = await client
          .from('ticket_activity')
          .select('id, ticket_id, activity_type, description, created_at')
          .in('ticket_id', ticketIds)
          .order('created_at', { ascending: false });

        if (!actErr && Array.isArray(activityRows)) {
          for (const act of activityRows) {
            if (act?.ticket_id && !latestActivityByTicket.has(act.ticket_id)) {
              latestActivityByTicket.set(act.ticket_id, act);
            }
          }
        }
      } catch {
        // Non-fatal: fall back to ticket.updated_at / ticket.created_at
      }
    }

    const enriched = scopedTickets.map((t) => {
      const latestAct = latestActivityByTicket.get(t.id) || null;
      const assigneeName = t.assignee
        ? `${t.assignee.first_name || ''} ${t.assignee.last_name || ''}`.trim() ||
          t.assignee.email ||
          'Assigned'
        : 'Unassigned';

      return {
        id: t.id,
        ticket_number: t.ticket_number,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        requester_id: t.requester_id,
        assigned_to: t.assigned_to,
        created_at: t.created_at,
        updated_at: t.updated_at || t.created_at,
        categoryName: t.ticket_categories?.name || 'Uncategorized',
        assigneeName,
        latestActivityAt: latestAct?.created_at || t.updated_at || t.created_at,
        latestActivityType: latestAct?.activity_type || 'ticket_created',
        latestActivityDescription: latestAct?.description || 'Ticket created',
      };
    });

    enriched.sort(
      (a, b) =>
        new Date(b.latestActivityAt || b.created_at).getTime() -
        new Date(a.latestActivityAt || a.created_at).getTime()
    );

    return { data: enriched, error: null };
  } catch (err) {
    console.error('Failed to load user created ticket activity logs:', err);
    return { data: [], error: err };
  }
}
