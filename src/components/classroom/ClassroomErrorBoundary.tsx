import React from 'react';

type Props = { children: React.ReactNode };
type State = { error: unknown | null };

export class ClassroomErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('NEXORA Live Classroom render failed:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      const errorMessage = this.state.error instanceof Error ? this.state.error.message : String(this.state.error);
      const errorStack = this.state.error instanceof Error ? this.state.error.stack : undefined;
      return (
        <section className="mx-auto max-w-3xl rounded-3xl border border-rose-400/30 bg-slate-900 p-8 text-white" role="alert">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-300">Live Classroom could not open</p>
          <h1 className="mt-3 text-2xl font-black">The classroom view hit an error.</h1>
          <p className="mt-2 text-sm leading-6 text-slate-300">The error was logged to the browser console. Retry the page or return to Home.</p>
          {import.meta.env.DEV && (
            <details className="mt-4 rounded-xl border border-rose-300/20 bg-black/20 p-3 text-left">
              <summary className="cursor-pointer text-xs font-semibold text-rose-200">Development error details</summary>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-rose-100">{errorStack || errorMessage}</pre>
            </details>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button onClick={() => window.location.reload()} className="rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950">
              Retry
            </button>
            <a href="/" className="rounded-xl border border-slate-600 px-5 py-3 text-sm font-semibold text-slate-100 hover:bg-slate-800">
              Return to NEXORA Home
            </a>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
