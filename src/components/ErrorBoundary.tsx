import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected broadcast error occurred.',
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('TubeGuide ErrorBoundary caught error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      let parsedDetails: Record<string, unknown> | null = null;
      try {
        if (this.state.errorMessage && this.state.errorMessage.startsWith('{')) {
          parsedDetails = JSON.parse(this.state.errorMessage);
        }
      } catch {
        parsedDetails = null;
      }

      return (
        <div className="min-h-screen bg-[#050A1F] text-white flex items-center justify-center p-6 font-sans">
          <div className="max-w-lg w-full bg-[#0A1338] border-2 border-[#FACC15] p-6 shadow-2xl">
            <div className="flex items-center gap-3 text-[#FACC15] mb-4">
              <AlertTriangle className="w-7 h-7 shrink-0" />
              <h1 className="text-2xl font-bold tracking-wider uppercase font-['Barlow_Condensed']">
                Technical Difficulties — Signal Interrupted
              </h1>
            </div>
            <p className="text-sm text-slate-200 mb-4 leading-relaxed">
              The TubeGuide EPG encountered a permission or signal error while communicating with your scheduled lineup.
            </p>
            {parsedDetails ? (
              <div className="bg-[#050A1F] border border-blue-900 p-3 mb-5 font-mono text-xs text-amber-300 overflow-x-auto">
                <div>Operation: {String(parsedDetails.operationType || 'unknown')}</div>
                <div>Path: {String(parsedDetails.path || 'unknown')}</div>
                <div className="mt-1 text-red-400">{String(parsedDetails.error || '')}</div>
              </div>
            ) : (
              <div className="bg-[#050A1F] border border-blue-900 p-3 mb-5 font-mono text-xs text-red-300 overflow-x-auto">
                {this.state.errorMessage}
              </div>
            )}
            <button
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#FACC15] text-[#050A1F] font-bold text-sm uppercase tracking-wider hover:bg-yellow-300 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Restore Broadcast Signal
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
