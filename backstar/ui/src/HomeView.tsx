import { useState } from "react";
import type { AppStatus, JobStatus } from "./types";
import {
  HEALTH,
  JOB_KIND,
  PROTECTION,
  historyOutcome,
  nextScheduledRun,
  plural,
  relativeTime,
  scheduleTime,
  toneColor,
  volumeInfo,
  whenLabel,
  type Tone,
} from "./format";
import { MirrorConfirm } from "./MirrorConfirm";
import { EmptyState, Icon, Led, Panel, Ring, SectionHeader, Stat, Tag, Tip } from "./hud";

/** Each job counts only its own snapshots, so a plain sum never double-counts. */
function totalSnapshots(jobs: JobStatus[]): number {
  return jobs.reduce((sum, j) => sum + (j.kind === "snapshot" ? j.snapshotCount : 0), 0);
}

/** The integrity core: the overall verdict, stated plainly, with its supporting readouts. */
function StatusHero({ status, onOpenJobs }: { status: AppStatus; onOpenJobs: () => void }) {
  const p = PROTECTION[status.protection];
  const enabled = status.jobs.filter((j) => j.enabled);
  const healthy = enabled.filter((j) => j.health === "ok").length;
  const lastRun = enabled
    .map((j) => j.lastRun?.timestamp)
    .filter((t): t is string => !!t)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const next = nextScheduledRun(enabled.flatMap((j) => (j.schedule ? [j.schedule] : [])));
  const snapshots = totalSnapshots(status.jobs);

  return (
    <Panel tone={p.tone} className="overflow-hidden p-6" aria-label="Protection status">
      <div className="hud-scan" aria-hidden="true" />
      <div className="relative flex flex-col items-center gap-6 md:flex-row md:items-center">
        <Tip
          tip={
            enabled.length === 0
              ? "No enabled jobs to measure."
              : `${healthy} of ${plural(enabled.length, "enabled job")} ${healthy === 1 ? "is" : "are"} fully protected right now (green status light). The ring fills as more of them are.`
          }
        >
          <div tabIndex={0} aria-label="Jobs protected">
            <Ring fraction={enabled.length ? healthy / enabled.length : null} tone={p.tone}>
              <div>
                <div className="hud-num text-[38px] font-semibold leading-none">
                  {enabled.length ? (
                    <>
                      {healthy}
                      <span style={{ color: "var(--c-text-faint)" }}>/{enabled.length}</span>
                    </>
                  ) : (
                    "--"
                  )}
                </div>
                <div className="hud-label mt-1.5">{enabled.length ? "Protected" : "None active"}</div>
              </div>
            </Ring>
          </div>
        </Tip>

        <div className="min-w-0 flex-1">
          <Tip tip={p.tip}>
            <span
              tabIndex={0}
              className="hud-label inline-flex items-center gap-2"
              style={{ color: toneColor(p.tone) }}
            >
              <Led tone={p.tone} pulse={p.tone === "danger" || p.tone === "warn"} />
              {p.label}
            </span>
          </Tip>
          <h1 className="hud-title mt-2 text-[28px] leading-tight">{status.headline}</h1>
          <p className="mt-2 max-w-[62ch] text-[14px]" style={{ color: "var(--c-text-dim)" }}>
            {status.detail}
          </p>
          {/* Jobs exist but all are switched off: the fix lives in Jobs. (With no jobs at
              all, the empty state below carries the one "create" action.) */}
          {status.protection === "no-jobs" && status.jobs.length > 0 && (
            <Tip tip="Open the job list to switch a job back on.">
              <button type="button" className="btn btn-primary mt-4" onClick={onOpenJobs}>
                <Icon name="jobs" />
                Open jobs
              </button>
            </Tip>
          )}

          <div className="hud-divider mt-5" />
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat
              label="Enabled jobs"
              value={enabled.length.toLocaleString()}
              sub={
                status.jobs.length === 0
                  ? "none set up yet"
                  : status.jobs.length > enabled.length
                    ? `${status.jobs.length - enabled.length} disabled`
                    : "all active"
              }
              tip="Jobs that are switched on. Disabled jobs never run and are left out of the status, but their backups stay browsable."
            />
            <Stat
              label="Snapshots"
              value={snapshots.toLocaleString()}
              sub="stored"
              tip="Complete snapshots your snapshot jobs have made that are still stored. Each is a full point-in-time copy you can browse and restore from in Snapshots."
            />
            <Stat
              label="Last backup"
              value={lastRun ? relativeTime(lastRun) : "Never"}
              sub={lastRun ? "most recent success" : "nothing has run yet"}
              tip="The most recent successful run of any enabled job."
            />
            <Stat
              label="Next run"
              value={next ? whenLabel(next) : "Manual"}
              sub={next ? "scheduled" : "no schedules set"}
              tip="When Windows Task Scheduler next runs one of your scheduled jobs. Scheduled runs happen even while BackStar is closed, and a run missed while the computer was off catches up when it is next on."
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** One job's module: its light, its facts, its problems, and what you can do with it. */
function JobCard({
  job,
  busy,
  onRun,
  onBrowse,
  onEdit,
}: {
  job: JobStatus;
  busy: boolean;
  onRun: (j: JobStatus) => void;
  onBrowse: (j: JobStatus) => void;
  onEdit: (j: JobStatus) => void;
}) {
  const isMirror = job.kind === "mirror";
  const health = HEALTH[job.health];
  const kind = JOB_KIND[job.kind];
  const vol = volumeInfo(job.volume, job.kind);
  const problems: { tone: "warn" | "danger"; text: string }[] = [];

  if (job.missingSources.length > 0) {
    problems.push({
      tone: "danger",
      text: `${plural(job.missingSources.length, "source folder")} missing (${job.missingSources.slice(0, 2).join(", ")}${job.missingSources.length > 2 ? ", …" : ""}) — this job is not backing up what you think it is`,
    });
  }
  // Hardlink economics only apply to versioned snapshots; a mirror recopies or skips
  // files but never links, so an exFAT destination is a non-issue for it.
  if (!isMirror && job.volume.kind === "local" && !job.volume.hardLinks) {
    problems.push({
      tone: "warn",
      text: `The destination is ${job.volume.filesystem}, which has no hardlinks — every snapshot costs its full size`,
    });
  }
  if (job.sameVolumeAsSource) {
    problems.push({
      tone: "warn",
      text: "Source and destination are on the same physical drive — this protects against deletion, not against the drive failing",
    });
  }
  if (job.scheduledMissed) {
    problems.push({
      tone: "warn",
      text: "A scheduled run was missed — the computer was probably off at the scheduled time",
    });
  }
  if (!isMirror && job.unreadableSnapshots > 0) {
    problems.push({
      tone: "warn",
      text: `${plural(job.unreadableSnapshots, "snapshot record")} could not be read — the files may still be intact; see Snapshots`,
    });
  }

  // F55: the latest ATTEMPT answers "did the last run go wrong?", separately from the
  // latest run that actually protected something. A failure newer than the last success
  // must not hide behind a cheerful relative time.
  const attempt = job.lastAttempt;
  const attemptOutcome = attempt ? historyOutcome(attempt.outcome) : null;
  const attemptFailed =
    attempt != null && attemptOutcome !== null && attemptOutcome.category !== "ok" && attemptOutcome.category !== "partial";
  const attemptIsNewest =
    attemptFailed &&
    (!job.lastRun || Date.parse(attempt.timestamp) >= Date.parse(job.lastRun.timestamp));

  const unavailable = job.volume.kind === "unavailable";
  const blocked =
    !job.enabled
      ? "This job is disabled. Enable it in its settings (Edit) to run it."
      : job.missingSources.length > 0
        ? "A source folder is missing. Fix or remove it in the job's settings (Edit) first."
        : unavailable
          ? "The destination drive is not connected. Connect it, then try again."
          : busy
            ? "Another operation is running. Wait for it to finish, or cancel it, first."
            : null;

  const sources = [
    job.sourceCount > 0 ? plural(job.sourceCount, "folder") : null,
    job.presetCount > 0 ? plural(job.presetCount, "preset") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const lastTone: Tone = attemptIsNewest ? "warn" : "neutral";

  return (
    <Panel as="article" tone={job.health === "at-risk" ? "danger" : undefined} className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="hud-title flex min-w-0 items-center gap-2.5 text-[16px]">
            <Tip tip={`${health.label}. ${health.tip}`}>
              <span tabIndex={0} aria-label={`Status: ${health.label}`} className="grid place-items-center">
                <Led tone={health.tone} pulse={job.health === "at-risk"} />
              </span>
            </Tip>
            <span className="truncate">{job.jobName}</span>
          </h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Tag tone={kind.tone} tip={kind.tip}>
              {kind.label}
            </Tag>
            {job.schedule && (
              <Tag
                tone="neutral"
                icon="clock"
                tip={`Runs automatically every day at ${scheduleTime(job.schedule)} through Windows Task Scheduler, even while BackStar is closed.`}
              >
                Daily {scheduleTime(job.schedule)}
              </Tag>
            )}
            {!job.enabled && (
              <Tag tone="neutral" tip={HEALTH.disabled.tip}>
                Disabled
              </Tag>
            )}
          </div>
        </div>
        <Tip tip={health.tip}>
          <span
            tabIndex={0}
            className="hud-label shrink-0"
            style={{ color: toneColor(health.tone) }}
          >
            {health.label}
          </span>
        </Tip>
      </div>

      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
        <dt className="hud-label pt-0.5">Sources</dt>
        <dd>{sources || "none"}</dd>
        <dt className="hud-label pt-0.5">Destination</dt>
        <dd className="selectable truncate font-mono text-[12px]" title={job.dest}>
          {job.dest}
        </dd>
        <dt className="hud-label pt-0.5">Drive</dt>
        <dd>
          <Tip tip={vol.tip}>
            <span tabIndex={0} style={{ color: vol.tone === "neutral" ? "var(--c-text-dim)" : toneColor(vol.tone) }}>
              {vol.text}
            </span>
          </Tip>
        </dd>
        <dt className="hud-label pt-0.5">Last run</dt>
        <dd>
          {attemptIsNewest && attempt ? (
            <Tip tip={`The most recent attempt did not complete: ${attempt.outcome}. The last successful run still counts for the status light. Details are in Activity.`}>
              <span tabIndex={0} style={{ color: toneColor(lastTone) }}>
                {attemptOutcome?.category === "cancelled" ? "Cancelled" : "Failed"} · {relativeTime(attempt.timestamp)}
              </span>
            </Tip>
          ) : job.lastRun ? (
            <>
              {relativeTime(job.lastRun.timestamp)}
              <span style={{ color: "var(--c-text-faint)" }}>
                {" · "}
                {job.lastRun.filesCopied.toLocaleString()} copied
                {!isMirror && job.lastRun.filesLinked > 0 && ` · ${job.lastRun.filesLinked.toLocaleString()} linked`}
                {isMirror && job.lastRun.filesDeleted > 0 && ` · ${job.lastRun.filesDeleted.toLocaleString()} deleted`}
                {job.lastRun.filesFailed > 0 && ` · ${job.lastRun.filesFailed.toLocaleString()} failed`}
              </span>
            </>
          ) : (
            <span style={{ color: "var(--c-text-faint)" }}>never</span>
          )}
        </dd>
        {/* Snapshot framing belongs to snapshot jobs: a mirror has no history to count. */}
        {!isMirror && (
          <>
            <dt className="hud-label pt-0.5">Snapshots</dt>
            <dd>
              <Tip tip="Complete snapshots this job has made under its current name that are still stored; retention (in Settings) decides how many are kept. Snapshots made before a rename stay browsable in Snapshots, labelled with the old name.">
                <span tabIndex={0}>{job.snapshotCount.toLocaleString()}</span>
              </Tip>
              {job.incompleteSnapshots > 0 && (
                <span style={{ color: "var(--c-text-faint)" }}>
                  {" "}
                  · {job.incompleteSnapshots} unfinished (cleaned up by the next run)
                </span>
              )}
            </dd>
          </>
        )}
      </dl>

      {problems.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {problems.map((p, i) => (
            <li
              key={i}
              className="flex gap-2 text-[12.5px] leading-snug"
              style={{ color: p.tone === "danger" ? "var(--c-danger)" : "var(--c-warn)" }}
            >
              <Icon name="alert" className="mt-0.5 size-3.5 shrink-0" />
              <span>{p.text}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        <Tip
          tip={
            blocked ??
            (isMirror
              ? "Preview what a sync would add, update and delete. Nothing changes until you confirm."
              : "Take a new snapshot now. Only new and changed files are copied; everything else is linked from the last snapshot.")
          }
        >
          <button
            type="button"
            onClick={() => onRun(job)}
            disabled={blocked !== null}
            className={`btn ${isMirror ? "btn-danger" : "btn-primary"}`}
          >
            <Icon name={isMirror ? "sync" : "play"} />
            {/* A mirror deletes at the destination, so it must never read as a plain
                backup, and it always previews first (the "…" promises a dialog). */}
            {isMirror ? "Sync now…" : "Back up now"}
          </button>
        </Tip>
        {!isMirror && (
          <Tip tip="Browse this job's snapshots and restore files or folders from any of them.">
            <button type="button" className="btn btn-ghost" onClick={() => onBrowse(job)}>
              <Icon name="snapshots" />
              Snapshots
            </button>
          </Tip>
        )}
        <Tip tip="Change this job's folders, destination, filters and schedule.">
          <button type="button" className="btn btn-ghost" onClick={() => onEdit(job)}>
            <Icon name="edit" />
            Edit
          </button>
        </Tip>
      </div>
    </Panel>
  );
}

export function HomeView({
  status,
  busy,
  onStart,
  onBrowse,
  onEdit,
  onNewJob,
  onOpenJobs,
}: {
  status: AppStatus;
  busy: boolean;
  /** Start a job's run; `confirmed` is true only after a mirror preview was confirmed. */
  onStart: (job: JobStatus, confirmed: boolean) => void;
  onBrowse: (job: JobStatus) => void;
  onEdit: (job: JobStatus) => void;
  onNewJob: () => void;
  onOpenJobs: () => void;
}) {
  const [confirming, setConfirming] = useState<JobStatus | null>(null);

  function run(job: JobStatus) {
    if (job.kind === "mirror") {
      // F2: a mirror run is destructive; the preview-confirm dialog is the only path in.
      setConfirming(job);
      return;
    }
    onStart(job, false);
  }

  return (
    <div className="flex flex-col gap-6">
      <StatusHero status={status} onOpenJobs={onOpenJobs} />

      {confirming ? (
        <MirrorConfirm
          jobId={confirming.jobId}
          jobName={confirming.jobName}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const job = confirming;
            setConfirming(null);
            onStart(job, true);
          }}
        />
      ) : status.jobs.length === 0 ? (
        <EmptyState
          icon="jobs"
          title="No backup jobs yet"
          action={
            <button type="button" className="btn btn-primary" onClick={onNewJob}>
              <Icon name="plus" />
              Create your first job
            </button>
          }
        >
          A job is a set of folders to protect and a place to keep their backups — an external
          drive, a second disk, or a network share. Create one to get started.
        </EmptyState>
      ) : (
        <section className="flex flex-col gap-3" aria-label="Jobs">
          <SectionHeader
            code="01"
            title={`Job modules · ${status.jobs.length}`}
            help="Every job at a glance. The light on each card is its own status; the panel above summarises all enabled jobs. Hover any label, badge or button for what it means."
            right={
              <Tip tip="Create a new backup or mirror job.">
                <button type="button" className="btn btn-ghost btn-sm" onClick={onNewJob}>
                  <Icon name="plus" />
                  New job
                </button>
              </Tip>
            }
          />
          <div className="grid gap-4 lg:grid-cols-2">
            {status.jobs.map((j) => (
              <JobCard key={j.jobId} job={j} busy={busy} onRun={run} onBrowse={onBrowse} onEdit={onEdit} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
