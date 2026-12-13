/**
 * The showcase: a live dashboard drawn by effect-ui-canvas. A clock,
 * counters, progress bars, a paragraph that wraps, a scrolling list that
 * reorders, a button with hover and pressed looks, and a spinner that
 * animates on a layer of its own. Every look is plain CSS, through yumcss.
 */
import { Clock, Effect, Schedule, Schema, Stream } from "effect"
import { Subscription, UiSchema } from "effect/ui"
import { createCss } from "yumcss/canvas"
import * as Canvas from "../src/Canvas.ts"
import { fromPaintStyles } from "../src/Yumcss.ts"

export const width = 800
export const height = 480

const Process = Schema.Struct({ name: Schema.String, cpu: Schema.Number })

export const Message = UiSchema.TaggedEnum({
  /** The clock moved on. */
  Ticked: { now: Schema.Number },
  /** The button was clicked. */
  Clicked: {},
  /** The spinner turns. */
  Spun: {},
})

export const Model = Schema.Struct({
  now: Schema.Number,
  ticks: Schema.Int,
  clicks: Schema.Int,
  spin: Schema.Int,
  processes: Schema.Array(Process),
})

const names = [
  "node",
  "chrome",
  "nix-daemon",
  "pipewire",
  "gnome-shell",
  "vite",
  "systemd",
  "Xwayland",
  "tracker-miner-fs",
  "firefox",
  "code",
  "dockerd",
]

/** Each process's CPU drifts with time, so the ranking changes every few seconds. */
const cpuAt = (ticks: number, i: number) =>
  Math.round(50 + 45 * Math.sin(ticks / (9 + i * 3) + i * 1.7) * Math.cos(ticks / 31 + i))

const processesAt = (ticks: number) =>
  names.map((name, i) => ({ name, cpu: cpuAt(Math.floor(ticks / 8) * 8, i) })).sort((a, b) => b.cpu - a.cpu)

const pad = (n: number) => String(n).padStart(2, "0")
/** HH:MM:SS in UTC, so the example needs no time zone. */
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}

const palette = {
  page: "#0b1120",
  card: "#111a2e",
  line: "#1e293b",
  text: "#e2e8f0",
  muted: "#64748b",
  accent: "#38bdf8",
  good: "#22c55e",
  warn: "#f59e0b",
  hot: "#ef4444",
}

/**
 * Every look of the dashboard, in plain CSS properties: yumcss resolves them
 * (shorthands, units, gradients, shadows, `_hover` and `_active`) into its
 * canvas paint format, and `fromPaintStyle` reads that into `.style({...})`.
 */
const css = createCss()
const styles = css.create({
  page: {
    display: "flex",
    flexDirection: "column",
    width: `${width}px`,
    height: `${height}px`,
    padding: "20px",
    gap: "16px",
    backgroundColor: palette.page,
  },
  header: { display: "flex", flexDirection: "row", alignItems: "center", gap: "10px", height: "40px" },
  heart: (beat: boolean) => ({ width: "24px", height: "24px", fill: beat ? palette.hot : "#7f1d1d" }),
  title: { color: palette.text, fontSize: "22px", fontWeight: "bold", flexGrow: 1 },
  clock: { color: palette.accent, fontSize: "28px", fontWeight: "bold" },
  row: { display: "flex", flexDirection: "row", gap: "16px" },
  card: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    flexBasis: "0px",
    height: "84px",
    padding: "12px",
    backgroundColor: palette.card,
    borderRadius: "12px",
    justifyContent: "space-between",
  },
  caption: { color: palette.muted, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em" },
  figure: { color: palette.text, fontSize: "30px", fontWeight: "bold" },
  button: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    flexBasis: "0px",
    height: "84px",
    padding: "12px",
    background: `radial-gradient(at 0% 0%, #7dd3fc, ${palette.accent})`,
    borderRadius: "12px",
    justifyContent: "space-between",
    boxShadow: "0 6px 14px -2px rgba(56, 189, 248, 0.45)",
    outline: "2px dashed transparent",
    outlineOffset: "3px",
    _hover: { background: "#7dd3fc", outlineColor: "#7dd3fc" },
    _active: { background: "#0ea5e9" },
  },
  buttonCaption: { color: palette.page, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em" },
  buttonFigure: { color: palette.page, fontSize: "30px", fontWeight: "bold" },
  columns: { display: "flex", flexDirection: "row", flexGrow: 1, gap: "16px" },
  column: { display: "flex", flexDirection: "column", flexGrow: 1, flexBasis: "0px", gap: "16px" },
  panel: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "14px",
    backgroundColor: palette.card,
    borderRadius: "12px",
  },
  aboutPanel: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    gap: "6px",
    padding: "14px",
    backgroundColor: palette.card,
    borderRadius: "12px",
  },
  processesPanel: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    flexBasis: "0px",
    gap: "6px",
    padding: "14px",
    backgroundColor: palette.card,
    borderRadius: "12px",
  },
  meter: { display: "flex", flexDirection: "row", alignItems: "center", gap: "12px", height: "22px" },
  meterLabel: { color: palette.muted, fontSize: "13px", width: "70px" },
  track: { flexGrow: 1, height: "12px", backgroundColor: palette.line, borderRadius: "6px" },
  fill: (percent: number) => ({
    width: `${percent}%`,
    height: "12px",
    borderRadius: "6px",
    background: `linear-gradient(90deg, ${palette.accent}, ${percent > 80 ? palette.hot : palette.good})`,
  }),
  meterValue: { color: palette.text, fontSize: "13px", width: "44px", textAlign: "right" },
  heading: { display: "flex", flexDirection: "row", alignItems: "center", gap: "8px" },
  muted: { color: palette.muted, fontSize: "13px", flexGrow: 1 },
  spinner: { width: "24px", height: "24px" },
  arm: {
    width: "24px",
    height: "24px",
    fill: "none",
    stroke: palette.accent,
    strokeWidth: "3",
    strokeLinecap: "round",
  },
  about: { color: palette.text, fontSize: "13px", fontStyle: "italic", lineHeight: "19px", lineClamp: "5" },
  processesTitle: { color: palette.muted, fontSize: "13px" },
  list: { display: "flex", flexDirection: "column", flexGrow: 1, flexBasis: "0px", overflow: "scroll", gap: "2px" },
  process: {
    display: "flex",
    flexDirection: "row",
    height: "24px",
    alignItems: "center",
    gap: "10px",
    padding: "0 6px",
    borderRadius: "6px",
    _hover: { backgroundColor: palette.line },
  },
  processName: {
    color: palette.text,
    fontSize: "14px",
    flexGrow: 1,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    overflow: "hidden",
  },
  cpu: (cpu: number) => ({
    width: `${Math.max(2, cpu)}px`,
    height: "8px",
    borderRadius: "4px",
    backgroundColor: cpu > 80 ? palette.hot : palette.warn,
  }),
  processCpu: { color: palette.text, fontSize: "14px", width: "44px", textAlign: "right" },
})

/** The styles as `.style({...})` props. */
const s = fromPaintStyles(styles)

type H = Canvas.H<typeof Message.Type>

const card = (h: H, title: string, value: string) =>
  h.box.style(s.card).children(h.text.style(s.caption).children(title), h.text.style(s.figure).children(value))

const bar = (h: H, label: string, percent: number) =>
  h.box
    .style(s.meter)
    .children(
      h.text.style(s.meterLabel).children(label),
      h.box.style(s.track).children(h.box.style(s.fill(percent))),
      h.text.style(s.meterValue).children(`${percent}%`),
    )

/** An arc of 270°, its start at `turn` eighths of a full turn: the spinner's arm. */
const arc = (turn: number) => {
  const point = (angle: number) => `${(12 + 9 * Math.cos(angle)).toFixed(2)} ${(12 + 9 * Math.sin(angle)).toFixed(2)}`
  const start = (turn * Math.PI) / 4
  return `M${point(start)} A9 9 0 1 1 ${point(start + (3 * Math.PI) / 2)}`
}

const about =
  "Every frame repaints only what changed. This paragraph wraps to its box with Pretext; " +
  "the list scrolls under the wheel; the button and rows light up under the pointer without " +
  "running a view; the spinner turns on a canvas of its own."

const heart =
  "M12 21s-7.5-4.6-9.5-9.2C1 8.2 3.4 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.6 0 6 3.7 4.5 7.3C19.5 16.4 12 21 12 21z"

export const Dashboard = Canvas.component({ name: "Dashboard", model: Model, message: Message }).make({
  init: () => ({ now: 0, ticks: 0, clicks: 0, spin: 0, processes: processesAt(0) }),
  update: {
    Ticked: ($, { now }) => $.evolve({ now, ticks: (t) => t + 1, processes: () => processesAt($.model.ticks + 1) }),
    Clicked: ($) => $.evolve({ clicks: (n) => n + 1 }),
    Spun: ($) => $.evolve({ spin: (n) => n + 1 }),
  },
  // Four ticks a second, from the clock, so tests can drive it with TestClock.
  subscriptions: () => [
    Subscription.make(
      "tick",
      Stream.fromEffectSchedule(
        Effect.map(Clock.currentTimeMillis, (now) => Message.Ticked({ now })),
        Schedule.spaced("250 millis"),
      ),
    ),
    Subscription.make("spin", Stream.fromEffectSchedule(Effect.succeed(Message.Spun()), Schedule.spaced("100 millis"))),
  ],
  view: (h, model) => {
    const t = model.ticks
    return h.box.style(s.page).children(
      h.box
        .style(s.header)
        .children(
          h.path.style({ ...s.heart(t % 4 < 2), d: heart, viewBox: [0, 0, 24, 24] }),
          h.text.style(s.title).children("effect-ui-canvas"),
          h.text.style(s.clock).children(clock(model.now)),
        ),
      h.box.style(s.row).children(
        card(h, "Ticks", String(t)),
        card(h, "Uptime (s)", String(Math.floor(t / 4))),
        h.box
          .style(s.button)
          .on("click", Message.Clicked())
          .children(
            h.text.style(s.buttonCaption).children("Click me"),
            h.text.style(s.buttonFigure).children(String(model.clicks)),
          ),
      ),
      h.box.style(s.columns).children(
        h.box.style(s.column).children(
          h.box
            .style(s.panel)
            .children(
              bar(h, "CPU", (t * 3) % 101),
              bar(h, "Memory", 40 + (Math.floor(t / 10) % 50)),
              bar(h, "Disk", 72),
            ),
          h.box.style(s.aboutPanel).children(
            h.box.style(s.heading).children(
              h.text.style(s.muted).children("About this demo"),
              // Its own canvas: turning repaints this 24 × 24 layer, and nothing under it.
              h.box
                .style({ ...s.spinner, layer: true })
                .children(h.path.style({ ...s.arm, d: arc(model.spin % 8), viewBox: [0, 0, 24, 24] })),
            ),
            h.text.style(s.about).children(about),
          ),
        ),
        h.box.style(s.processesPanel).children(
          h.text.style(s.processesTitle).children("Processes (scroll me; they reorder by CPU)"),
          h.box.style(s.list).children(
            ...model.processes.map((p) =>
              h.box
                .key(p.name)
                .style(s.process)
                .children(
                  h.text.style(s.processName).children(p.name),
                  h.box.style(s.cpu(p.cpu)),
                  h.text.style(s.processCpu).children(`${p.cpu}%`),
                ),
            ),
          ),
        ),
      ),
    )
  },
})
