import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { MirrorPreview } from "./types";
import { human, plural } from "./format";
import { ErrorText, Icon, Panel, RevealOnMount, SectionHeader, Stat, Tip } from "./hud";

/**
 * The confirmation step for a mirror ("Live Sync") run, shared by Home and the Jobs view:
 * real add/update/delete counts, fetched from `preview_mirror` (which walks both trees for
 * real -- nothing here is invented). The backend stashes the preview and REFUSES a mirror
 * run that was not freshly previewed, so this dialog is not optional decoration;
 * confirming here is what unlocks `start_run({ confirmMirror: true })`.
 *
 * Destructive-confirm discipline: Cancel is both the visually secondary choice AND the
 * one a stray Enter/Space lands on (it has focus), never "Sync and delete".
 */
export function MirrorConfirm({
  jobId,
  jobName,
  busy,
  onCancel,
  onConfirm,
}: {
  jobId: string;
  jobName: string;
  /** Another operation is running: the preview still works, starting does not. */
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [preview, setPreview] = useState<MirrorPreview | null | "error">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<MirrorPreview>("preview_mirror", { jobId })
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(String(e));
          setPreview("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  const ready = preview !== null && preview !== "error";
  const sample = ready ? preview.deleteSet.slice(0, 8) : [];

  return (
    <RevealOnMount>
    <Panel tone="danger" className="p-6" role="dialog" aria-label={`Confirm sync: ${jobName}`}>
      <SectionHeader
        code="!!"
        codeTone="danger"
        title="Confirm mirror sync"
        help="A mirror makes the destination an exact copy of the source. This preview walked both folders just now and lists what the sync would change. Nothing has been touched yet."
      />
      <h2 className="hud-title mt-2 text-[20px]">{jobName}</h2>
      <p className="mt-1.5 max-w-[68ch] text-[13px]" style={{ color: "var(--c-text-dim)" }}>
        The destination will be made to match the source exactly. Files at the destination that
        no longer exist in the source will be <strong style={{ color: "var(--c-danger)" }}>permanently deleted</strong>.
        Deletions are staged and only purged after every copy succeeds, so a cancelled or failed
        sync loses nothing.
      </p>

      <div className="mt-5" aria-live="polite">
        {preview === null && (
          <p className="flex items-center gap-2 text-[13px]" style={{ color: "var(--c-text-faint)" }}>
            <Icon name="sync" className="size-4 animate-spin" />
            Comparing source and destination…
          </p>
        )}
        {preview === "error" && <ErrorText>Could not preview this sync: {error}</ErrorText>}
        {ready && (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Stat
                label="Add or update"
                value={preview.toAddOrUpdate.toLocaleString()}
                sub={human(preview.bytesToWrite)}
                tip="Files that are new in the source or have changed since the destination copy, and will be written."
              />
              <Stat
                label="Delete"
                value={preview.toDelete.toLocaleString()}
                sub="permanently"
                tone={preview.toDelete > 0 ? "danger" : undefined}
                tip="Files at the destination with no counterpart in the source. They will be deleted. If this number surprises you, cancel and check the job's source folders."
              />
            </div>
            {sample.length > 0 && (
              <div className="hud-well mt-4 px-3 py-2.5">
                <div className="hud-label">Files that will be deleted</div>
                <ul className="mt-1.5 space-y-0.5">
                  {sample.map((d) => (
                    <li key={`${d.source}/${d.rel}`} className="selectable truncate font-mono text-[12px]" style={{ color: "var(--c-text-dim)" }}>
                      {d.source}\{d.rel}
                    </li>
                  ))}
                  {preview.deleteSet.length > sample.length && (
                    <li className="text-[12px]" style={{ color: "var(--c-text-faint)" }}>
                      …and {plural(preview.deleteSet.length - sample.length, "more file")}
                    </li>
                  )}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <Tip tip="Close this preview without changing anything.">
          <button type="button" onClick={onCancel} autoFocus className="btn btn-ghost">
            Cancel
          </button>
        </Tip>
        {/* A failed or unfinished preview means the delete count is unknown -- never
            confirm a destructive run over an invented number. */}
        <Tip
          tip={
            busy
              ? "Another operation is running. Wait for it to finish, or cancel it, first."
              : !ready
                ? "Available once the preview has finished counting what would change."
                : "Run the sync now, exactly as previewed. If the destination gained files since this preview, the sync stops without deleting them and you preview again."
          }
        >
          <button
            type="button"
            onClick={onConfirm}
            disabled={!ready || busy}
            className="btn btn-danger"
          >
            <Icon name="sync" />
            Sync and delete
          </button>
        </Tip>
      </div>
    </Panel>
    </RevealOnMount>
  );
}
