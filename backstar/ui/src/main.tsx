import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Emblem } from "./hud";
import "./styles.css";

/**
 * L12: a render error anywhere in the tree must not leave a white, dead window -- a
 * desktop app's worst failure mode, because it looks like the app simply isn't running.
 * Show what happened and offer the one action that always works.
 */
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { message: string | null }
> {
  state: { message: string | null } = { message: null };

  static getDerivedStateFromError(e: unknown) {
    return { message: e instanceof Error ? e.message : String(e) };
  }

  componentDidCatch(e: unknown, info: React.ErrorInfo) {
    console.error("BackStar render error:", e, info.componentStack);
  }

  render() {
    if (this.state.message !== null) {
      return (
        <div className="flex h-full items-center justify-center p-8">
          <div
            className="hud-panel max-w-150 p-7"
            data-toned=""
            style={{ "--tone": "var(--c-danger)" } as React.CSSProperties}
            role="alert"
          >
            <div className="flex items-center gap-3">
              <Emblem className="size-8" />
              <div className="hud-label" style={{ color: "var(--c-danger)" }}>
                System fault
              </div>
            </div>
            <h1 className="hud-title mt-3 text-[20px]">BackStar hit an unexpected error</h1>
            <p className="selectable hud-well mt-3 px-3 py-2 font-mono text-[12px]" style={{ color: "var(--c-text-dim)" }}>
              {this.state.message}
            </p>
            <p className="mt-3 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
              Your backups on disk are unaffected. Reloading is safe, even mid-run: the run continues
              in the background, and the window reconnects to it.
            </p>
            <button type="button" onClick={() => window.location.reload()} className="btn btn-primary mt-5">
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// A desktop app, not a web page: the browser's own right-click menu (Back, Reload,
// Inspect) has no place here. Text fields and selectable paths keep theirs, for copy and
// paste. Development builds keep it everywhere, for the inspector.
if (!import.meta.env.DEV) {
  document.addEventListener("contextmenu", (e) => {
    const target = e.target as HTMLElement | null;
    if (!target?.closest("input, textarea, .selectable")) e.preventDefault();
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
