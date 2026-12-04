import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import type { AppStatus, Config, Job, JobKind, JobStatus } from "./types";
import { HEALTH, JOB_KIND, historyOutcome, plural, relativeTime, scheduleTime } from "./format";
import { JobEditor } from "./JobEditor";
import { MirrorConfirm } from "./MirrorConfirm";
import { EmptyState, ErrorText, Icon, Led, Panel, SectionHeader, Tag, Tip } from "./hud";

/** What a run needs to know about a job, from either the config or the status. */
export interface RunTarget {
  jobId: string;
  jobName: string;
  kind: JobKind;
}

function JobRow({
  job,
  status,
  busy,
  onEdit,
  onDelete,
  onRun,
  onBrowse,
}: {
  job: Job;
  /** The backend-computed truth about this job (F56); undefined while status loads. */
  status: JobStatus | undefined;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRun: () => void;
  onBrowse: () => void;
}) {
  const problems: { tone: "warn" | "danger"; text: string }[] = [];

  if (status && status.missingSources.length > 0) {
    const shown = status.missingSources.slice(0, 3).join(", ");
    const more =
      status.missingSources.length > 3 ? ` and ${status.missingSources.length - 3} more` : "";
    problems.push({
      tone: "danger",
      text: `${plural(status.missingSources.length, "source folder")} missing: ${shown}${more} — ${status.missingSources.length === 1 ? "it" : "they"} will be skipped until fixed`,
    });
  }
  if (status?.volume.kind === "unavailable") {
    problems.push({ tone: "danger", text: "The destination drive is not connected" });
  }
  if (status?.scheduledMissed) {
    problems.push({
      tone: "warn",
      text: "A scheduled run was missed — the computer was probably off at the scheduled time",
    });
  }

  // Same honesty rule as Home's JobCard: the latest ATTEMPT is reported separately from
  // the latest run that actually protected something, so a failure is never hidden
  // behind an older success.
  const attempt = status?.lastAttempt;
  const attemptCategory = attempt ? historyOutcome(attempt.outcome).category : null;
  const attemptFailed = attemptCategory !== null && attemptCategory !== "ok" && attemptCategory !== "partial";
  const attemptIsNewest =
    attemptFailed &&
    attempt != null &&
    (!status?.lastRun || Date.parse(attempt.timestamp) >= Date.parse(status.lastRun.timestamp));

  const health = status ? HEALTH[status.health] : null;
  const kind = JOB_KIND[job.kind];
  const isMirror = job.kind === "mirror";
  const blocked = !job.enabled
    ? "This job is disabled. Edit it and switch Enabled on to run it."
    : status && status.missingSources.length > 0
      ? "A source folder is missing. Edit the job to fix or remove it first."
      : status?.volume.kind === "unavailable"
        ? "The destination drive is not connected. Connect it, then try again."
        : busy
          ? "Another operation is running. Wait for it to finish, or cancel it, first."
          : null;

  return (
    <Panel as="article" tone={status?.health === "at-risk" ? "danger" : undefined} className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {health && (
              <Tip tip={`${health.label}. ${health.tip}`}>
                <span tabIndex={0} aria-label={`Status: ${health.label}`} className="grid place-items-center">
                  <Led tone={health.tone} pulse={status?.health === "at-risk"} />
                </span>
              </Tip>
            )}
            <h3 className="hud-title truncate text-[15px]">{job.name}</h3>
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
          <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            <span className="shrink-0">
              {plural(job.sources.length, "folder")}
              {job.presets.length > 0 && ` + ${plural(job.presets.length, "preset")}`}
            </span>
            <Icon name="arrow" className="size-3 shrink-0" />
            <span className="selectable truncate font-mono" title={job.dest}>
              {job.dest}
            </span>
          </p>
          <p className="mt-0.5 text-[12px]" style={{ color: attemptIsNewest ? "var(--c-warn)" : "var(--c-text-faint)" }}>
            {attemptIsNewest && attempt
              ? `Last run ${attemptCategory === "cancelled" ? "cancelled" : "failed"} ${relativeTime(attempt.timestamp)}`
              : status?.lastRun
                ? `Last ${isMirror ? "synced" : "backed up"} ${relativeTime(status.lastRun.timestamp)}`
                : status
                  ? "Never run"
                  : ""}
          </p>
          {problems.length > 0 && (
            <ul className="mt-2 space-y-1">
              {problems.map((p, i) => (
                <li
                  key={i}
                  className="flex gap-2 text-[12px] leading-snug"
                  style={{ color: p.tone === "danger" ? "var(--c-danger)" : "var(--c-warn)" }}
                >
                  <Icon name="alert" className="mt-0.5 size-3.5 shrink-0" />
                  {p.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Tip
            tip={
              blocked ??
              (isMirror
                ? "Preview what a sync would add, update and delete. Nothing changes until you confirm."
                : "Take a new snapshot now. Only new and changed files are copied.")
            }
          >
            <button
              type="button"
              onClick={onRun}
              disabled={blocked !== null}
              className={`btn btn-sm ${isMirror ? "btn-danger" : "btn-primary"}`}
            >
              <Icon name={isMirror ? "sync" : "play"} />
              {isMirror ? "Sync…" : "Back up"}
            </button>
          </Tip>
          {!isMirror && (
            <Tip tip="Browse this job's snapshots and restore files from them.">
              <button type="button" onClick={onBrowse} className="btn btn-ghost btn-sm" aria-label={`Snapshots of ${job.name}`}>
                <Icon name="snapshots" />
              </button>
            </Tip>
          )}
          <Tip tip="Change this job's folders, destination, filters and schedule.">
            <button type="button" onClick={onEdit} className="btn btn-ghost btn-sm">
              <Icon name="edit" />
              Edit
            </button>
          </Tip>
          <Tip tip="Remove this job and its schedule. Backups it already made stay on disk, untouched.">
            <button type="button" onClick={onDelete} className="btn btn-ghost-danger btn-sm" aria-label={`Delete ${job.name}`}>
              <Icon name="trash" />
            </button>
          </Tip>
        </div>
      </div>
    </Panel>
  );
}

export function JobsView({
  busy,
  initialEdit,
  onStart,
  onBrowse,
  onChanged,
  onDirtyChange,
}: {
  busy: boolean;
  /** Open straight into the editor: a job id, or "new". */
  initialEdit?: string;
  onStart: (job: RunTarget, confirmed: boolean) => void;
  onBrowse: (jobId: string) => void;
  /** A job was created, edited or deleted: the app-wide status must be re-read. */
  onChanged: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [statusById, setStatusById] = useState<Map<string, JobStatus> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Job | null | "new">(initialEdit === "new" ? "new" : null);
  const [confirmingMirror, setConfirmingMirror] = useState<Job | null>(null);
  const pendingEdit = useRef(initialEdit && initialEdit !== "new" ? initialEdit : null);

  // F56: rows are driven by the config (what is editable) MERGED with get_status (what is
  // true -- missing sources, last attempt, missed schedules), keyed by job id.
  const refresh = useCallback(() => {
    setError(null);
    Promise.all([invoke<Config>("get_config"), invoke<AppStatus>("get_status")])
      .then(([cfg, status]) => {
        setJobs(cfg.jobs);
        setStatusById(new Map(status.jobs.map((j) => [j.jobId, j])));
        setError(null);
        // Arrived here from "Edit" elsewhere: open that job once it is loaded.
        if (pendingEdit.current) {
          const target = cfg.jobs.find((j) => j.id === pendingEdit.current);
          pendingEdit.current = null;
          if (target) setEditing(target);
        }
      })
      .catch((e) => setError(String(e)));
  }, []);

  // L18: wrap so the effect returns nothing, not a promise.
  useEffect(() => {
    refresh();
  }, [refresh]);

  async function deleteJob(job: Job) {
    // L10: the registered dialog plugin, not window.confirm.
    const kept =
      job.kind === "snapshot"
        ? "Its snapshots stay on disk, untouched: browse them in Explorer, or restore with BackStar-Restore.exe in the destination folder."
        : "The files it already synced stay at the destination, untouched.";
    const yes = await ask(
      `Delete the job "${job.name}"?\n\nIts schedule is removed too. ${kept}`,
      { title: "Delete job", kind: "warning", okLabel: "Delete job", cancelLabel: "Keep it" },
    );
    if (!yes) return;
    try {
      await invoke("delete_job", { jobId: job.id });
      refresh();
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  function runJob(job: Job) {
    if (job.kind === "mirror") {
      // A mirror deletes at the destination; the preview-confirm dialog is the only path
      // in, and the backend refuses the run without a fresh preview + confirmMirror.
      setConfirmingMirror(job);
      return;
    }
    onStart({ jobId: job.id, jobName: job.name, kind: job.kind }, false);
  }

  if (editing !== null) {
    return (
      <JobEditor
        key={editing === "new" ? "new" : editing.id}
        initial={editing === "new" ? null : editing}
        existingJobs={(jobs ?? []).map((j) => ({ id: j.id, name: j.name }))}
        onDirtyChange={onDirtyChange}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          refresh();
          onChanged();
        }}
      />
    );
  }

  if (confirmingMirror) {
    return (
      <div className="mx-auto max-w-205">
        <MirrorConfirm
          jobId={confirmingMirror.id}
          jobName={confirmingMirror.name}
          busy={busy}
          onCancel={() => setConfirmingMirror(null)}
          onConfirm={() => {
            const job = confirmingMirror;
            setConfirmingMirror(null);
            onStart({ jobId: job.id, jobName: job.name, kind: job.kind }, true);
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        code="02"
        title={jobs ? `Job registry · ${jobs.length}` : "Job registry"}
        help="Every job you have set up. Create, edit, run or delete them here. Deleting a job never deletes its backups."
        right={
          <Tip tip="Set up a new job: pick folders to protect, where their backups go, and when it runs.">
            <button type="button" onClick={() => setEditing("new")} className="btn btn-primary">
              <Icon name="plus" />
              New job
            </button>
          </Tip>
        }
      />

      {error && (
        <ErrorText>
          {error}{" "}
          <button type="button" className="link-btn" onClick={refresh}>
            Retry
          </button>
        </ErrorText>
      )}

      {jobs === null && !error && (
        <p className="hud-label" style={{ color: "var(--c-text-faint)" }}>
          Loading jobs…
        </p>
      )}

      {jobs?.length === 0 && (
        <EmptyState
          icon="jobs"
          title="No jobs yet"
          action={
            <button type="button" onClick={() => setEditing("new")} className="btn btn-primary">
              <Icon name="plus" />
              Create a job
            </button>
          }
        >
          A <strong>snapshot</strong> job keeps versioned backups you can go back to; a{" "}
          <strong>mirror</strong> job keeps one exact copy in sync. Most people want a snapshot job.
        </EmptyState>
      )}

      <div className="flex flex-col gap-3">
        {jobs?.map((j) => (
          <JobRow
            key={j.id}
            job={j}
            status={statusById?.get(j.id)}
            busy={busy}
            onEdit={() => setEditing(j)}
            onDelete={() => deleteJob(j)}
            onRun={() => runJob(j)}
            onBrowse={() => onBrowse(j.id)}
          />
        ))}
      </div>
    </div>
  );
}
