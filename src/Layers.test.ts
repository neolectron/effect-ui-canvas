import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CanvasHost } from "./CanvasHost.ts"
import type { Surface } from "./Graphics.ts"
import type { Rect } from "./Rect.ts"
import { freshPaint, layer, mountScene, pixel } from "./testing/Harness.ts"
import { box, type SceneNode, text } from "./testing/Scene.ts"
import type { BoxStyle } from "./Style.ts"

const W = 200
const H = 100

/** Counts how often a canvas is cleared for a repaint: once per repainted rectangle. */
const countRepaints = (surface: Surface) => {
  const counter = { repaints: 0 }
  const ctx = surface.context
  const clearRect = ctx.clearRect.bind(ctx)
  ctx.clearRect = (x, y, width, height) => {
    counter.repaints++
    clearRect(x, y, width, height)
  }
  return counter
}

const inside = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

/** A dashboard-ish base, and a spinner whose arm is at `step` of 8 positions. */
const dashboard = (step: number, spinner: BoxStyle = { layer: true }) =>
  box(
    "root",
    { width: W, height: H, flexDirection: "row", flexWrap: "wrap", gap: 4, padding: 4, background: "#0b1120" },
    ...Array.from({ length: 12 }, (_, i) =>
      box(`c${i}`, { width: 40, height: 20, background: i % 2 === 0 ? "#1e293b" : "#334155", borderRadius: 4 }),
    ),
    text("t", { color: "#e2e8f0", fontSize: 12, width: 120 }, "base content stays put"),
    box(
      "spinner",
      { ...spinner, position: "absolute", right: 8, bottom: 8, width: 24, height: 24, background: "#38bdf8" },
      box("arm", {
        position: "absolute",
        left: [8, 14, 16, 14, 8, 2, 0, 2][step % 8]!,
        top: [0, 2, 8, 14, 16, 14, 8, 2][step % 8]!,
        width: 8,
        height: 8,
        background: "#0b1120",
      }),
    ),
  )

describe("layers", () => {
  it.live("a spinner in a layer animates on its own canvas: the base is never repainted", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(dashboard(0))
      const [base, spinner] = host.canvases()
      assert.strictEqual(host.canvases().length, 2)
      assert.isUndefined(base!.element)
      assert.notStrictEqual(base!.surface, host.surface, "with layers, the surface is where they are composited")
      const baseCount = countRepaints(base!.surface)
      const layerCount = countRepaints(spinner!.surface)
      const spinnerBox = scene.at(13).box!
      for (let step = 1; step <= 16; step++) {
        const frames = yield* scene.set(dashboard(step))
        assert.strictEqual(frames.length, 1)
        for (const rect of frames[0]!.damage) assert.isTrue(inside(spinnerBox, rect), "only the spinner is damaged")
        assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      }
      assert.strictEqual(baseCount.repaints, 0)
      assert.isAtLeast(layerCount.repaints, 16)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("with opaque paint, a layer on top composites to exactly what painting in place gives", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(dashboard(3))
      const layered = yield* host.snapshot
      yield* scene.set(dashboard(3, {}))
      assert.strictEqual(host.canvases().length, 1)
      assert.strictEqual(host.canvases()[0]!.surface, host.surface, "without layers, the base is the surface")
      assert.deepStrictEqual(yield* host.snapshot, layered)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("adding and removing layers repaints only the subtrees that change canvas", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(dashboard(0, {}))
      const spinnerBox = scene.at(13).box!
      const check = Effect.gen(function* () {
        assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      })
      // Turned into a layer: its pixels move to a canvas of their own.
      const on = yield* scene.set(dashboard(0))
      assert.strictEqual(host.canvases().length, 2)
      for (const rect of on.flatMap((f) => f.damage)) assert.isTrue(inside(spinnerBox, rect))
      yield* check
      // Animated, then back to the base.
      yield* scene.set(dashboard(1))
      const off = yield* scene.set(dashboard(2, {}))
      assert.strictEqual(host.canvases().length, 1)
      for (const rect of off.flatMap((f) => f.damage)) assert.isTrue(inside(spinnerBox, rect))
      yield* check
      // A layer removed with its subtree, then a new one added.
      yield* scene.set(dashboard(2))
      const withoutSpinner = (extra: ReadonlyArray<SceneNode>) => {
        const tree = dashboard(2)
        return { ...tree, children: [...tree.children.slice(0, 13), ...extra] }
      }
      yield* scene.set(withoutSpinner([]))
      assert.strictEqual(host.canvases().length, 1)
      yield* check
      yield* scene.set(
        withoutSpinner([
          box("a", { layer: true, position: "absolute", left: 10, top: 10, width: 30, height: 30, background: "#f00" }),
          box("b", { layer: true, position: "absolute", left: 30, top: 30, width: 30, height: 30, background: "#0f0" }),
        ]),
      )
      assert.strictEqual(host.canvases().length, 3)
      yield* check
      // Two layers swap places: the overlap shows the other one on top.
      yield* scene.set(
        withoutSpinner([
          box("b", { layer: true, position: "absolute", left: 30, top: 30, width: 30, height: 30, background: "#0f0" }),
          box("a", { layer: true, position: "absolute", left: 10, top: 10, width: 30, height: 30, background: "#f00" }),
        ]),
      )
      assert.deepStrictEqual(pixel(yield* host.snapshot, W, 35, 35), [255, 0, 0, 255])
      yield* check
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("a layer keeps its ancestors' opacity and clip, and sits over what comes after it", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const tree = (clip: number) =>
        box(
          "root",
          { width: W, height: H, background: "#ffffff" },
          box(
            "parent",
            { position: "absolute", left: 0, top: 0, width: clip, height: 60, opacity: 0.5, overflow: "hidden" },
            box("l", { layer: true, width: 80, height: 40, background: "rgba(255, 0, 0, 0.8)" }),
          ),
          // Before the blue box in the tree, over it in its layer.
          text("label", { position: "absolute", left: 60, top: 45, layer: true, color: "#ffffff" }, "click me"),
          // Later in the tree, but under the layers.
          box("after", { position: "absolute", left: 20, top: 20, width: 80, height: 40, background: "#0000ff" }),
        )
      const scene = yield* mountScene(tree(60))
      const snap = yield* host.snapshot
      assert.deepStrictEqual(snap, yield* freshPaint)
      // Over the white base, the red at 0.8 × 0.5.
      const [r1, g1] = pixel(snap, W, 5, 5)
      assert.closeTo(r1!, 255, 1)
      assert.closeTo(g1!, 153, 2)
      // Over the blue box that comes later in the tree: the layer is on top.
      const [r2, , b2] = pixel(snap, W, 30, 30)
      assert.isAbove(r2!, 90)
      assert.isBelow(b2!, 170)
      // Clipped by its ancestor at 60 px: blue shows past it.
      assert.deepStrictEqual(pixel(snap, W, 70, 30), [0, 0, 255, 255])
      // The clip grows: the layer is repainted where it shows now.
      yield* scene.set(tree(100))
      assert.notDeepEqual(pixel(yield* host.snapshot, W, 70, 30), [0, 0, 255, 255])
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      // Pointer input follows the compositing order too: the label in its layer gets the click.
      host.pointer("pointerdown", 65, 50)
      assert.isTrue(host.pointer("pointerup", 65, 50))
      yield* scene.next
      assert.deepStrictEqual(scene.root.model()?.clicks, ["label"])
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})
