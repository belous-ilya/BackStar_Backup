<h1 align="center">
  <img src="docs/assets/banner.png" alt="BackStar: versioned, verified backups for Windows" width="100%">
</h1>

<p align="center">
  <a href="https://github.com/belous-ilya/BackStar_Backup/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/belous-ilya/BackStar_Backup?style=for-the-badge&color=2ee6ff&labelColor=0a121b"></a>
  <a href="https://github.com/belous-ilya/BackStar_Backup/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/belous-ilya/BackStar_Backup/total?style=for-the-badge&color=2ee59d&labelColor=0a121b"></a>
  <a href="https://github.com/belous-ilya/BackStar_Backup/actions/workflows/release.yml"><img alt="Release build" src="https://img.shields.io/github/actions/workflow/status/belous-ilya/BackStar_Backup/release.yml?style=for-the-badge&label=release%20build&labelColor=0a121b"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/belous-ilya/BackStar_Backup?style=for-the-badge&color=9d8cff&labelColor=0a121b"></a>
  <br>
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=for-the-badge&labelColor=0a121b">
  <img alt="Rust engine" src="https://img.shields.io/badge/engine-Rust-DE7B00?style=for-the-badge&logo=rust&logoColor=white&labelColor=0a121b">
  <img alt="Tauri 2" src="https://img.shields.io/badge/shell-Tauri%202-24C8DB?style=for-the-badge&logo=tauri&logoColor=white&labelColor=0a121b">
  <img alt="React and TypeScript" src="https://img.shields.io/badge/UI-React%20%2B%20TypeScript-3178C6?style=for-the-badge&logo=react&logoColor=white&labelColor=0a121b">
</p>

<p align="center">
  <a href="https://github.com/belous-ilya/BackStar_Backup/releases/latest"><b>Download</b></a> ·
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="docs/ARCHITECTURE.md"><b>Architecture</b></a> ·
  <a href="#-faq"><b>FAQ</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a> ·
  <a href="CHANGELOG.md"><b>Changelog</b></a>
</p>

---

**BackStar backs up what you tell it to, the way it told you it would.** Point it at a folder and it keeps **versioned, hardlinked snapshots**: every run is a complete point-in-time recovery point, yet unchanged files cost no extra disk space. Point it at a folder you want mirrored instead, and it shows you exactly what would be added, updated and deleted *before* it touches anything.

It's a native Windows app: a small Rust engine driving a React interface through Tauri. It was built to replace a PowerShell tool of the same name after that tool quietly proved it could lie about what it had protected, so every screen in BackStar is designed around one rule: **never claim more protection than actually exists.**

![BackStar's command center: an integrity ring showing every job protected, the last and next run, and a card per job](docs/screenshots/command-center.png)

## ⚡ At a glance

| Feature | What it means for you |
| --- | --- |
| 🗂️ **Versioned snapshots** | Every run is a full, browsable copy. Unchanged files are hardlinked, so a month of daily snapshots costs little more than one. |
| 🔐 **Verified, not assumed** | Every file a run copies is hashed with BLAKE3, and the copy is re-read and compared. A bad copy is a failed file, never a quiet success. |
| 🪞 **Mirror sync you can trust** | Every sync you start is previewed first; deletions are staged and purged only after every copy succeeds. |
| 🧭 **Recovery without the app** | Each destination carries plain folders, a recovery README and a portable `BackStar-Restore.exe`. |
| 💡 **Explains itself** | Every control, badge and readout says what it does and how, on hover and on keyboard focus. |
| ⏰ **Runs unattended** | Daily schedules through Windows Task Scheduler that catch up after the computer was off. |

## 📸 Screenshots

| Backup in progress | Snapshot browser |
| --- | --- |
| ![A backup in progress: phase steps, a segmented progress meter, transfer rate and time left](docs/screenshots/backup-in-progress.png) | ![The snapshot browser: a timeline of snapshots and the files inside one, each restorable](docs/screenshots/snapshot-browser.png) |
| **Mirror sync preview** | **Restore overwrite guard** |
| ![A mirror sync preview listing exactly what will be added and deleted before anything changes](docs/screenshots/mirror-sync-preview.png) | ![The restore overwrite guard warning that a file at the destination is newer than the backup](docs/screenshots/overwrite-guard.png) |

## 🚀 Quick start

1. **Install.** Download `BackStar_x.y.z_x64-setup.exe` from the [latest release](https://github.com/belous-ilya/BackStar_Backup/releases/latest) and run it. It installs for your user only; no admin rights needed.
2. **Create a job.** Open BackStar and choose **Create your first job**. Name it, add the folders to protect (or tick Desktop, Documents, Pictures, Downloads), and choose where backups go, ideally an external or second drive. The editor checks that drive as you pick it.
3. **Back up.** Press **Back up now**, or set a daily time and let Windows run it, even while BackStar is closed.
4. **Restore.** Open **Snapshots**, pick a point in time, browse to any file or folder and press **Restore**. You'll be asked before anything newer is overwritten.

> [!TIP]
> Hover any label, badge or button (or tab to it) to see exactly what it means. The ⓘ next to each section explains the bigger picture.

## ✨ Features

### Snapshots

- Versioned, point-in-time backups. Every run creates a new, complete snapshot.
- Unchanged files are hardlinked, not recopied: N snapshots cost roughly one snapshot's worth of disk, on any filesystem that supports hardlinks.
- Verified, not assumed: every file a run copies has its source hashed with BLAKE3 right after the copy, and once the copy phase finishes each copy is re-read and compared. A mismatch counts as a failed file, so a run never reports a clean success over a bad copy.
- Retention you control. Each job keeps its newest 30 snapshots by default and prunes its own older ones: only after a successful run, never on a failed or cancelled one, and never another job's snapshots at a shared destination. Change the number, or keep every snapshot, in Settings.
- Jobs sharing a destination stay independent: each links only against its own previous snapshot, so alternating jobs never fall back to full copies.
- Every snapshot records the original location of everything in it, in its own manifest inside the repository, so "restore to where it came from" needs no state from the app that took the backup.

### Live Sync (Mirror mode)

- A real mirror: the destination ends up matching the source exactly, deletions included. But deletions never run first. They are staged into a `.backstar-trash-<run>` folder at the destination and purged only once the copies have succeeded (any leftover trash is cleaned at the start of the next run), so an interrupted sync can't leave the destination missing files it held before.
- Interactive runs are always previewed first: BackStar walks both trees and shows the real add/update/delete counts, and the files it would delete, before you confirm. Cancel is the default and the focused control, so a stray Enter can never trigger a sync. Files that appear at the destination between preview and run abort the run back to the preview instead of being deleted unreviewed.
- Refuses to mirror into a snapshot repository: mixing the two modes at one destination would delete backup history, not create a backup.

### Recovery that doesn't depend on BackStar

- Every backup destination is self-describing: a `.backstar/` repository folder with plain, browsable snapshot directories underneath. Explorer alone can recover files with no software at all.
- Each run also refreshes a portable `BackStar-Restore.exe` inside the destination itself: a standalone, read-only command-line tool with no backup capability, compiled without write paths except an explicit restore. Your backups don't need the main app installed anywhere to come back. It confirms before overwriting a destination file newer than the snapshot copy (`--yes` answers yes up front; without a terminal to ask on, it refuses rather than guesses), and its exit codes are a contract: `0` success, `1` failure or partial restore, `2` usage error.
- Destinations are identified by volume GUID, not drive letter: plugging your backup drive in as `E:` instead of `D:` doesn't strand it.

### A control panel that explains itself

- One honest verdict up front: an integrity ring and a status light per job, computed by the engine (fresh, out of date, at risk, never run), so the screen can never claim more protection than exists.
- Built-in help everywhere. Every control, badge and readout explains what it does and how on hover *and* on keyboard focus, and every section carries a help hint.
- A run console with live phase steps, a byte-accurate progress meter, transfer rate and time left. Runs keep going while you browse the rest of the app, and a window that reloads mid-run reconnects to the run instead of losing it.
- Screens link up: a job card opens its snapshots or its editor, an Activity entry opens the snapshot it made, and empty states lead straight into creating a job.
- The job editor checks the destination drive as you pick it (filesystem, hardlink support) and asks before discarding unsaved changes.
- Settings for snapshot retention, update checks, and where BackStar keeps its own configuration, history and scheduled-run log.

![The job editor with built-in help open over the Destination section](docs/screenshots/built-in-help.png)

### System presets

- One-click sources for Desktop, Documents, Pictures, Downloads, and App Settings (`%AppData%\Roaming`), resolved through the real Windows *Known Folder* API rather than a hardcoded path, so a relocated Downloads folder is found correctly instead of silently backing up an empty stub.
- Backing up a browser profile while the browser is open gets a warning first: its databases can be copied mid-write.

### Updates

- Checks GitHub Releases for a newer version on startup, and on demand from the sidebar's "Check for updates" or Settings. Downloads with progress shown, then closes and restarts into the new version; jobs, config and history are untouched. Update packages are signed: the app verifies the signature against a public key baked in at build time before installing anything, and an offline or failed check never interrupts the app.

### Unattended and background-friendly

- Once-a-day scheduling per job, wired straight into Windows Task Scheduler with `StartWhenAvailable`: a run missed because the machine was off or asleep catches up the next time it's awake. If Windows refuses a schedule change, the app says so instead of showing you a schedule that doesn't exist.
- Lives in the system tray. Minimizing tucks it away; closing the window mid-run hides it to the tray and lets the run finish, while closing it with nothing running exits. The tray's Exit item won't kill a run in progress: it shows the window (and its Cancel button) instead.
- Single-instance enforced at the OS level (a second launch focuses the existing window instead of racing it for the same destination), and a lock file inside each destination keeps a scheduled run and an interactive one from ever writing the same backup at once.

### Safety by construction, not by convention

- Every copy lands via a temp file and an atomic rename: an interrupted process can leave a stray temp file, never a corrupted snapshot.
- Destination-safety guards canonicalise both source and destination (expanding 8.3 short names, environment variables and symlinks) before any destructive check runs, and fail *closed*: an unresolvable path is refused, not allowed through.
- Exclusion rules match case-insensitively, the way NTFS does, and are rooted against both the source and destination side, closing a bug class where an exclude only worked from one direction.

## 🧭 How it works

```mermaid
flowchart LR
    A["Walk sources<br/>(skip excluded, never follow junctions)"] --> B{"Changed since<br/>this job's last snapshot?"}
    B -- "new or changed" --> C["Copy via temp file<br/>+ BLAKE3 hash"]
    B -- "unchanged" --> D["Hardlink from the<br/>previous snapshot"]
    C --> E["Re-read every copy<br/>and compare hashes"]
    D --> F
    E --> F["Write the manifest<br/>(sources, hashes, outcome)"]
    F --> G["Prune this job's oldest snapshots<br/>(only after a successful run)"]
```

A snapshot run walks the source tree and diffs it against this job's own previous snapshot by size and modification time, hash-comparing any file that matches only within the FAT two-second timestamp tolerance, because "indistinguishable" is not "unchanged". It copies anything new or changed into a fresh timestamped folder on a bounded thread pool, hashing each copied file's source with BLAKE3 as it goes, and hardlinks everything unchanged into that same folder. After the copy phase the copies are re-read and their hashes compared; a mismatch counts as a failed file and the run's outcome says so. The result is a complete, independently browsable tree at every snapshot, not a base backup plus a chain of diffs you have to replay to get your files back.

```text
<destination>/
  .backstar/
    repo.json                     repo identity + schema version
    snapshots/<id>.json           one manifest per snapshot
  snapshots/2026-09-16T03-00-00Z/<job-folder>/...   the files, as a plain tree
  BackStar-Restore.exe            refreshed on every run
  RESTORE-README.txt              plain-text recovery instructions
```

The engine, the mirror's safety model, the run lifecycle and the module map are covered in depth in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## 📖 Why it exists

The original BackStar worked, mostly. It also had four silent-correctness bugs discovered during a full audit: unicode filenames broke its ANSI-codepage log parser, its own history file already contained an unresolved 8.3 short path (`C:\Users\ST3ADY~1\...`) that defeated its destination-safety guard, its verification pass compared file *metadata* instead of content, and a save could be interrupted mid-write with no atomic fallback. None of those are edge cases in a tool whose entire job is "tell me the truth about whether my files are safe."

Rather than patch around a WinForms timer parsing `robocopy.exe`'s output, BackStar was rebuilt from the ground up: a real Rust copy engine with byte-level progress instead of regex-scraped percentages, path canonicalisation that resolves 8.3 names and symlinks before any safety check runs, and a golden-restore test suite that backs up a deliberately awkward file tree (unicode names, >260-character paths, alternate data streams, read-only/hidden attributes, a zero-byte file) and byte-compares the restored result against the original on every test run.

## ❓ FAQ

<details>
<summary><b>Do I need BackStar installed to get my files back?</b></summary>

No. Snapshots are plain folders you can open in Explorer, and every destination carries a portable, read-only `BackStar-Restore.exe` plus a `RESTORE-README.txt`. Plug the drive into any Windows PC and restore from there.

</details>

<details>
<summary><b>How much space do snapshots take?</b></summary>

Roughly the size of one full copy plus whatever changed between runs. Unchanged files are hardlinked: they appear in full in every snapshot but are stored once. On drives without hardlinks (exFAT, FAT32, network shares) every snapshot is a full copy, and BackStar tells you so when you pick the destination.

</details>

<details>
<summary><b>What happens to files that are open while a backup runs?</b></summary>

BackStar does not use Volume Shadow Copy. A file another program holds locked is reported as failed, the run completes as "partial" (and a scheduled run exits with code `3`), and the file is tried again on the next run. Close browsers before backing up their profiles; the job editor warns you when one is running.

</details>

<details>
<summary><b>What if my backup drive gets a different letter?</b></summary>

Nothing breaks. After its first successful run a job remembers the destination by volume GUID, so it finds the drive under any letter.

</details>

<details>
<summary><b>Does BackStar send any data anywhere?</b></summary>

Only an update check: on startup (and when you ask) it reads the latest release manifest from this repository's GitHub Releases and, if you choose to update, downloads the signed installer. There is no telemetry, no account and no cloud storage.

</details>

<details>
<summary><b>Can a mirror sync delete my files?</b></summary>

A mirror deletes files *at the destination* that no longer exist in the source; that's what mirroring means, and it is why every sync you start is previewed with the exact list first. Deletions are staged and only purged after every copy succeeds, and a cancelled sync puts them back. Scheduled syncs run without a preview, so use a snapshot job if you want history.

</details>

## 🗺️ Known limitations

- **Windows only.** The engine relies on Windows APIs (`CopyFileExW`, volume GUIDs, Known Folders, Task Scheduler).
- **One schedule shape:** once a day at a fixed time, per job.
- **No Volume Shadow Copy:** locked files are skipped and retried on the next run (see the FAQ).
- **Backups are plain files:** BackStar does not compress or encrypt snapshots. Copies keep NTFS attributes, including compression and EFS encryption, alternate data streams and timestamps.
- **History follows the job name:** a renamed job's older snapshots stay browsable but are labelled with the old name, and retention prunes by name.

## 🛠️ Building from source

Prerequisites: Rust (stable, MSVC toolchain), Node.js 22.18+ with pnpm, and the WebView2 runtime (preinstalled on current Windows).

```powershell
git clone https://github.com/belous-ilya/BackStar_Backup.git
cd BackStar_Backup/backstar
pnpm install
pnpm tauri build    # NSIS installer in target/release/bundle/nsis
```

### Development

```powershell
cd backstar
pnpm install
# Once per fresh clone: the app bundles the portable restore tool, and the Tauri build
# step refuses to compile anything in the app crate until it exists.
cargo build --release -p backstar-restore
pnpm tauri dev      # run the app with hot reload
cargo test --workspace   # run the engine + app + restore CLI test suite
cargo clippy --workspace --all-targets
pnpm build          # typecheck and build the UI
pnpm test           # UI unit tests (Node's built-in runner; Node 22.18 or newer)
```

### Project layout

```text
backstar/
├── crates/backstar-core/   the engine: walking, diffing, copying, snapshots, guards,
│                           presets, restore. No UI code; fully unit-testable.
├── src-tauri/              BackStar.exe, the installed app (Tauri shell + commands)
├── src-restore/            BackStar-Restore.exe, the portable recovery tool
└── ui/                     React + TypeScript + Tailwind interface
```

Two binaries share one engine crate. `BackStar-Restore.exe` is compiled without any path that can create, mutate or delete a backup: restore capability by construction, not by UI omission.

## 🧪 Quality

BackStar carries 360 Rust tests across the engine, the app shell and the restore CLI, plus UI unit tests for the formatting and status logic, including:

- A **golden restore test** that backs up a fixture tree with unicode names, near-`MAX_PATH` paths, alternate data streams, read-only/hidden files and a zero-byte file, then restores it and byte-compares every file against the original.
- A **hardlink safety test** that writes into a file inside snapshot *N* and asserts snapshot *N-1* is untouched, guarding the single most dangerous failure mode a hardlinked snapshot store can have.
- Regression tests for every documented bug in the original PowerShell implementation, so none of them can come back.

Every feature that touches the real OS (the system tray, single-instance enforcement, Windows Task Scheduler integration) was verified against actual OS behavior rather than trusted on inspection alone. The 2.2 release was also exercised end to end through the same headless path Task Scheduler uses: hardlinking across runs, a file locked mid-run (partial outcome, exit code 3), per-job retention, a mirror's staged deletions, and a byte-identical restore with the portable tool. Every finding and its fix is logged in [docs/AUDIT.md](docs/AUDIT.md).

## 🤝 Contributing

Bug reports, ideas and pull requests are welcome. Start with **[CONTRIBUTING.md](CONTRIBUTING.md)** for the setup, the checks every change must pass, and how releases are cut. Please follow the **[Code of Conduct](CODE_OF_CONDUCT.md)**.

Found a security problem? Please report it privately as described in **[SECURITY.md](SECURITY.md)** rather than in a public issue.

## 📜 License

[MIT](LICENSE) © 2026 Ilya Belous

## 🙏 Built with

[Tauri](https://tauri.app) · [Rust](https://www.rust-lang.org) · [React](https://react.dev) · [Tailwind CSS](https://tailwindcss.com) · [BLAKE3](https://github.com/BLAKE3-team/BLAKE3) · [rayon](https://github.com/rayon-rs/rayon) · [globset](https://github.com/BurntSushi/ripgrep/tree/master/crates/globset) · [windows-rs](https://github.com/microsoft/windows-rs)
