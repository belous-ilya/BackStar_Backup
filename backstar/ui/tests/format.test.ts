/**
 * Unit tests for ui/src/format.ts, run with Node's built-in test runner and its native
 * TypeScript type-stripping (Node 22.18+ / 23.6+): `pnpm test`. No test framework and no
 * bundler -- format.ts is deliberately free of runtime imports so it runs as-is.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  HEALTH,
  JOB_KIND,
  PROTECTION,
  dateTime,
  duration,
  historyOutcome,
  human,
  nextScheduledRun,
  outcomeLabel,
  plural,
  rate,
  relativeTime,
  scheduleTime,
  toneColor,
  volumeInfo,
  whenLabel,
} from "../src/format.ts";

describe("plural", () => {
  it("uses the singular only for exactly one", () => {
    assert.equal(plural(1, "file"), "1 file");
    assert.equal(plural(0, "file"), "0 files");
    assert.equal(plural(2, "file"), "2 files");
    assert.equal(plural(3, "entry", "entries"), "3 entries");
  });
});

describe("human", () => {
  it("picks the unit by magnitude", () => {
    assert.equal(human(0), "0 B");
    assert.equal(human(1023), "1023 B");
    assert.equal(human(1024), "1 KB");
    assert.equal(human(5 * 1024 * 1024), "5.0 MB");
    assert.equal(human(3 * 1024 ** 3), "3.00 GB");
  });
});

describe("duration", () => {
  it("formats seconds, minutes and hours", () => {
    assert.equal(duration(0), "0s");
    assert.equal(duration(42_000), "42s");
    assert.equal(duration(187_000), "3m 07s");
    assert.equal(duration(2 * 3600_000 + 5 * 60_000), "2h 05m");
  });
  it("never shows a negative time", () => {
    assert.equal(duration(-5000), "0s");
  });
  it("shows a quick run as under a second, not as nothing", () => {
    assert.equal(duration(136), "<1s");
    assert.equal(duration(499), "<1s");
    assert.equal(duration(500), "1s");
  });
});

describe("rate", () => {
  it("refuses to guess from too little data", () => {
    assert.equal(rate(10_000_000, 1000), null, "under 1.5s of transfer");
    assert.equal(rate(0, 10_000), null, "nothing moved yet");
  });
  it("reports bytes per second", () => {
    assert.equal(rate(20 * 1024 * 1024, 2000), "10.0 MB/s");
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  it("buckets by minutes, hours and days", () => {
    assert.equal(relativeTime("2026-12-04T11:59:40Z", now), "just now");
    assert.equal(relativeTime("2026-12-04T11:55:00Z", now), "5 min ago");
    assert.equal(relativeTime("2026-12-04T11:00:00Z", now), "1 hour ago");
    assert.equal(relativeTime("2026-12-04T09:00:00Z", now), "3 hours ago");
    assert.equal(relativeTime("2026-12-03T12:00:00Z", now), "1 day ago");
    assert.equal(relativeTime("2026-11-24T12:00:00Z", now), "10 days ago");
  });
  it("passes an unparseable timestamp through verbatim", () => {
    assert.equal(relativeTime("not a time", now), "not a time");
    assert.equal(dateTime("not a time"), "not a time");
  });
});

describe("scheduleTime", () => {
  it("zero-pads to HH:MM", () => {
    assert.equal(scheduleTime({ hour: 2, minute: 5 }), "02:05");
    assert.equal(scheduleTime({ hour: 23, minute: 59 }), "23:59");
  });
});

describe("nextScheduledRun", () => {
  it("is null with no schedules", () => {
    assert.equal(nextScheduledRun([], new Date(2026, 11, 4, 12, 0)), null);
  });
  it("fires later today when the time has not passed yet", () => {
    const next = nextScheduledRun([{ hour: 18, minute: 30 }], new Date(2026, 11, 4, 12, 0))!;
    assert.deepEqual(
      [next.getFullYear(), next.getMonth(), next.getDate(), next.getHours(), next.getMinutes()],
      [2026, 11, 4, 18, 30],
    );
  });
  it("rolls to tomorrow when the time has passed, or is exactly now", () => {
    const passed = nextScheduledRun([{ hour: 2, minute: 0 }], new Date(2026, 11, 4, 12, 0))!;
    assert.deepEqual([passed.getDate(), passed.getHours(), passed.getMinutes()], [5, 2, 0]);
    const exactly = nextScheduledRun([{ hour: 12, minute: 0 }], new Date(2026, 11, 4, 12, 0))!;
    assert.equal(exactly.getDate(), 5, "a schedule firing this very minute is not next");
  });
  it("picks the earliest of several", () => {
    const next = nextScheduledRun(
      [
        { hour: 2, minute: 0 }, // tomorrow 02:00
        { hour: 20, minute: 0 }, // today 20:00
        { hour: 13, minute: 15 }, // today 13:15 <- earliest
      ],
      new Date(2026, 11, 4, 12, 0),
    )!;
    assert.deepEqual([next.getDate(), next.getHours(), next.getMinutes()], [4, 13, 15]);
  });
  it("rolls over month and year ends on the calendar", () => {
    const next = nextScheduledRun([{ hour: 1, minute: 0 }], new Date(2026, 11, 31, 23, 0))!;
    assert.deepEqual([next.getFullYear(), next.getMonth(), next.getDate(), next.getHours()], [2027, 0, 1, 1]);
  });
  it("keeps the wall-clock time across a day step (never adds 24h)", () => {
    // Whatever this machine's zone, the stepped day must land on the scheduled local
    // time: a 24-hour addition would be an hour off across a DST change.
    for (let day = 1; day <= 365; day += 7) {
      const now = new Date(2026, 0, day, 23, 0);
      const next = nextScheduledRun([{ hour: 6, minute: 45 }], now)!;
      assert.equal(next.getHours(), 6, `day ${day}`);
      assert.equal(next.getMinutes(), 45, `day ${day}`);
    }
  });
});

describe("whenLabel", () => {
  const now = new Date(2026, 11, 4, 12, 0);
  it("says today and tomorrow in words", () => {
    assert.equal(whenLabel(new Date(2026, 11, 4, 18, 30), now), "today 18:30");
    assert.equal(whenLabel(new Date(2026, 11, 5, 2, 0), now), "tomorrow 02:00");
  });
  it("names the weekday further out", () => {
    const label = whenLabel(new Date(2026, 11, 7, 9, 5), now);
    assert.match(label, /09:05$/);
    assert.ok(!label.startsWith("today") && !label.startsWith("tomorrow"), label);
  });
});

describe("outcomeLabel", () => {
  it("maps every engine outcome", () => {
    assert.deepEqual(outcomeLabel("ok"), { text: "Completed", badge: "OK", tone: "ok" });
    assert.equal(outcomeLabel("cancelled").tone, "warn");
    const partial = outcomeLabel({ partial: { failed: 1 } });
    assert.equal(partial.text, "Completed with 1 file failed");
    assert.equal(partial.badge, "Partial");
    const failed = outcomeLabel({ failed: { reason: "disk full" } });
    assert.equal(failed.text, "Failed: disk full");
    assert.equal(failed.tone, "danger");
  });
});

describe("historyOutcome", () => {
  it("reads the shell's outcome strings", () => {
    assert.equal(historyOutcome("OK").category, "ok");
    assert.equal(historyOutcome("OK (3 files failed)").category, "partial");
    assert.equal(historyOutcome("Failed: disk full").category, "failed");
    assert.equal(historyOutcome("Cancelled").category, "cancelled");
  });
  it("never treats an unknown shape as success", () => {
    const o = historyOutcome("Completed");
    assert.equal(o.category, "other");
    assert.equal(o.tone, "neutral");
    assert.equal(historyOutcome("OKAY").category, "other", "only the exact shell spellings count");
  });
});

describe("volumeInfo", () => {
  const ntfs = { kind: "local" as const, root: "D:\\", filesystem: "NTFS", hardLinks: true, serial: 1, guidPath: null };
  const exfat = { ...ntfs, filesystem: "exFAT", hardLinks: false };
  it("is reassuring for a hardlink-capable drive", () => {
    const v = volumeInfo(ntfs, "snapshot");
    assert.equal(v.text, "NTFS · hardlinks");
    assert.equal(v.tone, "ok");
  });
  it("warns only snapshot jobs about a drive without hardlinks", () => {
    assert.equal(volumeInfo(exfat, "snapshot").tone, "warn");
    assert.match(volumeInfo(exfat, "snapshot").tip, /full size/);
    assert.equal(volumeInfo(exfat, "mirror").tone, "neutral", "a mirror never hardlinks");
  });
  it("calls an unreachable drive out and a network share neutral", () => {
    const gone = volumeInfo({ kind: "unavailable", path: "E:\\B", reason: "not mounted" }, "snapshot");
    assert.equal(gone.tone, "danger");
    assert.match(gone.tip, /not mounted/);
    assert.equal(volumeInfo({ kind: "network", path: "\\\\nas\\b" }, "snapshot").tone, "neutral");
  });
});

describe("explanation tables", () => {
  it("cover every state with a label and a real explanation", () => {
    for (const table of [HEALTH, PROTECTION, JOB_KIND]) {
      for (const [key, entry] of Object.entries(table)) {
        assert.ok(entry.label.length > 0, `${key} has a label`);
        assert.ok(entry.tip.length > 30, `${key} explains itself`);
        assert.ok(toneColor(entry.tone).startsWith("var(--c-"), `${key} has a colour`);
      }
    }
    assert.deepEqual(Object.keys(HEALTH).sort(), ["at-risk", "disabled", "never-run", "ok", "stale"]);
    assert.deepEqual(Object.keys(PROTECTION).sort(), ["at-risk", "never-run", "no-jobs", "protected", "stale"]);
  });
  it("never lets a mirror read as harmless", () => {
    assert.equal(JOB_KIND.mirror.tone, "danger");
    assert.match(JOB_KIND.mirror.tip, /DELET/);
  });
});
