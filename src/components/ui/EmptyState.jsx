import React from 'react';

export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className = '',
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center p-8 sm:p-12 ${className}`}>
      {Icon && (
        <div className="w-11 h-11 rounded-[8px] bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-500 mb-3">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-[16px] font-semibold text-gray-900 mb-1">{title}</h3>
      {description && (
        <p className="text-[13px] text-gray-500 max-w-md mb-5">{description}</p>
      )}
      {action && (
        <div>
          {action}
        </div>
      )}
    </div>
  );
}
