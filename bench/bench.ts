/**
 * Full repaint vs damaged repaint, on @napi-rs/canvas (Skia, CPU).
 *
 * For each surface and each typical update, it sends the update through
 * effect/ui and records the frame's damage. Then, on that same tree, it times:
 *   - damaged: repaint the damage rectangles + read their pixels back
 *   - full:    repaint the whole surface + read all its pixels back
 * (the read-back is what a device such as a Stream Deck strip needs), plus
 * the whole update end to end: message → update → view → diff → layout →
 * damage → repaint → frame.
 *
 *   pnpm bench
 */
import { NodeRuntime } from "@effect/platform-node"
import { Console, Effect, Layer, Queue, Stream } from "effect"
import { CanvasHost, type Frame, layer, mount } from "../src/CanvasHost.ts"
import { Graphics } from "../src/Graphics.ts"
import * as NodeGraphics from "../src/NodeGraphics.ts"
import * as Paint from "../src/Paint.ts"
import type { Rect } from "../src/Rect.ts"
import { each, type Element } from "../src/Tree.ts"
import { Message, Scene, type SceneNode, box, text } from "../src/testing/Scene.ts"

const cell = (i: number, value: number, progress: number): SceneNode =>
  box(
    `c${i}`,
    { flexGrow: 1, flexBasis: 0, padding: 8, gap: 4, background: "#111a2e", borderRadius: 10 },
    text(`l${i}`, { color: "#64748b", fontSize: 11 }, `Metric ${i}`),
    text(`v${i}`, { color: "#e2e8f0", fontSize: 20, fontWeight: "bold" }, String(value)),
    box(
      `t${i}`,
      { height: 6, background: "#1e293b", borderRadius: 3 },
      box(`f${i}`, {
        width: `${progress}%`,
        height: 6,
        background: {
          angle: 90,
          stops: [
            [0, "#38bdf8"],
            [1, "#22c55e"],
          ],
        },
        borderRadius: 3,
      }),
    ),
  )

/** A grid of metric cells filling the surface; cell 0 shows `value`, cell 1's bar shows `progress`. */
const scene = (width: number, height: number, rows: number, columns: number) => (value: number, progress: number) =>
  box(
    "root",
    { width, height, padding: 8, gap: 8, background: "#0b1120" },
    ...Array.from({ length: rows }, (_, r) =>
      box(
        `r${r}`,
        { flexDirection: "row", flexGrow: 1, gap: 8 },
        ...Array.from({ length: columns }, (_, c) => {
          const i = r * columns + c
          return cell(i, i === 0 ? value : 1000 + i, i === 1 ? progress : 30 + ((i * 7) % 60))
        }),
      ),
    ),
  )

const surfaces = [
  { name: "800×100 (Stream Deck+ strip)", width: 800, height: 100, rows: 1, columns: 8 },
  { name: "1200×800 (dashboard)", width: 1200, height: 800, rows: 8, columns: 6 },
]

const updates = [
  { name: "one number changes", step: (n: number) => [100 + n, 40] as const },
  { name: "progress bar ticks", step: (n: number) => [100, 10 + (n % 80)] as const },
]

const median = (xs: Array<number>) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

/** Median milliseconds of `f` over `runs` runs, after a warm-up. */
const time = (runs: number, f: () => void) => {
  for (let i = 0; i < 20; i++) f()
  const samples: Array<number> = []
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    f()
    samples.push(performance.now() - start)
  }
  return median(samples)
}

/** The element bitmaps the host keeps: how many, and their pixels' bytes. */
const rasters = (root: Element) => {
  let count = 0
  let bytes = 0
  each(root, (element) => {
    if (element.raster === undefined) return
    count++
    bytes += element.raster.width * element.raster.height * 4
  })
  return `${count} (${Math.round(bytes / 1024)} KB)`
}

const ms = (n: number) => `${n.toFixed(3)} ms`

const area = (rects: ReadonlyArray<Rect>) => rects.reduce((sum, r) => sum + r.width * r.height, 0)

const run = Effect.fnUntraced(function* (surface: (typeof surfaces)[number], update: (typeof updates)[number]) {
  const host = yield* CanvasHost
  const graphics = yield* Graphics
  const make = scene(surface.width, surface.height, surface.rows, surface.columns)
  const frames = yield* Queue.unbounded<Frame>()
  yield* host.frames.pipe(
    Stream.runForEach((frame) => Queue.offer(frames, frame)),
    Effect.forkScoped,
  )
  const root = yield* mount(Scene, { scene: make(100, 40) })
  yield* Effect.sleep("20 millis")
  yield* Queue.clear(frames)

  // End to end: the message goes in, the frame comes out.
  const latencies: Array<number> = []
  let last: Frame | undefined
  for (let n = 1; n <= 220; n++) {
    const start = performance.now()
    const [value, progress] = update.step(n)
    root.send(Message.Set({ scene: make(value, progress) }))
    last = yield* Queue.take(frames)
    if (n > 20) latencies.push(performance.now() - start)
  }
  const damage = last!.damage
  const ctx = host.surface.context
  const { width, height } = surface
  const raster: Paint.Raster = {
    own: (element, box) => (element.raster ??= Paint.rasterize(graphics.make, element, box)),
    make: graphics.make,
  }
  const all = [{ x: 0, y: 0, width, height }]
  const paint = (rects: ReadonlyArray<Rect>) => () => {
    for (const r of rects) Paint.repaint(ctx, host.root, r, raster)
  }
  const paintAndRead = (rects: ReadonlyArray<Rect>) => () => {
    paint(rects)()
    for (const r of rects) ctx.getImageData(r.x, r.y, r.width, r.height)
  }
  const damaged = time(500, paint(damage))
  const full = time(200, paint(all))
  const damagedRead = time(500, paintAndRead(damage))
  const fullRead = time(200, paintAndRead(all))
  return {
    surface: surface.name,
    update: update.name,
    damage: damage.map((r) => `${r.width}×${r.height}`).join(" + "),
    share: (100 * area(damage)) / (width * height),
    damaged,
    full,
    damagedRead,
    fullRead,
    endToEnd: median(latencies),
    bitmaps: rasters(host.root),
  }
})

const program = Effect.gen(function* () {
  yield* Console.log(
    "| Surface | Update | Damage | Pixels | Paint: damaged | Paint: full | Speed-up | + read-back: damaged | + read-back: full | Speed-up | Whole update | Cached bitmaps |",
  )
  yield* Console.log("|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
  for (const surface of surfaces)
    for (const update of updates) {
      const r = yield* run(surface, update).pipe(
        Effect.scoped,
        Effect.provide(
          // Uncapped, so the end-to-end time doesn't include waiting for the next frame.
          layer({ width: surface.width, height: surface.height, maxFps: Infinity }).pipe(
            Layer.provideMerge(NodeGraphics.layer()),
          ),
        ),
      )
      yield* Console.log(
        `| ${r.surface} | ${r.update} | ${r.damage} | ${r.share.toFixed(1)}% | ${ms(r.damaged)} | ${ms(r.full)} | ${(r.full / r.damaged).toFixed(0)}× | ${ms(r.damagedRead)} | ${ms(r.fullRead)} | ${(r.fullRead / r.damagedRead).toFixed(0)}× | ${ms(r.endToEnd)} | ${r.bitmaps} |`,
      )
    }
})

NodeRuntime.runMain(program)
