import React from 'react';

export default function Card({
  children,
  className = '',
  title,
  subtitle,
  headerAction,
  noPadding = false,
  ...props
}) {
  return (
    <div
      className={`bg-white rounded-[8px] border border-gray-200 overflow-hidden ${className}`}
      {...props}
    >
      {(title || subtitle || headerAction) && (
        <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between flex-wrap gap-2 min-h-[68px]">
          <div>
            {title && <h3 className="text-[16px] font-semibold text-gray-900">{title}</h3>}
            {subtitle && <p className="text-[12px] text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          {headerAction && <div>{headerAction}</div>}
        </div>
      )}
      <div className={noPadding ? 'h-full flex flex-col flex-1' : 'p-5 flex-1 flex flex-col'}>
        {children}
      </div>
    </div>
  );
}
