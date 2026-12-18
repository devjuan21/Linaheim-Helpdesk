import { supabase } from '../../utils/supabase.js';
import { resolveTicketType } from '../../data/categories.js';

const ROLE_LABELS = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  it_support: 'IT Support',
  end_user: 'End User',
};

const MODULE_BY_ENTITY = {
  tickets: 'Tickets',
  ticket_activity: 'Tickets',
  ticket_attachments: 'Tickets',
  profiles: 'User Accounts',
  knowledge_base_articles: 'Knowledge Base',
  departments: 'Organizations',
  companies: 'Organizations',
  system_settings: 'System Settings',
  ticket_categories: 'Categories',
  password_reset_requests: 'Password Resets',
};

const CREATE_ACTIONS = new Set([
  'ticket_created',
  'account_provisioned',
  'kb_article_created',
  'department_created',
  'company_created',
  'category_created',
]);

const DELETE_ACTIONS = new Set([
  'account_deleted',
  'kb_article_deleted',
  'ticket_deleted',
  'department_deleted',
  'company_deleted',
]);

export function formatRoleLabel(role) {
  if (!role) return 'System';
  return ROLE_LABELS[role] || String(role).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const ACTION_LABELS = {
  ticket_created: 'Ticket Created',
  ticket_assigned: 'Ticket Assigned',
  ticket_reassigned: 'Ticket Reassigned',
  priority_changed: 'Priority Changed',
  status_changed: 'Status Updated',
  ticket_status_changed: 'Status Updated',
  ticket_updated: 'Ticket Updated',
  reply_received: 'Public Reply Added',
  public_reply_added: 'Public Reply Added',
  internal_note_added: 'Internal Note Added',
  attachment_uploaded: 'Attachment Uploaded',
  ticket_resolved: 'Ticket Resolved',
  ticket_reopened: 'Ticket Reopened',
  ticket_closed: 'Ticket Closed',
  account_provisioned: 'Account Created',
  account_created: 'Account Created',
  account_updated: 'Account Updated',
  role_changed: 'Account Updated',
  account_status_changed: 'Account Updated',
  account_reactivated: 'Account Reactivated',
  account_deactivated: 'Account Deactivated',
  account_deleted: 'Account Deleted',
  password_reset_processed: 'Password Reset',
  password_reset_executed: 'Password Reset',
  password_reset_failed: 'Password Reset Failed',
  kb_article_published: 'Knowledge Base Published',
  kb_article_unpublished: 'Knowledge Base Unpublished',
  kb_article_updated: 'Knowledge Base Updated',
  login_success: 'Login Successful',
  login_failed: 'Login Failed',
};

export function formatActionLabel(action) {
  if (!action) return 'Unknown Action';
  const key = String(action).toLowerCase().trim();
  if (ACTION_LABELS[key]) return ACTION_LABELS[key];
  return String(action)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getInitials(name, email) {
  const clean = (name || '').trim();
  if (clean && clean !== 'System Actor') {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }
  if (email) {
    return String(email).slice(0, 2).toUpperCase();
  }
  return 'SY';
}

export function inferAuditCategory(row) {
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  if (details.category && row?.entity_type !== 'tickets') return String(details.category);

  const action = String(row?.action || '').toLowerCase();
  const entity = String(row?.entity_type || '').toLowerCase();

  if (action === 'ticket_assigned' || action === 'ticket_reassigned') return 'Ticket Assignment';
  if (action === 'ticket_resolved' || action === 'ticket_closed' || action === 'resolution_confirmed') {
    return 'Ticket Resolution';
  }
  if (action.includes('reply') || action.includes('note') || action.includes('message')) {
    return 'Ticket Communication';
  }
  if (action.startsWith('ticket_') || entity === 'tickets' || entity === 'ticket_activity' || entity === 'ticket_attachments') {
    return 'Ticket Management';
  }
  if (action.includes('password_reset') || action.includes('password_change') || entity === 'password_reset_requests') {
    return 'Password Management';
  }
  if (action.includes('login') || action.includes('logout') || action.includes('auth')) {
    return 'Authentication';
  }
  if (action.includes('security') || action.includes('rls')) {
    return 'Security';
  }
  if (action.includes('kb_') || action.includes('knowledge_base') || entity === 'knowledge_base_articles') {
    return 'Knowledge Base Management';
  }
  if (action.includes('department') || entity === 'departments') {
    return 'Department Management';
  }
  if (action.includes('company') || entity === 'companies') {
    return 'Company Management';
  }
  if (action.includes('setting') || entity === 'system_settings') {
    return 'System Settings';
  }
  if (action.includes('notification') || entity === 'notifications') {
    return 'Notifications';
  }
  if (action.includes('employee')) {
    return 'Employee Management';
  }
  if (action.startsWith('account_') || action === 'role_changed' || entity === 'profiles') {
    return 'Account Management';
  }

  return 'System Activity';
}

export function inferAuditModule(row) {
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  if (details.module) return String(details.module);
  const action = String(row?.action || '').toLowerCase();
  if (action.includes('password_reset') || action.includes('password_change')) {
    return 'Password Resets';
  }
  if (action.includes('kb_') || action.includes('knowledge_base')) {
    return 'Knowledge Base';
  }
  if (action.includes('setting')) {
    return 'System Settings';
  }
  return MODULE_BY_ENTITY[row?.entity_type] || formatActionLabel(row?.entity_type || 'System');
}

export function inferOperationType(action) {
  const normalized = String(action || '').toLowerCase();
  if (CREATE_ACTIONS.has(normalized) || normalized.endsWith('_created') || normalized === 'account_provisioned') {
    return 'create';
  }
  if (DELETE_ACTIONS.has(normalized) || normalized.endsWith('_deleted')) {
    return 'delete';
  }
  if (normalized.includes('login') || normalized.includes('auth')) {
    return 'auth';
  }
  return 'update';
}

export function inferOperationStatus(row) {
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  const action = String(row?.action || '').toLowerCase();

  if (row?.status === 'failed' || details.success === false || details.status === 'failed' || details.error || action.includes('failed')) {
    return 'failed';
  }
  return 'success';
}

/**
 * Build a factual, human-readable description solely from the recorded action and details.
 * Never fabricates missing entities, actors, or values.
 */
export function buildActionDescription(row) {
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  if (details.description) return String(details.description);

  const action = String(row?.action || '');
  const ticketRef = details.ticket_number ? ` ${details.ticket_number}` : '';
  const targetEmail = details.email || details.target_email || '';
  const targetName = details.full_name || details.target_name || '';

  switch (action) {
    case 'ticket_created':
      return `Created ticket${ticketRef}${details.ticket_type ? `: ${details.ticket_type}` : ''}.`;
    case 'ticket_assigned':
      return `Assigned ticket${ticketRef} to IT Support.`;
    case 'ticket_reassigned':
      return `Reassigned ticket${ticketRef} to another IT Support technician.`;
    case 'ticket_resolved':
      return `Marked ticket${ticketRef} as Resolved.`;
    case 'ticket_closed':
      return `Closed ticket${ticketRef}.`;
    case 'ticket_updated':
      if (details.previous_status && details.new_status) {
        return `Updated ticket${ticketRef} status from ${details.previous_status} to ${details.new_status}.`;
      }
      return `Updated ticket${ticketRef || ' record'}.`;
    case 'password_reset_processed':
    case 'password_reset_executed':
      return `Processed password reset request${ticketRef}${targetEmail ? ` for ${targetEmail}` : ''}.`;
    case 'account_provisioned':
      return `Created an employee account${targetName ? ` for ${targetName}` : ''}${targetEmail ? ` (${targetEmail})` : ''}.`;
    case 'account_deleted':
      return `Deleted user account${targetEmail ? ` (${targetEmail})` : ''}.`;
    case 'account_reactivated':
      return `Reactivated user account${targetEmail ? ` (${targetEmail})` : ''}.`;
    case 'account_deactivated':
      return `Deactivated user account${targetEmail ? ` (${targetEmail})` : ''}.`;
    case 'account_status_changed':
      return `Changed account status${details.new_status ? ` to ${details.new_status}` : ''}.`;
    case 'role_changed':
      if (details.old_role && details.new_role) {
        return `Changed account role from ${formatRoleLabel(details.old_role)} to ${formatRoleLabel(details.new_role)}.`;
      }
      return 'Changed user account role.';
    case 'kb_article_published':
      return `Published Knowledge Base article${details.title ? `: ${details.title}` : ''}.`;
    case 'kb_article_unpublished':
      return `Unpublished Knowledge Base article${details.title ? `: ${details.title}` : ''}.`;
    default:
      return `${formatActionLabel(action)} on ${row?.entity_type || 'record'}.`;
  }
}

/**
 * Extract genuine Before/After comparison rows from recorded audit metadata.
 * Never invents missing previous values.
 */
export function extractComparisonData(row) {
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  const operationType = inferOperationType(row?.action);
  const diffRows = [];

  const pushDiff = (field, prev, next) => {
    if (prev === undefined && next === undefined) return;
    const prevStr = prev === null || prev === undefined || prev === '' ? 'Unrecorded' : String(prev);
    const nextStr = next === null || next === undefined || next === '' ? 'Unrecorded' : String(next);
    diffRows.push({
      field,
      previousValue: prevStr,
      newValue: nextStr,
      changed: prevStr !== nextStr,
    });
  };

  if (row?.previous_values && typeof row.previous_values === 'object' && row?.new_values && typeof row.new_values === 'object') {
    const keys = new Set([...Object.keys(row.previous_values), ...Object.keys(row.new_values)]);
    keys.forEach((k) => pushDiff(formatActionLabel(k), row.previous_values[k], row.new_values[k]));
  } else {
    if ('old_role' in details || 'new_role' in details) {
      pushDiff('Role', details.old_role ? formatRoleLabel(details.old_role) : undefined, details.new_role ? formatRoleLabel(details.new_role) : undefined);
    }
    if ('previous_status' in details || 'new_status' in details || 'old_status' in details) {
      pushDiff('Status', details.previous_status ?? details.old_status, details.new_status);
    }
    if ('previous_priority' in details || 'new_priority' in details) {
      pushDiff('Priority', details.previous_priority, details.new_priority);
    }
    if ('previous_assigned_to' in details || 'assigned_to' in details) {
      pushDiff(
        'Assigned Technician',
        details.previous_assigned_to === null ? 'Unassigned' : details.previous_assigned_to,
        details.assigned_to === null ? 'Unassigned' : details.assigned_to
      );
    }
    if ('previous_is_active' in details || 'is_active' in details) {
      pushDiff('Active State', details.previous_is_active, details.is_active);
    }
  }

  // For create/delete operations, list recorded snapshot attributes without inventing previous/new pairs
  const snapshotEntries = [];
  if (operationType === 'create' || operationType === 'delete') {
    const skipKeys = new Set(['description', 'module', 'source', 'success', 'error']);
    Object.entries(details).forEach(([key, value]) => {
      if (skipKeys.has(key) || value === undefined || value === null || value === '') return;
      snapshotEntries.push({
        field: formatActionLabel(key),
        value: typeof value === 'object' ? JSON.stringify(value) : String(value),
      });
    });
  }

  return {
    operationType,
    diffRows,
    snapshotEntries,
  };
}

/**
 * Normalize a raw audit_logs DB record into a structured, UI-ready model.
 * Category is populated strictly from the associated ticket's stored category
 * (never derived from the audit action name).
 */
export function normalizeAuditLogRecord(row, ticketById = {}) {
  const details = row?.details && typeof row.details === 'object' ? row.details : {};
  const profile = row?.profiles || null;
  const fullName = profile
    ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || profile.email || 'Unknown User'
    : details.actor_name || 'System Actor';
  const email = profile?.email || details.actor_email || null;
  const role = profile?.role || row?.actor_role || details.actor_role || null;
  const employeeId = profile?.employee_id || details.actor_employee_id || null;

  const moduleName = inferAuditModule(row);
  const status = inferOperationStatus(row);
  const operationType = inferOperationType(row?.action);
  const comparison = extractComparisonData(row);
  const ticketId =
    row?.entity_type === 'tickets' && row?.entity_id
      ? row.entity_id
      : details.ticket_id || null;
  const linkedTicket = ticketId ? ticketById[ticketId] || null : null;
  const ticketCategory = linkedTicket?.category || row?.ticket_category || details.ticket_category || null;

  return {
    ...row,
    details,
    actor: {
      id: row?.actor_id || null,
      fullName,
      email,
      employeeId,
      role,
      roleLabel: formatRoleLabel(role),
      avatarUrl: profile?.avatar_url || null,
      initials: getInitials(fullName, email),
    },
    actionLabel: formatActionLabel(row?.action),
    description: buildActionDescription(row),
    category: ticketCategory,
    module: moduleName,
    status,
    operationType,
    comparison,
    ticketId,
    ticketNumber: linkedTicket?.ticket_number || details.ticket_number || row?.ticket_number || null,
    targetEmployeeId: details.employee_id || null,
    targetUserName: details.full_name || details.target_name || details.email || null,
    sourceInfo: {
      ipAddress: row?.ip_address || details.ip_address || null,
      userAgent: row?.user_agent || details.user_agent || null,
      source: row?.source || details.source || null,
    },
  };
}

/**
 * Filter normalized audit logs using all supported search and facet criteria.
 */
export function filterAuditLogRecords(records, filters = {}) {
  const {
    search = '',
    action = 'All',
    category = 'All',
    role = 'All',
    module = 'All',
    entityType = 'All',
    status = 'All',
    actorId = 'All',
    dateFrom = '',
    dateTo = '',
  } = filters;

  const q = search.trim().toLowerCase();
  const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
  const toTs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

  return (records || []).filter((item) => {
    if (action && action !== 'All' && item.action !== action) return false;
    if (category && category !== 'All' && item.category !== category) return false;
    if (role && role !== 'All' && (item.actor?.role || 'system') !== role) return false;
    if (module && module !== 'All' && item.module !== module) return false;
    if (entityType && entityType !== 'All' && item.entity_type !== entityType) return false;
    if (status && status !== 'All' && item.status !== status) return false;
    if (actorId && actorId !== 'All' && (item.actor?.id || 'system') !== actorId) return false;

    if (fromTs || toTs) {
      const createdTs = item.created_at ? new Date(item.created_at).getTime() : null;
      if (!createdTs) return false;
      if (fromTs && createdTs < fromTs) return false;
      if (toTs && createdTs > toTs) return false;
    }

    if (q) {
      const haystack = [
        String(item.id ?? ''),
        item.action,
        item.actionLabel,
        item.description,
        item.category,
        item.module,
        item.entity_type,
        item.entity_id,
        item.ticketNumber,
        item.targetEmployeeId,
        item.targetUserName,
        item.actor?.fullName,
        item.actor?.email,
        item.actor?.employeeId,
        JSON.stringify(item.details || {}),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

/**
 * Fetch genuine audit logs from Supabase with actor profile metadata.
 */
export async function fetchAuditLogsDetailed(
  { limit = 250, offset = 0, action = null } = {},
  client = supabase
) {
  try {
    let query = client
      .from('audit_logs')
      .select(`
        id,
        actor_id,
        action,
        entity_type,
        entity_id,
        ip_address,
        user_agent,
        details,
        created_at,
        profiles:actor_id(id, first_name, last_name, email, role, employee_id, avatar_url)
      `)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (action && action !== 'All') {
      query = query.eq('action', action);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rawRows = data || [];
    const ticketIds = [
      ...new Set(
        rawRows
          .map((r) =>
            r.entity_type === 'tickets' && r.entity_id
              ? r.entity_id
              : r.details?.ticket_id || null
          )
          .filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
      ),
    ];

    const ticketById = {};
    if (ticketIds.length > 0) {
      const { data: ticketRows } = await client
        .from('tickets')
        .select(`
          id,
          ticket_number,
          ticket_type,
          subject,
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
          ticket_categories(id, name),
          ticket_subcategories(id, name),
          departments(id, name),
          assignee:profiles!assigned_to(id, first_name, last_name, email, role)
        `)
        .in('id', ticketIds);

      if (Array.isArray(ticketRows)) {
        ticketRows.forEach((t) => {
          ticketById[t.id] = {
            ...t,
            category: t.ticket_categories?.name || t.category || null,
            subcategory: t.ticket_subcategories?.name || null,
            department: t.departments?.name || null,
          };
        });
      }
    }

    const normalized = rawRows.map((r) => normalizeAuditLogRecord(r, ticketById));
    return { data: normalized, error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Fetch genuine chronological timeline & target entity state for an audit log record.
 * Never fabricates intermediate events.
 */
export async function fetchAuditTrailContext(auditLog, client = supabase) {
  if (!auditLog) {
    return { timeline: [], relatedEntity: null, entityExists: false, resolvedUsers: {} };
  }

  const entityType = auditLog.entity_type;
  const entityId = auditLog.entity_id;

  const timelineEvents = [];
  let relatedEntity = null;
  let entityExists = false;
  const resolvedUsers = {};

  try {
    // 1. Fetch all genuine audit_logs sharing the same entity_type & entity_id
    if (entityType && entityId) {
      const { data: relatedAudits } = await client
        .from('audit_logs')
        .select(`
          id,
          actor_id,
          action,
          entity_type,
          entity_id,
          ip_address,
          user_agent,
          details,
          created_at,
          profiles:actor_id(id, first_name, last_name, email, role, employee_id, avatar_url)
        `)
        .eq('entity_type', entityType)
        .eq('entity_id', entityId)
        .order('created_at', { ascending: true });

      if (Array.isArray(relatedAudits)) {
        relatedAudits.forEach((raw) => {
          const norm = normalizeAuditLogRecord(raw);
          timelineEvents.push({
            key: `audit-${norm.id}`,
            source: 'audit_logs',
            auditId: norm.id,
            actorId: raw.actor_id || null,
            isSelected: norm.id === auditLog.id,
            action: norm.action,
            rawAction: norm.action,
            description: norm.description,
            actorName: norm.actor.fullName,
            actorRole: norm.actor.roleLabel,
            createdAt: norm.created_at,
            status: norm.status,
            reference: `Audit #${norm.id}`,
          });
        });
      }
    }

    // 2. Fetch target entity existence + ticket_activity timeline when entity is a ticket
    if (entityType === 'tickets' && entityId) {
      const [ticketRes, activityRes] = await Promise.all([
        client
          .from('tickets')
          .select('id, ticket_number, subject, status, priority, category, assigned_to, requester_id')
          .eq('id', entityId)
          .maybeSingle(),
        client
          .from('ticket_activity')
          .select('id, ticket_id, actor_id, actor_name, activity_type, old_value, new_value, description, created_at')
          .eq('ticket_id', entityId)
          .order('created_at', { ascending: true }),
      ]);

      if (ticketRes?.data) {
        relatedEntity = ticketRes.data;
        entityExists = true;
      }

      const activityEvents = [];
      if (Array.isArray(activityRes?.data)) {
        activityRes.data.forEach((act) => {
          activityEvents.push({
            key: `activity-${act.id}`,
            source: 'ticket_activity',
            auditId: null,
            actorId: act.actor_id || null,
            isSelected: false,
            action: act.activity_type,
            rawAction: act.activity_type,
            description: act.description || formatActionLabel(act.activity_type),
            actorName: act.actor_name || 'System',
            actorRole: 'Ticket Event',
            createdAt: act.created_at,
            previousValue: act.old_value || null,
            newValue: act.new_value || null,
            status: 'success',
            reference: `Activity #${String(act.id).slice(0, 8)}`,
          });
        });
      }

      const merged = mergeCorrelatedAuditAndActivityEvents(timelineEvents, activityEvents);
      timelineEvents.length = 0;
      timelineEvents.push(...merged);
    } else if (entityType === 'profiles' && entityId) {
      const { data: profileRow } = await client
        .from('profiles')
        .select('id, first_name, last_name, email, role, employee_id, is_active')
        .eq('id', entityId)
        .maybeSingle();
      if (profileRow) {
        relatedEntity = profileRow;
        entityExists = true;
      }
    } else if (entityType === 'knowledge_base_articles' && entityId) {
      const { data: kbRow } = await client
        .from('knowledge_base_articles')
        .select('id, title, status, category')
        .eq('id', entityId)
        .maybeSingle();
      if (kbRow) {
        relatedEntity = kbRow;
        entityExists = true;
      }
    } else if (entityType === 'departments' && entityId) {
      const { data: deptRow } = await client
        .from('departments')
        .select('id, name')
        .eq('id', entityId)
        .maybeSingle();
      if (deptRow) {
        relatedEntity = deptRow;
        entityExists = true;
      }
    } else if (entityType === 'companies' && entityId) {
      const { data: compRow } = await client
        .from('companies')
        .select('id, name')
        .eq('id', entityId)
        .maybeSingle();
      if (compRow) {
        relatedEntity = compRow;
        entityExists = true;
      }
    } else if (entityType === 'system_settings') {
      entityExists = true;
    }

    // 3. Resolve referenced user UUIDs in details (e.g. assigned_to, previous_assigned_to, target_user_id)
    const details = auditLog.details || {};
    const candidateIds = [
      details.assigned_to,
      details.previous_assigned_to,
      details.target_user_id,
      details.resolved_by,
    ].filter((val) => typeof val === 'string' && /^[0-9a-f-]{36}$/i.test(val));

    if (candidateIds.length > 0) {
      const uniqueIds = [...new Set(candidateIds)];
      const { data: userRows } = await client
        .from('profiles')
        .select('id, first_name, last_name, email, role')
        .in('id', uniqueIds);
      if (Array.isArray(userRows)) {
        userRows.forEach((u) => {
          const name = `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email;
          resolvedUsers[u.id] = `${name}${u.email ? ` (${u.email})` : ''}`;
        });
      }
    }

    // Sort all genuine timeline events chronologically
    timelineEvents.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    return {
      timeline: timelineEvents,
      relatedEntity,
      entityExists,
      resolvedUsers,
    };
  } catch {
    return {
      timeline: timelineEvents,
      relatedEntity,
      entityExists,
      resolvedUsers,
    };
  }
}

/**
 * Resolve role-aware navigation target for a related entity.
 */
export function resolveAuditNavigationTarget(auditLog, viewerRole, relatedEntity, entityExists) {
  const prefix = viewerRole === 'super_admin' ? '/super-admin' : '/admin';
  const entityType = auditLog?.entity_type;
  const entityId = auditLog?.entity_id;

  if (!entityType) {
    return { available: false, route: null, label: 'No Related Record', reason: 'No entity type recorded.' };
  }

  if (entityType === 'tickets') {
    if (!entityId || !entityExists) {
      return {
        available: false,
        route: null,
        label: 'Ticket Unavailable',
        reason: 'This ticket no longer exists or is outside your access scope.',
      };
    }
    return {
      available: true,
      route: `${prefix}/tickets/${entityId}`,
      label: `Open Ticket ${relatedEntity?.ticket_number || ''}`.trim(),
      reason: null,
    };
  }

  if (entityType === 'profiles') {
    if (!entityExists || !relatedEntity) {
      return {
        available: false,
        route: null,
        label: 'Account Removed',
        reason: 'This user account no longer exists in the directory.',
      };
    }
    const targetRole = relatedEntity.role;
    if (viewerRole !== 'super_admin' && (targetRole === 'super_admin' || targetRole === 'admin')) {
      return {
        available: false,
        route: null,
        label: 'Restricted Profile',
        reason: 'Only Super Administrators can access Admin and Super Admin account management.',
      };
    }
    if (targetRole === 'it_support') {
      return { available: true, route: `${prefix}/it-support`, label: 'Open IT Support Directory', reason: null };
    }
    if ((targetRole === 'admin' || targetRole === 'super_admin') && viewerRole === 'super_admin') {
      return { available: true, route: `${prefix}/admins`, label: 'Open Admin Directory', reason: null };
    }
    return { available: true, route: `${prefix}/employees`, label: 'Open Employee Directory', reason: null };
  }

  if (entityType === 'knowledge_base_articles') {
    if (!entityExists) {
      return {
        available: false,
        route: null,
        label: 'Article Deleted',
        reason: 'This Knowledge Base article no longer exists.',
      };
    }
    return { available: true, route: `${prefix}/knowledge-base`, label: 'Open Knowledge Base', reason: null };
  }

  if (entityType === 'departments') {
    return {
      available: true,
      route: `${prefix}/organizations?tab=departments`,
      label: 'Open Departments',
      reason: null,
    };
  }

  if (entityType === 'companies') {
    return {
      available: true,
      route: `${prefix}/organizations?tab=companies`,
      label: 'Open Companies',
      reason: null,
    };
  }

  if (entityType === 'system_settings') {
    return {
      available: true,
      route: `${prefix}/settings`,
      label: 'Open System Settings',
      reason: null,
    };
  }

  if (entityType === 'ticket_categories') {
    return {
      available: true,
      route: `${prefix}/categories`,
      label: 'Open Ticket Categories',
      reason: null,
    };
  }

  return {
    available: false,
    route: null,
    label: 'Navigation Unavailable',
    reason: `Direct navigation is not configured for ${entityType}.`,
  };
}

/**
 * Compute summary metrics strictly from genuine filtered audit records.
 */
export function computeAuditMetrics(records = []) {
  let successCount = 0;
  let failedCount = 0;
  const activeActors = new Set();

  records.forEach((r) => {
    if (r.status === 'failed') failedCount += 1;
    else successCount += 1;
    if (r.actor?.id) activeActors.add(r.actor.id);
    else if (r.actor?.email) activeActors.add(r.actor.email);
  });

  return {
    total: records.length,
    success: successCount,
    failed: failedCount,
    uniqueUsers: activeActors.size,
  };
}

/**
 * Generate a CSV string from genuine filtered audit log records.
 */
export function buildAuditLogsCsv(records = []) {
  const escape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = [
    'Event ID',
    'Timestamp',
    'Actor Name',
    'Actor Email',
    'Role',
    'Action',
    'Category',
    'Module',
    'Ticket Number',
    'Entity Type',
    'Entity ID',
    'Result',
    'Description',
  ].join(',');

  const rows = records.map((r) =>
    [
      escape(r.id),
      escape(r.created_at),
      escape(r.actor?.fullName),
      escape(r.actor?.email || ''),
      escape(r.actor?.roleLabel),
      escape(r.action),
      escape(r.category || ''),
      escape(r.module),
      escape(r.ticketNumber || ''),
      escape(r.entity_type),
      escape(r.entity_id || ''),
      escape(r.status),
      escape(r.description),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}

/**
 * Group normalized ticket-related audit logs into one entry per ticket.
 * Tickets without recorded audit events are never fabricated.
 */
export function groupAuditLogsByTicket(normalizedAudits = [], ticketById = {}) {
  const groupsMap = new Map();

  normalizedAudits.forEach((ev) => {
    const ticketId = ev.ticketId;
    if (!ticketId) return;

    if (!groupsMap.has(ticketId)) {
      const ticket = ticketById[ticketId] || null;
      const assigneeProfile = ticket?.assignee || null;
      const assignedToName = assigneeProfile
        ? `${assigneeProfile.first_name || ''} ${assigneeProfile.last_name || ''}`.trim() || assigneeProfile.email
        : null;

      groupsMap.set(ticketId, {
        ticketId,
        ticketNumber: ticket?.ticket_number || ev.ticketNumber || ticketId.slice(0, 8),
        ticketType: resolveTicketType(
          ticket?.ticket_type || ev.details?.ticket_type,
          ticket?.ticket_number || ev.ticketNumber
        ),
        subject: ticket?.subject || ev.details?.subject || 'Untitled Ticket',
        category: ticket?.category || ev.category || null,
        subcategory: ticket?.subcategory || null,
        department: ticket?.department || null,
        requesterId: ticket?.requester_id || null,
        requesterName: ticket?.requester_name || ev.details?.requester_name || ev.actor?.fullName || 'Unknown',
        requesterEmail: ticket?.requester_email || ev.details?.requester_email || ev.actor?.email || null,
        status: ticket?.status || 'Unknown',
        priority: ticket?.priority || ev.details?.priority || 'Medium',
        assignedToId: ticket?.assigned_to || null,
        assignedToName: assignedToName || 'Unassigned',
        createdAt: ticket?.created_at || ev.created_at,
        updatedAt: ticket?.updated_at || ev.created_at,
        auditEvents: [],
      });
    }

    groupsMap.get(ticketId).auditEvents.push(ev);
  });

  const groups = Array.from(groupsMap.values()).map((g) => {
    // Sort newest audit event first
    const sortedEvents = [...g.auditEvents].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    const lastActivity = sortedEvents[0] || null;
    const lastItSupportActivity =
      sortedEvents.find((e) => e.actor?.role === 'it_support') || null;
    const lastAdminActivity =
      sortedEvents.find((e) => e.actor?.role === 'admin' || e.actor?.role === 'super_admin') || null;

    return {
      ...g,
      auditEvents: sortedEvents,
      totalActivities: sortedEvents.length,
      lastActionDate: lastActivity?.created_at || g.updatedAt || g.createdAt,
      lastActivity,
      lastItSupportActivity,
      lastAdminActivity,
    };
  });

  // Default sorting: most recently updated audit activity first
  groups.sort(
    (a, b) => new Date(b.lastActionDate).getTime() - new Date(a.lastActionDate).getTime()
  );

  return groups;
}

/**
 * Fetch ticket-grouped audit list from genuine audit_logs + tickets relationships.
 */
export async function fetchTicketAuditList({ limit = 500 } = {}, client = supabase) {
  try {
    const { data: rawAudits, error } = await client
      .from('audit_logs')
      .select(`
        id,
        actor_id,
        action,
        entity_type,
        entity_id,
        ip_address,
        user_agent,
        details,
        created_at,
        profiles:actor_id(id, first_name, last_name, email, role, employee_id, avatar_url)
      `)
      .order('created_at', { ascending: false })
      .range(0, limit - 1);

    if (error) throw error;

    const rawRows = rawAudits || [];
    const ticketIds = [
      ...new Set(
        rawRows
          .map((r) =>
            r.entity_type === 'tickets' && r.entity_id
              ? r.entity_id
              : r.details?.ticket_id || null
          )
          .filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
      ),
    ];

    const ticketById = {};
    if (ticketIds.length > 0) {
      const { data: ticketRows } = await client
        .from('tickets')
        .select(`
          id,
          ticket_number,
          ticket_type,
          subject,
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
          ticket_categories(id, name),
          ticket_subcategories(id, name),
          departments(id, name),
          assignee:profiles!assigned_to(id, first_name, last_name, email, role)
        `)
        .in('id', ticketIds);

      if (Array.isArray(ticketRows)) {
        ticketRows.forEach((t) => {
          ticketById[t.id] = {
            ...t,
            category: t.ticket_categories?.name || t.category || null,
            subcategory: t.ticket_subcategories?.name || null,
            department: t.departments?.name || null,
          };
        });
      }
    }

    const normalized = rawRows.map((r) => normalizeAuditLogRecord(r, ticketById));
    const groups = groupAuditLogsByTicket(normalized, ticketById);
    return { data: groups, error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

/**
 * Filter ticket-grouped audit entries.
 */
export function filterTicketAuditGroups(groups = [], filters = {}) {
  const {
    search = '',
    category = 'All',
    status = 'All',
    department = 'All',
    assignedTo = 'All',
    dateFrom = '',
    dateTo = '',
  } = filters;

  const q = search.trim().toLowerCase();
  const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
  const toTs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

  return groups.filter((g) => {
    if (category && category !== 'All' && g.category !== category) return false;
    if (status && status !== 'All' && g.status !== status) return false;
    if (department && department !== 'All' && g.department !== department) return false;
    if (assignedTo && assignedTo !== 'All') {
      if (assignedTo === 'unassigned') {
        if (g.assignedToId) return false;
      } else if (g.assignedToId !== assignedTo) {
        return false;
      }
    }

    if (fromTs || toTs) {
      const ts = g.lastActionDate ? new Date(g.lastActionDate).getTime() : null;
      if (!ts) return false;
      if (fromTs && ts < fromTs) return false;
      if (toTs && ts > toTs) return false;
    }

    if (q) {
      const techActors = (g.auditEvents || [])
        .filter((e) => e.actor?.role === 'it_support')
        .map((e) => `${e.actor.fullName} ${e.actor.email || ''}`)
        .join(' ');

      const haystack = [
        g.ticketNumber,
        g.subject,
        g.category,
        g.department,
        g.requesterName,
        g.requesterEmail,
        g.assignedToName,
        g.lastActivity?.actor?.fullName,
        techActors,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

const AUDIT_TO_SEMANTIC_GROUP = {
  ticket_created: 'created',
  ticket_assigned: 'assigned',
  ticket_reassigned: 'assigned',
  ticket_unassigned: 'assigned',
  ticket_status_updated: 'status',
  ticket_resolved: 'status',
  ticket_reopened: 'status',
  ticket_closed: 'status',
  password_reset_processed: 'status',
  ticket_priority_changed: 'priority',
};

const ACTIVITY_TO_SEMANTIC_GROUP = {
  created: 'created',
  ticket_created: 'created',
  assigned: 'assigned',
  ticket_assigned: 'assigned',
  ticket_reassigned: 'assigned',
  ticket_unassigned: 'assigned',
  status_change: 'status',
  status_changed: 'status',
  resolved: 'status',
  reopened: 'status',
  closed: 'status',
  priority_changed: 'priority',
  priority_change: 'priority',
};

/**
 * Correlate audit_logs entries with their twin ticket_activity entries from the same
 * underlying database operation so the combined ticket timeline never displays
 * duplicate cards (e.g. Ticket Created Audit #57 + Created Activity #133) while
 * preserving both Audit and Activity IDs and all operational metadata.
 */
export function mergeCorrelatedAuditAndActivityEvents(auditEntries = [], activityEntries = []) {
  const enrichedAudits = auditEntries.map((a) => ({ ...a }));
  const pairedAuditIndices = new Set();
  const unpairedActivities = [];

  activityEntries.forEach((act) => {
    const actType = String(act.rawAction || act.action || '').toLowerCase();
    const actGroup = ACTIVITY_TO_SEMANTIC_GROUP[actType] || null;

    if (!actGroup) {
      unpairedActivities.push(act);
      return;
    }

    const actTime = new Date(act.createdAt).getTime();
    const matchIdx = enrichedAudits.findIndex((aud, idx) => {
      if (pairedAuditIndices.has(idx)) return false;
      const audAction = String(aud.rawAction || aud.action || '').toLowerCase();
      const audGroup = AUDIT_TO_SEMANTIC_GROUP[audAction] || null;
      if (audGroup !== actGroup) return false;

      // A ticket has a single creation event; correlate 1-to-1 regardless of sub-second drift
      if (actGroup === 'created') {
        if (aud.actorId && act.actorId && aud.actorId !== act.actorId) return false;
        return true;
      }

      // For status/assignment/priority, require same actor (when known), close trigger window,
      // and matching newValue when both specify one.
      if (aud.actorId && act.actorId && aud.actorId !== act.actorId) return false;
      const audTime = new Date(aud.createdAt).getTime();
      if (Number.isFinite(actTime) && Number.isFinite(audTime) && Math.abs(actTime - audTime) > 5000) {
        return false;
      }
      if (
        aud.newValue &&
        act.newValue &&
        String(aud.newValue).trim().toLowerCase() !== String(act.newValue).trim().toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    if (matchIdx === -1) {
      unpairedActivities.push(act);
      return;
    }

    pairedAuditIndices.add(matchIdx);
    const target = enrichedAudits[matchIdx];

    if (target.eventId && act.eventId && !String(target.eventId).includes(act.eventId)) {
      target.eventId = `${target.eventId} • ${act.eventId}`;
    }
    if (
      target.reference &&
      String(target.reference).startsWith('Audit #') &&
      act.reference &&
      !String(target.reference).includes(act.reference)
    ) {
      target.reference = `${target.reference} • ${act.reference}`;
    }
    if (target.previousValue == null && act.previousValue != null) {
      target.previousValue = act.previousValue;
    }
    if (target.newValue == null && act.newValue != null) {
      target.newValue = act.newValue;
    }
    if (
      actGroup === 'created' &&
      act.description &&
      target.description &&
      !target.description.toLowerCase().includes(act.description.toLowerCase())
    ) {
      target.description = `${target.description}\n${act.description}`;
    }
  });

  return [...enrichedAudits, ...unpairedActivities];
}

/**
 * Fetch the complete Level 3 chronological audit trail for a single ticket,
 * combining genuine audit_logs, ticket_activity, ticket_messages, and ticket_attachments.
 * Respects role permissions for private internal notes.
 */
export async function fetchTicketFullAuditTrail(
  ticketId,
  viewerRole = 'admin',
  client = supabase
) {
  if (!ticketId) {
    return { timeline: [], lastActivity: null, lastItSupportActivity: null, resolvedUsers: {} };
  }

  const canViewInternalNotes = viewerRole === 'super_admin' || viewerRole === 'admin' || viewerRole === 'it_support';
  const timeline = [];
  const resolvedUsers = {};

  try {
    const [auditsRes, activityRes, messagesRes, attachmentsRes] = await Promise.all([
      client
        .from('audit_logs')
        .select(`
          id,
          actor_id,
          action,
          entity_type,
          entity_id,
          ip_address,
          user_agent,
          details,
          created_at,
          profiles:actor_id(id, first_name, last_name, email, role, employee_id, avatar_url)
        `)
        .eq('entity_type', 'tickets')
        .eq('entity_id', ticketId)
        .order('created_at', { ascending: false }),
      client
        .from('ticket_activity')
        .select('id, ticket_id, actor_id, actor_name, activity_type, old_value, new_value, description, created_at')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: false }),
      client
        .from('ticket_messages')
        .select('id, ticket_id, author_id, author_name, author_role, body, is_internal, created_at')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: false }),
      client
        .from('ticket_attachments')
        .select('id, ticket_id, message_id, uploaded_by, file_name, file_size_bytes, mime_type, storage_path, created_at')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: false }),
    ]);

    // Collect any uploader / actor UUIDs to resolve names & roles
    const uploaderIds = [
      ...(attachmentsRes?.data || []).map((a) => a.uploaded_by),
      ...(activityRes?.data || []).map((a) => a.actor_id),
      ...(messagesRes?.data || []).map((m) => m.author_id),
    ].filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));

    const profileMap = {};
    if (uploaderIds.length > 0) {
      const uniqueIds = [...new Set(uploaderIds)];
      let { data: profRows, error: profErr } = await client
        .from('profiles')
        .select('id, first_name, last_name, email, role_id, roles:role_id ( id, name, slug )')
        .in('id', uniqueIds);

      if (profErr) {
        const fallback = await client
          .from('profiles')
          .select('id, first_name, last_name, email')
          .in('id', uniqueIds);
        profRows = fallback.data;
      }

      if (Array.isArray(profRows)) {
        profRows.forEach((p) => {
          profileMap[p.id] = {
            ...p,
            resolvedRole: p.roles?.slug || p.role || null,
          };
          const name = `${p.first_name || ''} ${p.last_name || ''}`.trim() || p.email;
          resolvedUsers[p.id] = `${name}${p.email ? ` (${p.email})` : ''}`;
        });
      }
    }

    const auditEntries = (auditsRes?.data || []).map((raw) => {
      const norm = normalizeAuditLogRecord(raw);
      const diff = norm.comparison?.diffRows?.[0] || null;
      return {
        key: `audit-${norm.id}`,
        eventId: `Audit #${norm.id}`,
        source: 'audit_logs',
        categoryType: 'audit',
        rawAction: norm.action,
        actorId: raw.actor_id || null,
        actionLabel: norm.actionLabel,
        description: norm.description,
        actorName: norm.actor.fullName,
        actorEmail: norm.actor.email,
        actorRole: norm.actor.role,
        actorRoleLabel: norm.actor.roleLabel,
        createdAt: norm.created_at,
        previousValue: diff ? diff.previousValue : null,
        newValue: diff ? diff.newValue : null,
        reference: norm.ticketNumber || `Audit #${norm.id}`,
        status: norm.status,
        metadata: norm.details,
      };
    });

    const activityEntries = (activityRes?.data || []).map((act) => {
      const prof = act.actor_id ? profileMap[act.actor_id] : null;
      const roleSlug = prof?.resolvedRole || prof?.roles?.slug || prof?.role || null;
      return {
        key: `activity-${act.id}`,
        eventId: `Activity #${act.id}`,
        source: 'ticket_activity',
        categoryType: 'activity',
        rawAction: act.activity_type,
        actorId: act.actor_id || null,
        actionLabel: formatActionLabel(act.activity_type),
        description: act.description || formatActionLabel(act.activity_type),
        actorName: act.actor_name || (prof ? `${prof.first_name || ''} ${prof.last_name || ''}`.trim() : 'System'),
        actorEmail: prof?.email || null,
        actorRole: roleSlug,
        actorRoleLabel: formatRoleLabel(roleSlug),
        createdAt: act.created_at,
        previousValue: act.old_value || null,
        newValue: act.new_value || null,
        reference: `Activity #${act.id}`,
        status: 'success',
        metadata: null,
      };
    });

    timeline.push(...mergeCorrelatedAuditAndActivityEvents(auditEntries, activityEntries));

    const messageById = {};
    (messagesRes?.data || []).forEach((msg) => {
      messageById[msg.id] = msg;
      if (msg.is_internal && !canViewInternalNotes) return;
      const prof = msg.author_id ? profileMap[msg.author_id] : null;
      const roleSlug = msg.author_role || prof?.resolvedRole || prof?.roles?.slug || prof?.role || null;
      timeline.push({
        key: `message-${msg.id}`,
        eventId: `Msg #${String(msg.id).slice(0, 8)}`,
        source: 'ticket_messages',
        categoryType: msg.is_internal ? 'internal_note' : 'communication',
        actionLabel: msg.is_internal ? 'Internal Note Added' : 'Public Reply Added',
        description: msg.body,
        actorName: msg.author_name || (prof ? `${prof.first_name || ''} ${prof.last_name || ''}`.trim() || prof.email : 'User'),
        actorEmail: prof?.email || null,
        actorRole: roleSlug,
        actorRoleLabel: formatRoleLabel(roleSlug),
        createdAt: msg.created_at,
        previousValue: null,
        newValue: null,
        reference: msg.is_internal ? 'Private Internal Note' : 'Public Reply',
        status: 'success',
        metadata: null,
      });
    });

    (attachmentsRes?.data || []).forEach((att) => {
      const parentMsg = att.message_id ? messageById[att.message_id] : null;
      if (parentMsg?.is_internal && !canViewInternalNotes) return;

      const prof = att.uploaded_by ? profileMap[att.uploaded_by] : null;
      const roleSlug =
        prof?.resolvedRole ||
        prof?.roles?.slug ||
        prof?.role ||
        (parentMsg?.author_id === att.uploaded_by ? parentMsg?.author_role : null) ||
        null;
      const actorName = prof
        ? `${prof.first_name || ''} ${prof.last_name || ''}`.trim() || prof.email
        : 'User';
      const kbSize = att.file_size_bytes ? `${Math.max(1, Math.round(att.file_size_bytes / 1024))} KB` : '';
      timeline.push({
        key: `attachment-${att.id}`,
        eventId: `File #${String(att.id).slice(0, 8)}`,
        source: 'ticket_attachments',
        categoryType: 'attachment',
        actionLabel: 'Attachment Uploaded',
        description: `Uploaded file "${att.file_name}"${kbSize ? ` (${kbSize})` : ''}.`,
        actorName,
        actorEmail: prof?.email || null,
        actorRole: roleSlug,
        actorRoleLabel: formatRoleLabel(roleSlug),
        createdAt: att.created_at,
        previousValue: null,
        newValue: att.file_name,
        reference: `${att.mime_type || 'file'} • ${att.file_name}`,
        status: 'success',
        metadata: null,
        attachment: {
          id: att.id,
          ticket_id: att.ticket_id,
          message_id: att.message_id || null,
          uploaded_by: att.uploaded_by,
          file_name: att.file_name,
          file_size_bytes: att.file_size_bytes,
          mime_type: att.mime_type,
          storage_path: att.storage_path || null,
          created_at: att.created_at,
        },
      });
    });

    // Sort newest first
    timeline.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const lastActivity = timeline[0] || null;
    const lastItSupportActivity =
      timeline.find((e) => e.actorRole === 'it_support') || null;

    return { timeline, lastActivity, lastItSupportActivity, resolvedUsers };
  } catch {
    return { timeline, lastActivity: null, lastItSupportActivity: null, resolvedUsers };
  }
}
