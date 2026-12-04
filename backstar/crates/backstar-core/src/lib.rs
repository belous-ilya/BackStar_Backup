//! BackStar core: the backup engine, shared by the installed app (`BackStar.exe`)
//! and the portable restore tool (`BackStar-Restore.exe`).
//!
//! Nothing in this crate knows about Tauri, WinForms, or any UI. It emits typed
//! [`events::Event`] values over a channel; whoever is driving decides how to render them.
//!
//! Domain knowledge ported from the retired PowerShell implementation (its `app/` folder
//! lives on in this repository's git history) carries its original rationale in
//! comments. Several of those rules exist because a past bug was silent -- the exclusion
//! quoting rule and the fail-closed path guards especially. See `docs/AUDIT.md` at the
//! repo root for the full audit and its fix log.

pub mod config;
pub mod copy;
pub mod engine;
pub mod error;
pub mod events;
pub mod exclude;
pub mod guards;
pub mod mirror;
mod parallel;
pub mod presets;
pub mod repo;
pub mod restore;
pub mod runlock;
pub mod volume;
pub mod walk;

pub use error::{Error, Result};
pub use runlock::RunLock;

/// Test-only: a temp dir's path in the long, canonical spelling the engine itself reports.
///
/// `%TEMP%` is often an 8.3 short path (`C:\Users\RUNNER~1\...` on GitHub's Windows
/// runners, `C:\Users\ST3ADY~1\...` on a dev box), and the engine canonicalises every
/// path it resolves -- expanding short names is one of its guard guarantees. A test that
/// compares engine output with a path built from the raw `tmp.path()` therefore fails on
/// exactly those machines; build such paths from this root instead.
#[cfg(test)]
pub(crate) fn test_root(tmp: &tempfile::TempDir) -> std::path::PathBuf {
    guards::canonical_path(tmp.path()).expect("the temp dir must canonicalise")
}
