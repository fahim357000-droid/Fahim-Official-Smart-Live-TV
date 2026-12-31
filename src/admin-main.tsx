import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { StandaloneAdminApp } from './components/StandaloneAdminApp.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class AdminErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Admin software render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09061B] text-slate-100 flex flex-col items-center justify-center p-6 text-center gap-4">
          <h1 className="font-display text-xl font-bold text-white">
            Admin Software Reload Needed
          </h1>
          <p className="text-sm text-slate-300 max-w-sm">
            Please reload this page. All subscriber, device, and app settings remain safely saved.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors"
          >
            Reload Admin Software
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('admin-root')!).render(
  <AdminErrorBoundary>
    <StandaloneAdminApp />
  </AdminErrorBoundary>,
);
