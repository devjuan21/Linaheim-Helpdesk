import React from 'react';
import { CheckCircle2, User } from 'lucide-react';
import { useHelpdesk } from '../../context/useHelpdesk';

export default function RequesterInfoSection() {
  const { userProfile } = useHelpdesk();

  return (
    <section
      aria-labelledby="requester-info-heading"
      className="pb-5 border-b border-gray-200"
    >
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <h2
          id="requester-info-heading"
          className="text-sm font-semibold text-gray-900"
        >
          Requester Information
        </h2>
        {userProfile ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Verified Employee
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Guest Requester
          </span>
        )}
      </div>

      {!userProfile ? (
        <p className="text-xs text-gray-500">
          Submitting request without linked employee credentials. Sign in via the account menu to auto-fill your details.
        </p>
      ) : (
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3">
          <div className="min-w-0">
            <dt className="text-xs text-gray-500">Full Name</dt>
            <dd className="text-sm font-medium text-gray-900 mt-0.5 truncate" title={userProfile.name}>
              {userProfile.name}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-gray-500">Email Address</dt>
            <dd className="text-sm font-medium text-gray-900 mt-0.5 truncate" title={userProfile.email}>
              {userProfile.email}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-gray-500">Department</dt>
            <dd className="text-sm font-medium text-gray-900 mt-0.5 truncate" title={userProfile.department}>
              {userProfile.department}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-gray-500">Company</dt>
            <dd className="text-sm font-medium text-gray-900 mt-0.5 truncate" title={userProfile.company || 'Linaheim'}>
              {userProfile.company || 'Linaheim'}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
