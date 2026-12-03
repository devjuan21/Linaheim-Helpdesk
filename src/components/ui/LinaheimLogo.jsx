import React from 'react';
import linaLogo from '../../assets/lina-logo.png';

export default function LinaheimLogo({
  className = '',
  collapsed = false,
  showText = true,
  imgSize = 'w-9 h-9',
}) {
  return (
    <div className={`flex items-center ${collapsed ? 'gap-0' : 'gap-2.5'} ${className}`}>
      {/* Official Linaheim Logo from assets */}
      <img
        src={linaLogo}
        alt="Linaheim Logo"
        className={`${imgSize} rounded-full object-contain shrink-0`}
      />

      {showText && (
        <div
          className={`flex flex-col leading-none whitespace-nowrap overflow-hidden sidebar-header-transition ${
            collapsed
              ? 'opacity-0 max-w-0 -translate-x-2 pointer-events-none'
              : 'opacity-100 max-w-[140px] translate-x-0'
          }`}
        >
          <span className="font-bold text-gray-900 tracking-tight text-lg">
            Linaheim
          </span>
          <span className="text-[10px] font-semibold text-[#ed1c24] tracking-wider uppercase mt-0.5">
            IT Helpdesk
          </span>
        </div>
      )}
    </div>
  );
}

