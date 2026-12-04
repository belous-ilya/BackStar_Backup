import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { HistoryEntry, JobStatus, SnapshotListing } from "./types";
import { dateTime, duration, historyOutcome, human, plural, relativeTime, type HistoryCategory } from "./format";
import { EmptyState, ErrorText, Icon, Panel, SectionHeader, Stat, Tag, Tip } from "./hud";

type Filter = "all" | "ok" | "issues";

const FILTERS: { id: Filter; label: string; tip: string }[] = [
  { id: "all", label: "All", tip: "Every recorded run." },
  { id: "ok", label: "Successful", tip: "Runs that completed with every file copied." },
  {
    id: "issues",
    label: "Issues",
    tip: "Runs that failed, were cancelled, or completed with some files not copied.",
  },
];

function inFilter(category: HistoryCategory, f: Filter): boolean {
  if (f === "all") return true;
  if (f === "ok") return category === "ok";
  return category !== "ok";
}

/** Whether a history entry's snapshot is still on disk, as far as this view could tell. */
type SnapshotState = "exists" | "gone" | "unknown";

function EntryRow({
  entry,
  snapshotJobId,
  snapshotState,
  onOpenSnapshot,
}: {
  entry: HistoryEntry;
  /** The job to open this entry's snapshot under, when it still exists and has one. */
  snapshotJobId: string | null;
  snapshotState: SnapshotState;
  onOpenSnapshot: (jobId: string, snapshotId: string) => void;
}) {
  const o = historyOutcome(entry.outcome);
  const counts = [
    `${entry.filesCopied.toLocaleString()} copied`,
    entry.filesLinked > 0 ? `${entry.filesLinked.toLocaleString()} linked` : null,
    entry.filesDeleted > 0 ? `${entry.filesDeleted.toLocaleString()} deleted` : null,
    entry.filesFailed > 0 ? `${entry.filesFailed.toLocaleString()} failed` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li>
      <Panel tone={o.tone === "danger" ? "danger" : undefined} className="grid gap-x-5 gap-y-1 px-4 py-3 sm:grid-cols-[150px_1fr_auto]">
        <Tip tip={`Started ${dateTime(entry.timestamp)}`}>
          <div tabIndex={0} className="min-w-0">
            <div className="hud-num text-[13px]">{relativeTime(entry.timestamp)}</div>
            <div className="font-mono text-[11px]" style={{ color: "var(--c-text-faint)" }}>
              {dateTime(entry.timestamp)}
            </div>
          </div>
        </Tip>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="hud-title truncate text-[14px]">{entry.job}</span>
            <Tag
              tone={o.tone}
              tip={
                o.category === "ok"
                  ? "The run completed and every file was copied and verified."
                  : o.category === "partial"
                    ? `The run completed, but some files could not be copied (${entry.outcome}). They are retried on the next run.`
                    : o.category === "cancelled"
                      ? "The run was stopped before it finished. A cancelled snapshot is deleted; a cancelled mirror puts staged deletions back."
                      : o.category === "failed"
                        ? `The run could not complete: ${entry.outcome.replace(/^Failed:\s*/, "")}`
                        : entry.outcome
              }
            >
              {o.badge}
            </Tag>
          </div>
          <div className="mt-0.5 text-[12.5px]" style={{ color: "var(--c-text-dim)" }}>
            {counts}
          </div>
          {o.category === "failed" && (
            <div className="selectable mt-0.5 text-[12px]" style={{ color: "var(--c-danger)" }}>
              {entry.outcome}
            </div>
          )}
          <div className="selectable mt-0.5 truncate font-mono text-[11px]" style={{ color: "var(--c-text-faint)" }} title={entry.dest}>
            {entry.dest}
          </div>
        </div>
        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          <Tip tip="How long the run took, and how much data it wrote.">
            <span tabIndex={0} className="hud-num text-[12.5px]" style={{ color: "var(--c-text-dim)" }}>
              {duration(entry.durationMs)} · {human(entry.bytesCopied)}
            </span>
          </Tip>
          {entry.snapshotId &&
            (snapshotJobId && snapshotState === "gone" ? (
              <Tip tip="This snapshot is no longer at the destination. Most often the snapshot retention setting (Settings) removed it as one of the job's oldest; it may also have been deleted by hand. The snapshots that are kept still hold every file that had not changed.">
                <span tabIndex={0} className="hud-label" style={{ color: "var(--c-text-faint)" }}>
                  No longer stored
                </span>
              </Tip>
            ) : snapshotJobId ? (
              <Tip tip={`Open snapshot ${entry.snapshotId} in Snapshots to browse and restore its files.`}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onOpenSnapshot(snapshotJobId, entry.snapshotId!)}
                >
                  <Icon name="snapshots" />
                  Open snapshot
                </button>
              </Tip>
            ) : (
              <Tip tip="The job that made this snapshot no longer exists in BackStar. The snapshot is still on disk at the destination shown.">
                <span tabIndex={0} className="selectable font-mono text-[11px]" style={{ color: "var(--c-text-faint)" }}>
                  snapshot {entry.snapshotId}
                </span>
              </Tip>
            ))}
        </div>
      </Panel>
    </li>
  );
}

/**
 * Every run the app has recorded, newest first (F61) -- including failures and
 * cancellations, which reach history just like successes. This view may stay mounted
 * while a run is in flight (the shell hides rather than unmounts it), so it re-reads on
 * every `backstar://run-finished` rather than only on mount.
 */
export function ActivityView({
  jobs,
  onOpenSnapshot,
}: {
  jobs: JobStatus[];
  onOpenSnapshot: (jobId: string, snapshotId: string) => void;
}) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let disposed = false;
    const refresh = () => {
      invoke<HistoryEntry[]>("get_history")
        .then((h) => {
          if (!disposed) {
            setError(null);
            setEntries(h);
          }
        })
        .catch((e) => {
          if (!disposed) setError(String(e));
        });
    };
    refresh();
    const unlisten = listen<unknown>("backstar://run-finished", refresh);
    return () => {
      disposed = true;
      unlisten.then((f) => f());
    };
  }, [reload]);

  // Which snapshots are still on disk, per snapshot job, so a history row never offers to
  // open one that retention has pruned since. Re-read whenever the history changes. A
  // listing that fails leaves that job "unknown", which keeps the link (the Snapshots
  // view then shows the real error) rather than claiming something was pruned.
  const snapshotJobKey = jobs
    .filter((j) => j.kind === "snapshot")
    .map((j) => j.jobId)
    .join(",");
  const [onDisk, setOnDisk] = useState<Map<string, Set<string> | null>>(new Map());
  useEffect(() => {
    if (!snapshotJobKey) return;
    let disposed = false;
    const ids = snapshotJobKey.split(",");
    Promise.all(
      ids.map((jobId) =>
        invoke<SnapshotListing>("list_snapshots", { jobId })
          .then((l) => new Set([...l.manifests.map((m) => m.id), ...l.unreadable.map(([id]) => id), ...l.incomplete]))
          .catch(() => null),
      ),
    ).then((sets) => {
      if (!disposed) setOnDisk(new Map(ids.map((id, i) => [id, sets[i]])));
    });
    return () => {
      disposed = true;
    };
  }, [snapshotJobKey, entries]);

  function snapshotStateFor(jobId: string | null, snapshotId: string | null): SnapshotState {
    if (!jobId || !snapshotId) return "unknown";
    // An unplugged drive or a missing repository lists as EMPTY, not as an error: that is
    // "cannot see", never "gone". Retention also always keeps at least one snapshot, so an
    // empty listing never means everything was pruned.
    if (jobs.find((j) => j.jobId === jobId)?.volume.kind === "unavailable") return "unknown";
    const set = onDisk.get(jobId);
    if (!set || set.size === 0) return "unknown";
    return set.has(snapshotId) ? "exists" : "gone";
  }

  /** The snapshot job an entry belongs to: by id, or by name for pre-id history lines. */
  function snapshotJobFor(e: HistoryEntry): string | null {
    const job = e.jobId
      ? jobs.find((j) => j.jobId === e.jobId)
      : jobs.find((j) => j.jobName === e.job);
    return job && job.kind === "snapshot" ? job.jobId : null;
  }

  const categorized = (entries ?? []).map((e) => ({ e, c: historyOutcome(e.outcome).category }));
  const okCount = categorized.filter((x) => x.c === "ok").length;
  const issueCount = categorized.length - okCount;
  const written = (entries ?? []).reduce((sum, e) => sum + e.bytesCopied, 0);
  const shown = categorized.filter((x) => inFilter(x.c, filter)).reverse();

  return (
    <div className="flex flex-col gap-5">
      {error && (
        <ErrorText>
          Could not load run history: {error}{" "}
          <button type="button" className="link-btn" onClick={() => setReload((r) => r + 1)}>
            Retry
          </button>
        </ErrorText>
      )}

      {!error && entries === null && (
        <p className="hud-label" style={{ color: "var(--c-text-faint)" }}>
          Reading history…
        </p>
      )}

      {!error && entries?.length === 0 && (
        <EmptyState icon="activity" title="No runs yet">
          Every backup and sync run is recorded here — by hand or on schedule, successes, failures
          and cancellations alike — so you can always see what happened and when.
        </EmptyState>
      )}

      {entries && entries.length > 0 && (
        <>
          <Panel className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            <Stat label="Runs recorded" value={entries.length.toLocaleString()} tip="Every backup and sync run BackStar has recorded on this computer, including scheduled ones." />
            <Stat label="Successful" value={okCount.toLocaleString()} tone="ok" tip="Runs that completed with every file copied and verified." />
            <Stat
              label="With issues"
              value={issueCount.toLocaleString()}
              tone={issueCount > 0 ? "warn" : undefined}
              tip="Runs that failed, were cancelled, or completed with some files not copied. Filter to Issues below to see them."
            />
            <Stat label="Data written" value={human(written)} tip="Total data written across all recorded runs. Unchanged files that were hardlinked are not counted — they cost no space." />
          </Panel>

          <SectionHeader
            code="04"
            title={`Event log · ${plural(shown.length, "run")}`}
            help="Newest first. Restores are not listed here; their results are shown when they finish."
            right={
              <div className="hud-well flex p-0.5" role="radiogroup" aria-label="Filter runs">
                {FILTERS.map((f) => (
                  <Tip key={f.id} tip={f.tip}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={filter === f.id}
                      onClick={() => setFilter(f.id)}
                      className="hud-label rounded-xs px-2.5 py-1 transition-colors"
                      style={
                        filter === f.id
                          ? { background: "rgba(46,230,255,0.14)", color: "var(--c-accent)" }
                          : undefined
                      }
                    >
                      {f.label}
                    </button>
                  </Tip>
                ))}
              </div>
            }
          />

          {shown.length === 0 ? (
            <p className="text-[13px]" style={{ color: "var(--c-text-faint)" }}>
              No runs match this filter.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {shown.map(({ e }, i) => (
                <EntryRow
                  key={`${e.timestamp}-${e.jobId}-${i}`}
                  entry={e}
                  snapshotJobId={snapshotJobFor(e)}
                  snapshotState={snapshotStateFor(snapshotJobFor(e), e.snapshotId)}
                  onOpenSnapshot={onOpenSnapshot}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
