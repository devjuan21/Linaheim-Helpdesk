import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import Button from './Button';

/**
 * Robust React Error Boundary to catch uncaught component rendering errors
 * and prevent whole-page white screens.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    // Log error diagnostics safely without exposing private or sensitive user payload data
    console.error('[ErrorBoundary] Caught render error:', error?.message || error, {
      componentStack: errorInfo?.componentStack?.slice(0, 300),
    });
    if (typeof this.props.onError === 'function') {
      try {
        this.props.onError(error, errorInfo);
      } catch {
        // Prevent secondary errors in error reporting
      }
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (typeof this.props.onReset === 'function') {
      try {
        this.props.onReset();
      } catch {
        // Prevent reset handler failure
      }
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return typeof this.props.fallback === 'function'
          ? this.props.fallback({ error: this.state.error, reset: this.handleReset })
          : this.props.fallback;
      }

      const title = this.props.title || 'Form Section Encountered an Error';
      const message =
        this.props.message ||
        'An unexpected error occurred while displaying this section. Your entered information has been preserved.';

      return (
        <div className="p-4 sm:p-5 rounded-[8px] border border-red-200 bg-red-50/70 text-left space-y-3 animate-in fade-in duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-red-100 text-[#c1121f] shrink-0 mt-0.5">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-bold text-gray-900">{title}</h3>
              <p className="text-xs text-gray-600 mt-1 leading-relaxed">{message}</p>
              {this.state.error?.message && (
                <div className="mt-2 text-[11px] font-mono text-red-700 bg-white/80 p-2 rounded border border-red-100 truncate">
                  {this.state.error.message}
                </div>
              )}
            </div>
          </div>
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-red-100">
            <Button
              type="button"
              variant="secondary"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 text-xs py-1.5 px-3 bg-white hover:bg-gray-50 border-gray-200"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry / Recover Form</span>
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

