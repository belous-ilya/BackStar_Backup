import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Settings } from "./types";
import type { useAppUpdater } from "./updater";
import { ErrorText, Icon, Panel, PathField, SectionHeader, Tag, Tip, vars } from "./hud";

const REPO_URL = "https://github.com/belous-ilya/BackStar_Backup";

/** Parse the retention box: a whole number 1-10000, or null when it is not one. */
function parseKeep(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number.parseInt(text.trim(), 10);
  return n >= 1 && n <= 10_000 ? n : null;
}

function RetentionPanel({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }) {
  const [keepAll, setKeepAll] = useState(settings.keepSnapshots === null);
  const [text, setText] = useState(String(settings.keepSnapshots ?? 30));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const parsed = parseKeep(text);
  const wanted: number | null | undefined = keepAll ? null : parsed ?? undefined;
  const changed = wanted !== undefined && wanted !== settings.keepSnapshots;
  const lowering =
    wanted !== undefined &&
    wanted !== null &&
    (settings.keepSnapshots === null || wanted < settings.keepSnapshots);

  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => setSaved(false), 2500);
    return () => window.clearTimeout(t);
  }, [saved]);

  async function save() {
    if (wanted === undefined) return;
    setSaving(true);
    setError(null);
    try {
      const s = await invoke<Settings>("set_keep_snapshots", { keep: wanted });
      onSaved(s);
      setSaved(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel className="flex flex-col gap-4 p-5">
      <SectionHeader
        code="01"
        title="Snapshot retention"
        help="How many snapshots each snapshot job keeps. When a job has more than this, its oldest are removed at the end of its next successful run. Files still shared with newer snapshots are never lost — a snapshot only ever removes its own links. Mirror jobs keep no snapshots and are unaffected."
      />
      <div className="grid gap-2" role="radiogroup" aria-label="Retention">
        <label className="hud-option" style={vars({ "--opt": "var(--c-accent)" })}>
          <input type="radio" name="retention" className="sr-only" checked={!keepAll} onChange={() => setKeepAll(false)} />
          <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium">
            Keep the newest
            <input
              type="text"
              inputMode="numeric"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setKeepAll(false);
              }}
              onFocus={() => setKeepAll(false)}
              className="hud-input w-20 text-center"
              aria-label="Snapshots to keep per job"
              aria-invalid={!keepAll && parsed === null}
            />
            snapshots per job
          </span>
          <span className="mt-1 block text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            Recommended. With a daily schedule, 30 keeps about a month of history.
          </span>
        </label>
        <label className="hud-option" style={vars({ "--opt": "var(--c-accent)" })}>
          <input type="radio" name="retention" className="sr-only" checked={keepAll} onChange={() => setKeepAll(true)} />
          <span className="text-[13.5px] font-medium">Keep every snapshot</span>
          <span className="mt-1 block text-[12px]" style={{ color: "var(--c-text-faint)" }}>
            Nothing is ever pruned. The destination keeps growing as your files change.
          </span>
        </label>
      </div>

      {!keepAll && parsed === null && <ErrorText>Enter a whole number from 1 to 10,000.</ErrorText>}
      {changed && lowering && (
        <p className="flex items-start gap-2 text-[12.5px]" style={{ color: "var(--c-warn)" }}>
          <Icon name="alert" className="mt-0.5 size-3.5 shrink-0" />
          Each job with more than {wanted} snapshots will delete its oldest ones at the end of its
          next successful run. Saving deletes nothing by itself.
        </p>
      )}
      {error && <ErrorText>{error}</ErrorText>}

      <div className="flex items-center gap-3">
        <Tip
          tip={
            wanted === undefined
              ? "Enter a valid number first."
              : !changed
                ? "This is already the current setting."
                : "Save the new retention setting. It applies from each job's next successful run."
          }
        >
          <button type="button" className="btn btn-primary" disabled={!changed || saving} onClick={save}>
            <Icon name="check" />
            {saving ? "Saving…" : "Save retention"}
          </button>
        </Tip>
        {saved && (
          <span className="flex items-center gap-1.5 text-[12.5px]" style={{ color: "var(--c-ok)" }} role="status">
            <Icon name="check" className="size-3.5" />
            Saved
          </span>
        )}
      </div>
    </Panel>
  );
}

function UpdatesPanel({
  version,
  busy,
  updater,
}: {
  version: string;
  busy: boolean;
  updater: ReturnType<typeof useAppUpdater>;
}) {
  const { phase, manualFeedback, checking } = updater;
  const available = phase.kind === "available" ? phase.update : null;
  return (
    <Panel className="flex flex-col gap-4 p-5">
      <SectionHeader
        code="02"
        title="Updates"
        help="BackStar checks GitHub Releases for a new version each time it starts. Updates are signed: the app verifies the signature before installing anything. Your jobs, settings and history are kept across updates."
      />
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <div className="hud-label">Installed version</div>
          <div className="hud-num mt-1 text-[22px] font-semibold">v{version}</div>
        </div>
        {available && (
          <Tag tone="accent" icon="download" tip="A newer version is ready to install. Use the banner at the top of the window, or the button here.">
            v{available.version} available
          </Tag>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Tip tip="Ask GitHub Releases whether a newer version exists. Needs an internet connection.">
          <button type="button" className="btn btn-ghost" disabled={checking} onClick={() => updater.checkNow(true)}>
            <Icon name="sync" className={checking ? "animate-spin" : undefined} />
            {checking ? "Checking…" : "Check for updates"}
          </button>
        </Tip>
        {available && (
          <Tip
            tip={
              busy
                ? "An operation is running. Installing would close BackStar mid-run, so it waits until the run finishes."
                : "Download and install the new version now. BackStar closes and restarts on it."
            }
          >
            <button type="button" className="btn btn-primary" disabled={busy} onClick={updater.install}>
              <Icon name="download" />
              Install v{available.version}
            </button>
          </Tip>
        )}
        {manualFeedback && (
          <span className="text-[12.5px]" role="status" style={{ color: manualFeedback === "up-to-date" ? "var(--c-ok)" : "var(--c-warn)" }}>
            {manualFeedback === "up-to-date" ? "You're on the latest version." : "The update check failed — no connection?"}
          </span>
        )}
      </div>
    </Panel>
  );
}

export function SettingsView({
  version,
  busy,
  updater,
}: {
  version: string;
  /** An operation is running: installing an update would kill it, so install waits. */
  busy: boolean;
  updater: ReturnType<typeof useAppUpdater>;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    invoke<Settings>("get_settings")
      .then((s) => {
        if (!cancelled) setSettings(s);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="flex flex-col gap-5">
        {error && (
          <ErrorText>
            Could not load settings: {error}{" "}
            <button type="button" className="link-btn" onClick={() => setReload((r) => r + 1)}>
              Retry
            </button>
          </ErrorText>
        )}
        {settings ? (
          <RetentionPanel settings={settings} onSaved={setSettings} />
        ) : (
          !error && (
            <p className="hud-label" style={{ color: "var(--c-text-faint)" }}>
              Loading settings…
            </p>
          )
        )}
        <UpdatesPanel version={version} busy={busy} updater={updater} />
      </div>

      <div className="flex flex-col gap-5">
        <Panel className="flex flex-col gap-3 p-5">
          <SectionHeader
            code="03"
            title="App data"
            help="Where BackStar keeps its own settings and logs on this computer. Your backups never depend on these files: every snapshot destination carries its own BackStar-Restore.exe and a plain-text RESTORE-README.txt."
          />
          {settings && (
            <>
              <div>
                <div className="hud-label mb-1.5">Configuration (jobs and settings)</div>
                <PathField path={settings.configPath} label="Configuration path" />
              </div>
              <div>
                <div className="hud-label mb-1.5">Run history (Activity)</div>
                <PathField path={settings.historyPath} label="History path" />
              </div>
              <div>
                <div className="hud-label mb-1.5">Scheduled-run log</div>
                <PathField path={settings.headlessLogPath} label="Scheduled-run log path" />
                <p className="mt-1 text-[12px]" style={{ color: "var(--c-text-faint)" }}>
                  Written by runs that Windows Task Scheduler starts while the app is closed. It only
                  exists once a scheduled run has happened.
                </p>
              </div>
            </>
          )}
        </Panel>

        <Panel className="flex flex-col gap-3 p-5">
          <SectionHeader code="04" title="About BackStar" />
          <p className="text-[13px]" style={{ color: "var(--c-text-dim)" }}>
            A fast, versioned, trust-first backup tool for Windows. Every copied file is hashed as it
            is written and verified afterwards; unchanged files are hardlinked so each snapshot costs
            only what changed; and every backup can be restored without BackStar installed.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Tag tone="neutral" tip="Free and open source under the MIT License: use, change and share it freely.">
              MIT License
            </Tag>
            <Tag tone="neutral" tip="The backup engine is written in Rust.">
              Rust engine
            </Tag>
            <Tag tone="neutral" tip="The app shell is Tauri 2, with a React and TypeScript interface.">
              Tauri + React
            </Tag>
          </div>
          <div>
            <div className="hud-label mb-1.5">Source code and issues</div>
            <PathField path={REPO_URL} label="Repository address" />
          </div>
        </Panel>
      </div>
    </div>
  );
}
