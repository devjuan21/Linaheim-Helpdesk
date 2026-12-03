import React from 'react';

export default function FormField({
  id,
  label,
  required = false,
  hint,
  error,
  children,
  className = '',
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-gray-700 select-none"
        >
          {label}
          {required && <span className="text-[#ed1c24] ml-1" aria-hidden="true">*</span>}
        </label>
      )}

      {children}

      {hint && !error && (
        <p id={id ? `${id}-hint` : undefined} className="text-xs text-gray-500">
          {hint}
        </p>
      )}

      {error && (
        <p
          id={id ? `${id}-error` : undefined}
          role="alert"
          className="text-xs font-medium text-red-600 flex items-center gap-1"
        >
          <span className="w-1 h-1 rounded-full bg-red-600 inline-block" />
          {error}
        </p>
      )}
    </div>
  );
}
