# Contributing to BackStar

Thanks for wanting to make BackStar better. Bug reports, ideas, documentation and code are all welcome. This guide covers how to get set up, the checks every change must pass, and the few rules that keep a backup tool trustworthy.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through [SECURITY.md](SECURITY.md), never a public issue.

## Ways to help

- **Report a bug** with the [bug report form](https://github.com/belous-ilya/BackStar_Backup/issues/new?template=bug_report.yml). The most useful reports include your BackStar and Windows versions, the job type, and what Activity or the run report said.
- **Suggest a feature** with the [feature request form](https://github.com/belous-ilya/BackStar_Backup/issues/new?template=feature_request.yml). Describe the problem first; the best solution is often different from the first one that comes to mind.
- **Send a pull request.** For anything larger than a small fix, open an issue first so the approach can be agreed before you invest the time. Looking for a place to start? Issues labelled [good first issue](https://github.com/belous-ilya/BackStar_Backup/labels/good%20first%20issue) are small and well defined.

## Getting set up

You need Windows 10 or 11, Rust (stable, MSVC toolchain), Node.js 22.18 or newer with pnpm, and the WebView2 runtime (preinstalled on current Windows).

```powershell
git clone https://github.com/belous-ilya/BackStar_Backup.git
cd BackStar_Backup/backstar
pnpm install
# Once per fresh clone: the app bundles the portable restore tool, and the Tauri build
# step refuses to compile anything in the app crate until it exists.
cargo build --release -p backstar-restore
pnpm tauri dev
```

The app keeps its configuration and history in `%LOCALAPPDATA%\BackStar`. To experiment without touching your own setup, start it with that variable pointed somewhere disposable:

```powershell
$env:LOCALAPPDATA = "$env:TEMP\backstar-dev"; pnpm tauri dev
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the engine, the app shell, the restore tool and the interface fit together, and where each piece of logic lives.

## Checks every change must pass

Run these from `backstar/` before opening a pull request:

| Check | Command | Must be |
| --- | --- | --- |
| Rust tests (engine, app shell, restore tool) | `cargo test --workspace` | all passing |
| Rust lints | `cargo clippy --workspace --all-targets` | zero warnings |
| Typecheck and UI build | `pnpm build` | clean |
| UI unit tests | `pnpm test` | all passing |

A bug fix comes with a test that fails without the fix. A test that guards an invariant (hardlink safety, guards failing closed, mirror deletions staged) is never loosened to make a change pass: if one fails, suspect the change.

## The rules that keep BackStar honest

- **Never claim more protection than exists.** Status is computed in Rust (`src-tauri/src/status.rs`) and only rendered by the interface. A failed, cancelled or partial run is never shown as a clean success.
- **Fail closed.** When a path cannot be resolved or a fact cannot be established, refuse rather than guess.
- **Write through a temp file and rename.** Writing through a hardlinked name would rewrite every snapshot that shares it.
- **Keep both sides of a contract in step.** Rust types serialise to the shapes in `ui/src/types.ts`; a change to one changes the other, with a test on the Rust side for the wire shape.
- **Explain every control.** New buttons, badges and readouts get a tooltip (`Tip` in `ui/src/hud.tsx`) that says what they do, and destructive actions keep Cancel as the default.
- **Record findings.** A real defect you find and fix gets an entry in [docs/AUDIT.md](docs/AUDIT.md).

## Commits and pull requests

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `fix(core): ...`, `feat(ui): ...`, `docs: ...`, `test: ...`, `chore: ...`. The subject is imperative and under 72 characters; the body says **why**: what went wrong, why it was silent, and why the fix has this shape.
- One logical change per commit, with its tests.
- Pull requests target `main` and fill in the template: what changed, how it was tested, and anything you could not check.

## Releasing (maintainers)

1. Bump the version in `backstar/Cargo.toml` (workspace), `backstar/src-tauri/tauri.conf.json` and `backstar/package.json`, then run `cargo check --workspace` so `Cargo.lock` picks up the new version.
2. Add the release to [CHANGELOG.md](CHANGELOG.md), merge to `main`, and tag the merge commit: `git tag -a vX.Y.Z -m "BackStar X.Y.Z"` and `git push origin vX.Y.Z`.
3. [.github/workflows/release.yml](.github/workflows/release.yml) builds the NSIS installer on Windows, signs the updater package, and publishes the GitHub release with the `latest.json` manifest that installed copies poll for updates.

The update-signing private key lives in the `TAURI_SIGNING_PRIVATE_KEY` repository secret (plus `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if the key has one) and is never committed. Losing it means minting a new keypair and asking every user to reinstall once, so keep an offline backup. The repository must stay public: installed apps fetch the update manifest without credentials.
