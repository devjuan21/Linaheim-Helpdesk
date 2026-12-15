import React, { createContext, useContext, useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { Check, X, Info, CheckCircle2, AlertCircle, AlertTriangle, Bell } from 'lucide-react';

export const ToastContext = createContext(null);

const DEFAULT_DURATION = 4000;

function ToastCard({ toast, onDismiss }) {
  const duration = toast.duration;
  const [remaining, setRemaining] = useState(duration || 0);
  const timerRef = useRef(null);
  const startTimeRef = useRef(Date.now());

  const handleDismiss = useCallback(() => {
    onDismiss(toast.id);
  }, [onDismiss, toast.id]);

  const pauseTimer = useCallback(() => {
    if (!duration) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      const elapsed = Date.now() - startTimeRef.current;
      setRemaining((prev) => Math.max(prev - elapsed, 100));
    }
  }, [duration]);

  const resumeTimer = useCallback(() => {
    if (!duration) return;
    startTimeRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      handleDismiss();
    }, remaining);
  }, [duration, handleDismiss, remaining]);

  useEffect(() => {
    if (!duration) return;
    startTimeRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      handleDismiss();
    }, duration);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [duration, handleDismiss]);

  // Visual configuration matching exact reference image specifications:
  // - Success: leaf/forest green border (#387a23) on soft mint (#e9f3e8)
  // - Error: deep crimson border (#c93026 / #ed1c24 brand) on soft blush (#f8e9e9)
  // - Warning: warm golden amber border (#e9c141) on soft cream (#fcf9e9)
  // - Info / Informational: royal blue border (#3664dd) on soft azure (#ecf0fc)
  const config = {
    success: {
      title: 'Success',
      borderLeft: 'border-l-[#387a23]',
      bgColor: 'bg-[#e9f3e8]',
      iconBg: 'bg-[#387a23]',
      icon: CheckCircle2,
      renderIcon: () => <Check className="w-3.5 h-3.5 text-white stroke-[3.5]" />,
    },
    error: {
      title: 'Error',
      borderLeft: 'border-l-[#c93026]',
      bgColor: 'bg-[#f8e9e9]',
      iconBg: 'bg-[#c93026]',
      icon: AlertCircle,
      renderIcon: () => <X className="w-3.5 h-3.5 text-white stroke-[3.5]" />,
    },
    warning: {
      title: 'Warning',
      borderLeft: 'border-l-[#e9c141]',
      bgColor: 'bg-[#fcf9e9]',
      iconBg: 'bg-[#e9c141]',
      icon: AlertTriangle,
      renderIcon: () => (
        <span className="text-white font-black text-xs leading-none select-none font-sans">!</span>
      ),
    },
    brand: {
      title: 'Helpdesk Alert',
      borderLeft: 'border-l-[#ed1c24]',
      bgColor: 'bg-[#fef2f2]',
      iconBg: 'bg-[#ed1c24]',
      icon: Bell,
      renderIcon: () => <Bell className="w-3.5 h-3.5 text-white stroke-[2.5]" />,
    },
    info: {
      title: 'Informational',
      borderLeft: 'border-l-[#3664dd]',
      bgColor: 'bg-[#ecf0fc]',
      iconBg: 'bg-[#3664dd]',
      icon: Info,
      renderIcon: () => (
        <span className="text-white font-bold text-xs leading-none select-none font-serif italic">i</span>
      ),
    },
  }[toast.type] || {
    title: 'Informational',
    borderLeft: 'border-l-[#3664dd]',
    bgColor: 'bg-[#ecf0fc]',
    iconBg: 'bg-[#3664dd]',
    icon: Info,
    renderIcon: () => (
      <span className="text-white font-bold text-xs leading-none select-none font-serif italic">i</span>
    ),
  };

  const isClickable = typeof toast.onAction === 'function';

  const handleCardActivate = () => {
    if (!isClickable) return;
    toast.onAction();
    handleDismiss();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-toast-surface={toast.type || 'info'}
      tabIndex={isClickable ? 0 : undefined}
      onClick={isClickable ? handleCardActivate : undefined}
      onKeyDown={
        isClickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleCardActivate();
              }
            }
          : undefined
      }
      onMouseEnter={pauseTimer}
      onMouseLeave={resumeTimer}
      className={`pointer-events-auto box-border ${config.bgColor} ${config.borderLeft} border-l-[5px] sm:border-l-[6px] rounded-[4px] shadow-[0_4px_14px_rgba(0,0,0,0.12),0_2px_4px_rgba(0,0,0,0.06)] relative overflow-hidden transition-all duration-200 animate-in slide-in-from-top-2 fade-in w-[calc(100vw-32px)] sm:w-[360px] lg:w-[380px] max-w-[380px] shrink-0 ${
        isClickable ? 'cursor-pointer hover:brightness-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]' : ''
      }`}
    >
      <div className="p-3.5 sm:p-4 flex items-start gap-3 sm:gap-3.5">
        {/* Circular Solid Icon with White Glyph */}
        <div
          className={`w-6 h-6 rounded-full ${config.iconBg} flex items-center justify-center shrink-0 mt-0.5 shadow-xs`}
        >
          {config.renderIcon()}
        </div>

        {/* Message Beside Icon */}
        <div className="flex-1 min-w-0 pr-6">
          <h5 className="text-[14px] font-bold text-gray-900 leading-tight mb-1 tracking-tight">
            {toast.title || config.title}
          </h5>
          <p className="text-xs sm:text-sm font-normal text-gray-800 leading-snug break-words">
            {toast.message}
          </p>
          {typeof toast.onAction === 'function' && (
            <div className="mt-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toast.onAction();
                  handleDismiss();
                }}
                className="inline-flex items-center px-2.5 py-1 rounded-[5px] bg-[#ed1c24] hover:bg-[#c1121f] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {toast.actionLabel || 'View'}
              </button>
            </div>
          )}
        </div>

        {/* Top-Right Close Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleDismiss();
          }}
          className="absolute top-3 right-3 text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-[#ffffff] transition-colors p-1 cursor-pointer rounded shrink-0"
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4 stroke-[2.5]" />
        </button>
      </div>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message, type = 'info', duration, options = {}) => {
    if (!message) return null;
    const normalizedMsg = String(message).trim();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    // Auto-dismissal logic matching reference behavior:
    // - Success toasts auto-dismiss after duration (default 4000ms).
    // - Error, Warning, and Informational toasts remain until dismissed by the user
    //   unless an explicit numeric duration is passed by the caller.
    let effectiveDuration;
    if (typeof duration === 'number') {
      effectiveDuration = duration;
    } else if (duration === null || duration === 0) {
      effectiveDuration = null;
    } else {
      effectiveDuration = type === 'success' ? DEFAULT_DURATION : null;
    }

    const newToast = {
      id,
      message: normalizedMsg,
      type,
      duration: effectiveDuration,
      title: options.title || null,
      actionLabel: options.actionLabel || null,
      onAction: options.onAction || null,
      dedupeKey: options.dedupeKey || null,
    };
    setToasts((prev) => {
      // Prevent duplicate or repeated active notifications with identical dedupeKey or type + message
      const alreadyActive = prev.some(
        (t) =>
          (newToast.dedupeKey && t.dedupeKey === newToast.dedupeKey) ||
          (t.type === type && String(t.message).trim() === normalizedMsg && !newToast.dedupeKey)
      );
      if (alreadyActive) return prev;
      return [...prev, newToast];
    });
    return id;
  }, []);

  const toast = useMemo(() => {
    const fn = (message, type = 'info', duration, options = {}) => {
      if (typeof message === 'object' && message !== null) {
        return showToast(message.message, message.type || 'info', message.duration, {
          title: message.title,
          actionLabel: message.actionLabel,
          onAction: message.onAction,
          dedupeKey: message.dedupeKey,
        });
      }
      return showToast(message, type, duration, options);
    };

    fn.success = (msg, duration) => showToast(msg, 'success', duration);
    fn.error = (msg, duration) => showToast(msg, 'error', duration);
    fn.warning = (msg, duration) => showToast(msg, 'warning', duration);
    fn.info = (msg, duration) => showToast(msg, 'info', duration);

    return fn;
  }, [showToast]);

  return (
    <ToastContext.Provider value={{ toast, showToast, dismissToast, toasts }}>
      {children}

      {/* Floating Toast Notification Container (Fixed Top-Right, 16px edge spacing) */}
      <aside
        aria-label="Notifications"
        className="fixed top-4 right-4 z-[9999] flex flex-col gap-3 pointer-events-none items-end w-[calc(100vw-32px)] sm:w-[360px] lg:w-[380px] max-w-[380px]"
      >
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} onDismiss={dismissToast} />
        ))}
      </aside>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    // Graceful fallback for components rendered without provider in isolated tests
    const noopToast = () => null;
    noopToast.success = () => null;
    noopToast.error = () => null;
    noopToast.warning = () => null;
    noopToast.info = () => null;
    return {
      toast: noopToast,
      showToast: noopToast,
      dismissToast: () => {},
      toasts: [],
    };
  }
  return context;
}

export default ToastContext;
