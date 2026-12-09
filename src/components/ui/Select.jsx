import React from 'react';
import { ChevronDown } from 'lucide-react';

export default function Select({
  id,
  value,
  onChange,
  options = [],
  placeholder = 'Select an option',
  size = 'md',
  required = false,
  disabled = false,
  hasError = false,
  className = '',
  containerClassName = '',
  ...props
}) {
  const borderStyles = hasError
    ? 'border-red-300 text-red-900 focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]'
    : 'border-gray-300 text-gray-900 focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]';

  const sizeStyles = {
    sm: 'h-9 px-2.5 py-0 pr-8 text-xs font-medium',
    compact: 'h-9 px-2.5 py-0 pr-8 text-xs font-medium',
    md: 'min-h-[38px] px-3 py-2 pr-10 text-[14px]',
    lg: 'min-h-[42px] px-3.5 py-2.5 pr-10 text-[14px]',
  };

  const iconRight = size === 'sm' || size === 'compact' ? 'pr-2.5' : 'pr-3';
  const iconSize = size === 'sm' || size === 'compact' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <div className={`relative ${containerClassName}`}>
      <select
        id={id}
        value={value}
        onChange={onChange}
        required={required}
        disabled={disabled}
        aria-invalid={hasError ? 'true' : 'false'}
        aria-describedby={hasError && id ? `${id}-error` : undefined}
        className={`w-full appearance-none bg-white border rounded-[6px] transition-colors focus:outline-none focus:ring-1 focus:ring-[#ed1c24] disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed cursor-pointer ${sizeStyles[size] || sizeStyles.md} ${borderStyles} ${className}`}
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
      <div className={`pointer-events-none absolute inset-y-0 right-0 flex items-center ${iconRight} text-gray-400`}>
        <ChevronDown className={iconSize} aria-hidden="true" />
      </div>
    </div>
  );
}
