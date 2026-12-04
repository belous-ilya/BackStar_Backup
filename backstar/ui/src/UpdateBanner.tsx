import { Banner } from "./Banner";
import { Bar, Icon, Tip } from "./hud";
import type { UpdatePhase } from "./updater";

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The update offer/progress strip. Only rendered when there is something to say -- an
 * available update (unless dismissed), a download in flight, or an install about to
 * restart the app.
 */
export function UpdateBanner({
  phase,
  dismissed,
  installError,
  busy,
  onInstall,
  onDismiss,
}: {
  phase: UpdatePhase;
  dismissed: boolean;
  installError: string | null;
  /** A backup/sync/restore run is active -- installing now would kill it mid-run. */
  busy: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}) {
  if (phase.kind === "available" && !dismissed) {
    const { update } = phase;
    return (
      <Banner tone="info" title={`BackStar ${update.version} is available`} onDismiss={onDismiss}>
        {update.body && (
          <p className="selectable mb-2 whitespace-pre-wrap">
            {update.body.length > 300 ? `${update.body.slice(0, 300)}…` : update.body}
          </p>
        )}
        <p>BackStar closes and restarts on the new version. Your jobs, settings and history are kept.</p>
        {installError && (
          <p className="mt-1" style={{ color: "var(--c-danger)" }}>
            The update failed to install: {installError}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Tip
            tip={
              busy
                ? "An operation is running. Installing would close BackStar mid-run, so it waits until the run finishes."
                : "Download the signed update, verify it, and restart on the new version."
            }
          >
            <button type="button" onClick={onInstall} disabled={busy} className="btn btn-primary btn-sm">
              <Icon name="download" />
              Update now
            </button>
          </Tip>
          {busy && (
            <span className="text-[12px]" style={{ color: "var(--c-text-faint)" }}>
              available once the current run finishes
            </span>
          )}
        </div>
      </Banner>
    );
  }

  if (phase.kind === "downloading") {
    const pct =
      phase.total && phase.total > 0 ? Math.min(100, Math.floor((phase.downloaded / phase.total) * 100)) : null;
    return (
      <Banner tone="info" title={`Downloading BackStar ${phase.update.version}…`}>
        <div className="mt-2">
          <Bar pct={pct} label="Update download" />
        </div>
        <p className="hud-num mt-1.5 text-[12px]" style={{ color: "var(--c-text-faint)" }}>
          {pct != null
            ? `${formatBytes(phase.downloaded)} of ${formatBytes(phase.total!)} (${pct}%)`
            : `${formatBytes(phase.downloaded)} downloaded`}
        </p>
      </Banner>
    );
  }

  if (phase.kind === "installing") {
    return (
      <Banner tone="info" title={`Installing BackStar ${phase.update.version}`}>
        The app closes and restarts on the new version.
      </Banner>
    );
  }

  return null;
}
