import React, { useState, useMemo, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  PlusCircle,
  Search,
  Filter,
  X,
  ArrowUpDown,
  Ticket,
  Inbox
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import StatusBadge from '../../components/ui/StatusBadge';
import PriorityBadge from '../../components/ui/PriorityBadge';
import TicketTypeBadge from '../../components/ui/TicketTypeBadge';
import AnimatedNumber from '../../components/ui/AnimatedNumber';
import { useHelpdesk } from '../../context/useHelpdesk';
import {
  CATEGORY_OPTIONS,
  TICKET_STATUSES,
  TICKET_PRIORITIES,
  TICKET_TYPE_VALUES,
} from '../../data/categories';
import TicketDetailDrawer from '../../components/tickets/TicketDetailDrawer';

export default function MyTickets() {
  const { tickets, metrics, refreshUserTickets } = useHelpdesk();
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFromQuery = searchParams.get('status');

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState(
    statusFromQuery && TICKET_STATUSES.includes(statusFromQuery) ? statusFromQuery : 'All'
  );
  const [selectedPriority, setSelectedPriority] = useState('All');
  const [selectedTicketType, setSelectedTicketType] = useState('All');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'oldest' | 'updated'

  useEffect(() => {
    if (statusFromQuery && TICKET_STATUSES.includes(statusFromQuery)) {
      setSelectedStatus(statusFromQuery);
    } else if (!statusFromQuery) {
      setSelectedStatus('All');
    }
  }, [statusFromQuery]);

  // Open target ticket in side panel when navigated from a notification (?openTicket=<id>)
  useEffect(() => {
    const openTicketId = searchParams.get('openTicket');
    if (!openTicketId) return;

    if (searchQuery || selectedStatus !== 'All' || selectedPriority !== 'All' || selectedTicketType !== 'All' || selectedCategory !== 'All') {
      setSearchQuery('');
      setSelectedStatus('All');
      setSelectedPriority('All');
      setSelectedTicketType('All');
      setSelectedCategory('All');
    }

    setSelectedTicketId(openTicketId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('openTicket');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, searchQuery, selectedStatus, selectedPriority, selectedTicketType, selectedCategory, setSearchParams]);

  // Summary counts configuration
  const summaryCounters = [
    { label: 'Total', count: metrics.total },
    { label: 'New', count: metrics.new },
    { label: 'In Progress', count: metrics.inProgress },
    { label: 'Pending Resolution', count: metrics.pendingResolution ?? 0 },
    { label: 'Resolved', count: metrics.resolved },
  ];

  // Reset all filters
  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedStatus('All');
    setSelectedPriority('All');
    setSelectedTicketType('All');
    setSelectedCategory('All');
    setSortBy('newest');
    if (searchParams.has('status')) {
      setSearchParams({});
    }
  };

  const isFiltered =
    Boolean(searchQuery.trim()) ||
    selectedStatus !== 'All' ||
    selectedPriority !== 'All' ||
    selectedTicketType !== 'All' ||
    selectedCategory !== 'All';

  // Filtered and Sorted Tickets
  const processedTickets = useMemo(() => {
    let result = [...tickets];

    // 1. Search by Ticket ID, Ticket Type, Category, or Description (case-insensitive, trimmed)
    const query = searchQuery.trim().toLowerCase();
    if (query) {
      result = result.filter((t) => {
        const idMatch =
          t.id?.toLowerCase().includes(query) ||
          t.ticketId?.toLowerCase().includes(query) ||
          t.ticket_number?.toLowerCase().includes(query) ||
          t.ticketNumber?.toLowerCase().includes(query);
        const typeMatch = (t.ticketType || t.ticket_type || 'Unclassified').toLowerCase().includes(query);
        const categoryMatch = (t.category || '').toLowerCase().includes(query);
        const descriptionMatch = t.description?.toLowerCase().includes(query);
        return Boolean(idMatch || typeMatch || categoryMatch || descriptionMatch);
      });
    }

    // 2. Status filter
    if (selectedStatus !== 'All') {
      result = result.filter((t) => t.status === selectedStatus);
    }

    // 3. Priority filter
    if (selectedPriority !== 'All') {
      result = result.filter((t) => t.priority === selectedPriority);
    }

    // 3.5. Ticket Type filter
    if (selectedTicketType !== 'All') {
      if (selectedTicketType === 'Unclassified') {
        result = result.filter((t) => !(t.ticketType || t.ticket_type));
      } else {
        result = result.filter((t) => (t.ticketType || t.ticket_type) === selectedTicketType);
      }
    }

    // 4. Category filter
    if (selectedCategory !== 'All') {
      result = result.filter((t) => t.category === selectedCategory);
    }

    // 5. Sorting by actual dates
    result.sort((a, b) => {
      const dateA = new Date(a.createdAt || 0).getTime();
      const dateB = new Date(b.createdAt || 0).getTime();
      const updateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const updateB = new Date(b.updatedAt || b.createdAt || 0).getTime();

      if (sortBy === 'newest') return dateB - dateA;
      if (sortBy === 'oldest') return dateA - dateB;
      if (sortBy === 'updated') return updateB - updateA;
      return 0;
    });

    return result;
  }, [tickets, searchQuery, selectedStatus, selectedPriority, selectedTicketType, selectedCategory, sortBy]);

  // Date formatting helper
  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="space-y-6">
      {/* Ticket Metric Counters Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {summaryCounters.map((item) => (
          <div
            key={item.label}
            className="bg-white border border-gray-200 rounded-[8px] p-3 shadow-xs flex items-center justify-between"
          >
            <span className="text-xs font-medium text-gray-500">{item.label}</span>
            <span className="text-lg font-bold text-gray-900 tabular-nums">
              <AnimatedNumber value={item.count} />
            </span>
          </div>
        ))}
      </div>

      {/* Main Ticket Interface */}
      <Card noPadding>
        {/* Search, Filter, and Sort Controls (Always accessible) */}
        <div className="p-4 border-b border-gray-100 bg-gray-50/50 space-y-3">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            {/* Search Input */}
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                <Search className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by ticket ID, subject, or description..."
                className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-gray-300 rounded-lg shadow-xs focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24] transition-colors"
                aria-label="Search tickets"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600"
                  aria-label="Clear search text"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Sorting Dropdown */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-gray-500 flex items-center gap-1">
                <ArrowUpDown className="w-3.5 h-3.5" />
                Sort:
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 shadow-xs focus:outline-none focus:border-[#ed1c24] cursor-pointer"
                aria-label="Sort tickets"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="updated">Recently Updated</option>
              </select>
            </div>

            <Link to="/create-ticket" className="shrink-0">
              <Button variant="primary" icon={PlusCircle} size="sm">
                Create Ticket
              </Button>
            </Link>
          </div>

          {/* Filter Selectors Bar */}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <div className="flex items-center gap-1.5 text-gray-500 mr-1 font-medium">
              <Filter className="w-3.5 h-3.5" />
              <span>Filters:</span>
            </div>

            {/* Status Filter */}
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-xs text-gray-700 shadow-xs focus:outline-none focus:border-[#ed1c24] cursor-pointer"
              aria-label="Filter by status"
            >
              <option value="All">All Statuses</option>
              {TICKET_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>

            {/* Priority Filter */}
            <select
              value={selectedPriority}
              onChange={(e) => setSelectedPriority(e.target.value)}
              className="bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-xs text-gray-700 shadow-xs focus:outline-none focus:border-[#ed1c24] cursor-pointer"
              aria-label="Filter by priority"
            >
              <option value="All">All Priorities</option>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>

            {/* Ticket Type Filter */}
            <select
              value={selectedTicketType}
              onChange={(e) => setSelectedTicketType(e.target.value)}
              className="bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-xs text-gray-700 shadow-xs focus:outline-none focus:border-[#ed1c24] cursor-pointer"
              aria-label="Filter by ticket type"
            >
              <option value="All">All Types</option>
              {TICKET_TYPE_VALUES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
              <option value="Unclassified">Unclassified</option>
            </select>

            {/* Category Filter */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-white border border-gray-300 rounded-md px-2.5 py-1.5 text-xs text-gray-700 shadow-xs focus:outline-none focus:border-[#ed1c24] cursor-pointer"
              aria-label="Filter by category"
            >
              <option value="All">All Categories</option>
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            {/* Clear Filters Action (Single button when filters are active) */}
            {isFiltered && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-gray-600 bg-gray-200/70 hover:bg-gray-200 active:scale-95 transition-all cursor-pointer"
                title="Reset all search and filter criteria"
              >
                <X className="w-3.5 h-3.5" />
                Clear Filters
              </button>
            )}
          </div>
        </div>

        {/* Content Area: Handling the 3 distinct Empty States and Real Records */}
        {tickets.length === 0 ? (
          /* Empty State 1: No tickets available */
          <EmptyState
            icon={Inbox}
            title="No tickets available."
            description="When you submit a technical support request, it will appear here with live progress, priority tracking, and technician updates."
            action={
              <Link to="/create-ticket">
                <Button variant="primary" icon={PlusCircle}>
                  Create Ticket
                </Button>
              </Link>
            }
          />
        ) : processedTickets.length === 0 ? (
          /* Empty State 2 & 3: Filter or Search yielded 0 results */
          <EmptyState
            icon={Ticket}
            title={
              searchQuery.trim()
                ? 'No tickets match your search'
                : 'No tickets match the selected filters'
            }
            description={
              searchQuery.trim()
                ? `No ticket records were found matching "${searchQuery}". Please check your spelling or clear the filter criteria.`
                : 'No ticket records match the active status, priority, or category filters. Try clearing or expanding your filters.'
            }
            action={
              <Button variant="secondary" onClick={handleClearFilters}>
                Clear Filters
              </Button>
            }
          />
        ) : (
          <div>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50/80 text-gray-500 text-xs font-semibold uppercase tracking-wider border-b border-gray-100">
                  <tr>
                    <th scope="col" className="px-5 py-3">Ticket ID</th>
                    <th scope="col" className="px-5 py-3">Ticket Type</th>
                    <th scope="col" className="px-5 py-3">Category</th>
                    <th scope="col" className="px-5 py-3">Category</th>
                    <th scope="col" className="px-5 py-3">Priority</th>
                    <th scope="col" className="px-5 py-3">Status</th>
                    <th scope="col" className="px-5 py-3">Created</th>
                    <th scope="col" className="px-5 py-3">Last Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {processedTickets.map((t) => (
                    <tr
                      key={t.id}
                      tabIndex={0}
                      onClick={() => setSelectedTicketId(t.uuid || t.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTicketId(t.uuid || t.id);
                        }
                      }}
                      className="hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                    >
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-gray-700">
                        {t.id}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <TicketTypeBadge type={t.ticketType || t.ticket_type} ticketNumber={t.id} />
                      </td>
                      <td className="px-5 py-3.5 text-xs text-gray-600">
                        {t.category}
                        {t.subcategory && (
                          <span className="text-gray-400 block text-[11px] truncate">
                            {t.subcategory}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <PriorityBadge priority={t.priority} />
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={t.status} />
                      </td>
                      <td className="px-5 py-3.5 text-xs text-gray-500 whitespace-nowrap">
                        {formatDate(t.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-gray-500 whitespace-nowrap">
                        {formatDate(t.updatedAt || t.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List View */}
            <div className="md:hidden divide-y divide-gray-100">
              {processedTickets.map((t) => (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedTicketId(t.uuid || t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTicketId(t.uuid || t.id);
                    }
                  }}
                  className="p-4 space-y-2.5 hover:bg-gray-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] focus:bg-red-50/40"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-gray-700">
                      {t.id}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <TicketTypeBadge type={t.ticketType || t.ticket_type} ticketNumber={t.id} />
                      <PriorityBadge priority={t.priority} />
                      <StatusBadge status={t.status} />
                    </div>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold text-gray-900 leading-snug">
                      {t.ticketType || t.ticket_type || 'Unclassified'}
                    </h4>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {t.category} {t.subcategory && `• ${t.subcategory}`}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs text-gray-400 pt-1 border-t border-gray-50">
                    <span>Created: {formatDate(t.createdAt)}</span>
                    <span>Updated: {formatDate(t.updatedAt || t.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <TicketDetailDrawer
        isOpen={Boolean(selectedTicketId)}
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onTicketUpdated={() => refreshUserTickets && refreshUserTickets()}
      />
    </div>
  );
}
