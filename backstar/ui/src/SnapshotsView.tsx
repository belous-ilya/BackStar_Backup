import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  BrowseEntry,
  JobStatus,
  OverwriteArg,
  RestorePlan,
  RestoreTarget,
  SnapshotListing,
  SnapshotManifest,
} from "./types";
import { dateTime, human, outcomeLabel, plural, relativeTime, toneColor } from "./format";
import { EmptyState, ErrorText, Icon, Led, Panel, RevealOnMount, SectionHeader, Tag, Tip, vars } from "./hud";

/** The inline panel for restoring one item, opened from a row in the browser. */
function RestorePanel({
  jobId,
  snapshotId,
  rel,
  name,
  isDir,
  busy,
  onCancel,
  onStart,
}: {
  jobId: string;
  snapshotId: string;
  rel: string;
  name: string;
  isDir: boolean;
  busy: boolean;
  onCancel: () => void;
  onStart: (title: string, start: () => Promise<unknown>) => void;
}) {
  const [original, setOriginal] = useState<string | null | undefined>(undefined);
  // F60: a failed LOOKUP is not the same as "no original recorded" -- keep the error.
  const [originalError, setOriginalError] = useState<string | null>(null);
  const [customFolder, setCustomFolder] = useState<string | null>(null);
  const [mode, setMode] = useState<"original" | "custom">("original");
  const [error, setError] = useState<string | null>(null);
  // F22/D5: overwrite facts computed before anything is written. `null` means either
  // "not checked yet" or "checked, nothing would be overwritten" -- those are the same
  // to the user, since a zero-overwrite plan starts the restore without a dialog.
  const [plan, setPlan] = useState<RestorePlan | null>(null);
  const [planning, setPlanning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    invoke<string | null>("resolve_restore_original", {
      jobId,
      snapshotId,
      snapshotRel: rel,
    })
      .then((p) => {
        if (!cancelled) {
          setOriginal(p);
          if (p === null) setMode("custom");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setOriginalError(String(e));
          setOriginal(null);
          setMode("custom");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, snapshotId, rel]);

  async function pickFolder() {
    try {
      const picked = await open({ directory: true, multiple: false, title: "Restore into this folder" });
      if (typeof picked === "string") {
        setCustomFolder(picked);
        setMode("custom");
      }
    } catch (e) {
      setError(String(e));
    }
  }

  const target: RestoreTarget | null =
    mode === "original"
      ? original
        ? { mode: "original" }
        : null
      : customFolder
        ? { mode: "custom", folder: customFolder }
        : null;

  function startRestore(t: RestoreTarget, overwrite?: OverwriteArg) {
    onStart(`Restore: ${name}`, () =>
      invoke("start_restore", { jobId, snapshotId, snapshotRel: rel, target: t, overwrite }),
    );
  }

  /** F22: never write over a destination file without the user seeing the count first. */
  async function beginRestore() {
    if (!target) return;
    setPlanning(true);
    setError(null);
    try {
      const p = await invoke<RestorePlan>("plan_restore_overwrites", {
        jobId,
        snapshotId,
        snapshotRel: rel,
        target,
      });
      if (p.wouldOverwrite === 0) {
        // Nothing at stake: the default "fail on any overwrite" policy is fine.
        startRestore(target);
      } else {
        setPlan(p);
      }
    } catch (e) {
      // A plan that cannot be computed (an unreadable snapshot subtree) must not degrade
      // into "just restore anyway" -- an understated confirmation is worse than none.
      setError(`Could not check what would be overwritten: ${String(e)}`);
    } finally {
      setPlanning(false);
    }
  }

  const busyTip = "Another operation is running. Wait for it to finish, or cancel it, first.";

  if (plan) {
    const newer = plan.entries.filter((e) => e.destNewer);
    const danger = plan.wouldOverwriteNewer > 0;
    return (
      <Panel tone={danger ? "danger" : "warn"} className="p-5" role="dialog" aria-label="Confirm overwrite">
        <SectionHeader
          code="!!"
          codeTone={danger ? "danger" : "warn"}
          title="Confirm overwrite"
          help="Restoring here would replace files that already exist. Nothing has been written yet — choose how to handle them, or cancel."
        />
        <h3 className="hud-title mt-2 text-[16px]">Restore &ldquo;{name}&rdquo;</h3>
        <p className="mt-1.5 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
          {plural(plan.wouldOverwrite, "existing file")} at the destination will be overwritten.
        </p>
        {danger && (
          <>
            <p className="mt-2 text-[13px] font-medium" style={{ color: "var(--c-danger)" }}>
              {plan.wouldOverwriteNewer.toLocaleString()} of{" "}
              {plan.wouldOverwriteNewer === 1 ? "them is" : "them are"} NEWER than the backup —
              overwriting destroys work that was never backed up:
            </p>
            <ul className="hud-well mt-2 space-y-2 px-3 py-2.5">
              {newer.slice(0, 10).map((e) => (
                <li key={e.rel} className="selectable" title={e.dest}>
                  <span className="block truncate font-mono text-[12px]">{e.dest}</span>
                  {/* Both dates, so "newer" is something the user can SEE, not trust:
                      the live file's mtime against the backed-up copy's. */}
                  <span className="block text-[11.5px]" style={{ color: "var(--c-text-faint)" }}>
                    yours {e.destMtime ? dateTime(e.destMtime) : "date unknown"} · backup{" "}
                    {e.srcMtime ? dateTime(e.srcMtime) : "date unknown"}
                  </span>
                </li>
              ))}
              {newer.length > 10 && (
                <li className="text-[12px]" style={{ color: "var(--c-text-faint)" }}>
                  …and {newer.length - 10} more
                </li>
              )}
            </ul>
          </>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {/* Destructive-choice discipline: Cancel is secondary AND default-focused. */}
          <Tip tip="Go back without restoring anything.">
            <button type="button" onClick={onCancel} autoFocus className="btn btn-ghost">
              Cancel
            </button>
          </Tip>
          {danger && target && (
            <Tip tip={busy ? busyTip : "Restore everything except the files that are newer at the destination — those are left exactly as they are."}>
              <button type="button" onClick={() => startRestore(target, "ifOlder")} disabled={busy} className="btn btn-ghost">
                <Icon name="shield" />
                Keep newer files
              </button>
            </Tip>
          )}
          {target && (
            <Tip
              tip={
                busy
                  ? busyTip
                  : danger
                    ? "Replace every existing file with the backup copy, including the newer ones listed above."
                    : "Replace the existing files with the backup copies."
              }
            >
              <button
                type="button"
                onClick={() => startRestore(target, "always")}
                disabled={busy}
                className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
              >
                {danger ? "Overwrite everything" : `Overwrite ${plural(plan.wouldOverwrite, "file")}`}
              </button>
            </Tip>
          )}
        </div>
      </Panel>
    );
  }

  return (
    <Panel tone="ok" className="p-5" aria-label={`Restore ${name}`}>
      <SectionHeader
        title="Restore"
        help="Copy this item out of the snapshot. The snapshot itself is never changed. You will be asked before any existing file is overwritten."
      />
      <h3 className="hud-title mt-2 flex items-center gap-2 text-[16px]">
        <Icon name={isDir ? "folder" : "file"} className="size-4" style={{ color: "var(--c-accent)" }} />
        {name}
      </h3>

      <div className="mt-3 grid gap-2" role="radiogroup" aria-label="Restore to">
        <label className="hud-option" style={vars({ "--opt": "var(--c-ok)" })}>
          <input
            type="radio"
            name="restore-mode"
            className="sr-only"
            checked={mode === "original"}
            disabled={original === undefined || original === null || originalError !== null}
            onChange={() => setMode("original")}
          />
          <span className="text-[13.5px] font-medium">To its original location</span>
          <span className="mt-0.5 block text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            {original === undefined && "Looking up where it came from…"}
            {originalError !== null && (
              <span style={{ color: "var(--c-warn)" }}>
                Couldn&rsquo;t look up the original location: {originalError}
              </span>
            )}
            {original === null && originalError === null && "Not recorded for this item — choose a folder instead."}
          </span>
          {original && (
            <span className="selectable mt-1 block break-all font-mono text-[12px]" style={{ color: "var(--c-text-dim)" }}>
              {original}
            </span>
          )}
        </label>

        <label className="hud-option" style={vars({ "--opt": "var(--c-ok)" })}>
          <input
            type="radio"
            name="restore-mode"
            className="sr-only"
            checked={mode === "custom"}
            onChange={() => setMode("custom")}
          />
          <span className="text-[13.5px] font-medium">To a folder you choose</span>
          <span className="mt-0.5 block text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            {isDir ? "The folder is restored as a subfolder of the one you pick." : "The file is restored into the folder you pick."}
          </span>
          {customFolder && (
            <span className="selectable mt-1 block break-all font-mono text-[12px]" style={{ color: "var(--c-text-dim)" }}>
              {customFolder}\{name}
            </span>
          )}
        </label>
        {mode === "custom" && (
          <div>
            <Tip tip="Pick the folder to restore into. Restoring somewhere new is the safest way to compare a backup with what you have now.">
              <button type="button" onClick={pickFolder} className="btn btn-ghost btn-sm">
                <Icon name="folder" />
                {customFolder ? "Choose a different folder…" : "Choose folder…"}
              </button>
            </Tip>
          </div>
        )}
      </div>

      {error && <ErrorText className="mt-3">{error}</ErrorText>}

      <div className="mt-4 flex flex-wrap gap-2">
        <Tip tip="Close this panel without restoring.">
          <button type="button" onClick={onCancel} className="btn btn-ghost">
            Cancel
          </button>
        </Tip>
        <Tip
          tip={
            busy
              ? busyTip
              : !target
                ? mode === "custom"
                  ? "Choose a folder to restore into first."
                  : "The original location is not available; choose a folder instead."
                : "Check what would be overwritten, then restore. If nothing would be overwritten, the restore starts straight away."
          }
        >
          <button
            type="button"
            disabled={!target || planning || busy}
            onClick={beginRestore}
            className="btn btn-primary"
          >
            <Icon name="restore" />
            {planning ? "Checking…" : "Restore…"}
          </button>
        </Tip>
      </div>
    </Panel>
  );
}

/** One snapshot in the timeline list. */
function SnapshotNode({
  active,
  tone,
  title,
  meta,
  badge,
  madeBy,
  onClick,
  tip,
}: {
  active: boolean;
  tone: "ok" | "warn" | "danger" | "neutral";
  title: string;
  meta: string;
  badge: string;
  /** Set when another job name made this snapshot (a shared destination, or a rename). */
  madeBy?: string;
  onClick: () => void;
  tip: string;
}) {
  return (
    <li>
      <Tip tip={tip} side="right" className="flex w-full">
        <button
          type="button"
          onClick={onClick}
          aria-current={active ? "true" : undefined}
          className="relative flex w-full items-start gap-3 rounded-[3px] py-2.5 pr-3 pl-7 text-left transition-colors hover:bg-white/3"
          style={active ? { background: "rgba(46,230,255,0.08)", boxShadow: "inset 2px 0 0 var(--c-accent)" } : undefined}
        >
          <span className="absolute top-3.5 left-2.5">
            <Led tone={tone} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-medium" style={{ color: active ? "var(--c-accent)" : undefined }}>
                {title}
              </span>
              <span className="hud-label shrink-0" style={{ color: toneColor(tone) }}>
                {badge}
              </span>
            </span>
            <span className="mt-0.5 block truncate text-[11.5px]" style={{ color: "var(--c-text-faint)" }}>
              {meta}
            </span>
            {madeBy && (
              <span className="mt-1 block truncate text-[11px]" style={{ color: "var(--c-violet)" }}>
                made by “{madeBy}”
              </span>
            )}
          </span>
        </button>
      </Tip>
    </li>
  );
}

function ManifestSummary({ m }: { m: SnapshotManifest }) {
  const o = outcomeLabel(m.outcome);
  return (
    <div className="hud-well mb-4 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone={o.tone} tip={`How the run that made this snapshot ended: ${o.text}.`}>
          {o.badge}
        </Tag>
        <span className="text-[12.5px]" style={{ color: "var(--c-text-dim)" }}>
          {dateTime(m.finished)} · {plural(m.filesCopied + m.filesLinked, "file")} ·{" "}
          {human(m.bytesCopied + m.bytesLinked)}
        </span>
        <Tip tip="Files new or changed in this run were copied; unchanged files were hardlinked from the previous snapshot and use no extra space.">
          <span tabIndex={0} className="text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            {m.filesCopied.toLocaleString()} copied · {m.filesLinked.toLocaleString()} linked
          </span>
        </Tip>
      </div>
      {m.sources.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {m.sources.map((s) => (
            <li key={s.name} className="flex min-w-0 items-center gap-2 text-[12px]">
              <Icon name="folder" className="size-3.5 shrink-0" style={{ color: "var(--c-accent)" }} />
              <span className="shrink-0 font-medium">{s.name}</span>
              <span className="shrink-0" style={{ color: "var(--c-text-faint)" }}>
                from
              </span>
              <span className="selectable truncate font-mono" style={{ color: "var(--c-text-dim)" }} title={s.original}>
                {s.original}
              </span>
            </li>
          ))}
        </ul>
      )}
      {m.skippedSources.length > 0 && (
        <p className="mt-2 flex items-start gap-2 text-[12px]" style={{ color: "var(--c-warn)" }}>
          <Icon name="alert" className="mt-0.5 size-3.5 shrink-0" />
          Not in this snapshot (missing when it ran): {m.skippedSources.join(", ")}
        </p>
      )}
    </div>
  );
}

export function SnapshotsView({
  jobs: allJobs,
  busy,
  initialJobId,
  initialSnapshotId,
  onRestoreStarted,
  onNewJob,
}: {
  jobs: JobStatus[];
  busy: boolean;
  initialJobId?: string;
  initialSnapshotId?: string;
  onRestoreStarted: (title: string, start: () => Promise<unknown>) => void;
  onNewJob: () => void;
}) {
  // Snapshots belong to snapshot jobs; a mirror keeps one live copy and no history.
  // F62: disabled jobs are listed (marked) -- their backups stay reachable.
  const jobs = allJobs.filter((j) => j.kind === "snapshot");
  const [jobId, setJobId] = useState<string | null>(
    (initialJobId && jobs.some((j) => j.jobId === initialJobId) ? initialJobId : jobs[0]?.jobId) ?? null,
  );
  const [listing, setListing] = useState<SnapshotListing | null>(null);
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  const [path, setPath] = useState<string[]>([]);
  const [entries, setEntries] = useState<BrowseEntry[] | null>(null);
  const [restoring, setRestoring] = useState<{ rel: string; name: string; isDir: boolean } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const pendingSnapshot = useRef(initialSnapshotId ?? null);

  // The selected job was deleted elsewhere: fall back rather than show a dead selection.
  const jobGone = jobId !== null && !jobs.some((j) => j.jobId === jobId);
  useEffect(() => {
    if (jobGone) setJobId(jobs[0]?.jobId ?? null);
  }, [jobGone, jobs]);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    setListError(null);
    setListing(null);
    setSnapshotId(null);
    setPath([]);
    setEntries(null);
    setRestoring(null);
    invoke<SnapshotListing>("list_snapshots", { jobId })
      .then((l) => {
        if (cancelled) return;
        setListing(l);
        // Arrived from Activity's "Open snapshot": select it once it is listed.
        const want = pendingSnapshot.current;
        pendingSnapshot.current = null;
        if (
          want &&
          (l.manifests.some((m) => m.id === want) ||
            l.unreadable.some(([id]) => id === want) ||
            l.incomplete.includes(want))
        ) {
          setSnapshotId(want);
        }
      })
      .catch((e) => {
        if (!cancelled) setListError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, reloadKey]);

  useEffect(() => {
    if (!jobId || !snapshotId) return;
    let cancelled = false;
    setBrowseError(null);
    setEntries(null);
    setRestoring(null);
    invoke<BrowseEntry[]>("browse_snapshot", {
      jobId,
      snapshotId,
      snapshotRel: path.join("/"),
    })
      .then((e) => {
        if (!cancelled) setEntries(e);
      })
      .catch((e) => {
        if (!cancelled) setBrowseError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, snapshotId, path]);

  // F63: zero jobs is an explicit state, not an eternal "Loading…".
  if (jobs.length === 0) {
    return (
      <EmptyState
        icon="snapshots"
        title={allJobs.length === 0 ? "No backup jobs yet" : "No snapshot jobs"}
        action={
          <button type="button" className="btn btn-primary" onClick={onNewJob}>
            <Icon name="plus" />
            Create a snapshot job
          </button>
        }
      >
        Snapshots are the point-in-time backups that snapshot jobs make. Each one is a complete
        copy you can browse here and restore files from.
        {allJobs.length > 0 && " Your current jobs are mirrors, which keep a single live copy and no history."}
      </EmptyState>
    );
  }

  const activeJob = jobs.find((j) => j.jobId === jobId);
  const manifest = listing?.manifests.find((m) => m.id === snapshotId) ?? null;
  const total = listing ? listing.manifests.length + listing.unreadable.length + listing.incomplete.length : 0;

  function selectSnapshot(id: string) {
    setSnapshotId(id);
    setPath([]);
  }

  return (
    <div className="grid gap-5 md:grid-cols-[300px_1fr]">
      <aside className="flex min-w-0 flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="flex items-center gap-2">
            <span className="hud-label">Job</span>
          </span>
          <Tip tip="Choose whose snapshots to browse. Disabled jobs are listed too, so their backups stay reachable." className="flex w-full">
            <select
              value={jobId ?? ""}
              onChange={(e) => setJobId(e.target.value)}
              className="hud-input"
            >
              {jobs.map((j) => (
                <option key={j.jobId} value={j.jobId}>
                  {j.jobName}
                  {!j.enabled ? " (disabled)" : ""}
                </option>
              ))}
            </select>
          </Tip>
        </label>

        <Panel className="flex min-h-0 flex-1 flex-col p-2">
          <SectionHeader
            className="px-2 pt-1 pb-2"
            title={listing ? `Timeline · ${total}` : "Timeline"}
            help="Every snapshot of this job, newest first. Each one is a complete copy of the job's folders at that moment. Damaged or unfinished ones are shown honestly rather than hidden."
            right={
              <Tip tip="Re-read the snapshot list from the destination.">
                <button
                  type="button"
                  className="grid size-6 place-items-center rounded text-(--c-text-faint) transition-colors hover:text-(--c-accent)"
                  onClick={() => setReloadKey((k) => k + 1)}
                  aria-label="Refresh snapshots"
                >
                  <Icon name="sync" className="size-3.5" />
                </button>
              </Tip>
            }
          />
          <div className="relative overflow-y-auto" style={{ maxHeight: "calc(100vh - 300px)" }}>
            {/* The timeline spine. */}
            <span className="absolute top-2 bottom-2 left-[13.5px] w-px" style={{ background: "var(--c-border-strong)" }} aria-hidden="true" />
            {listError && (
              <div className="px-2 py-2">
                <ErrorText>
                  {listError}{" "}
                  <button type="button" className="link-btn" onClick={() => setReloadKey((k) => k + 1)}>
                    Retry
                  </button>
                </ErrorText>
              </div>
            )}
            {listing === null && !listError && (
              <p className="px-3 py-3 text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
                Reading snapshots…
              </p>
            )}
            {listing && total === 0 && (
              <p className="px-3 py-3 text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
                {activeJob?.jobName ?? "This job"} has no snapshots yet. Run it from Home or Jobs to
                make the first one.
              </p>
            )}
            <ul className="relative">
              {listing?.manifests.map((s) => {
                const o = outcomeLabel(s.outcome);
                // Everything at the destination is listed -- hiding a renamed job's older
                // snapshots would look like data loss -- but another job's are labelled.
                const madeBy = activeJob && s.job !== activeJob.jobName ? s.job : undefined;
                return (
                  <SnapshotNode
                    key={s.id}
                    active={s.id === snapshotId}
                    tone={o.tone === "accent" ? "neutral" : o.tone}
                    title={relativeTime(s.finished)}
                    meta={`${dateTime(s.finished)} · ${(s.filesCopied + s.filesLinked).toLocaleString()} files · ${human(s.bytesCopied + s.bytesLinked)}`}
                    badge={o.badge}
                    madeBy={madeBy}
                    tip={
                      madeBy
                        ? `${o.text}. Made by "${madeBy}" — another job that writes to the same destination, or this job under an earlier name. It is listed so nothing at the destination is hidden; you can still browse and restore from it.`
                        : `${o.text}. Open it to browse its files and restore any of them.`
                    }
                    onClick={() => selectSnapshot(s.id)}
                  />
                );
              })}

              {/* F19: a snapshot whose MANIFEST is unreadable is not nothing -- the tree on
                  disk may be fully intact, so it stays browsable, labelled honestly. */}
              {listing?.unreadable.map(([id, err]) => (
                <SnapshotNode
                  key={id}
                  active={id === snapshotId}
                  tone="warn"
                  title={id}
                  meta={`Record unreadable: ${err}`}
                  badge="Damaged"
                  tip="This snapshot's record (its manifest) could not be read, but its files may be fully intact. You can still browse it and restore to a folder you choose."
                  onClick={() => selectSnapshot(id)}
                />
              ))}

              {/* Manifest-less dirs are an interrupted run's leftovers (pruned by the next
                  run). Browsable as plain folders, but never presented as finished backups. */}
              {listing?.incomplete.map((id) => (
                <SnapshotNode
                  key={id}
                  active={id === snapshotId}
                  tone="neutral"
                  title={id}
                  meta="Leftover from a run that did not finish"
                  badge="Unfinished"
                  tip="A run was interrupted before it finished this snapshot, so it may be missing files. The job's next run deletes it. You can still browse it."
                  onClick={() => selectSnapshot(id)}
                />
              ))}
            </ul>
          </div>
        </Panel>
      </aside>

      <Panel className="min-w-0 p-5">
        {!snapshotId && (
          <div className="flex flex-col items-center py-14 text-center">
            <Icon name="snapshots" className="size-8" style={{ color: "var(--c-text-faint)" }} />
            <p className="mt-3 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
              Pick a snapshot from the timeline to browse its files.
            </p>
            <p className="mt-1 text-[12px]" style={{ color: "var(--c-text-faint)" }}>
              Every snapshot is a complete copy — restore a single file or a whole folder from any of them.
            </p>
          </div>
        )}

        {snapshotId && (
          <>
            {manifest && <ManifestSummary m={manifest} />}

            <nav className="mb-3 flex flex-wrap items-center gap-1 text-[12.5px]" aria-label="Folder path">
              <Tip tip="Back to the top of this snapshot.">
                <button
                  type="button"
                  onClick={() => setPath([])}
                  className="hud-well flex items-center gap-1.5 px-2 py-1 font-mono"
                  style={{ color: path.length === 0 ? "var(--c-text)" : "var(--c-accent)" }}
                >
                  <Icon name="snapshots" className="size-3.5" />
                  {snapshotId}
                </button>
              </Tip>
              {path.map((seg, i) => (
                <span key={i} className="flex items-center gap-1">
                  <Icon name="chevron" className="size-3" style={{ color: "var(--c-text-faint)" }} />
                  <button
                    type="button"
                    onClick={() => setPath(path.slice(0, i + 1))}
                    className="rounded px-1.5 py-1"
                    style={{ color: i === path.length - 1 ? "var(--c-text)" : "var(--c-accent)" }}
                  >
                    {seg}
                  </button>
                </span>
              ))}
            </nav>

            {browseError && <ErrorText className="mb-3">{browseError}</ErrorText>}

            {entries === null && !browseError && (
              <p className="text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
                Reading folder…
              </p>
            )}

            <ul className="flex flex-col">
              {path.length > 0 && (
                <li className="border-b" style={{ borderColor: "var(--c-border)" }}>
                  <button
                    type="button"
                    onClick={() => setPath(path.slice(0, -1))}
                    className="flex w-full items-center gap-2 py-2 text-left text-[13px] hover:text-(--c-accent)"
                    style={{ color: "var(--c-text-dim)" }}
                  >
                    <Icon name="up" className="size-4" />
                    Up one level
                  </button>
                </li>
              )}
              {entries?.map((e) => {
                const rel = [...path, e.name].join("/");
                return (
                  <li
                    key={e.name}
                    className="group flex items-center justify-between gap-3 border-b py-1.5 last:border-b-0"
                    style={{ borderColor: "var(--c-border)" }}
                  >
                    {e.isDir ? (
                      <Tip tip="Open this folder." className="flex min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setPath([...path, e.name])}
                          className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left text-[13px] hover:text-(--c-accent)"
                        >
                          <Icon name="folder" className="size-4 shrink-0" style={{ color: "var(--c-accent)" }} />
                          <span className="truncate">{e.name}</span>
                        </button>
                      </Tip>
                    ) : (
                      <span className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-[13px]">
                        <Icon name="file" className="size-4 shrink-0" style={{ color: "var(--c-text-faint)" }} />
                        <span className="selectable truncate">{e.name}</span>
                        {e.size !== null && (
                          <span className="hud-num shrink-0 text-[11.5px]" style={{ color: "var(--c-text-faint)" }}>
                            {human(e.size)}
                          </span>
                        )}
                      </span>
                    )}
                    <Tip tip={`Restore this ${e.isDir ? "folder and everything in it" : "file"} — to where it came from, or to a folder you choose.`}>
                      <button
                        type="button"
                        onClick={() => setRestoring({ rel, name: e.name, isDir: e.isDir })}
                        className="btn btn-ghost btn-sm"
                        aria-label={`Restore ${e.name}`}
                      >
                        <Icon name="restore" />
                        Restore
                      </button>
                    </Tip>
                  </li>
                );
              })}
              {entries?.length === 0 && (
                <li className="py-2 text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
                  This folder is empty.
                </li>
              )}
            </ul>

            {restoring && (
              <div className="mt-4">
                {/* Keyed with the panel: choosing another item scrolls to it again. */}
                <RevealOnMount key={restoring.rel}>
                  <RestorePanel
                    jobId={jobId!}
                    snapshotId={snapshotId}
                    rel={restoring.rel}
                    name={restoring.name}
                    isDir={restoring.isDir}
                    busy={busy}
                    onCancel={() => setRestoring(null)}
                    onStart={(title, start) => {
                      // The form (and any overwrite confirmation) is spent once the
                      // restore starts: it must not reappear, armed, after Done.
                      setRestoring(null);
                      onRestoreStarted(title, start);
                    }}
                  />
                </RevealOnMount>
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}
