/**
 * Linaheim IT Helpdesk - Categories and Configuration
 * Stores ticket categories, subcategories, priorities, and attachment rules.
 */

export const TICKET_CATEGORIES = {
  Hardware: [
    "Computer Won't Turn On",
    'Slow Computer',
    'Keyboard or Mouse Issue',
    'Monitor Issue',
    'Other Hardware Issue',
  ],
  Software: [
    'Application Error',
    'Software Installation',
    'Application Not Responding',
    'Software Update',
    'Other Software Issue',
  ],
  'Network/Internet': [
    'No Internet Connection',
    'Slow Internet',
    'Wi-Fi Connection',
    'Network Access',
    'Other Network Issue',
  ],
  'Email/Outlook': [
    'Cannot Send Email',
    'Cannot Receive Email',
    "Outlook Won't Open",
    'Email Account Access',
    'Other Email Issue',
  ],
  'Account/Access': [
    'Profile Information Update',
    'Password or Login Issue',
    'Account Locked',
    'Access Permission',
    'New System Access',
    'Other Account Issue',
  ],
  'Account / Profile Information Update': [
    'Profile Information Update',
    'Name Correction',
    'Department / Company Change',
    'Contact Information Update',
    'Other Profile Update',
  ],
  Printer: [
    'Printer Offline',
    'Paper Jam',
    'Nothing Prints',
    'Poor Print Quality',
    'Other Printer Issue',
  ],
  'System/Application': [
    'System Error',
    'Application Access',
    'System Performance',
    'Unexpected Behavior',
    'Other System Issue',
  ],
  Other: [
    'General IT Issue',
  ],
};

export const CATEGORY_OPTIONS = Object.keys(TICKET_CATEGORIES);

export function getSubcategoriesForCategory(category) {
  if (!category || !TICKET_CATEGORIES[category]) {
    return [];
  }
  return TICKET_CATEGORIES[category];
}

export const TICKET_TYPES = [
  {
    value: 'Request',
    label: 'Request',
    description: 'Request IT services, software installation, access, hardware, or configuration.',
  },
  {
    value: 'Incident',
    label: 'Incident',
    description: 'Report an unexpected IT issue or disruption affecting normal work.',
  },
  {
    value: 'Event',
    label: 'Event',
    description: 'Coordinate an operational IT event, scheduled activity, or planned maintenance.',
  },
];

export const TICKET_TYPE_VALUES = TICKET_TYPES.map((t) => t.value);

export const SUPPORT_LEVELS = [
  {
    value: 'L1',
    label: 'Level 1 (L1)',
    shortLabel: 'L1',
    description: 'First-line troubleshooting, triage, and resolution.',
  },
  {
    value: 'L2',
    label: 'Level 2 (L2)',
    shortLabel: 'L2',
    description: 'Advanced investigation and escalated issue resolution.',
  },
];

export const SUPPORT_LEVEL_VALUES = SUPPORT_LEVELS.map((l) => l.value);

const PREFIX_TO_TICKET_TYPE = {
  'REQ-': 'Request',
  'INC-': 'Incident',
  'EVT-': 'Event',
};

/**
 * Resolves the canonical Ticket Type ('Request' | 'Incident' | 'Event') from
 * the stored ticket_type or an unambiguous ticket_number prefix (REQ-/INC-/EVT-).
 * Returns null for legacy unclassified tickets (e.g. TKT-xxxxxx with NULL type).
 */
export function resolveTicketType(ticketType, ticketNumber = null) {
  const cleanType = typeof ticketType === 'string' ? ticketType.trim() : '';
  if (cleanType === 'Request' || cleanType === 'Incident' || cleanType === 'Event') {
    return cleanType;
  }
  const cleanNumber = typeof ticketNumber === 'string' ? ticketNumber.trim().toUpperCase() : '';
  for (const [prefix, mappedType] of Object.entries(PREFIX_TO_TICKET_TYPE)) {
    if (cleanNumber.startsWith(prefix)) {
      return mappedType;
    }
  }
  return null;
}

export const TICKET_PRIORITIES = [
  {
    value: 'Low',
    label: 'Low',
    description: 'Minor issue with limited impact on daily tasks.',
  },
  {
    value: 'Medium',
    label: 'Medium',
    description: 'Issue affecting normal work, but with an available workaround.',
  },
  {
    value: 'High',
    label: 'High',
    description: 'Significant disruption to critical daily work activities.',
  },
  {
    value: 'Critical',
    label: 'Critical',
    description: 'Severe disruption requiring immediate emergency attention.',
  },
];

export const TICKET_STATUSES = [
  'New',
  'In Progress',
  'Pending Resolution',
  'Resolved',
  'Reopened',
];

export const ATTACHMENT_CONFIG = {
  maxFileSize: 10 * 1024 * 1024, // 10 MB per file limit (matches ticket-attachments bucket)
  maxFileSizeLabel: '10 MB',
  supportedExtensions: [
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'pdf',
    'doc',
    'docx',
    'xls',
    'xlsx',
    'txt',
    'csv',
  ],
  acceptMimeString: '.png,.jpg,.jpeg,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv',
};
