# Security policy

BackStar's whole job is to tell you the truth about whether your files are safe, so security reports are taken seriously and handled privately.

## Supported versions

| Version | Supported |
| --- | --- |
| 2.2.x | ✅ |
| older | ❌ please update (the app offers the update on its next start) |

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

1. Use **[Report a vulnerability](https://github.com/belous-ilya/BackStar_Backup/security/advisories/new)** on this repository's Security tab. The report stays private between you and the maintainer.
2. If that option is not available to you, contact the maintainer privately through the contact options on their GitHub profile, [belous-ilya](https://github.com/belous-ilya).

A useful report says which version you ran, what you did, what happened, and what you expected, with a proof of concept if you have one. You'll get an acknowledgement as soon as the report has been reviewed, a fix in a new signed release where one is needed, and credit in the release notes if you'd like it.

## What counts

This policy covers `BackStar.exe`, `BackStar-Restore.exe`, the installer and the update pipeline. Anything that could make BackStar lose, expose or misreport data counts, for example:

- a backup, mirror or restore that writes outside the folder it was given, or follows a link it should not;
- a mirror deleting files that its preview did not list;
- a restore overwriting newer files without the confirmation it promises;
- status that reports a job as protected when it is not;
- anything that weakens update signature verification.

## How BackStar is built to be safe

- **Signed updates.** The app installs an update only after verifying its signature against a public key compiled into the app. The private signing key exists only with the maintainer and in the repository secret the release workflow signs with.
- **No telemetry.** The only network traffic is the update check against this repository's GitHub Releases, and the download when you choose to update.
- **Fail-closed path guards.** Source and destination paths are canonicalised (8.3 names, environment variables, junctions and symlinks) before any destructive check, and a path that cannot be resolved is refused.
- **Staged deletions.** A mirror moves deletions into a trash folder and purges them only after every copy succeeds.
- **Read-only recovery tool.** `BackStar-Restore.exe` is compiled without any code path that can create, change or delete a backup.

The engineering record of every past finding and fix is in [docs/AUDIT.md](docs/AUDIT.md).
