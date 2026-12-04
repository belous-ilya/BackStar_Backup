import type { ReactNode } from "react";
import { Icon, Tip, vars, type IconName } from "./hud";
import { toneColor } from "./format";

const TONES: Record<"warn" | "danger" | "info", { icon: IconName; tone: "warn" | "danger" | "accent" }> = {
  warn: { icon: "alert", tone: "warn" },
  danger: { icon: "alert", tone: "danger" },
  info: { icon: "info", tone: "accent" },
};

/** A full-width system message strip: an icon, a title, a body, and an optional dismiss. */
export function Banner({
  tone,
  title,
  onDismiss,
  children,
}: {
  tone: "warn" | "danger" | "info";
  title: string;
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const t = TONES[tone];
  const color = toneColor(t.tone);
  return (
    <div
      className="hud-panel flex gap-3 px-4 py-3"
      data-toned=""
      style={vars({ "--tone": color })}
      role={tone === "danger" ? "alert" : "status"}
    >
      <Icon name={t.icon} className="mt-0.5 size-4 shrink-0" style={{ color }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="hud-title text-[13.5px]" style={{ color }}>
            {title}
          </div>
          {onDismiss && (
            <Tip tip="Hide this message. It does not undo or fix anything.">
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss"
                className="-m-1 grid size-6 place-items-center rounded transition-colors hover:bg-white/5"
                style={{ color: "var(--c-text-faint)" }}
              >
                <Icon name="x" className="size-3.5" />
              </button>
            </Tip>
          )}
        </div>
        <div className="mt-1 text-[13px]" style={{ color: "var(--c-text-dim)" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
