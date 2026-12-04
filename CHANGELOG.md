# Changelog

All notable changes to BackStar are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Engineering detail for every fix, with file references, lives in [docs/AUDIT.md](docs/AUDIT.md).

## [Unreleased]

### Added

- Contributor documentation: a contributing guide, security policy, code of conduct, architecture guide, issue forms and a pull request template.

## [2.2.0] - 2026-12-04

A redesigned interface that explains itself, plus ten fixes found by running real backups end to end.

### Added

- **New interface.** Framed panels, status lights, segmented progress meters and an integrity ring that shows how many enabled jobs are fully protected, all in fonts that ship with Windows.
- **Built-in help.** Every control, badge and readout explains what it does on hover and on keyboard focus; every section has a help hint.
- **Settings view.** Snapshot retention (keep the newest N per job, or everything), update checks, and the locations of BackStar's configuration, history and scheduled-run log. Retention was previously only editable in `config.json`.
- **Linked screens.** Job cards open their snapshots or editor, Activity entries open the snapshot they made, and empty states lead into creating a job.
- **Background runs.** A run keeps going while you browse; the sidebar and top bar bring its console back. A window that reloads mid-run reconnects to the run.
- **Live drive check** in the job editor (filesystem and hardlink support) and a prompt before discarding unsaved changes.
- **Activity filters** (all, successful, issues) and run totals; per-job health on every card.
- UI unit tests (`pnpm test`), using Node's built-in test runner.

### Fixed

- Changing a job's destination kept writing to the **old** drive while it stayed plugged in, because the saved drive identity was carried over the edit.
- With two jobs sharing a destination, a run that followed the other job's run copied every file again instead of hardlinking unchanged ones.
- Damaged or unfinished snapshots were browsable but could not be restored to a chosen folder.
- Per-job snapshot counts included other jobs' snapshots at a shared destination.
- The status headline vouched for jobs it had not checked, and said "No backups configured" when jobs were only disabled.
- Activity offered to open snapshots that retention had pruned.
- The running-browser warning missed process names with an upper-case `.EXE`.
- Update checks used the repository's pre-rename URL.
- Five engine tests failed on machines whose temp folder is an 8.3 short path.

## [2.1.0] - 2026-09-25

### Added

- **In-app updates.** A startup check plus a manual "Check for updates", with download progress and a signed, verified install that restarts into the new version (blocked while a run is in progress).
- **Release pipeline.** Pushing a `v*` tag builds, signs and publishes the installer and the update manifest on GitHub Releases.
- **Activity view** with the full run history, failures and cancellations included.
- **Mirror confirmation** shared by Home and Jobs, with the real add/update/delete counts.
- **Run lock** so a scheduled run and an interactive one can never write the same destination at once, and a warning when a browser whose profile is being backed up is running.

### Fixed

- Every finding of a seven-pass, full-codebase audit (silent data-loss paths, guard holes, misleading status), each with a regression test. See [docs/AUDIT.md](docs/AUDIT.md), waves A to E.

## [2.0.0] - 2026-09-16

### Changed

- **Rebuilt from the ground up** as a native app: a Rust engine (`backstar-core`) driving a React and TypeScript interface through Tauri 2, replacing the PowerShell and WinForms version.

### Added

- Versioned, hardlinked snapshots and a previewed Live Sync mirror mode.
- The standalone, read-only `BackStar-Restore.exe`, copied into every destination.
- System presets resolved through the Windows Known Folder API.
- Windows Task Scheduler integration, system tray and single-instance support, and an NSIS installer.

## [1.0.0] - 2026-08-17

The original PowerShell and WinForms tool: project backup and Live Sync over `robocopy`, a System Backup tab, backup history, a restore browser, a post-copy verification pass and a tray icon. Retired by 2.0.0.

[Unreleased]: https://github.com/belous-ilya/BackStar_Backup/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/belous-ilya/BackStar_Backup/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/belous-ilya/BackStar_Backup/releases/tag/v2.1.0
[2.0.0]: https://github.com/belous-ilya/BackStar_Backup/commit/ffcc18a
[1.0.0]: https://github.com/belous-ilya/BackStar_Backup/commit/caf5733
