import React from 'react';

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  type = 'button',
  disabled = false,
  isLoading = false,
  icon: Icon,
  className = '',
  onClick,
  ...props
}) {
  const baseStyles = 'inline-flex items-center justify-center font-semibold rounded-[6px] transition-colors duration-150 ease-out cursor-pointer active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none select-none';

  const sizeStyles = {
    xs: 'px-2 py-1 text-[11px] font-medium gap-1 min-h-[26px] leading-tight',
    compact: 'px-2 py-1 text-[11px] font-medium gap-1 min-h-[26px] leading-tight',
    sm: 'px-3 py-1.5 text-[13px] gap-1.5 min-h-[34px]',
    md: 'px-4 py-2 text-[14px] gap-2 min-h-[38px]',
    lg: 'px-5 py-2.5 text-[14px] gap-2 min-h-[42px]',
  };

  const variantStyles = {
    primary: 'bg-[#ed1c24] text-white hover:bg-[#c1121f] active:bg-[#a50f1a] focus-visible:ring-[#ed1c24]',
    secondary: 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50 active:bg-gray-100 focus-visible:ring-gray-400',
    outline: 'bg-transparent text-[#ed1c24] border border-[#ed1c24] hover:bg-red-50 active:bg-red-100 focus-visible:ring-[#ed1c24]',
    ghost: 'bg-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900 active:bg-gray-200 focus-visible:ring-gray-300',
    danger: 'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 focus-visible:ring-red-600',
    dangerOutline: 'bg-white text-[#c1121f] border border-red-200 hover:bg-red-50 active:bg-red-100 focus-visible:ring-[#ed1c24]',
  };

  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading ? 'true' : undefined}
      onClick={onClick}
      className={`${baseStyles} ${sizeStyles[size] || sizeStyles.md} ${variantStyles[variant] || variantStyles.primary} ${className}`}
      {...props}
    >
      {isLoading ? (
        <span
          aria-hidden="true"
          className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-1.5"
        />
      ) : Icon ? (
        <Icon
          aria-hidden="true"
          className={
            size === 'xs' || size === 'compact'
              ? 'w-3 h-3 shrink-0'
              : size === 'sm'
              ? 'w-3.5 h-3.5 shrink-0'
              : size === 'lg'
              ? 'w-5 h-5 shrink-0'
              : 'w-4 h-4 shrink-0'
          }
        />
      ) : null}
      {children}
    </button>
  );
}
