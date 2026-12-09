import React from 'react';

export default function Input({
  id,
  type = 'text',
  value,
  onChange,
  placeholder,
  size = 'md',
  required = false,
  disabled = false,
  hasError = false,
  className = '',
  ...props
}) {
  const borderStyles = hasError
    ? 'border-red-300 text-red-900 placeholder-red-300 focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]'
    : 'border-gray-300 text-gray-900 placeholder-gray-400 focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]';

  const sizeStyles = {
    sm: 'h-9 px-2.5 text-xs',
    compact: 'h-9 px-2.5 text-xs',
    md: 'min-h-[38px] px-3 py-2 text-[14px]',
    lg: 'min-h-[42px] px-3.5 py-2.5 text-[14px]',
  };

  return (
    <input
      id={id}
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      required={required}
      disabled={disabled}
      aria-invalid={hasError ? 'true' : 'false'}
      aria-describedby={hasError && id ? `${id}-error` : undefined}
      className={`w-full bg-white border rounded-[6px] transition-colors focus:outline-none focus:ring-1 focus:ring-[#ed1c24] disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed ${sizeStyles[size] || sizeStyles.md} ${borderStyles} ${className}`}
      {...props}
    />
  );
}
