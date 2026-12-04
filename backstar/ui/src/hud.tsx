/**
 * The HUD component kit every view is built from: icons, panels, status lights, tags,
 * tooltips, telemetry readouts, meters and the integrity ring. Styling lives in
 * styles.css (the `.hud-*`, `.btn*`, `.led`, `.tag` classes); these components add the
 * behaviour and the accessibility wiring.
 *
 * Tooltips are a first-class part of the product, not decoration: every control, badge
 * and readout says what it does and how, on hover AND on keyboard focus, and the same
 * text is wired to the control as its accessible description.
 */
import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { toneColor, type Tone } from "./format";

/** Inline CSS custom properties, typed (React's CSSProperties has no `--*` keys). */
export function vars(v: Record<string, string>): CSSProperties {
  return v as CSSProperties;
}

// ------------------------------------------------------------------ icons

const ICONS = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6",
  jobs: "M12 3 3 7.5l9 4.5 9-4.5L12 3ZM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5",
  snapshots: "M3 4h18v5H3zM5 9v10.5a.5.5 0 0 0 .5.5h13a.5.5 0 0 0 .5-.5V9M10 13h4",
  activity: "M3 12h4l3 8 4-16 3 8h4",
  settings:
    "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  play: "M7 4.5v15l12-7.5-12-7.5Z",
  sync: "M20 12a8 8 0 0 1-14.3 4.9M4 12A8 8 0 0 1 18.3 7.1M18.5 3v4.2h-4.2M5.5 21v-4.2h4.2",
  edit: "M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  file: "M14 3v5a1 1 0 0 0 1 1h5M6 21h12a1 1 0 0 0 1-1V8l-6-6H6a1 1 0 0 0-1 1v17a1 1 0 0 0 1 1Z",
  check: "M4 12.5 9 17.5 20 6.5",
  alert: "M12 3.5 2.5 20h19L12 3.5ZM12 10v4.5M12 17.2v.1",
  x: "M6 6l12 12M18 6 6 18",
  chevron: "M9 6l6 6-6 6",
  restore: "M3 12a9 9 0 1 0 3-6.7M3 4v5h5",
  copy: "M8 8h11v13H8zM5 16H4V3h11v1",
  drive: "M3 14h18v5H3zM3 14l3-9h12l3 9M7 16.5h.01M11 16.5h6",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  calendar: "M4 6h16v15H4zM4 10h16M8 3v4M16 3v4",
  shield: "M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z",
  info: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM12 11v5M12 7.8v.1",
  arrow: "M5 12h14M13 6l6 6-6 6",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  browse: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  stop: "M6.5 6.5h11v11h-11z",
  up: "M12 19V5M6 11l6-6 6 6",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  className = "size-4",
  style,
}: {
  name: IconName;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The BackStar emblem: a four-point star inside a hexagonal frame. */
export function Emblem({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <polygon
        points="20,2 36,11 36,29 20,38 4,29 4,11"
        fill="rgba(46,230,255,0.08)"
        stroke="var(--c-accent)"
        strokeWidth="1.5"
      />
      <polygon
        points="20,6.5 32,13.2 32,26.8 20,33.5 8,26.8 8,13.2"
        fill="none"
        stroke="var(--c-accent)"
        strokeOpacity="0.3"
        strokeWidth="1"
      />
      <path
        d="M20 9.5 22.6 17.4 30.5 20 22.6 22.6 20 30.5 17.4 22.6 9.5 20 17.4 17.4Z"
        fill="var(--c-accent)"
        style={{ filter: "drop-shadow(0 0 4px rgba(46,230,255,0.8))" }}
      />
    </svg>
  );
}

// ---------------------------------------------------------------- tooltip

type Side = "top" | "bottom" | "right";

/**
 * Wraps a control with a tooltip shown on hover (after a short delay) and immediately on
 * keyboard focus, hidden on leave, blur, click, scroll and Escape. The tooltip renders in
 * a portal with fixed positioning, flipped and clamped to stay inside the window, so a
 * panel's `overflow: hidden` can never clip it. The same text is attached to the wrapped
 * element through `aria-describedby`, so screen readers get it too.
 *
 * The wrapper is a span so it also catches the pointer over a DISABLED button -- which is
 * exactly when the user most needs to be told why it is disabled.
 */
export function Tip({
  tip,
  children,
  side = "top",
  className = "inline-flex",
}: {
  tip: ReactNode;
  children: ReactNode;
  side?: Side;
  /** Layout of the wrapper; pass "flex w-full" (etc.) to wrap block-level children. */
  className?: string;
}) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const clear = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const show = (delay: number) => {
    clear();
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    clear();
    setOpen(false);
    setPos(null);
  };

  useLayoutEffect(() => {
    if (!open || !anchor.current || !bubble.current) return;
    const a = anchor.current.getBoundingClientRect();
    const t = bubble.current.getBoundingClientRect();
    const gap = 8;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let place: Side = side;
    if (place === "right" && a.right + gap + t.width > vw - margin) place = "top";
    if (place === "top" && a.top - gap - t.height < margin) place = "bottom";
    if (place === "bottom" && a.bottom + gap + t.height > vh - margin && a.top - gap - t.height >= margin)
      place = "top";
    let top: number;
    let left: number;
    if (place === "right") {
      left = a.right + gap;
      top = a.top + a.height / 2 - t.height / 2;
    } else {
      left = a.left + a.width / 2 - t.width / 2;
      top = place === "top" ? a.top - gap - t.height : a.bottom + gap;
    }
    left = Math.min(Math.max(left, margin), vw - margin - t.width);
    top = Math.min(Math.max(top, margin), vh - margin - t.height);
    setPos({ top, left });
  }, [open, side]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    const onScroll = () => hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onScroll);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onScroll);
    };
  }, [open]);

  useEffect(() => clear, []);

  const described = isValidElement(children)
    ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
        "aria-describedby": id,
      })
    : children;

  return (
    <span
      ref={anchor}
      className={className}
      onPointerEnter={() => show(280)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => {
        // Keyboard focus only: a mouse click also focuses, and must not pop a tooltip
        // over the thing that was just clicked.
        if ((e.target as HTMLElement).matches?.(":focus-visible")) show(0);
      }}
      onBlur={hide}
    >
      {described}
      {/* `hidden`, not visually-hidden: aria-describedby still reads a directly
          referenced hidden element, but hidden text never joins its surroundings -- a
          Tip inside a heading must not put a whole tooltip into the heading's name. */}
      <span id={id} hidden>
        {tip}
      </span>
      {open &&
        createPortal(
          <div
            ref={bubble}
            className="hud-tooltip"
            aria-hidden="true"
            style={pos ?? { top: -9999, left: -9999 }}
          >
            {tip}
          </div>,
          document.body,
        )}
    </span>
  );
}

/** A small "i" button that exists only to explain the thing next to it. */
export function HelpTip({ tip, label = "What is this?" }: { tip: ReactNode; label?: string }) {
  return (
    <Tip tip={tip}>
      <button
        type="button"
        aria-label={label}
        className="grid size-4.5 place-items-center rounded-full text-(--c-text-faint) transition-colors hover:text-(--c-accent)"
      >
        <Icon name="info" className="size-3.75" />
      </button>
    </Tip>
  );
}

// ------------------------------------------------------------- structure

/** A framed HUD panel. `tone` tints its border and brackets to carry a status. */
export function Panel({
  tone,
  className = "",
  children,
  as: Tag = "section",
  ...rest
}: {
  tone?: Tone;
  className?: string;
  children: ReactNode;
  as?: "section" | "article" | "div" | "aside";
  role?: string;
  "aria-label"?: string;
  "aria-live"?: "polite" | "assertive";
}) {
  return (
    <Tag
      className={`hud-panel ${className}`}
      data-toned={tone ? "" : undefined}
      style={tone ? vars({ "--tone": toneColor(tone) }) : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** A panel's caption row: an optional index code, the label, a help tip, and extras. */
export function SectionHeader({
  code,
  codeTone = "accent",
  title,
  help,
  right,
  className = "",
}: {
  code?: string;
  /** The index code's colour: a danger panel's "!!" reads red, not the accent. */
  codeTone?: Tone;
  title: ReactNode;
  help?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="hud-label flex items-center gap-2">
          {code && <span style={{ color: toneColor(codeTone) }}>{code}</span>}
          <span>{title}</span>
        </h2>
        {help && <HelpTip tip={help} />}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  );
}

// ------------------------------------------------------ lights and badges

/** A glowing status light. */
export function Led({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) {
  return (
    <span
      className={`led ${pulse ? "led-pulse" : ""}`}
      style={vars({ "--led": toneColor(tone) })}
      aria-hidden="true"
    />
  );
}

/** A small uppercase badge; with `tip`, it explains itself on hover and focus. */
export function Tag({
  tone = "accent",
  tip,
  icon,
  children,
}: {
  tone?: Tone;
  tip?: ReactNode;
  icon?: IconName;
  children: ReactNode;
}) {
  const badge = (
    <span
      className="tag"
      style={vars({ "--tone": toneColor(tone) })}
      // Focusable only when it has something to explain, so keyboard users reach it.
      tabIndex={tip ? 0 : undefined}
    >
      {icon && <Icon name={icon} className="size-3" />}
      {children}
    </span>
  );
  return tip ? <Tip tip={tip}>{badge}</Tip> : badge;
}

// ------------------------------------------------------------- readouts

/** A telemetry readout: caption, big value, optional sub-line, optional explanation. */
export function Stat({
  label,
  value,
  sub,
  tip,
  tone,
  className = "",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tip?: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  const body = (
    <div className={`min-w-0 ${className}`} tabIndex={tip ? 0 : undefined}>
      <div className="hud-label">{label}</div>
      <div
        className="hud-num mt-1 truncate text-[20px] font-semibold leading-tight"
        style={tone ? { color: toneColor(tone) } : undefined}
      >
        {value}
      </div>
      {sub && (
        <div className="mt-0.5 truncate text-[11.5px]" style={{ color: "var(--c-text-faint)" }}>
          {sub}
        </div>
      )}
    </div>
  );
  return tip ? (
    <Tip tip={tip} className="flex min-w-0">
      {body}
    </Tip>
  ) : (
    body
  );
}

/** A segmented progress meter. `pct === null` sweeps: there is no honest denominator yet. */
export function Bar({
  pct,
  label,
  tone = "accent",
}: {
  pct: number | null;
  label: string;
  tone?: Tone;
}) {
  return (
    <div
      className="hud-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={pct === null ? undefined : 0}
      aria-valuemax={pct === null ? undefined : 100}
      aria-valuenow={pct === null ? undefined : pct}
    >
      {pct === null ? (
        <div className="hud-bar-sweep" />
      ) : (
        <div
          className="hud-bar-fill"
          style={{ width: `${pct}%`, ...vars({ "--bar": toneColor(tone) }) }}
        />
      )}
    </div>
  );
}

/**
 * The integrity ring: a gauge whose arc is `fraction` of a full turn, in the state's
 * colour, inside two slowly counter-rotating tick rings. `fraction === null` draws the
 * empty track (nothing to measure).
 */
export function Ring({
  fraction,
  tone,
  children,
  size = 196,
}: {
  fraction: number | null;
  tone: Tone;
  children: ReactNode;
  size?: number;
}) {
  const color = toneColor(tone);
  const r = 70;
  const c = 2 * Math.PI * r;
  const f = fraction === null ? 0 : Math.min(1, Math.max(0, fraction));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full" aria-hidden="true">
        <circle
          className="hud-spin"
          cx="100"
          cy="100"
          r="94"
          fill="none"
          stroke={color}
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeDasharray="1.5 7"
        />
        <circle
          className="hud-spin-rev"
          cx="100"
          cy="100"
          r="84"
          fill="none"
          stroke={color}
          strokeOpacity="0.22"
          strokeWidth="3"
          strokeDasharray="46 18 8 18"
        />
        <circle cx="100" cy="100" r={r} fill="none" stroke="var(--c-border)" strokeWidth="9" />
        <circle
          cx="100"
          cy="100"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="butt"
          strokeDasharray={`${f * c} ${c}`}
          transform="rotate(-90 100 100)"
          style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: "stroke-dasharray 0.6s ease-out" }}
        />
        <circle cx="100" cy="100" r="58" fill="rgba(3,8,13,0.7)" stroke="var(--c-border)" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

// ------------------------------------------------------------ messages

/** An inline error line, announced to screen readers. */
export function ErrorText({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={`flex items-start gap-2 text-[12.5px] ${className}`}
      style={{ color: "var(--c-danger)" }}
      role="alert"
    >
      <Icon name="alert" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 selectable">{children}</span>
    </p>
  );
}

/** A centred "nothing here yet" panel, always with the next step to take. */
export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Panel className="flex flex-col items-center px-6 py-10 text-center">
      <div
        className="grid size-12 place-items-center rounded-full border"
        style={{
          borderColor: "color-mix(in srgb, var(--c-accent) 40%, var(--c-border))",
          color: "var(--c-accent)",
          boxShadow: "0 0 24px -8px var(--c-glow)",
        }}
      >
        <Icon name={icon} className="size-5" />
      </div>
      <h3 className="hud-title mt-4 text-[16px]">{title}</h3>
      <div className="mt-1.5 max-w-[52ch] text-[13px]" style={{ color: "var(--c-text-dim)" }}>
        {children}
      </div>
      {action && <div className="mt-5">{action}</div>}
    </Panel>
  );
}

/**
 * A wrapper that scrolls itself into view when it mounts -- for panels that open in
 * response to a click further down a long page (a confirmation, a restore form), which
 * would otherwise appear off-screen.
 */
export function RevealOnMount({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return <div ref={ref}>{children}</div>;
}

/** A Windows path with line-break opportunities after each separator, never mid-name. */
function BreakablePath({ path }: { path: string }) {
  const parts = path.split(/(?<=[\\/])/);
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <wbr />}
        </span>
      ))}
    </>
  );
}

/** A path shown in full, selectable, with a copy button that confirms what it did. */
export function PathField({ path, label }: { path: string; label: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const t = window.setTimeout(() => setCopied(null), 2200);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <div className="hud-well flex items-center gap-2 px-3 py-2">
      <span className="selectable min-w-0 flex-1 font-mono text-[12px] wrap-anywhere">
        <BreakablePath path={path} />
      </span>
      <Tip
        tip={
          copied === "yes"
            ? "Copied to the clipboard"
            : copied === "no"
              ? "Copying failed — select the text and press Ctrl+C instead"
              : `Copy the ${label.toLowerCase()} to the clipboard`
        }
      >
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={`Copy ${label}`}
          onClick={() => {
            navigator.clipboard
              .writeText(path)
              .then(() => setCopied("yes"))
              .catch(() => setCopied("no"));
          }}
        >
          <Icon name={copied === "yes" ? "check" : "copy"} />
          {copied === "yes" ? "Copied" : copied === "no" ? "Failed" : "Copy"}
        </button>
      </Tip>
    </div>
  );
}
