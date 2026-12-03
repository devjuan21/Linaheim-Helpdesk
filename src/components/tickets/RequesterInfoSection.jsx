import React from 'react';
import { UserCheck, User } from 'lucide-react';
import { useHelpdesk } from '../../context/useHelpdesk';

export default function RequesterInfoSection() {
  const { userProfile } = useHelpdesk();

  return (
    <div className="bg-gray-50/70 border border-gray-200 rounded-[8px] p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-gray-500" />
          <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
            Requester Identity
          </h4>
        </div>
        <span className="text-[11px] text-gray-500 font-medium bg-gray-200/60 px-2 py-0.5 rounded">
          {userProfile ? 'Verified Employee' : 'Guest Requester'}
        </span>
      </div>

      {!userProfile ? (
        <div className="flex items-center justify-between p-3 bg-white border border-gray-200 rounded-lg text-xs text-gray-600">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div>
              <p className="font-semibold text-gray-800">Guest Requester</p>
              <p className="text-[11px] text-gray-400">Submitting request without linked employee credentials</p>
            </div>
          </div>
          <span className="hidden sm:inline-block text-[11px] text-gray-400">
            Sign in via account menu to auto-fill
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <span className="text-gray-500 block">Full Name</span>
            <span className="font-semibold text-gray-900 mt-0.5 block truncate">
              {userProfile.name}
            </span>
          </div>
          <div>
            <span className="text-gray-500 block">Email Address</span>
            <span className="font-semibold text-gray-900 mt-0.5 block truncate">
              {userProfile.email}
            </span>
          </div>
          <div>
            <span className="text-gray-500 block">Department</span>
            <span className="font-semibold text-gray-900 mt-0.5 block truncate">
              {userProfile.department}
            </span>
          </div>
          <div>
            <span className="text-gray-500 block">Company</span>
            <span className="font-semibold text-gray-900 mt-0.5 block truncate">
              {userProfile.company || 'Linaheim'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
