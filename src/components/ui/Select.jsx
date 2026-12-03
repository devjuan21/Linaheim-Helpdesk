import React from 'react';
import { ChevronDown } from 'lucide-react';

export default function Select({
  id,
  value,
  onChange,
  options = [],
  placeholder = 'Select an option',
  required = false,
  disabled = false,
  hasError = false,
  className = '',
  ...props
}) {
  const borderStyles = hasError
    ? 'border-red-300 text-red-900 focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]'
    : 'border-gray-300 text-gray-900 focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]';

  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={onChange}
        required={required}
        disabled={disabled}
        aria-invalid={hasError ? 'true' : 'false'}
        aria-describedby={hasError && id ? `${id}-error` : undefined}
        className={`w-full min-h-[38px] appearance-none px-3 py-2 pr-10 text-[14px] bg-white border rounded-[6px] transition-colors focus:outline-none focus:ring-1 focus:ring-[#ed1c24] disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed cursor-pointer ${borderStyles} ${className}`}
        {...props}
      >
        {placeholder && (
          <option value="" disabled={required}>
            {placeholder}
          </option>
        )}
        {options.map((opt) => {
          const val = typeof opt === 'string' ? opt : opt.value;
          const lbl = typeof opt === 'string' ? opt : opt.label;
          return (
            <option key={val} value={val}>
              {lbl}
            </option>
          );
        })}
      </select>
      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400">
        <ChevronDown className="w-4 h-4" aria-hidden="true" />
      </div>
    </div>
  );
}
