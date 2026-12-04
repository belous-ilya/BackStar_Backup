<!-- markdownlint-disable-file MD041 -- a pull request body is a fragment, not a document with a title -->
## What changed

<!-- What this pull request does and why. Link the issue it closes, e.g. "Closes #12". -->

## How it was tested

<!-- Run these from backstar/ and say what you saw. -->

- [ ] `cargo test --workspace` passes
- [ ] `cargo clippy --workspace --all-targets` reports zero warnings
- [ ] `pnpm build` passes
- [ ] `pnpm test` passes
- [ ] A bug fix comes with a test that fails without it

<!-- Anything you checked by hand (a real backup, a restore, a screen), and anything you could not check. -->

## Checklist

- [ ] New buttons, badges and readouts have a tooltip that says what they do
- [ ] Rust types and `ui/src/types.ts` stay in step, if a command or event changed
- [ ] Docs updated (README, `docs/ARCHITECTURE.md`, `CHANGELOG.md`) where behavior changed
- [ ] A real defect found and fixed is recorded in `docs/AUDIT.md`
