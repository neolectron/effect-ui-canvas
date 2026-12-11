/**
 * Renders the dashboard in Node, without a browser: writes each frame as a
 * PNG in `out/` and prints what each frame damaged. Halfway through, it
 * clicks the button, as a Stream Deck key press would.
 *
 *   pnpm example:node
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Layer, Stream } from "effect"
import { CanvasHost, mount } from "../../src/CanvasHost.ts"
import * as NodeGraphics from "../../src/NodeGraphics.ts"
import { Dashboard, height, width } from "../Dashboard.ts"

const frames = 12

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const host = yield* CanvasHost
  yield* fs.makeDirectory("out", { recursive: true })
  yield* mount(Dashboard, {})
  let index = 0
  yield* host.frames.pipe(
    Stream.take(frames),
    Stream.runForEach((frame) =>
      Effect.gen(function* () {
        const pixels = frame.damage.reduce((sum, r) => sum + r.width * r.height, 0)
        const rects = frame.damage.map((r) => `${r.width}×${r.height}@${r.x},${r.y}`).join(" ")
        const share = ((100 * pixels) / (width * height)).toFixed(1)
        yield* Console.log(`frame ${String(index).padStart(2)}: ${String(pixels).padStart(6)} px (${share}%)  ${rects}`)
        yield* fs.writeFile(`out/frame-${String(index).padStart(2, "0")}.png`, yield* host.png)
        if (index === frames / 2) {
          host.pointer("pointerdown", 650, 120)
          host.pointer("pointerup", 650, 120)
        }
        index++
      }),
    ),
  )
  yield* Console.log(`wrote ${frames} frames to out/`)
})

program.pipe(
  Effect.scoped,
  Effect.provide(
    Layer.mergeAll(CanvasHost.layer({ width, height }).pipe(Layer.provide(NodeGraphics.layer())), NodeServices.layer),
  ),
  NodeRuntime.runMain,
)
