# BackStar architecture

How BackStar is put together, what happens during a run, and where each piece of logic lives. For using the app, start with the [README](../README.md); for contributing, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## The big picture

```mermaid
flowchart TB
    subgraph app["BackStar.exe (src-tauri)"]
        ui["React interface<br/>ui/src"]
        shell["Commands · runner · status<br/>scheduler · tray"]
        ui <-- "Tauri commands<br/>+ event stream" --> shell
    end
    sched["Windows Task Scheduler"] -- "BackStar.exe --headless --run-job id" --> shell
    shell --> core["backstar-core<br/>the engine"]
    restore["BackStar-Restore.exe<br/>(src-restore, read-only)"] --> core
    core --> dest[("Backup destination<br/>.backstar/ · snapshots/ · BackStar-Restore.exe")]
```

| Piece | Folder | Role |
| --- | --- | --- |
| **Engine** | `backstar/crates/backstar-core` | Walking, diffing, copying, hardlinking, verifying, snapshots, mirror, restore, guards. No UI code; it emits typed events and whoever drives it renders them. |
| **App shell** | `backstar/src-tauri` | `BackStar.exe`: Tauri commands, the single-flight run slot, the protection status, Task Scheduler, the tray, and the headless entry point scheduled runs use. |
| **Restore tool** | `backstar/src-restore` | `BackStar-Restore.exe`: a standalone command-line tool copied into every destination, compiled without any path that can create, change or delete a backup. |
| **Interface** | `backstar/ui` | React + TypeScript + Tailwind. It renders facts the engine computes and never infers protection on its own. |

## A snapshot run

A run is two-phase: the whole source is walked and diffed *before* any bytes move, which is what makes progress honest (a real denominator and a real time estimate).

```mermaid
flowchart TD
    lock["Take .backstar/run.lock<br/>(one run per destination, across processes)"] --> sweep["Sweep leftovers<br/>(unfinished snapshots, temp files)"]
    sweep --> walk["Walk every source<br/>excludes applied · junctions never followed"]
    walk --> diff{"Same size and mtime as<br/>this job's previous snapshot?"}
    diff -- "no" --> copy["Copy through a temp file, rename into place<br/>hash the source with BLAKE3"]
    diff -- "yes" --> link["Hardlink the previous snapshot's copy"]
    copy --> verify["Re-read every copy and compare hashes<br/>a mismatch is a failed file"]
    link --> manifest
    verify --> manifest["Write the manifest last<br/>(sources, original paths, hashes, outcome)<br/>and RESTORE-README.txt"]
    manifest --> prune["Prune this job's oldest snapshots<br/>(only after an OK or partial run)"]
    prune --> history["App shell: append to history.jsonl,<br/>refresh BackStar-Restore.exe in the destination"]
```

The rules that make this trustworthy:

- **The link parent is the job's own newest snapshot**, and it is used only when its manifest proves the same job captured the same canonical source. Leaf-name equality is not identity.
- **"Unchanged" means exact size and modification time.** The two-second tolerance applies only when a FAT-family volume is involved, and a match that rests on that window is hash-compared before linking.
- **Writes never go through an existing name.** Every copy lands as a temp file and is renamed into place, so a hardlink shared with older snapshots is never rewritten.
- **The manifest is written last.** A snapshot folder without one is an interrupted run's leftover: listed as unfinished, never linked from, and removed by the next run.
- **`Ok` means everything was protected.** A missing source forces at least `Partial`, an unreadable entry is a failed file, and an unreadable source root fails the run outright.

## A mirror run

A mirror makes the destination an exact copy of the source, deletions included, so it carries extra protection:

```mermaid
sequenceDiagram
    participant U as You
    participant A as App
    participant E as Engine
    participant D as Destination
    U->>A: Sync now…
    A->>E: preview_mirror (walk both trees)
    E-->>A: adds/updates, deletions, the delete list
    A-->>U: confirmation (Cancel focused)
    U->>A: Sync and delete
    A->>E: run, pinned to the previewed delete list
    E->>D: move deletions into .backstar-trash-run
    E->>D: copy new and changed files, verify them
    alt every copy succeeded
        E->>D: purge the trash
    else cancelled
        E->>D: move the trash contents back
    end
```

- The preview is single-use and expires after ten minutes; the run aborts back to preview if the destination gained deletion candidates the preview never showed.
- An unreadable source entry fails the preview and the run: an incomplete view of the source would look like deletions.
- A mirror refuses to run into, inside or over a snapshot repository.
- Scheduled mirror runs have no preview by design; the job type's description says so.

## Restoring

Restores go through the same engine in the app and in `BackStar-Restore.exe`:

- **Destination rule:** a restore writes *into* a folder, keeping the item's own name; "original location" comes from the manifest's recorded source paths.
- **Overwrite policy:** before writing, the restore is planned and every existing file at the destination is compared. Nothing is overwritten silently; files newer than the backup copy are called out, and you choose to keep them, overwrite everything, or cancel. The command-line tool asks interactively, or refuses without `--yes` when there is no terminal.
- **Guards:** the destination is canonicalised and checked against the repository before anything is written.

## Status: "am I protected?"

`src-tauri/src/status.rs` computes one verdict per job and the headline from the worst enabled job:

| Light | Meaning |
| --- | --- |
| 🟢 Protected | Last run completed (OK or partial) within 48 hours; sources exist; destination reachable. |
| 🟡 Out of date | Last completed run is older than 48 hours, or its time can't be read. |
| 🔴 At risk | A source folder is missing or the destination drive is unavailable. |
| ⚪ Never run / disabled | Nothing has completed yet, or the job is switched off. |

A network destination is a network location, not a missing drive. Cancelled and failed runs are never protection, and the latest attempt is shown separately so a failure can't hide behind an older success.

## The event stream

The engine reports progress as typed events (`crates/backstar-core/src/events.rs`), forwarded to the interface on one channel, `backstar://event`, and mirrored in `ui/src/types.ts`:

`runStarted` → `scanProgress` → `planReady` → `overallProgress` (with `fileFailed`, `sourceSkipped`, `sourceUnreadable`, `runWarning` as they happen) → `verifyDone` → `runDone`. A `backstar://run-finished` signal follows every terminal path, so views refresh after scheduled runs too.

## Module map

### Engine: `backstar/crates/backstar-core/src`

| Module | What it does |
| --- | --- |
| `engine.rs` | Run orchestration: walk, plan, then copy or link. |
| `walk.rs` | Parallel source-tree walk. |
| `parallel.rs` | Shared parallel copy execution. |
| `copy.rs` | Native file copying (`CopyFileExW`) with real byte-level progress. |
| `repo.rs` | The on-disk backup repository: snapshots, manifests, retention. |
| `mirror.rs` | Mirror jobs: preview, staged deletions, drift abort. |
| `restore.rs` | Restoring files and folders out of a snapshot. |
| `guards.rs` | Path canonicalisation and containment guards. |
| `volume.rs` | Volume capability probing and stable volume identity. |
| `runlock.rs` | Cross-process exclusion for runs against one destination. |
| `exclude.rs` | Exclusion rules. |
| `presets.rs` | System presets (Known Folders) and lock-prone app detection. |
| `config.rs` | Configuration and run history, written atomically. |
| `events.rs` | The engine/UI seam. |

### App shell: `backstar/src-tauri/src`

| Module | What it does |
| --- | --- |
| `lib.rs` | Tauri commands, job validation, settings, the headless entry point. |
| `runner.rs` | One operation at a time, on its own thread, events forwarded to the window. |
| `status.rs` | The "am I safe right now?" computation. |
| `schedule.rs` | Windows Task Scheduler integration for unattended runs. |
| `restore_cmd.rs` | Commands for browsing snapshots and restoring from them. |
| `tray.rs` | System tray and the minimize/close-to-tray behavior. |
| `lockcheck.rs` | Which lock-prone preset apps are running right now. |

### Interface: `backstar/ui/src`

| File | What it does |
| --- | --- |
| `App.tsx` | Shell: command rail, top bar, navigation between screens, the run console. |
| `HomeView.tsx`, `JobsView.tsx`, `JobEditor.tsx`, `SnapshotsView.tsx`, `ActivityView.tsx`, `SettingsView.tsx` | The screens. |
| `RunPanel.tsx`, `MirrorConfirm.tsx` | The run console and the mirror confirmation. |
| `hud.tsx`, `styles.css` | The component kit (panels, status lights, tooltips, meters) and design tokens. |
| `format.ts`, `types.ts` | Pure formatting helpers (unit-tested in `ui/tests`) and the wire types mirroring Rust. |

## Testing strategy

- **Engine tests** cover each module, plus a golden restore test that round-trips a deliberately awkward tree (unicode, long paths, alternate data streams, attributes, empty files) and byte-compares it.
- **Shell tests** cover command validation, the run slot, status rules and wire shapes (every type the interface reads is asserted in its serialised form).
- **UI tests** (`pnpm test`) cover formatting and the status and outcome tables.
- **End-to-end checks** run real jobs through the headless path Task Scheduler uses, with an isolated `LOCALAPPDATA`, and restore with the portable tool.

Every finding from audits and end-to-end runs is recorded with its fix in [AUDIT.md](AUDIT.md).
