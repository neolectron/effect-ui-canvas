/**
 * The dashboard in a browser. The library paints into its own surface; the
 * page copies just each frame's repainted areas onto its <canvas>, as a device would.
 * The repainted areas flash on an overlay, and the counter compares the
 * pixels repainted with what full repaints would cost.
 */
import { Effect, Layer, Stream } from "effect"
import * as BrowserGraphics from "../../src/BrowserGraphics.ts"
import { CanvasHost, type Frame, layer, mount } from "../../src/CanvasHost.ts"
import type { Rect } from "../../src/Rect.ts"
import { Dashboard, height, width } from "../Dashboard.ts"

const surface = document.querySelector<HTMLCanvasElement>("#surface")!
const screen = surface.getContext("2d")!
const overlay = document.querySelector<HTMLCanvasElement>("#overlay")!.getContext("2d")!
const flash = document.querySelector<HTMLInputElement>("#flash")!
const stats = document.querySelector<HTMLElement>("#stats")!

/** Flashes fade out over half a second. */
const flashes: Array<{ readonly rect: Rect; readonly at: number }> = []
const drawFlashes = (now: number) => {
  overlay.clearRect(0, 0, width, height)
  while (flashes.length > 0 && now - flashes[0]!.at > 500) flashes.shift()
  for (const { rect, at } of flashes) {
    const alpha = 1 - (now - at) / 500
    overlay.fillStyle = `rgba(244, 63, 94, ${0.12 * alpha})`
    overlay.strokeStyle = `rgba(244, 63, 94, ${alpha})`
    overlay.lineWidth = 2
    overlay.fillRect(rect.x, rect.y, rect.width, rect.height)
    overlay.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2)
  }
  requestAnimationFrame(drawFlashes)
}
requestAnimationFrame(drawFlashes)

let frames = 0
let repainted = 0
const onFrame = (source: CanvasImageSource, frame: Frame) => {
  for (const r of frame.damage) {
    screen.clearRect(r.x, r.y, r.width, r.height)
    screen.drawImage(source, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height)
  }
  const pixels = frame.damage.reduce((sum, r) => sum + r.width * r.height, 0)
  frames++
  repainted += pixels
  const full = frames * width * height
  stats.textContent =
    `${frames} frames · last ${((100 * pixels) / (width * height)).toFixed(1)}% · ` +
    `${repainted.toLocaleString("en")} px repainted vs ${full.toLocaleString("en")} for full repaints ` +
    `(${((100 * repainted) / full).toFixed(1)}%)`
  if (flash.checked) for (const rect of frame.damage) flashes.push({ rect, at: performance.now() })
}

const program = Effect.gen(function* () {
  const host = yield* CanvasHost
  yield* mount(Dashboard, {})
  // The canvas is scaled by CSS: map the pointer back to surface pixels.
  const at = (event: MouseEvent) =>
    [
      Math.floor((event.offsetX * width) / surface.clientWidth),
      Math.floor((event.offsetY * height) / surface.clientHeight),
    ] as const
  const forward = (type: "move" | "down" | "up" | "leave") => (event: PointerEvent) => host.pointer(type, ...at(event))
  surface.addEventListener("pointermove", forward("move"))
  surface.addEventListener("pointerdown", forward("down"))
  surface.addEventListener("pointerup", forward("up"))
  surface.addEventListener("pointerleave", forward("leave"))
  surface.addEventListener(
    "wheel",
    (event) => {
      if (host.wheel(...at(event), event.deltaX, event.deltaY)) event.preventDefault()
    },
    { passive: false },
  )
  yield* host.frames.pipe(
    Stream.runForEach((frame) => Effect.sync(() => onFrame(host.surface.canvas as OffscreenCanvas, frame))),
  )
})

program.pipe(
  Effect.scoped,
  Effect.provide(layer({ width, height }).pipe(Layer.provide(BrowserGraphics.layer))),
  Effect.runFork,
)
