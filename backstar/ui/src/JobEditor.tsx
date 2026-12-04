import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import type {
  DailySchedule,
  DefaultExcludes,
  ExcludeRules,
  Job,
  JobKind,
  Preset,
  SaveJobResponse,
  VolumeCapability,
} from "./types";
import { JOB_KIND, toneColor, volumeInfo } from "./format";
import { ErrorText, HelpTip, Icon, Panel, SectionHeader, Tip, vars } from "./hud";

/**
 * The canonical exclude sets are fetched from the engine via `default_excludes` (L11) --
 * this file used to hardcode a copy of `backstar_core::exclude`'s constants, and the two
 * sides could drift: a stale UI copy would rebuild a job's rules from lists the engine no
 * longer applies, or misclassify a real profile job as custom. The engine is the single
 * source of truth; this component never names a single list entry itself.
 *
 * The sets stay two independent, mergeable toggles rather than the original app's
 * one-exclude-set-per-tab: a job made of both custom source folders and system presets
 * can reasonably want both sets applied at once, which a single Project-vs-System choice
 * could not express.
 */

/** `DailySchedule` <-> the string an `<input type="time">` wants, in both directions. */
function formatScheduleTime(schedule: DailySchedule | null): string {
  const s = schedule ?? { hour: 2, minute: 0 };
  return `${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;
}

function parseScheduleTime(time: string): DailySchedule | null {
  const [hour, minute] = time.split(":").map((n) => Number.parseInt(n, 10));
  // F57: validate before submit even though the picker constrains input -- a hand-typed
  // or programmatically-set value must not reach the backend.
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function buildExcludes(
  defaults: DefaultExcludes,
  skipBuild: boolean,
  skipCaches: boolean,
): ExcludeRules {
  return {
    dir_names: [
      ...(skipBuild ? defaults.project.dir_names : []),
      ...(skipCaches ? defaults.system.dir_names : []),
    ],
    dir_paths: skipBuild ? defaults.project.dir_paths : [],
    file_patterns: skipCaches ? defaults.system.file_patterns : [],
  };
}

/** Set-equality on string lists, so profile matching is order-insensitive. */
function sameStrings(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

/** Every on/off combination of the two toggles, for profile matching (F59). */
const PROFILE_COMBOS: [boolean, boolean][] = [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
];

function matchesExcludeProfile(
  defaults: DefaultExcludes,
  excludes: ExcludeRules,
  skipBuild: boolean,
  skipCaches: boolean,
): boolean {
  const built = buildExcludes(defaults, skipBuild, skipCaches);
  return (
    sameStrings(excludes.dir_names, built.dir_names) &&
    sameStrings(excludes.dir_paths, built.dir_paths) &&
    sameStrings(excludes.file_patterns, built.file_patterns)
  );
}

/** F57: compare paths the way Windows sees them -- case-insensitive, slash-agnostic. */
function normalizePath(p: string): string {
  return p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

/** The final component of a path -- what becomes the subfolder name inside a backup. */
function leafName(p: string): string {
  const n = normalizePath(p);
  return n.split("\\").pop() ?? n;
}

/** One numbered section of the editor. */
function Section({
  code,
  title,
  help,
  right,
  children,
}: {
  code: string;
  title: string;
  help: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader code={code} title={title} help={help} right={right} />
      {children}
    </section>
  );
}

/** A checkbox row with a title and a one-line explanation. */
function Toggle({
  checked,
  onChange,
  title,
  detail,
  tip,
  inputRef,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: ReactNode;
  detail?: ReactNode;
  tip?: ReactNode;
  inputRef?: (el: HTMLInputElement | null) => void;
}) {
  return (
    <label className="hud-option flex items-start gap-3">
      <input
        ref={inputRef}
        type="checkbox"
        className="mt-1 size-4 shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[13.5px] font-medium">
          {/* One flex child: a title mixing text and <code> must not get gaps inside it. */}
          <span>{title}</span>
          {tip && <HelpTip tip={tip} />}
        </span>
        {detail && (
          <span className="mt-0.5 block text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            {detail}
          </span>
        )}
      </span>
    </label>
  );
}

export function JobEditor({
  initial,
  existingJobs,
  onSaved,
  onCancel,
  onDirtyChange,
}: {
  /** `null` means creating a new job. */
  initial: Job | null;
  /** Every configured job, for the duplicate-name check (F57). */
  existingJobs: { id: string; name: string }[];
  onSaved: (job: Job) => void;
  onCancel: () => void;
  /** Reports unsaved changes, so leaving the screen can ask before discarding them. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<JobKind>(initial?.kind ?? "snapshot");
  const [sources, setSources] = useState<string[]>(initial?.sources ?? []);
  const [dest, setDest] = useState(initial?.dest ?? "");
  const [gitGc, setGitGc] = useState(initial?.gitGc ?? false);
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [scheduled, setScheduled] = useState(initial?.schedule != null);
  const [scheduleTime, setScheduleTime] = useState(formatScheduleTime(initial?.schedule ?? null));
  const [selectedPresets, setSelectedPresets] = useState<Set<string>>(
    new Set(initial?.presets ?? []),
  );
  const [excludesTouched, setExcludesTouched] = useState(false);
  // Seeded from the fetched default sets once they arrive (see loadDefaultExcludes);
  // until then the toggles are not rendered at all.
  const [skipBuild, setSkipBuild] = useState(false);
  const [skipCaches, setSkipCaches] = useState(false);
  // The engine's canonical exclude sets (L11), fetched on mount. `null` while loading;
  // on failure the toggles section shows an error with a retry, and saving an EXISTING
  // job still works -- its stored rules round-trip unchanged (see `save`).
  const [defaultExcludes, setDefaultExcludes] = useState<DefaultExcludes | null>(null);
  const [excludesError, setExcludesError] = useState<string | null>(null);

  const [presets, setPresets] = useState<Preset[] | null>(null);
  const [presetsError, setPresetsError] = useState<string | null>(null);
  const [lockProneRunning, setLockProneRunning] = useState<string[]>([]);
  const [probe, setProbe] = useState<
    { state: "idle" } | { state: "checking" } | { state: "ok"; vol: VolumeCapability } | { state: "error"; message: string }
  >({ state: "idle" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // F15 hand-off: the job saved but Task Scheduler said no. The user must be told plainly
  // and navigate back deliberately, not have the editor vanish as if all went well.
  const [savedWithScheduleError, setSavedWithScheduleError] = useState<{
    job: Job;
    scheduleError: string;
  } | null>(null);

  function loadPresets() {
    setPresetsError(null);
    invoke<Preset[]>("list_presets")
      .then((p) => {
        setPresets(p);
        setPresetsError(null);
      })
      // L8: a failed load must say so (with a way to retry), not leave "Loading…" forever.
      .catch((e) => setPresetsError(String(e)));
  }

  // F59: a job whose stored excludes match NO toggle profile (both on, both off, either
  // one alone) was customised outside this editor -- a hand edit, or a profile list that
  // has since changed. Rebuilding from the two toggles on save would silently DISCARD
  // those rules. The rule: custom excludes round-trip unchanged; excludes that match a
  // profile rebuild from the toggles as before; and the moment the user touches a
  // toggle, that explicit choice wins and the excludes rebuild from the toggles.
  // Computed rather than state: the canonical sets arrive asynchronously (L11), and a
  // useState initializer would have matched against a list that did not exist yet.
  const customExcludes = Boolean(
    initial &&
      defaultExcludes &&
      !PROFILE_COMBOS.some(([b, c]) => matchesExcludeProfile(defaultExcludes, initial.excludes, b, c)),
  );

  function loadDefaultExcludes() {
    setExcludesError(null);
    invoke<DefaultExcludes>("default_excludes")
      .then((d) => {
        setDefaultExcludes(d);
        setExcludesError(null);
        // Seed the toggles now that the real sets are known. An existing job matching a
        // profile gets exactly that profile's combination; for a custom job this is only
        // the toggles' starting point for IF the user decides to change them -- the
        // stored rules are preserved until then (F59), so the overlap heuristic ("shares
        // a dir name with the set") is enough. A new job starts with both off.
        if (initial) {
          const combo = PROFILE_COMBOS.find(([b, c]) =>
            matchesExcludeProfile(d, initial.excludes, b, c),
          );
          if (combo) {
            setSkipBuild(combo[0]);
            setSkipCaches(combo[1]);
          } else {
            setSkipBuild(initial.excludes.dir_names.some((n) => d.project.dir_names.includes(n)));
            setSkipCaches(initial.excludes.dir_names.some((n) => d.system.dir_names.includes(n)));
          }
        }
      })
      .catch((e) => setExcludesError(String(e)));
  }

  useEffect(() => {
    loadPresets();
    loadDefaultExcludes();
    // Mount-only: both loaders are retried by hand from their error states.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // F27: which lock-prone preset apps are running right now. Refetched when the selection
  // changes so ticking a browser preset while the browser is open warns immediately.
  // Failure of the command simply means no warning -- never a block on editing.
  const presetSelectionKey = Array.from(selectedPresets).sort().join(",");
  useEffect(() => {
    let cancelled = false;
    invoke<string[]>("list_lock_prone_running")
      .then((keys) => {
        if (!cancelled) setLockProneRunning(keys);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [presetSelectionKey]);

  // The destination's drive, probed live: filesystem, hardlink support. Read-only; a
  // failure only means no readout (a network path, or a drive that is not plugged in).
  useEffect(() => {
    if (!dest.trim()) {
      setProbe({ state: "idle" });
      return;
    }
    let cancelled = false;
    setProbe({ state: "checking" });
    invoke<VolumeCapability>("probe_volume", { path: dest })
      .then((vol) => {
        if (!cancelled) setProbe({ state: "ok", vol });
      })
      .catch((e) => {
        if (!cancelled) setProbe({ state: "error", message: String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [dest]);

  // Unsaved-change tracking, reported up so leaving the screen can ask first.
  const snapshotOfForm = JSON.stringify({
    name: name.trim(),
    kind,
    sources,
    dest,
    gitGc,
    enabled,
    scheduled,
    scheduleTime: scheduled ? scheduleTime : null,
    presets: presetSelectionKey,
    excludes: excludesTouched ? [skipBuild, skipCaches] : null,
  });
  const pristine = useRef(snapshotOfForm);
  const dirty = snapshotOfForm !== pristine.current && savedWithScheduleError === null;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  async function addSource() {
    try {
      const picked = await open({ directory: true, multiple: false, title: "Add a folder to back up" });
      if (typeof picked === "string" && !sources.some((s) => normalizePath(s) === normalizePath(picked))) {
        setSources([...sources, picked]);
      }
    } catch (e) {
      setError(`Could not open the folder picker: ${String(e)}`);
    }
  }

  async function pickDest() {
    try {
      const picked = await open({ directory: true, multiple: false, title: "Choose where backups go" });
      if (typeof picked === "string") setDest(picked);
    } catch (e) {
      setError(`Could not open the folder picker: ${String(e)}`);
    }
  }

  function togglePreset(key: string) {
    const next = new Set(selectedPresets);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelectedPresets(next);
  }

  async function cancel() {
    if (dirty) {
      const discard = await ask("Discard your unsaved changes to this job?", {
        title: "Unsaved changes",
        kind: "warning",
        okLabel: "Discard",
        cancelLabel: "Keep editing",
      });
      if (!discard) return;
    }
    onCancel();
  }

  // ---- F57: client-side validation, computed live so the reason save is blocked is
  // always on screen, not just a disabled button. The backend re-checks all of this
  // (F45); the point of doing it here is a friendlier message next to the field.
  const validationErrors: string[] = [];
  const trimmedName = name.trim();
  if (trimmedName && existingJobs.some(
    (j) => j.id !== initial?.id && j.name.trim().toLowerCase() === trimmedName.toLowerCase(),
  )) {
    validationErrors.push(`A job named "${trimmedName}" already exists.`);
  }
  const normDest = dest.trim() ? normalizePath(dest) : null;
  if (normDest) {
    for (const src of sources) {
      const s = normalizePath(src);
      if (normDest === s) {
        validationErrors.push(
          `The destination is the same folder as the source ${src} — a backup cannot be its own source.`,
        );
        break;
      }
      if (normDest.startsWith(s + "\\")) {
        validationErrors.push(
          `The destination is inside the source ${src} — the backup would try to contain itself.`,
        );
        break;
      }
      if (s.startsWith(normDest + "\\")) {
        validationErrors.push(
          `The source ${src} is inside the destination — the backup would try to contain itself.`,
        );
        break;
      }
    }
  }
  {
    const seen = new Map<string, string>();
    for (const src of sources) {
      const leaf = leafName(src);
      const first = seen.get(leaf);
      if (first !== undefined && normalizePath(first) !== normalizePath(src)) {
        validationErrors.push(
          `The sources "${first}" and "${src}" end in the same folder name ("${leaf}") — they would collide inside the backup. Rename one, or back them up in separate jobs.`,
        );
        break;
      }
      seen.set(leaf, src);
    }
  }
  const parsedSchedule = scheduled ? parseScheduleTime(scheduleTime) : null;
  if (scheduled && parsedSchedule === null) {
    validationErrors.push("The schedule must be a valid 24-hour time.");
  }
  // A NEW job cannot be saved without the canonical sets -- its excludes come from the
  // toggles, and inventing an empty set would silently back up build folders and browser
  // caches. An existing job always can: its stored rules round-trip unchanged (F59).
  if (defaultExcludes === null && initial === null) {
    validationErrors.push(
      excludesError
        ? "The exclusion rules could not be loaded — retry them in Filters, then save."
        : "Still loading the exclusion rules…",
    );
  }

  const missing: string[] = [];
  if (!trimmedName) missing.push("a name");
  if (sources.length === 0 && selectedPresets.size === 0) missing.push("at least one folder or preset");
  if (!dest.trim()) missing.push("a destination");

  const canSave = missing.length === 0 && validationErrors.length === 0;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const job: Job = {
      id: initial?.id ?? "",
      name: trimmedName,
      sources,
      dest,
      // Kept only while the destination is unchanged: runs PREFER this record, so carrying
      // it over a destination edit would keep writing to the old drive. (The backend
      // enforces the same rule in `save_job`; this keeps the request honest too.)
      destPortable:
        initial && normalizePath(dest) === normalizePath(initial.dest) ? initial.destPortable : null,
      kind,
      // Excludes round-trip unchanged when the stored rules are custom and untouched
      // (F59) -- or when the canonical sets failed to load, in which case rebuilding
      // from the toggles is impossible and passing the stored rules through unchanged
      // is the only honest option.
      excludes:
        initial && (defaultExcludes === null || (customExcludes && !excludesTouched))
          ? initial.excludes
          : buildExcludes(defaultExcludes!, skipBuild, skipCaches),
      presets: Array.from(selectedPresets),
      gitGc,
      enabled,
      schedule: scheduled ? parsedSchedule : null,
    };
    try {
      const resp = await invoke<SaveJobResponse>("save_job", { job });
      if (!resp.scheduleApplied && resp.scheduleError) {
        setSavedWithScheduleError({ job: resp.job, scheduleError: resp.scheduleError });
      } else {
        onSaved(resp.job);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  if (savedWithScheduleError) {
    return (
      <Panel tone="warn" className="mx-auto flex max-w-180 flex-col gap-4 p-6" role="alert">
        <SectionHeader code="!!" codeTone="warn" title="Schedule not applied" />
        <h2 className="hud-title text-[20px]" style={{ color: "var(--c-warn)" }}>
          Saved, but it will not run on schedule
        </h2>
        <p className="text-[13px]" style={{ color: "var(--c-text-dim)" }}>
          The job &ldquo;{savedWithScheduleError.job.name}&rdquo; was saved and can be run by
          hand, but Windows Task Scheduler rejected the scheduled task:
        </p>
        <p className="hud-well selectable px-3 py-2 font-mono text-[12px]">
          {savedWithScheduleError.scheduleError}
        </p>
        <p className="text-[13px]" style={{ color: "var(--c-text-dim)" }}>
          Edit the job and save it again to retry creating the task.
        </p>
        <div>
          <button
            type="button"
            onClick={() => onSaved(savedWithScheduleError.job)}
            className="btn btn-primary"
          >
            Back to jobs
          </button>
        </div>
      </Panel>
    );
  }

  const lockProneWarnings = lockProneRunning.filter((key) => selectedPresets.has(key));
  const probeInfo = probe.state === "ok" ? volumeInfo({ kind: "local", ...probe.vol }, kind) : null;

  return (
    <Panel className="mx-auto flex max-w-205 flex-col gap-7 p-6" aria-label={initial ? "Edit job" : "New job"}>
      <div>
        <div className="hud-label" style={{ color: "var(--c-accent)" }}>
          {initial ? "Job configuration" : "New job"}
        </div>
        <h2 className="hud-title mt-1 text-[22px]">{initial ? initial.name : "Set up a backup job"}</h2>
        <p className="mt-1 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
          Choose what to protect, where its backups go, and when it runs. Hover the
          <Icon name="info" className="mx-1 inline size-3.5 align-[-2px]" />
          icons for details on any setting.
        </p>
      </div>

      <Section
        code="01"
        title="Identity"
        help="The job's name and what kind of copy it makes. The name appears on Home, in Activity and inside the backup folder; it must be unique."
      >
        <label className="flex flex-col gap-1.5">
          <span className="hud-label">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Projects, Photos, Work documents"
            className="hud-input"
            maxLength={120}
          />
        </label>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Job type">
          {(["snapshot", "mirror"] as const).map((k) => (
            <label key={k} className="hud-option" style={vars({ "--opt": k === "mirror" ? "var(--c-danger)" : "var(--c-accent)" })}>
              <input
                type="radio"
                name="job-kind"
                className="sr-only"
                checked={kind === k}
                onChange={() => setKind(k)}
              />
              <span className="flex items-center gap-2">
                <Icon name={k === "mirror" ? "sync" : "snapshots"} className="size-4" style={{ color: k === "mirror" ? "var(--c-danger)" : "var(--c-accent)" }} />
                <span className="hud-title text-[14px]">{JOB_KIND[k].label}</span>
                <span className="text-[12px]" style={{ color: k === "mirror" ? "var(--c-danger)" : "var(--c-text-faint)" }}>
                  {k === "mirror" ? "— deletes at the destination" : "— versioned, recommended"}
                </span>
              </span>
              <span className="mt-1.5 block text-[12px]" style={{ color: "var(--c-text-dim)" }}>
                {JOB_KIND[k].tip}
              </span>
            </label>
          ))}
        </div>
      </Section>

      <Section
        code="02"
        title="Sources"
        help="The folders this job protects. Each folder becomes a subfolder of the same name inside every backup, so two folders with the same name cannot share a job. System presets find Windows' own folders even if you moved them."
        right={
          <Tip tip="Pick a folder to include in this job. You can add as many as you like.">
            <button type="button" className="btn btn-ghost btn-sm" onClick={addSource}>
              <Icon name="plus" />
              Add folder
            </button>
          </Tip>
        }
      >
        {sources.length === 0 ? (
          <p className="hud-well px-3 py-2.5 text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
            No folders yet — add one, or pick a system preset below.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {sources.map((s) => (
              <li key={s} className="hud-well flex items-center justify-between gap-2 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Icon name="folder" className="size-4 shrink-0" style={{ color: "var(--c-accent)" }} />
                  <span className="selectable truncate font-mono text-[12px]" title={s}>
                    {s}
                  </span>
                </span>
                <Tip tip="Stop backing up this folder. Backups already made are not touched.">
                  <button
                    type="button"
                    className="btn btn-ghost-danger btn-sm"
                    onClick={() => setSources(sources.filter((x) => x !== s))}
                    aria-label={`Remove ${s}`}
                  >
                    <Icon name="x" />
                    Remove
                  </button>
                </Tip>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center gap-2">
          <span className="hud-label">System presets</span>
          <HelpTip tip="One-click Windows folders, found through Windows itself, so a Documents or Downloads folder you moved to another drive is still found. A preset that does not exist on this computer cannot be selected." />
        </div>
        {presetsError ? (
          <ErrorText>
            Could not load presets: {presetsError}{" "}
            <button type="button" onClick={loadPresets} className="link-btn">
              Retry
            </button>
          </ErrorText>
        ) : presets === null ? (
          <p className="text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
            Loading presets…
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {presets.map((p) => {
              const selected = selectedPresets.has(p.key);
              return (
                <Tip
                  key={p.key}
                  className="flex"
                  tip={
                    p.found
                      ? `Back up ${p.label}: ${p.path}`
                      : selected
                        ? `${p.label} is not on this computer any more. Untick it to remove it from the job.`
                        : `${p.label} was not found on this computer.`
                  }
                >
                  {/* F58: a vanished preset that IS selected must stay clickable -- it is
                      the only way to turn it off. Only unselected missing presets lock. */}
                  <label className="hud-option flex w-full items-center gap-2 py-2">
                    <input
                      type="checkbox"
                      className="size-4"
                      disabled={!p.found && !selected}
                      checked={selected}
                      onChange={() => togglePreset(p.key)}
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px]">{p.label}</span>
                      {!p.found && (
                        <span className="block text-[11px]" style={{ color: selected ? "var(--c-warn)" : "var(--c-text-faint)" }}>
                          {selected ? "not found — untick to remove" : "not on this computer"}
                        </span>
                      )}
                    </span>
                  </label>
                </Tip>
              );
            })}
          </div>
        )}
        {/* F27: browser profiles are SQLite databases held open while the app runs; backing
            one up live can capture a torn write that only shows up as a corrupt restore. */}
        {lockProneWarnings.map((key) => {
          const label = presets?.find((p) => p.key === key)?.label ?? key;
          return (
            <p key={key} className="flex items-start gap-2 text-[12.5px]" style={{ color: "var(--c-warn)" }} role="status">
              <Icon name="alert" className="mt-0.5 size-3.5 shrink-0" />
              {label} is running — its database may be copied mid-write. Close it before the backup
              runs for a clean copy.
            </p>
          );
        })}
      </Section>

      <Section
        code="03"
        title="Destination"
        help="Where the backups are written: ideally a different physical drive from the sources, such as an external disk or a network share. BackStar remembers the drive itself, so it is still found if Windows gives it a different letter."
        right={
          <Tip tip="Pick the folder backups go into. It may be empty or a folder BackStar already uses.">
            <button type="button" className="btn btn-ghost btn-sm" onClick={pickDest}>
              <Icon name="folder" />
              {dest ? "Change…" : "Choose…"}
            </button>
          </Tip>
        }
      >
        <div className="hud-well flex items-center gap-2 px-3 py-2.5">
          <Icon name="drive" className="size-4 shrink-0" style={{ color: dest ? "var(--c-accent)" : "var(--c-text-faint)" }} />
          <span
            className="selectable min-w-0 flex-1 break-all font-mono text-[12px]"
            style={{ color: dest ? "var(--c-text)" : "var(--c-text-faint)" }}
          >
            {dest || "Not set — choose a folder"}
          </span>
        </div>
        {probe.state === "checking" && (
          <p className="text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            Checking the drive…
          </p>
        )}
        {probeInfo && (
          <Tip tip={probeInfo.tip}>
            <p
              tabIndex={0}
              className="flex items-center gap-2 text-[12.5px]"
              style={{ color: probeInfo.tone === "neutral" ? "var(--c-text-dim)" : toneColor(probeInfo.tone) }}
            >
              <Icon name={probeInfo.tone === "warn" ? "alert" : "check"} className="size-3.5" />
              Drive {probe.state === "ok" ? probe.vol.root : ""} · {probeInfo.text}
              {kind === "snapshot" && probe.state === "ok" && !probe.vol.hardLinks &&
                " — every snapshot will use its full size"}
            </p>
          </Tip>
        )}
        {probe.state === "error" && (
          <p className="text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            Drive check unavailable ({probe.message}). Network shares and drives that are not
            connected cannot be checked; the job can still be saved.
          </p>
        )}
      </Section>

      <Section
        code="04"
        title="Filters"
        help="What to leave out. Skipped items are never copied, which keeps backups smaller and faster. These rules come from BackStar's engine itself, so the editor always shows exactly what will be skipped."
      >
        {excludesError ? (
          <ErrorText>
            Could not load the exclusion rules: {excludesError}{" "}
            <button type="button" onClick={loadDefaultExcludes} className="link-btn">
              Retry
            </button>
            {initial && <span className="mt-1 block">Saving keeps this job's stored rules unchanged.</span>}
          </ErrorText>
        ) : defaultExcludes === null ? (
          <p className="text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
            Loading exclusion rules…
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <Toggle
              checked={customExcludes && !excludesTouched ? false : skipBuild}
              inputRef={(el) => {
                // Custom rules in effect: the toggles do not describe them, so show it.
                if (el) el.indeterminate = customExcludes && !excludesTouched;
              }}
              onChange={(v) => {
                setSkipBuild(v);
                setExcludesTouched(true);
              }}
              title="Skip build and dependency folders"
              detail={`${defaultExcludes.project.dir_names.slice(0, 5).join(", ")}, …`}
              tip={
                <>
                  Folders that tools regenerate, which can be enormous: {defaultExcludes.project.dir_names.join(", ")}
                  {defaultExcludes.project.dir_paths.length > 0 && <>, plus {defaultExcludes.project.dir_paths.join(", ")}</>}.
                </>
              }
            />
            <Toggle
              checked={customExcludes && !excludesTouched ? false : skipCaches}
              inputRef={(el) => {
                if (el) el.indeterminate = customExcludes && !excludesTouched;
              }}
              onChange={(v) => {
                setSkipCaches(v);
                setExcludesTouched(true);
              }}
              title="Skip browser caches and temporary files"
              detail="Recommended, especially with system presets"
              tip={
                <>
                  Cache folders ({defaultExcludes.system.dir_names.slice(0, 8).join(", ")}
                  {defaultExcludes.system.dir_names.length > 8 ? ", …" : ""}) and temporary files (
                  {defaultExcludes.system.file_patterns.slice(0, 8).join(", ")}
                  {defaultExcludes.system.file_patterns.length > 8 ? ", …" : ""}).
                </>
              }
            />
            {customExcludes && !excludesTouched && (
              <p className="flex items-start gap-2 text-[12px]" style={{ color: "var(--c-warn)" }}>
                <Icon name="info" className="mt-0.5 size-3.5 shrink-0" />
                This job has custom exclusion rules that these switches cannot show. They are kept
                as they are unless you change a switch, which replaces them with the standard sets.
              </p>
            )}
          </div>
        )}
        {kind === "snapshot" && (
          <Toggle
            checked={gitGc}
            onChange={setGitGc}
            title={
              <>
                Tidy git repositories first (<code className="font-mono text-[12px]">git gc --auto</code>)
              </>
            }
            detail="Only for source folders that are git repositories"
            tip="Before backing up a folder that is a git repository, run git's own housekeeping so the backup copies fewer, larger files. Needs git installed; if it is missing or fails, the backup still runs."
          />
        )}
      </Section>

      <Section
        code="05"
        title="Automation"
        help="Whether the job is active and when it runs on its own. Scheduled runs use Windows Task Scheduler, so they happen even while BackStar is closed."
      >
        <Toggle
          checked={enabled}
          onChange={setEnabled}
          title="Enabled"
          detail={enabled ? "The job runs by hand and on its schedule" : "Switched off — it will not run, even on schedule"}
          tip="A disabled job never runs and is left out of the overall status. Its existing backups stay browsable in Snapshots."
        />
        <div className="hud-option flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              className="size-4"
              checked={scheduled}
              onChange={(e) => setScheduled(e.target.checked)}
            />
            <span className="text-[13.5px] font-medium">Run automatically every day at</span>
          </label>
          <input
            type="time"
            value={scheduleTime}
            disabled={!scheduled}
            onChange={(e) => setScheduleTime(e.target.value)}
            className="hud-input w-auto"
            aria-label="Daily run time"
          />
          <HelpTip tip="The job runs once a day at this local time through Windows Task Scheduler, even while BackStar is closed. If the computer is off or asleep then, the run happens as soon as it is next awake." />
        </div>
      </Section>

      {(missing.length > 0 || validationErrors.length > 0 || error) && (
        <div className="flex flex-col gap-1.5">
          {missing.length > 0 && (
            <p className="flex items-center gap-2 text-[12.5px]" style={{ color: "var(--c-text-faint)" }}>
              <Icon name="info" className="size-3.5" />
              To save, add {missing.join(", ")}.
            </p>
          )}
          {validationErrors.map((v, i) => (
            <ErrorText key={i}>{v}</ErrorText>
          ))}
          {error && <ErrorText>{error}</ErrorText>}
        </div>
      )}

      <div className="hud-divider" />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Tip tip={dirty ? "Leave without saving. You will be asked before your changes are discarded." : "Go back to the job list."}>
          <button type="button" onClick={cancel} className="btn btn-ghost">
            Cancel
          </button>
        </Tip>
        <Tip
          tip={
            !canSave
              ? missing.length > 0
                ? `Add ${missing.join(", ")} to save.`
                : "Fix the problems listed above to save."
              : initial
                ? "Save these settings. They apply from the job's next run; existing backups are not changed."
                : "Create the job. It does not run until you start it or its schedule fires."
          }
        >
          <button
            type="button"
            onClick={save}
            disabled={!canSave || saving}
            className="btn btn-primary"
          >
            <Icon name="check" />
            {saving ? "Saving…" : initial ? "Save changes" : "Create job"}
          </button>
        </Tip>
      </div>
    </Panel>
  );
}
