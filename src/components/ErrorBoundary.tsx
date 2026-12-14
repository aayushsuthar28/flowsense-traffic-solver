import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { clearCurrent } from "@/lib/storage";

interface State {
  error: Error | null;
}

/** Last line of defence: never show a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("FlowSense crashed:", error, info.componentStack);
  }

  reset = () => {
    clearCurrent();
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-center shadow">
          <AlertTriangle className="mx-auto mb-3 size-10 text-red-500" />
          <h1 className="mb-2 text-lg font-semibold">Something went wrong</h1>
          <p className="mb-1 text-sm text-slate-600">FlowSense hit an unexpected error. Your saved networks are safe.</p>
          <p className="mb-4 break-words font-mono text-xs text-red-600">{this.state.error.message}</p>
          <div className="flex justify-center gap-2">
            <button className="rounded-md border border-slate-300 px-3 py-2 text-sm" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
            <button className="rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white" onClick={this.reset}>
              Reset app
            </button>
          </div>
        </div>
      </div>
    );
  }
}
