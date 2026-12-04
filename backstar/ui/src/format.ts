/**
 * Pure formatting and derivation helpers shared by every view.
 *
 * Deliberately free of React, Tauri and runtime imports (types only), so the unit tests
 * in `ui/tests/` can run it directly under Node with no test framework and no bundler.
 */
import type {
  DailySchedule,
  JobHealth,
  JobKind,
  ProbeOutcome,
  Protection,
  RunOutcome,
} from "./types";

/** `1` -> "1 file", `3` -> "3 files"; pass the plural for irregular words. */
export function plural(n: number, word: string, pluralWord = `${word}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? word : pluralWord}`;
}

/** Bytes as a short human size: binary units, labelled the way Windows Explorer does. */
export function human(bytes: number): string {
  const GB = 1 << 30;
  const MB = 1 << 20;
  const KB = 1 << 10;
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  if (bytes >= KB) return `${(bytes / KB).toFixed(0)} KB`;
  return `${bytes} B`;
}

/** A duration as `<1s`, `42s`, `3m 07s` or `2h 05m`. */
export function duration(ms: number): string {
  // A quick run took SOME time; "0s" reads like nothing happened.
  if (ms > 0 && ms < 500) return "<1s";
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}

/** Transfer rate from a byte count over an elapsed time, or `null` with too little data. */
export function rate(bytes: number, ms: number): string | null {
  if (ms < 1500 || bytes <= 0) return null;
  return `${human((bytes / ms) * 1000)}/s`;
}

/** "just now", "5 min ago", "3 hours ago", "2 days ago", then a plain date. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const mins = Math.floor((now - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(then).toLocaleDateString();
}

/** An RFC 3339 instant as a compact local date and time; unparseable input verbatim. */
export function dateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** A daily schedule as the 24-hour time it fires at. */
export function scheduleTime(s: DailySchedule): string {
  return `${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;
}

/**
 * The next moment any of these daily schedules fires, strictly after `now`, or `null`
 * when there are none. Steps the calendar day with `setDate` and then re-applies the
 * wall-clock time, never by adding 24 hours: across a daylight-saving change a day is
 * 23 or 25 hours long, and duration math would land an hour off the scheduled time.
 */
export function nextScheduledRun(schedules: DailySchedule[], now: Date = new Date()): Date | null {
  let best: Date | null = null;
  for (const s of schedules) {
    const at = new Date(now.getTime());
    at.setHours(s.hour, s.minute, 0, 0);
    if (at.getTime() <= now.getTime()) {
      at.setDate(at.getDate() + 1);
      at.setHours(s.hour, s.minute, 0, 0);
    }
    if (best === null || at.getTime() < best.getTime()) best = at;
  }
  return best;
}

/** "today 02:00", "tomorrow 06:30", else a short weekday and time. */
export function whenLabel(at: Date, now: Date = new Date()): string {
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  if (day(at) === day(now)) return `today ${time}`;
  if (day(at) === tomorrow) return `tomorrow ${time}`;
  return `${at.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
}

export type Tone = "ok" | "warn" | "danger" | "neutral" | "accent";

/** A tone as the CSS colour token that carries it. */
export function toneColor(t: Tone): string {
  switch (t) {
    case "ok":
      return "var(--c-ok)";
    case "warn":
      return "var(--c-warn)";
    case "danger":
      return "var(--c-danger)";
    case "accent":
      return "var(--c-accent)";
    default:
      return "var(--c-text-faint)";
  }
}

/** A run's structured outcome (events and manifests) as a label, a one-word badge, and a tone. */
export function outcomeLabel(o: RunOutcome): { text: string; badge: string; tone: Tone } {
  if (o === "ok") return { text: "Completed", badge: "OK", tone: "ok" };
  if (o === "cancelled") return { text: "Cancelled", badge: "Cancelled", tone: "warn" };
  if ("partial" in o)
    return {
      text: `Completed with ${plural(o.partial.failed, "file")} failed`,
      badge: "Partial",
      tone: "warn",
    };
  return { text: `Failed: ${o.failed.reason}`, badge: "Failed", tone: "danger" };
}

/** Each job's status light: colour, label and what it means (rules: `job_health` in status.rs). */
export const HEALTH: Record<JobHealth, { tone: Tone; label: string; tip: string }> = {
  ok: {
    tone: "ok",
    label: "Protected",
    tip: "Its last run completed within the last 48 hours, its source folders exist, and its destination is reachable. A run that could not copy a few locked files still counts as completed; the card says how many failed.",
  },
  stale: {
    tone: "warn",
    label: "Out of date",
    tip: "Its last successful run is more than 48 hours old, so anything changed since then is not backed up. Run it now.",
  },
  "at-risk": {
    tone: "danger",
    label: "At risk",
    tip: "A source folder is missing or the destination drive is not connected. Until that is fixed, this job cannot protect your files.",
  },
  "never-run": {
    tone: "neutral",
    label: "Never run",
    tip: "This job has not completed a run yet, so it protects nothing so far. Run it to make its first backup.",
  },
  disabled: {
    tone: "neutral",
    label: "Disabled",
    tip: "Switched off: it never runs, not even on its schedule, and is left out of the overall status. Its existing backups stay browsable.",
  },
};

/** The overall status headline's state badge (the backend writes the sentences). */
export const PROTECTION: Record<Protection, { tone: Tone; label: string; tip: string }> = {
  protected: {
    tone: "ok",
    label: "All jobs protected",
    tip: "Every enabled job completed a run within the last 48 hours, and every source and destination checks out. Files a run could not copy are listed on that job's card and in Activity.",
  },
  stale: {
    tone: "warn",
    label: "Protection out of date",
    tip: "At least one enabled job has not run successfully in the last 48 hours. The headline names the oldest.",
  },
  "at-risk": {
    tone: "danger",
    label: "Action required",
    tip: "Something stops a job from protecting your files: a missing source folder, a disconnected destination drive, or a job that has never run. The headline says which.",
  },
  "never-run": {
    tone: "accent",
    label: "Awaiting first backup",
    tip: "Jobs are set up, but none has completed a run yet. Run one to make your first backup.",
  },
  "no-jobs": {
    tone: "neutral",
    label: "Standing by",
    tip: "There are no enabled jobs, so nothing is being backed up. Create a job, or enable one in Jobs, to start protecting your files.",
  },
};

/** The two kinds of job, named and explained the same way everywhere. */
export const JOB_KIND: Record<JobKind, { label: string; tone: Tone; tip: string }> = {
  snapshot: {
    label: "Snapshot",
    tone: "accent",
    tip: "Versioned backup. Every run adds a complete, browsable point-in-time copy; unchanged files are hardlinked, so each snapshot only costs the space of what changed. Never deletes your source files.",
  },
  mirror: {
    label: "Mirror",
    tone: "danger",
    tip: "Live sync. The destination is made an exact copy of the source — including DELETING files there that no longer exist in the source. No history is kept. Every run you start by hand is previewed first; scheduled runs sync without a preview.",
  },
};

/** A destination volume probe as a short readout, its tone, and what it means for this kind of job. */
export function volumeInfo(v: ProbeOutcome, kind: JobKind): { text: string; tone: Tone; tip: string } {
  if (v.kind === "unavailable") {
    return {
      text: "Not connected",
      tone: "danger",
      tip: `The destination could not be reached (${v.reason}). If it is a removable drive, plug it in.`,
    };
  }
  if (v.kind === "network") {
    return {
      text: "Network share",
      tone: "neutral",
      tip:
        kind === "snapshot"
          ? "A network location. Backups work, but a share cannot hardlink, so every snapshot stores a full copy of every file."
          : "A network location. Mirror syncs work normally there.",
    };
  }
  if (v.hardLinks) {
    return {
      text: `${v.filesystem} · hardlinks`,
      tone: "ok",
      tip:
        kind === "snapshot"
          ? `The destination drive (${v.root}) is ${v.filesystem}, which supports hardlinks: unchanged files in each new snapshot cost no extra space.`
          : `The destination drive (${v.root}) is ${v.filesystem}.`,
    };
  }
  return {
    text: `${v.filesystem} · no hardlinks`,
    tone: kind === "snapshot" ? "warn" : "neutral",
    tip:
      kind === "snapshot"
        ? `The destination drive (${v.root}) is ${v.filesystem}, which cannot hardlink: every snapshot stores a full copy of every file and uses its full size.`
        : `The destination drive (${v.root}) is ${v.filesystem}. A mirror never hardlinks, so this makes no difference to it.`,
  };
}

export type HistoryCategory = "ok" | "partial" | "failed" | "cancelled" | "other";

/**
 * A history entry's outcome string (written by `outcome_summary` in the shell's lib.rs:
 * "OK", "OK (N files failed)", "Failed: ...", "Cancelled") as a category, badge and tone.
 * Positive matching only: an unknown future shape reads as "other", never as success.
 */
export function historyOutcome(outcome: string): {
  category: HistoryCategory;
  badge: string;
  tone: Tone;
} {
  if (outcome === "OK") return { category: "ok", badge: "OK", tone: "ok" };
  if (outcome.startsWith("OK (")) return { category: "partial", badge: "Partial", tone: "warn" };
  if (outcome.startsWith("Failed")) return { category: "failed", badge: "Failed", tone: "danger" };
  if (outcome === "Cancelled") return { category: "cancelled", badge: "Cancelled", tone: "warn" };
  return { category: "other", badge: outcome, tone: "neutral" };
}
