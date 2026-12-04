import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { BackstarEvent, JobStats, RunKind, RunOutcome, RunningInfo } from "./types";
import { duration, human, outcomeLabel, plural, rate, toneColor, type Tone } from "./format";
import { Bar, Icon, Led, Panel, SectionHeader, Stat, Tag, Tip, type IconName } from "./hud";

type Phase = "idle" | "scanning" | "copying" | "done";

/** What the shell's top-bar indicator shows about the run while the console is hidden. */
export interface RunSummary {
  phase: Phase;
  /** `null` while there is no denominator yet (starting, scanning). */
  pct: number | null;
}

/** How each kind of run is named and explained wherever it is shown. */
export const RUN_KIND: Record<RunKind, { label: string; tone: Tone; tip: string; cancelTip: string }> = {
  snapshot: {
    label: "Snapshot backup",
    tone: "accent",
    tip: "Creates a new point-in-time snapshot. Unchanged files are hardlinked from the previous snapshot, so they appear in full but cost no extra disk space.",
    cancelTip:
      "Stop after the files in flight. The partial snapshot is deleted, so nothing half-captured is ever mistaken for a backup. Earlier snapshots are untouched.",
  },
  mirror: {
    label: "Mirror sync",
    tone: "danger",
    tip: "Makes the destination match the source exactly, including deleting files that no longer exist in the source.",
    cancelTip:
      "Stop after the files in flight. Files staged for deletion are moved back, so nothing is lost; files already copied or updated stay updated.",
  },
  restore: {
    label: "Restore",
    tone: "ok",
    tip: "Copies files out of a snapshot back onto this computer. The snapshot itself is never modified.",
    cancelTip:
      "Stop after the files in flight. Files already restored stay where they were written; the snapshot is untouched.",
  },
};

const STEPS: { phase: Phase; label: string; tip: string }[] = [
  { phase: "idle", label: "Init", tip: "Starting the run and locking the destination so no other run can write to it at the same time." },
  { phase: "scanning", label: "Scan", tip: "Walking the folders to find every file and work out what changed. No data is written yet." },
  { phase: "copying", label: "Transfer", tip: "Copying new and changed files, hashing each one as it is written." },
  { phase: "done", label: "Complete", tip: "The run has ended. The result, any warnings and the verification report are shown below." },
];
const PHASE_ORDER: Phase[] = ["idle", "scanning", "copying", "done"];

function PhaseSteps({ phase }: { phase: Phase }) {
  const at = PHASE_ORDER.indexOf(phase);
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="Run phases">
      {STEPS.map((s, i) => {
        const state = i < at || phase === "done" ? "done" : i === at ? "active" : "pending";
        return (
          <li key={s.phase} className="flex items-center gap-2">
            <Tip tip={s.tip}>
              <span
                tabIndex={0}
                className="hud-label flex items-center gap-1.5"
                style={{
                  color:
                    state === "active"
                      ? "var(--c-accent)"
                      : state === "done"
                        ? "var(--c-text-dim)"
                        : "var(--c-text-faint)",
                }}
                aria-current={state === "active" ? "step" : undefined}
              >
                <Led
                  tone={state === "done" ? "ok" : state === "active" ? "accent" : "neutral"}
                  pulse={state === "active"}
                />
                {String(i + 1).padStart(2, "0")} {s.label}
              </span>
            </Tip>
            {i < STEPS.length - 1 && (
              <span className="h-px w-6" style={{ background: "var(--c-border-strong)" }} aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

const OUTCOME_ICON: Record<Tone, IconName> = {
  ok: "check",
  warn: "alert",
  danger: "x",
  accent: "info",
  neutral: "info",
};

/**
 * Drives one backup run or restore to completion, listening on the shared event channel.
 *
 * `start` is called once, on mount, to kick the operation off (`invoke("start_run", ...)`
 * or `invoke("start_restore", ...)`); everything after that is identical between the two,
 * because both emit the same `backstar_core::events::Event` sequence over the same channel.
 *
 * `attached` is the reattach path: the window reloaded while a run was already in flight
 * (`running_job` said so). Nothing is started; the panel listens from here on, and is
 * honest that the events before this point were not seen.
 */
export function RunPanel({
  title,
  kind,
  start,
  attached = false,
  onFinished,
  onSummary,
}: {
  title: string;
  kind: RunKind;
  start: () => Promise<unknown>;
  attached?: boolean;
  onFinished: () => void;
  onSummary?: (s: RunSummary) => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [scan, setScan] = useState({ files: 0, bytes: 0 });
  const [plan, setPlan] = useState<{
    toCopy: number;
    toLink: number;
    bytes: number;
    deletes: number | null;
  } | null>(null);
  const [progress, setProgress] = useState({ files: 0, filesTotal: 0, bytes: 0, bytesTotal: 0 });
  const [current, setCurrent] = useState<string | null>(null);
  const [failures, setFailures] = useState<{ path: string; message: string }[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [verify, setVerify] = useState<{ examined: number; mismatches: string[] }[]>([]);
  const [result, setResult] = useState<{ outcome: RunOutcome; stats: JobStats } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The run ended but its terminal event was never seen (a reattached panel that came
  // back after the end): say so and point at Activity, which recorded it.
  const [unseenEnd, setUnseenEnd] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const startedAt = useRef<number>(Date.now());
  const copyStartedAt = useRef<number | null>(null);
  const sawEnd = useRef(false);
  // L9: StrictMode runs this component's mount effect twice in dev. The listener may be
  // re-registered freely, but the run itself must be started exactly once per mounted
  // panel (a fresh run gets a fresh panel, keyed by App, hence a fresh ref).
  const startFired = useRef(false);

  useEffect(() => {
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    const onEvent = (e: { payload: BackstarEvent }) => {
      if (disposed) return;
      const ev = e.payload;
      switch (ev.type) {
        case "runStarted":
          setPhase("scanning");
          startedAt.current = Date.now();
          break;
        case "scanProgress":
          setScan({ files: ev.filesSeen, bytes: ev.bytesSeen });
          // F64: a directory restore walks the snapshot BEFORE any runStarted, so scanning
          // can arrive while still idle -- it is the first sign of life the user gets.
          setPhase((p) => (p === "done" ? p : "scanning"));
          break;
        case "planReady":
          setPlan({ toCopy: ev.toCopy, toLink: ev.toLink, bytes: ev.bytesToCopy, deletes: ev.deletes });
          copyStartedAt.current = Date.now();
          setPhase("copying");
          break;
        case "overallProgress":
          setProgress({
            files: ev.filesDone,
            filesTotal: ev.filesTotal,
            bytes: ev.bytesDone,
            bytesTotal: ev.bytesTotal,
          });
          setCurrent(ev.current);
          // A reattached panel never saw planReady; progress itself proves the phase.
          if (copyStartedAt.current === null) copyStartedAt.current = Date.now();
          setPhase((p) => (p === "done" ? p : "copying"));
          break;
        case "fileFailed":
          setFailures((f) => [...f, { path: ev.path, message: ev.message }]);
          break;
        case "sourceSkipped":
          setWarnings((w) => [...w, `Skipped ${ev.source} — ${ev.reason}`]);
          break;
        case "sourceUnreadable":
          setWarnings((w) => [...w, `Could not read ${ev.path} — ${ev.message}`]);
          break;
        case "runWarning":
          setWarnings((w) => [...w, ev.message]);
          break;
        case "verifyDone":
          setVerify((v) => [...v, { examined: ev.examined, mismatches: ev.mismatches }]);
          break;
        case "runDone":
          sawEnd.current = true;
          setResult({ outcome: ev.outcome, stats: ev.stats });
          setPhase("done");
          break;
      }
    };

    // The shell emits this after every terminal path, after runDone. Seeing it without a
    // runDone means the result went by unseen.
    const onFinishedSignal = () => {
      if (disposed || sawEnd.current) return;
      sawEnd.current = true;
      setUnseenEnd(true);
      setPhase("done");
    };

    (async () => {
      // F25: the listener must be fully registered BEFORE start() is invoked. A
      // fast-failing run's terminal runDone otherwise races the in-flight registration,
      // is dropped, and this panel wedges on "scanning" forever.
      try {
        for (const un of await Promise.all([
          listen<BackstarEvent>("backstar://event", onEvent),
          listen<unknown>("backstar://run-finished", onFinishedSignal),
        ])) {
          if (disposed) un();
          else unlisteners.push(un);
        }
        if (disposed) return;
      } catch (e) {
        if (!disposed) {
          setError(`Could not listen for run events: ${String(e)}`);
          setPhase("done");
        }
        return;
      }

      if (attached) {
        // The run may have ended between the check that brought us here and the listener
        // going live: ask again now that nothing can be missed.
        try {
          const still = await invoke<RunningInfo | null>("running_job");
          if (!disposed && still === null) onFinishedSignal();
        } catch {
          // Leave the panel listening; the run-finished signal still resolves it.
        }
        return;
      }

      if (startFired.current) return;
      startFired.current = true;
      try {
        await start();
      } catch (e) {
        if (!disposed) {
          sawEnd.current = true;
          setError(String(e));
          setPhase("done");
        }
      }
    })();

    return () => {
      disposed = true;
      for (const un of unlisteners) un();
    };
    // Intentionally empty: `start` is expected to be a stable closure captured once at
    // mount time (this component is remounted fresh whenever a new operation begins), not
    // re-invoked on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // L7: the elapsed clock and ETA would otherwise only move when an event arrives.
  useEffect(() => {
    if (phase === "done") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Bytes are the honest denominator once known: a three-file 20 GB job sits at "0%" by
  // file count for most of its run (F34), while its bytes move continuously.
  const pct =
    phase === "copying"
      ? progress.bytesTotal > 0
        ? Math.min(100, Math.round((progress.bytes / progress.bytesTotal) * 100))
        : progress.filesTotal > 0
          ? Math.round((progress.files / progress.filesTotal) * 100)
          : 0
      : phase === "done" && result && result.outcome === "ok"
        ? 100
        : null;

  useEffect(() => {
    onSummary?.({ phase, pct });
  }, [phase, pct, onSummary]);

  // Once the run reports its end, the engine's own measured duration is the truth; the
  // ticking clock only covers the time in between (and a sub-second run would otherwise
  // freeze on the last tick, which can predate the run's own start event).
  const elapsed =
    phase === "done" && result && result.stats.durationMs > 0
      ? result.stats.durationMs
      : Math.max(0, now - startedAt.current);
  const copyMs = copyStartedAt.current === null ? 0 : now - copyStartedAt.current;
  const speed = phase === "copying" ? rate(progress.bytes, copyMs) : null;

  // An ETA is only offered once there is a real denominator and enough elapsed transfer
  // for the rate to mean anything. A number that swings wildly is worse than no number.
  const eta = (() => {
    if (phase !== "copying" || copyMs < 3000) return null;
    if (progress.bytesTotal > 0 && progress.bytes > 0 && progress.bytesTotal > progress.bytes) {
      return ((progress.bytesTotal - progress.bytes) / progress.bytes) * copyMs;
    }
    if (progress.files > 50 && progress.filesTotal > progress.files) {
      return ((progress.filesTotal - progress.files) / progress.files) * copyMs;
    }
    return null;
  })();

  const planLine = (() => {
    if (!plan || phase === "done") return null;
    if (kind === "snapshot") {
      return `${plural(plan.toCopy, "file")} to copy (${human(plan.bytes)}) · ${plan.toLink.toLocaleString()} unchanged, linked from the previous snapshot`;
    }
    if (kind === "mirror") {
      const deletes =
        plan.deletes === null
          ? null // unknown must never read as "~0"
          : plan.deletes > 0
            ? ` · ${plan.deletes.toLocaleString()} to permanently delete`
            : null;
      return `${plural(plan.toCopy, "file")} to copy or update (${human(plan.bytes)}) — unchanged files are skipped${deletes ?? ""}`;
    }
    return `${plural(plan.toCopy, "file")} to restore (${human(plan.bytes)})`;
  })();

  const k = RUN_KIND[kind];
  const outcome = result ? outcomeLabel(result.outcome) : null;
  const endTone: Tone = outcome ? outcome.tone : error ? "danger" : "neutral";

  return (
    <div className="flex flex-col gap-5">
      <Panel tone={phase === "done" ? endTone : k.tone} className="overflow-hidden p-6" aria-label="Run console">
        {phase !== "done" && <div className="hud-scan" aria-hidden="true" />}
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone={k.tone} tip={k.tip}>
                {k.label}
              </Tag>
              {attached && (
                <Tag
                  tone="neutral"
                  tip={`This window reloaded while the run was in progress, and reconnected to it. The run itself never stopped; progress before the reconnect is not shown here${kind === "restore" ? "." : ", and the full result is recorded in Activity."}`}
                >
                  Reconnected
                </Tag>
              )}
            </div>
            <h1 className="hud-title mt-2 truncate text-[24px]">{title}</h1>
          </div>
          <Tip
            tip={
              phase === "done" && result
                ? "How long the whole run took, as the engine measured it."
                : attached
                  ? "Time since this window reconnected to the run. The run started earlier."
                  : "Time since the run started."
            }
          >
            <div className="text-right" tabIndex={0}>
              <div className="hud-label">{phase === "done" && result ? "Duration" : attached ? "Since reconnect" : "Elapsed"}</div>
              <div className="hud-num text-[22px]" style={{ color: "var(--c-text-dim)" }}>
                {duration(elapsed)}
              </div>
            </div>
          </Tip>
        </div>

        <div className="relative mt-5">
          <PhaseSteps phase={phase} />
        </div>

        {phase !== "done" && (
          <div className="relative mt-6" role="status" aria-live="polite">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="hud-num text-[44px] font-semibold leading-none" style={{ color: "var(--c-accent)" }}>
                {pct === null ? "--" : `${pct}%`}
              </div>
              <div className="text-[13px]" style={{ color: "var(--c-text-dim)" }}>
                {phase === "idle" && (attached ? "Reconnecting to the running operation…" : "Starting…")}
                {phase === "scanning" &&
                  `Scanning — ${plural(scan.files, "file")} found, ${human(scan.bytes)}`}
                {phase === "copying" &&
                  `${progress.files.toLocaleString()} / ${plural(progress.filesTotal, "file")}`}
              </div>
            </div>
            <div className="mt-3">
              <Bar
                pct={phase === "copying" ? pct : null}
                label={phase === "copying" ? "Run progress" : phase === "scanning" ? "Scanning files" : "Starting"}
              />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                label="Files"
                value={phase === "copying" ? progress.files.toLocaleString() : scan.files.toLocaleString()}
                sub={phase === "copying" ? `of ${progress.filesTotal.toLocaleString()}` : "found so far"}
                tip="Files processed so far. While scanning, this counts files found; while transferring, files finished."
              />
              <Stat
                label="Data"
                value={human(phase === "copying" ? progress.bytes : scan.bytes)}
                sub={phase === "copying" ? `of ${human(progress.bytesTotal)}` : "found so far"}
                tip="Bytes processed so far, out of the total this run has to move."
              />
              <Stat
                label="Rate"
                value={speed ?? "--"}
                sub="write speed"
                tip="Average transfer speed since copying began. Shown once there is enough data to be meaningful."
              />
              <Stat
                label="Time left"
                value={eta === null ? "--" : `~${duration(eta)}`}
                sub="estimate"
                tip="A rough estimate from the progress so far. Left blank until the rate settles, because a wildly swinging number is worse than none."
              />
            </div>

            {current && (
              <div className="hud-well mt-4 flex items-center gap-2 px-3 py-2">
                <span className="hud-label shrink-0">Now</span>
                <span
                  className="selectable truncate font-mono text-[12px]"
                  style={{ color: "var(--c-text-dim)" }}
                  title={current}
                >
                  {current}
                </span>
              </div>
            )}

            {planLine && (
              <p className="mt-3 text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
                {planLine}
              </p>
            )}
          </div>
        )}

        {phase === "done" && (
          <div className="relative mt-6">
            {(outcome || error || unseenEnd) && (
              <div className="flex items-start gap-3" role="status">
                <div
                  className="grid size-10 shrink-0 place-items-center rounded-full border"
                  style={{
                    color: toneColor(endTone),
                    borderColor: toneColor(endTone),
                    boxShadow: `0 0 20px -6px ${toneColor(endTone)}`,
                  }}
                >
                  <Icon name={OUTCOME_ICON[endTone]} className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="hud-title text-[17px]" style={{ color: toneColor(endTone) }}>
                    {outcome
                      ? outcome.text
                      : error
                        ? "The operation could not run"
                        : "The operation finished while this window was away"}
                  </p>
                  {error && (
                    <p className="selectable mt-1 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
                      {error}
                    </p>
                  )}
                  {unseenEnd && !outcome && (
                    <p className="mt-1 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
                      {kind === "restore"
                        ? "Restores are not recorded in Activity — check the restore destination to confirm the files arrived."
                        : "Its result was recorded — open Activity to see how it went."}
                    </p>
                  )}
                </div>
              </div>
            )}

            {result && (
              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat
                  label={kind === "restore" ? "Restored" : "Copied"}
                  value={result.stats.filesCopied.toLocaleString()}
                  tip={
                    kind === "restore"
                      ? "Files written to the restore destination."
                      : "Files written this run because they were new or had changed."
                  }
                />
                {kind === "snapshot" && (
                  <Stat
                    label="Linked"
                    value={result.stats.filesLinked.toLocaleString()}
                    tip="Unchanged files hardlinked from the previous snapshot: they appear in full in this snapshot but use no extra disk space."
                  />
                )}
                <Stat
                  label="Written"
                  value={human(result.stats.bytesCopied)}
                  tip="Data actually written to disk this run."
                />
                {kind === "snapshot" && (
                  <Stat
                    label="Saved by linking"
                    value={human(result.stats.bytesLinked)}
                    tone="ok"
                    tip="Disk space hardlinking saved compared with copying every unchanged file again."
                  />
                )}
                {result.stats.filesFailed > 0 && (
                  <Stat
                    label="Failed"
                    value={result.stats.filesFailed.toLocaleString()}
                    tone="danger"
                    tip="Files that could not be copied, usually because another program had them locked. They are listed below and are retried on the next run."
                  />
                )}
                {/* F54: a mirror's deletions are the number the user confirmed -- report them. */}
                {kind === "mirror" && result.stats.filesDeleted > 0 && (
                  <Stat
                    label="Deleted"
                    value={result.stats.filesDeleted.toLocaleString()}
                    tone="danger"
                    tip="Files removed from the destination because they no longer exist in the source. They were staged in a trash folder and purged only after the copies succeeded."
                  />
                )}
                {result.stats.filesSkipped > 0 && (
                  <Stat
                    label="Kept newer"
                    value={result.stats.filesSkipped.toLocaleString()}
                    tone="warn"
                    tip="Files left untouched because the copy already at the destination was newer than the backup, as you chose."
                  />
                )}
                {kind === "snapshot" && result.stats.snapshotsPruned > 0 && (
                  <Stat
                    label="Pruned"
                    value={result.stats.snapshotsPruned.toLocaleString()}
                    tip="Older snapshots of this job removed by the retention setting (Settings → Snapshot retention). Files still shared with newer snapshots are not lost."
                  />
                )}
                {result.stats.reparseSkipped > 0 && (
                  <Stat
                    label="Links skipped"
                    value={result.stats.reparseSkipped.toLocaleString()}
                    tip="Junctions and symbolic links are never followed, so a backup can never wander outside its source. Whatever they point to was not backed up through the link."
                  />
                )}
              </div>
            )}

            {/* The post-copy verification pass (D1): "checked nothing" and "all clean" are
                different statements, and only the second is reassuring. */}
            {verify.map((v, i) =>
              v.mismatches.length === 0 ? (
                <Tip
                  key={i}
                  tip="After copying, BackStar re-reads every copied file and compares its BLAKE3 hash with the hash taken while it was written. A match means the copy on disk is byte-for-byte what was read."
                >
                  <p
                    className="mt-4 flex items-center gap-2 text-[13px]"
                    style={{ color: "var(--c-ok)" }}
                    tabIndex={0}
                  >
                    <Icon name="shield" className="size-4" />
                    Verified {plural(v.examined, "file")} — no mismatches
                  </p>
                </Tip>
              ) : (
                <div key={i} role="alert" className="mt-4">
                  <p className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: "var(--c-danger)" }}>
                    <Icon name="alert" className="size-4" />
                    Verification failed for {v.mismatches.length} of {plural(v.examined, "file")} — the
                    bad copies were removed and will be copied again on the next run
                  </p>
                  <ul className="mt-1 space-y-1 pl-6">
                    {v.mismatches.slice(0, 10).map((m, j) => (
                      <li key={j} className="selectable font-mono text-[12px]">
                        {m}
                      </li>
                    ))}
                  </ul>
                </div>
              ),
            )}
          </div>
        )}

        <div className="relative mt-6 flex gap-2">
          {phase !== "done" ? (
            <Tip tip={cancelling ? "Stopping after the files in flight…" : k.cancelTip}>
              <button
                type="button"
                onClick={() => {
                  // L16: the click must be acknowledged -- a run may take seconds to notice.
                  setCancelling(true);
                  invoke("cancel_run").catch(() => setCancelling(false));
                }}
                disabled={cancelling}
                className="btn btn-ghost-danger"
              >
                <Icon name="stop" />
                {cancelling ? "Cancelling…" : "Cancel"}
              </button>
            </Tip>
          ) : (
            <Tip
              tip={
                kind === "restore"
                  ? "Close this report and return to where you were. Restores are not recorded in Activity, so note anything above you need."
                  : "Close this report and return to where you were. The result stays in Activity."
              }
            >
              <button type="button" onClick={onFinished} className="btn btn-primary" autoFocus>
                <Icon name="check" />
                Done
              </button>
            </Tip>
          )}
        </div>
      </Panel>

      {warnings.length > 0 && (
        <Panel tone="warn" className="p-5">
          <SectionHeader
            title={`${plural(warnings.length, "warning")} during this run`}
            help="Problems that did not stop the run but that you should know about — a source that was skipped, a folder that could not be read, or a destination that cannot save space with hardlinks."
          />
          <ul className="mt-3 space-y-1.5">
            {warnings.map((w, i) => (
              <li key={i} className="selectable flex gap-2 text-[12.5px]" style={{ color: "var(--c-text-dim)" }}>
                <span style={{ color: "var(--c-warn)" }} aria-hidden="true">
                  ▸
                </span>
                {w}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {failures.length > 0 && (
        <Panel tone="danger" className="p-5">
          <SectionHeader
            title={`${plural(failures.length, "file")} could not be copied`}
            help="Usually a file that another program held locked. The rest of the run still completed; these files are retried on the next run."
          />
          <ul className="mt-3 space-y-1.5">
            {failures.slice(0, 20).map((f, i) => (
              <li key={i} className="selectable font-mono text-[12px]">
                <span style={{ color: "var(--c-text)" }}>{f.path}</span>
                <span style={{ color: "var(--c-text-faint)" }}> — {f.message}</span>
              </li>
            ))}
          </ul>
          {failures.length > 20 && (
            <p className="mt-2 text-[12px]" style={{ color: "var(--c-text-faint)" }}>
              …and {failures.length - 20} more
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}
