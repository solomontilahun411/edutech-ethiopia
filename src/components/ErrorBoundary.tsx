import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function sanitizeErrorMessage(rawMessage: string | undefined): string {
  if (!rawMessage) return 'An unexpected application error occurred.';
  const trimmed = rawMessage.trim();
  if (trimmed.startsWith('{') && trimmed.includes('"authInfo"')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string; operationType?: string };
      if (parsed?.error && /permission/i.test(parsed.error)) {
        return 'You do not have permission to perform this academic operation.';
      }
      if (parsed?.error) {
        return 'A database synchronization error occurred. Please try again.';
      }
    } catch {
      return 'A database synchronization error occurred. Please try again.';
    }
  }
  return trimmed.length > 240 ? `${trimmed.slice(0, 240)}...` : trimmed;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: sanitizeErrorMessage(error?.message),
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
            <h1 className="text-xl font-semibold mb-2">Application Error</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 text-sm font-medium bg-[#0F2D52] text-white rounded-lg hover:bg-[#163d6e] transition-colors"
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
