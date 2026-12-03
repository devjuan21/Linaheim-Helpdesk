import React from 'react';
import { User, Mail, Shield } from 'lucide-react';

export default function ActorInformation({ actor }) {
  if (!actor) return null;

  return (
    <section className="p-4 bg-white border border-gray-200 rounded-lg space-y-3.5">
      <div className="flex items-center justify-between border-b border-gray-100 pb-2">
        <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
          <User className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
          <span>Actor Information</span>
        </h4>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-gray-100 text-gray-800 border border-gray-200">
          <Shield className="w-3 h-3 text-gray-500" aria-hidden="true" />
          {actor.roleLabel}
        </span>
      </div>

      <div className="flex items-center gap-3">
        {actor.avatarUrl ? (
          <img
            src={actor.avatarUrl}
            alt={actor.fullName}
            className="w-10 h-10 rounded-full object-cover border border-gray-200 shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-red-50 text-[#ed1c24] border border-red-200 flex items-center justify-center text-xs font-bold shrink-0">
            {actor.initials}
          </div>
        )}
        <div className="min-w-0">
          <div className="text-sm font-bold text-gray-900 truncate">{actor.fullName}</div>
          <div className="text-xs text-gray-500 flex items-center gap-1 truncate">
            <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{actor.email || 'No email recorded'}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
        <div>
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
            Employee ID
          </span>
          <span className="text-gray-900 font-mono">
            {actor.employeeId || 'Not recorded'}
          </span>
        </div>
        <div>
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">
            User Account ID
          </span>
          <span className="text-gray-900 font-mono break-all">
            {actor.id || 'System / Trigger'}
          </span>
        </div>
      </div>
    </section>
  );
}
