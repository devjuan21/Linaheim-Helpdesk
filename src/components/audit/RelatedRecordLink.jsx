import React from 'react';
import { ExternalLink, AlertCircle } from 'lucide-react';
import Button from '../ui/Button';

export default function RelatedRecordLink({
  navTarget,
  isLoading,
  onNavigate,
}) {
  if (!navTarget) return null;

  if (navTarget.available) {
    return (
      <Button
        type="button"
        variant="primary"
        size="sm"
        icon={ExternalLink}
        onClick={onNavigate}
        className="w-full sm:w-auto min-h-[38px] bg-[#ed1c24] hover:bg-[#c1121f]"
      >
        {navTarget.label}
      </Button>
    );
  }

  if (navTarget.reason && !isLoading) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-gray-600">
        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
        <span>{navTarget.reason}</span>
      </span>
    );
  }

  return null;
}
