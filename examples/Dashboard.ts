/**
 * The showcase: a live dashboard drawn by effect-ui-canvas. A clock,
 * counters, progress bars, a paragraph that wraps, a scrolling list that
 * reorders, a button with hover and pressed looks, and a spinner that
 * animates on a layer of its own.
 */
import { Clock, Effect, Schedule, Schema, Stream } from "effect"
import { Subscription, UiSchema } from "effect/ui"
import * as Canvas from "../src/Canvas.ts"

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

type H = Canvas.H<typeof Message.Type>

const card = (h: H, title: string, value: string, color: string) =>
  h.box
    .style({
      flexGrow: 1,
      flexBasis: 0,
      height: 84,
      padding: 12,
      background: palette.card,
      borderRadius: 12,
      justifyContent: "space-between",
    })
    .children(
      h.text
        .style({ color: palette.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em" })
        .children(title),
      h.text.style({ color, fontSize: 30, fontWeight: "bold" }).children(value),
    )

const bar = (h: H, label: string, percent: number) =>
  h.box.style({ flexDirection: "row", alignItems: "center", gap: 12, height: 22 }).children(
    h.text.style({ color: palette.muted, fontSize: 13, width: 70 }).children(label),
    h.box.style({ flexGrow: 1, height: 12, background: palette.line, borderRadius: 6 }).children(
      h.box.style({
        width: `${percent}%`,
        height: 12,
        borderRadius: 6,
        background: {
          angle: 90,
          stops: [
            [0, palette.accent],
            [1, percent > 80 ? palette.hot : palette.good],
          ],
        },
      }),
    ),
    h.text.style({ color: palette.text, fontSize: 13, width: 44, textAlign: "right" }).children(`${percent}%`),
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
    return h.box.style({ width, height, padding: 20, gap: 16, background: palette.page }).children(
      h.box.style({ flexDirection: "row", alignItems: "center", gap: 10, height: 40 }).children(
        h.path.style({
          width: 24,
          height: 24,
          d: heart,
          viewBox: [0, 0, 24, 24],
          fill: t % 4 < 2 ? palette.hot : "#7f1d1d",
        }),
        h.text
          .style({ color: palette.text, fontSize: 22, fontWeight: "bold", flexGrow: 1 })
          .children("effect-ui-canvas"),
        h.text.style({ color: palette.accent, fontSize: 28, fontWeight: "bold" }).children(clock(model.now)),
      ),
      h.box.style({ flexDirection: "row", gap: 16 }).children(
        card(h, "Ticks", String(t), palette.text),
        card(h, "Uptime (s)", String(Math.floor(t / 4)), palette.text),
        h.box
          .style({
            flexGrow: 1,
            flexBasis: 0,
            height: 84,
            padding: 12,
            background: {
              type: "radial",
              at: ["0%", "0%"],
              stops: [
                [0, "#7dd3fc"],
                [1, palette.accent],
              ],
            },
            borderRadius: 12,
            justifyContent: "space-between",
            boxShadow: [{ offsetX: 0, offsetY: 6, blur: 14, spread: -2, color: "rgba(56, 189, 248, 0.45)" }],
            outlineWidth: 2,
            outlineOffset: 3,
            outlineStyle: "dashed",
            hover: { background: "#7dd3fc", outlineColor: "#7dd3fc" },
            active: { background: "#0ea5e9" },
          })
          .on("click", Message.Clicked())
          .children(
            h.text
              .style({ color: palette.page, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em" })
              .children("Click me"),
            h.text.style({ color: palette.page, fontSize: 30, fontWeight: "bold" }).children(String(model.clicks)),
          ),
      ),
      h.box.style({ flexDirection: "row", flexGrow: 1, gap: 16 }).children(
        h.box.style({ flexGrow: 1, flexBasis: 0, gap: 16 }).children(
          h.box
            .style({ gap: 8, padding: 14, background: palette.card, borderRadius: 12 })
            .children(
              bar(h, "CPU", (t * 3) % 101),
              bar(h, "Memory", 40 + (Math.floor(t / 10) % 50)),
              bar(h, "Disk", 72),
            ),
          h.box.style({ flexGrow: 1, padding: 14, gap: 6, background: palette.card, borderRadius: 12 }).children(
            h.box.style({ flexDirection: "row", alignItems: "center", gap: 8 }).children(
              h.text.style({ color: palette.muted, fontSize: 13, flexGrow: 1 }).children("About this demo"),
              // Its own canvas: turning repaints this 24 × 24 layer, and nothing under it.
              h.box.style({ width: 24, height: 24, layer: true }).children(
                h.path.style({
                  width: 24,
                  height: 24,
                  d: arc(model.spin % 8),
                  viewBox: [0, 0, 24, 24],
                  stroke: palette.accent,
                  strokeWidth: 3,
                  lineCap: "round",
                }),
              ),
            ),
            h.text
              .style({ color: palette.text, fontSize: 13, fontStyle: "italic", lineHeight: "19px", maxLines: 5 })
              .children(about),
          ),
        ),
        h.box
          .style({ flexGrow: 1, flexBasis: 0, padding: 14, gap: 6, background: palette.card, borderRadius: 12 })
          .children(
            h.text.style({ color: palette.muted, fontSize: 13 }).children("Processes (scroll me; they reorder by CPU)"),
            h.box.style({ flexGrow: 1, flexBasis: 0, overflow: "scroll", gap: 2 }).children(
              ...model.processes.map((p) =>
                h.box
                  .key(p.name)
                  .style({
                    flexDirection: "row",
                    height: 24,
                    alignItems: "center",
                    gap: 10,
                    padding: [0, 6],
                    borderRadius: 6,
                    hover: { background: palette.line },
                  })
                  .children(
                    h.text.style({ color: palette.text, fontSize: 14, flexGrow: 1, maxLines: 1 }).children(p.name),
                    h.box.style({
                      width: Math.max(2, p.cpu),
                      height: 8,
                      borderRadius: 4,
                      background: p.cpu > 80 ? palette.hot : palette.warn,
                    }),
                    h.text
                      .style({ color: palette.text, fontSize: 14, width: 44, textAlign: "right" })
                      .children(`${p.cpu}%`),
                  ),
              ),
            ),
          ),
      ),
    )
  },
})
