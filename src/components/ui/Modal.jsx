import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

const SIZE_CLASSES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
};

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle = null,
  children,
  footer = null,
  size = null,
  className = '',
}) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    previousFocusRef.current = document.activeElement;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onCloseRef.current) {
        onCloseRef.current();
      }
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.requestAnimationFrame(() => {
      if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
        dialogRef.current.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const resolvedMaxWidth = className || SIZE_CLASSES[size] || 'max-w-md';

  return (
    <div className="fixed inset-0 z-50 overflow-hidden p-2 sm:p-4 md:p-6 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-gray-900/50 backdrop-blur-xs transition-opacity"
        onClick={() => onCloseRef.current && onCloseRef.current()}
        aria-hidden="true"
      />

      {/* Modal Dialog Card (3-Region Flex-Column Layout: Header, Scrollable Main, Sticky Footer) */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative z-10 w-full ${resolvedMaxWidth} max-h-[90dvh] min-h-0 flex flex-col bg-white shadow-lg rounded-[8px] border border-gray-200 text-left transition-all overflow-hidden focus:outline-none`}
      >
        {/* 1. Header (Fixed / Non-scrolling) */}
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-4 sm:pb-3.5 border-b border-gray-200 shrink-0 bg-white">
          <div className="min-w-0 flex-1">
            <h3
              id={titleId}
              className="text-[18px] font-semibold text-gray-900 tracking-tight truncate"
            >
              {title}
            </h3>
            {subtitle && (
              <p className="text-[12px] text-gray-500 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCloseRef.current && onCloseRef.current()}
            className="p-2 -mr-1 rounded-[6px] text-gray-400 hover:text-gray-700 hover:bg-gray-100 active:scale-95 transition-all shrink-0 cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2. Main Content (Independently Scrollable) */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5">
          {children}
        </div>

        {/* 3. Optional Footer (Fixed / Non-scrolling) */}
        {footer && (
          <div className="px-4 py-3 sm:px-6 sm:py-3.5 border-t border-gray-100 bg-gray-50/60 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
