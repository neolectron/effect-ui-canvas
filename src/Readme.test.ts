// The README's example, through the package's own entry points.
import { assert, it } from "@effect/vitest"
import { Effect, Fiber, Layer, Schema, Stream } from "effect"
import { UiSchema } from "effect/ui"
import { Canvas, CanvasHost } from "@neolectron/effect-ui-canvas"
import * as NodeGraphics from "@neolectron/effect-ui-canvas/node"

const Message = UiSchema.TaggedEnum({ Pressed: {} })

const Counter = Canvas.component({ name: "Counter", model: Schema.Int, message: Message }).make({
  init: () => 0,
  update: { Pressed: ($) => $.set($.model + 1) },
  view: (h, count) =>
    h.box
      .style({ width: 200, height: 100, padding: 16, background: "#0f172a", borderRadius: 16 })
      .on("click", Message.Pressed())
      .children(h.text.style({ color: "#38bdf8", fontSize: 40 }).children(String(count))),
})

const program = Effect.gen(function* () {
  const host = yield* CanvasHost.CanvasHost
  yield* CanvasHost.mount(Counter, {})
  // The whole surface first, then only what each commit changed: send each patch to the device.
  const frames = yield* host.frames.pipe(Stream.take(2), Stream.runCollect, Effect.forkScoped)
  yield* Effect.yieldNow
  // A key press on the device: a pointer down and up at the same spot.
  host.pointer("pointerdown", 20, 20)
  host.pointer("pointerup", 20, 20)
  return yield* Fiber.join(frames)
})

it.live("the README example runs: the click repaints only the number", () =>
  Effect.gen(function* () {
    const [first, second] = yield* program
    assert.deepStrictEqual(first!.damage, [{ x: 0, y: 0, width: 200, height: 100 }])
    // The text box, at the padding: send these pixels to the device.
    assert.strictEqual(second!.damage.length, 1)
    assert.strictEqual(second!.damage[0]!.x, 16)
    assert.strictEqual(second!.patches[0]!.rgba.length, second!.damage[0]!.width * second!.damage[0]!.height * 4)
  }).pipe(
    Effect.scoped,
    Effect.provide(CanvasHost.layer({ width: 200, height: 100 }).pipe(Layer.provide(NodeGraphics.layer()))),
  ),
)
