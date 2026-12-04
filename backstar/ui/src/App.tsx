import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask } from "@tauri-apps/plugin-dialog";
import type { AppStatus, JobStatus, RunKind, RunningInfo } from "./types";
import { PROTECTION } from "./format";
import { RunPanel, RUN_KIND, type RunSummary } from "./RunPanel";
import { HomeView } from "./HomeView";
import { JobsView, type RunTarget } from "./JobsView";
import { SnapshotsView } from "./SnapshotsView";
import { ActivityView } from "./ActivityView";
import { SettingsView } from "./SettingsView";
import { Banner } from "./Banner";
import { UpdateBanner } from "./UpdateBanner";
import { useAppUpdater } from "./updater";
import { Emblem, Icon, Led, Tip, vars, type IconName } from "./hud";

type View = "home" | "jobs" | "snapshots" | "activity" | "settings";

const NAV: { id: View; label: string; icon: IconName; title: string; subtitle: string; tip: string }[] = [
  {
    id: "home",
    label: "Home",
    icon: "home",
    title: "Command center",
    subtitle: "Live protection status for every job",
    tip: "Is everything backed up? The overall status, every job at a glance, and one-click runs.",
  },
  {
    id: "jobs",
    label: "Jobs",
    icon: "jobs",
    title: "Jobs",
    subtitle: "Create, edit, schedule and run backup jobs",
    tip: "Set up what gets backed up, where it goes, and when it runs.",
  },
  {
    id: "snapshots",
    label: "Snapshots",
    icon: "snapshots",
    title: "Snapshots",
    subtitle: "Browse any backup and restore files from it",
    tip: "Browse every point-in-time backup and restore a file or folder from any of them.",
  },
  {
    id: "activity",
    label: "Activity",
    icon: "activity",
    title: "Activity",
    subtitle: "Every backup and sync run, newest first",
    tip: "The full run history: what ran, when, how it went, and how much it wrote.",
  },
  {
    id: "settings",
    label: "Settings",
    icon: "settings",
    title: "Settings",
    subtitle: "Retention, updates and app data",
    tip: "How many snapshots to keep, updates, where BackStar keeps its data, and about.",
  },
];

/** Where a navigation should land inside its view (a job to edit, a snapshot to open). */
interface Intent {
  /** Distinct per navigation: the view is remounted so it takes the intent fresh. */
  seq: number;
  editJob?: string;
  snapJob?: string;
  snapId?: string;
}

interface RunningState {
  /** Distinct per run, used as the panel's React key so every run mounts a fresh panel. */
  key: number;
  title: string;
  kind: RunKind;
  start: () => Promise<unknown>;
  attached: boolean;
}

const noStart = () => Promise.resolve();

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** The top bar's clock: real local time, ticking. */
function Clock() {
  const now = useClock();
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <Tip tip="Local time on this computer — the clock schedules run by.">
      <div className="text-right" tabIndex={0}>
        <div className="hud-num text-[15px]" style={{ color: "var(--c-text)" }}>
          {pad(now.getHours())}:{pad(now.getMinutes())}
          <span style={{ color: "var(--c-text-faint)" }}>:{pad(now.getSeconds())}</span>
        </div>
        <div className="hud-label">
          {now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
        </div>
      </div>
    </Tip>
  );
}

export default function App() {
  const [view, setView] = useState<View>("home");
  const [intent, setIntent] = useState<Intent>({ seq: 0 });
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const [scheduleNotices, setScheduleNotices] = useState<string[] | null>(null);
  const [running, setRunning] = useState<RunningState | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const runSeq = useRef(0);
  const runningRef = useRef<RunningState | null>(null);
  // Bumped whenever this window starts or finishes a run: a `running_job` answer that
  // was asked for before that change is stale and must not reattach anything.
  const runEpoch = useRef(0);
  // The run on screen has ended and only its report is showing. The engine is idle then:
  // nothing is "busy", and starting another run simply replaces the report (which
  // Activity has already recorded).
  const runEndedRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const updater = useAppUpdater();

  const setRun = useCallback((r: RunningState | null) => {
    runningRef.current = r;
    runEndedRef.current = false;
    runEpoch.current += 1;
    setRunning(r);
  }, []);

  const onSummary = useCallback((s: RunSummary) => {
    runEndedRef.current = s.phase === "done";
    setSummary(s);
  }, []);

  // A window that reloaded mid-run (the error screen's Reload, or F5) finds the run still
  // going in the background and reattaches to it rather than losing it.
  const reattach = useCallback(() => {
    const epoch = runEpoch.current;
    invoke<RunningInfo | null>("running_job")
      .then((info) => {
        if (!info || runningRef.current || epoch !== runEpoch.current) return;
        runSeq.current += 1;
        setRun({ key: runSeq.current, title: info.label, kind: info.kind, start: noStart, attached: true });
        setConsoleOpen(true);
      })
      .catch(() => {});
  }, [setRun]);

  // L8: a stale error banner must not survive a refresh that is about to succeed.
  const refresh = useCallback(() => {
    invoke<AppStatus>("get_status")
      .then((s) => {
        setStatus(s);
        setError(null);
      })
      .catch((e) => setError(String(e)));
    reattach();
  }, [reattach]);

  useEffect(() => {
    refresh();
    invoke<string | null>("config_notice")
      .then(setConfigNotice)
      .catch(() => {});
    invoke<string[]>("schedule_notices")
      .then((n) => setScheduleNotices(n.length > 0 ? n : null))
      .catch(() => {});
  }, [refresh]);

  // F26/F44: the app lives in the tray while runs proceed headlessly; regaining focus is
  // the moment the user expects current truth.
  useEffect(() => {
    const onFocus = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // F44: the backend emits this on every terminal run path -- including scheduled runs
  // and runs driven by another window's click.
  useEffect(() => {
    const unlisten = listen<unknown>("backstar://run-finished", () => refresh());
    return () => {
      unlisten.then((f) => f());
    };
  }, [refresh]);

  /** Move to a view, optionally with somewhere to land inside it. Asks before discarding edits. */
  async function go(next: View, extra: Omit<Intent, "seq"> = {}) {
    if (editorDirty) {
      const discard = await ask("You have unsaved changes to a job. Discard them?", {
        title: "Unsaved changes",
        kind: "warning",
        okLabel: "Discard",
        cancelLabel: "Keep editing",
      });
      if (!discard) return;
      setEditorDirty(false);
    }
    // Leaving the run console for the view that is already underneath it is a return,
    // not a fresh visit: no remount, so the place in that view (L17) survives.
    const returning = consoleOpen && runningRef.current !== null && next === view && Object.keys(extra).length === 0;
    setView(next);
    if (!returning) setIntent((i) => ({ seq: i.seq + 1, ...extra }));
    setConsoleOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
    // F26: views reflect facts on disk that other views change -- arriving re-reads them.
    refresh();
  }

  function begin(title: string, kind: RunKind, start: () => Promise<unknown>) {
    // Every start control is disabled while a run is live; an ended run's report gives
    // way to the new run.
    if (runningRef.current && !runEndedRef.current) return;
    runSeq.current += 1;
    setSummary(null);
    setRun({ key: runSeq.current, title, kind, start, attached: false });
    setConsoleOpen(true);
    mainRef.current?.scrollTo({ top: 0 });
  }

  function startJob(job: RunTarget, confirmed: boolean) {
    begin(job.jobName, job.kind, () =>
      invoke("start_run", { jobId: job.jobId, confirmMirror: job.kind === "mirror" && confirmed }),
    );
  }

  const busy = running !== null && summary?.phase !== "done";
  const nav = NAV.find((n) => n.id === view)!;
  const protection = status ? PROTECTION[status.protection] : null;
  const runKind = running ? RUN_KIND[running.kind] : null;
  const showingConsole = running !== null && consoleOpen;

  return (
    <div className="flex h-full">
      {/* ----------------------------------------------------- command rail */}
      <nav
        className="flex w-57 shrink-0 flex-col border-r px-3 py-4"
        style={{ background: "linear-gradient(180deg, rgba(10,18,27,0.96), rgba(5,9,14,0.98))" }}
        aria-label="Main"
      >
        <div className="flex items-center gap-2.5 px-2 pb-6">
          <Emblem className="size-9 shrink-0" />
          <div className="min-w-0">
            <div className="hud-title text-[17px] tracking-[0.24em]">BACKSTAR</div>
            <div className="hud-label text-[9px] tracking-[0.3em]">Backup control</div>
          </div>
        </div>

        {running && (
          <Tip tip={consoleOpen ? "The run console is open." : "Open the console for the operation in progress."} side="right" className="mb-3 flex w-full">
            <button
              type="button"
              onClick={() => setConsoleOpen(true)}
              aria-current={showingConsole ? "page" : undefined}
              className="hud-panel flex w-full items-center gap-2.5 px-2.5 py-2 text-left"
              data-toned=""
              style={vars({ "--tone": "var(--c-accent)" })}
            >
              <Led tone={runKind?.tone ?? "accent"} pulse={summary?.phase !== "done"} />
              <span className="min-w-0 flex-1">
                <span className="hud-label block" style={{ color: "var(--c-accent)" }}>
                  {summary?.phase === "done" ? "Operation ended" : "Operation active"}
                </span>
                <span className="block truncate text-[12.5px]">{running.title}</span>
              </span>
              <span className="hud-num text-[12px]" style={{ color: "var(--c-text-dim)" }}>
                {summary?.pct != null ? `${summary.pct}%` : ""}
              </span>
            </button>
          </Tip>
        )}

        <ul className="flex flex-col gap-0.5">
          {NAV.map((n, i) => {
            const active = view === n.id && !showingConsole;
            return (
              <li key={n.id}>
                <Tip tip={n.tip} side="right" className="flex w-full">
                  <button
                    type="button"
                    onClick={() => go(n.id)}
                    aria-current={active ? "page" : undefined}
                    className="group flex w-full items-center gap-3 rounded-[3px] px-2.5 py-2.5 text-left transition-colors hover:bg-white/3"
                    style={
                      active
                        ? {
                            background: "linear-gradient(90deg, rgba(46,230,255,0.14), rgba(46,230,255,0.02))",
                            boxShadow: "inset 2px 0 0 var(--c-accent)",
                          }
                        : undefined
                    }
                  >
                    <span className="hud-num w-5 text-[10.5px]" style={{ color: active ? "var(--c-accent)" : "var(--c-text-faint)" }}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <Icon
                      name={n.icon}
                      className="size-4 shrink-0"
                      style={{ color: active ? "var(--c-accent)" : "var(--c-text-dim)" }}
                    />
                    <span
                      className="hud-title flex-1 text-[13px] tracking-[0.12em] uppercase"
                      style={{ color: active ? "var(--c-text)" : "var(--c-text-dim)" }}
                    >
                      {n.label}
                    </span>
                    {n.id === "home" && protection && <Led tone={protection.tone} />}
                    {n.id === "jobs" && status && (
                      <span className="hud-num text-[11px]" style={{ color: "var(--c-text-faint)" }}>
                        {status.jobs.length}
                      </span>
                    )}
                  </button>
                </Tip>
              </li>
            );
          })}
        </ul>

        <div className="mt-auto flex flex-col gap-3 px-2">
          <div className="hud-divider" />
          <Tip
            side="right"
            tip={
              busy
                ? "An operation is running. You can keep browsing; its progress shows above."
                : "The BackStar engine is idle and ready. Scheduled runs happen through Windows Task Scheduler, even while this window is closed."
            }
          >
            <div className="flex items-center gap-2" tabIndex={0}>
              <Led tone={busy ? "accent" : "ok"} pulse={busy} />
              <span className="hud-label" style={{ color: busy ? "var(--c-accent)" : "var(--c-ok)" }}>
                {busy ? "Engine busy" : "Engine ready"}
              </span>
            </div>
          </Tip>
          <div className="flex items-center justify-between gap-2">
            <span className="hud-num text-[11.5px]" style={{ color: "var(--c-text-faint)" }}>
              {status ? `v${status.version}` : ""}
            </span>
            <Tip side="right" tip="Ask GitHub Releases whether a newer version of BackStar exists. Updates are signed and keep your jobs and history.">
              <button
                type="button"
                onClick={() => updater.checkNow(true)}
                disabled={updater.checking}
                className="link-btn text-[11.5px] disabled:opacity-40"
              >
                {updater.checking ? "Checking…" : "Check for updates"}
              </button>
            </Tip>
          </div>
          {updater.manualFeedback && (
            <div className="text-[11.5px]" role="status" style={{ color: updater.manualFeedback === "up-to-date" ? "var(--c-ok)" : "var(--c-warn)" }}>
              {updater.manualFeedback === "up-to-date"
                ? "You're on the latest version"
                : "The update check failed — no connection?"}
            </div>
          )}
        </div>
      </nav>

      {/* ------------------------------------------------------ main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex h-16 shrink-0 items-center justify-between gap-4 border-b px-8"
          style={{ background: "rgba(5,9,14,0.65)", backdropFilter: "blur(6px)" }}
        >
          <div className="min-w-0">
            <div className="hud-label flex items-center gap-2">
              <span style={{ color: "var(--c-accent)" }}>BackStar</span>
              <span>//</span>
              <span>{showingConsole ? "Operation" : nav.label}</span>
            </div>
            <h1 className="hud-title truncate text-[19px] leading-tight">
              {showingConsole && running ? (runKind?.label ?? "Operation") : nav.title}
              <span className="ml-3 align-middle text-[12.5px] font-normal tracking-normal" style={{ color: "var(--c-text-faint)", fontFamily: "var(--font-sans)" }}>
                {showingConsole ? running?.title : nav.subtitle}
              </span>
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-5">
            {running && !consoleOpen && (
              <Tip tip="An operation is running in the background. Open its console to watch it or cancel it.">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConsoleOpen(true)}>
                  <Led tone={runKind?.tone ?? "accent"} pulse={summary?.phase !== "done"} />
                  {summary?.phase === "done" ? "Run ended — view" : `Running${summary?.pct != null ? ` · ${summary.pct}%` : ""}`}
                </button>
              </Tip>
            )}
            <Clock />
          </div>
        </header>

        <main ref={mainRef} className="flex-1 overflow-y-auto px-8 py-6">
          <div className="mx-auto flex max-w-280 flex-col gap-5">
            {/* The update offer stays visible during a run; installing is what waits for the
                run to finish, since install closes the app. */}
            <UpdateBanner
              phase={updater.phase}
              dismissed={updater.dismissed}
              installError={updater.installError}
              busy={busy}
              onInstall={updater.install}
              onDismiss={updater.dismiss}
            />

            {/* The run console stays MOUNTED for the whole run (it holds the run's event
                stream), shown or hidden as the user moves around. */}
            {running && (
              <div style={showingConsole ? undefined : { display: "none" }}>
                <RunPanel
                  key={running.key}
                  title={running.title}
                  kind={running.kind}
                  start={running.start}
                  attached={running.attached}
                  onSummary={onSummary}
                  onFinished={() => {
                    setRun(null);
                    setConsoleOpen(false);
                    setSummary(null);
                    refresh();
                  }}
                />
              </div>
            )}

            {/* L17: views are HIDDEN while the console shows, not unmounted, so the snapshot
                browser's place (job, snapshot, folder) survives a restore end to end. */}
            <div className="flex flex-col gap-5" style={showingConsole ? { display: "none" } : undefined}>
              {error && (
                <Banner tone="danger" title="Could not load status">
                  <span className="selectable font-mono text-[12px]">{error}</span>{" "}
                  <button type="button" className="link-btn" onClick={refresh}>
                    Retry
                  </button>
                </Banner>
              )}

              {configNotice && (
                <Banner tone="warn" title="Configuration problem recovered" onDismiss={() => setConfigNotice(null)}>
                  {configNotice}
                </Banner>
              )}

              {scheduleNotices && (
                <Banner tone="warn" title="Some scheduled tasks could not be recreated" onDismiss={() => setScheduleNotices(null)}>
                  <ul className="space-y-1">
                    {scheduleNotices.map((n, i) => (
                      <li key={i}>{n} Edit and save the job to try again.</li>
                    ))}
                  </ul>
                </Banner>
              )}

              {!status && !error && (
                <div className="flex flex-col items-center py-24" role="status" aria-label="Loading">
                  <div className="relative grid size-24 place-items-center">
                    <svg viewBox="0 0 100 100" className="hud-spin absolute inset-0 size-full" aria-hidden="true">
                      <circle cx="50" cy="50" r="46" fill="none" stroke="var(--c-accent)" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="2 6" />
                    </svg>
                    <Emblem className="size-12" />
                  </div>
                  <div className="hud-label mt-5" style={{ color: "var(--c-accent)" }}>
                    Reading protection status…
                  </div>
                </div>
              )}

              {status && view === "home" && (
                <HomeView
                  key={intent.seq}
                  status={status}
                  busy={busy}
                  onStart={(j: JobStatus, confirmed) => startJob({ jobId: j.jobId, jobName: j.jobName, kind: j.kind }, confirmed)}
                  onBrowse={(j) => go("snapshots", { snapJob: j.jobId })}
                  onEdit={(j) => go("jobs", { editJob: j.jobId })}
                  onNewJob={() => go("jobs", { editJob: "new" })}
                  onOpenJobs={() => go("jobs")}
                />
              )}

              {status && view === "jobs" && (
                <JobsView
                  key={intent.seq}
                  busy={busy}
                  initialEdit={intent.editJob}
                  onStart={startJob}
                  onBrowse={(jobId) => go("snapshots", { snapJob: jobId })}
                  onChanged={refresh}
                  onDirtyChange={setEditorDirty}
                />
              )}

              {status && view === "snapshots" && (
                <SnapshotsView
                  key={intent.seq}
                  jobs={status.jobs}
                  busy={busy}
                  initialJobId={intent.snapJob}
                  initialSnapshotId={intent.snapId}
                  onRestoreStarted={(title, start) => begin(title, "restore", start)}
                  onNewJob={() => go("jobs", { editJob: "new" })}
                />
              )}

              {status && view === "activity" && (
                <ActivityView
                  key={intent.seq}
                  jobs={status.jobs}
                  onOpenSnapshot={(jobId, snapshotId) => go("snapshots", { snapJob: jobId, snapId: snapshotId })}
                />
              )}

              {status && view === "settings" && (
                <SettingsView key={intent.seq} version={status.version} busy={busy} updater={updater} />
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
