import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import * as Canvas from "./Canvas.ts"
import { CanvasHost, mount } from "./CanvasHost.ts"
import { freshPaint, layer, mountScene, pixel, watchFrames } from "./testing/Harness.ts"
import { box, text } from "./testing/Scene.ts"

const boxOf = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

describe("layout", () => {
  it.live("lays out rows, gaps, padding, grow, percentages and absolute insets with Yoga", () =>
    Effect.gen(function* () {
      const { at } = yield* mountScene(
        box(
          "root",
          { width: 200, height: 100, flexDirection: "row", padding: 10, gap: 5 },
          box("a", { width: 30 }),
          box("b", { flexGrow: 1, margin: [0, 2] }),
          box("c", { width: "25%", alignSelf: "center", height: 20 }),
          box("d", { position: "absolute", right: 4, bottom: 6, width: 8, height: 8 }),
        ),
      )
      assert.deepStrictEqual(at(0).box, boxOf(10, 10, 30, 80))
      // 180 inside the padding, less 30, 45 (25% of 180), two gaps (the absolute box takes none) and the margins.
      assert.deepStrictEqual(at(1).box, boxOf(47, 10, 91, 80))
      assert.deepStrictEqual(at(2).box, boxOf(145, 40, 45, 20))
      assert.deepStrictEqual(at(3).box, boxOf(188, 86, 8, 8))
    }).pipe(Effect.scoped, Effect.provide(layer(200, 100))),
  )

  it.live("measures text with the 2D context, and lays out again only when it changes", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(
        box(
          "root",
          { flexDirection: "row" },
          text("t", { fontSize: 20 }, "Hello"),
          box("after", { width: 10, height: 10 }),
        ),
      )
      const ctx = host.surface.context
      ctx.font = "normal 20px sans-serif"
      const width = Math.ceil(ctx.measureText("Hello").width)
      assert.isAbove(width, 30)
      assert.deepStrictEqual(scene.at(0).box, boxOf(0, 0, width, 25))
      assert.strictEqual(scene.at(1).box?.x, width)
      yield* scene.set(
        box(
          "root",
          { flexDirection: "row" },
          text("t", { fontSize: 20 }, "Hello world"),
          box("after", { width: 10, height: 10 }),
        ),
      )
      const wider = Math.ceil(ctx.measureText("Hello world").width)
      assert.strictEqual(scene.at(0).box?.width, wider)
      assert.strictEqual(scene.at(1).box?.x, wider, "the sibling after it moved")
    }).pipe(Effect.scoped, Effect.provide(layer(300, 50))),
  )
})

describe("damage", () => {
  const strip = (color: string, x = 50) =>
    box(
      "root",
      { width: 200, height: 60, flexDirection: "row", background: "#000000" },
      box("left", { width: 40, height: 40, background: "#ff0000" }),
      box("moving", { position: "absolute", left: x, top: 10, width: 20, height: 20, background: color }),
      box(
        "parent",
        { position: "absolute", left: 120, top: 5, width: 60, height: 50 },
        box("child", { margin: 5, width: 10, height: 10, background: color }),
      ),
    )

  it.live("a late subscriber first gets the whole surface as it is", () =>
    Effect.gen(function* () {
      yield* mountScene(strip("#00ff00"))
      const host = yield* CanvasHost
      const [first] = yield* (yield* watchFrames).take
      assert.deepStrictEqual(first!.damage, [boxOf(0, 0, 200, 60)])
      assert.deepStrictEqual(first!.patches[0]!.rgba, yield* host.snapshot)
    }).pipe(Effect.scoped, Effect.provide(layer(200, 60))),
  )

  it.live("a colour change damages exactly the element's box", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(strip("#00ff00"))
      const frames = yield* scene.set(strip("#0000ff"))
      assert.strictEqual(frames.length, 1)
      // The moving box and the nested child changed colour.
      assert.deepStrictEqual(frames[0]!.damage, [boxOf(50, 10, 20, 20), boxOf(125, 10, 10, 10)])
      const snap = yield* scene.host.snapshot
      assert.deepStrictEqual(pixel(snap, 200, 55, 15), [0, 0, 255, 255])
      assert.deepStrictEqual(pixel(snap, 200, 127, 12), [0, 0, 255, 255])
    }).pipe(Effect.scoped, Effect.provide(layer(200, 60))),
  )

  it.live("a move damages the old and the new box", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(strip("#00ff00", 50))
      const [frame] = yield* scene.set(strip("#00ff00", 80))
      assert.deepStrictEqual(frame!.damage, [boxOf(50, 10, 20, 20), boxOf(80, 10, 20, 20)])
      // Where it was shows the background again.
      const snap = yield* scene.host.snapshot
      assert.deepStrictEqual(pixel(snap, 200, 55, 15), [0, 0, 0, 255])
      assert.deepStrictEqual(pixel(snap, 200, 85, 15), [0, 255, 0, 255])
      // A small move overlaps itself: one rectangle.
      const [nudge] = yield* scene.set(strip("#00ff00", 82))
      assert.deepStrictEqual(nudge!.damage, [boxOf(80, 10, 22, 20)])
    }).pipe(Effect.scoped, Effect.provide(layer(200, 60))),
  )

  it.live("moving a parent damages every element it carries", () =>
    Effect.gen(function* () {
      const tree = (left: number) =>
        box(
          "root",
          { width: 200, height: 60 },
          box(
            "p",
            { position: "absolute", left, top: 0, width: 40, height: 40, padding: 5 },
            box("c", { width: 10, height: 10, background: "#fff" }),
          ),
        )
      const scene = yield* mountScene(tree(0))
      const [frame] = yield* scene.set(tree(100))
      assert.deepStrictEqual(frame!.damage, [boxOf(0, 0, 40, 40), boxOf(100, 0, 40, 40)])
    }).pipe(Effect.scoped, Effect.provide(layer(200, 60))),
  )

  it.live("removing an element damages where it was", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(strip("#00ff00"))
      const [frame] = yield* scene.set(
        box(
          "root",
          { width: 200, height: 60, flexDirection: "row", background: "#000000" },
          box("left", { width: 40, height: 40, background: "#ff0000" }),
        ),
      )
      assert.deepStrictEqual(frame!.damage, [boxOf(50, 10, 20, 20), boxOf(120, 5, 60, 50)])
      assert.deepStrictEqual(yield* scene.host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(200, 60))),
  )

  it.live("a change nothing shows publishes no frame", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(strip("#00ff00"))
      assert.deepStrictEqual(yield* scene.set(strip("#00ff00")), [])
    }).pipe(Effect.scoped, Effect.provide(layer(200, 60))),
  )

  it.live("caps the rectangles per commit, and patches carry the new pixels", () =>
    Effect.gen(function* () {
      const row = (color: string) =>
        box(
          "root",
          { width: 400, height: 40, flexDirection: "row", gap: 30 },
          ...Array.from({ length: 6 }, (_, i) => box(`k${i}`, { width: 20, height: 20, background: color })),
        )
      const scene = yield* mountScene(row("#ff0000"))
      const [frame] = yield* scene.set(row("#00ff00"))
      assert.strictEqual(frame!.damage.length, 4)
      for (const { rect, rgba } of frame!.patches) {
        assert.strictEqual(rgba.length, rect.width * rect.height * 4)
        assert.deepStrictEqual([...rgba.subarray(0, 4)], [0, 255, 0, 255])
      }
    }).pipe(Effect.scoped, Effect.provide(layer(400, 40, 4))),
  )
})

const Message = UiSchema.TaggedEnum({ Pressed: { id: Schema.Int }, Down: {} })

const Buttons = Canvas.component({
  name: "Buttons",
  model: Schema.Struct({ counts: Schema.Array(Schema.Int), downs: Schema.Int }),
  message: Message,
}).make({
  init: () => ({ counts: [0, 0, 0], downs: 0 }),
  update: {
    Pressed: ($, { id }) => $.evolve({ counts: (counts) => counts.map((n, i) => (i === id ? n + 1 : n)) }),
    Down: ($) => $.evolve({ downs: (n) => n + 1 }),
  },
  view: (h, model) =>
    h.box
      .style({ width: 300, height: 100, flexDirection: "row", gap: 10, padding: 10, background: "#111111" })
      .on("pointerdown", Message.Down())
      .children(
        ...model.counts.map((count, id) =>
          h.box
            .key(String(id))
            .style({ width: 80, height: 80, background: count > 0 ? "#22c55e" : "#334155", borderRadius: 8 })
            .on("click", Message.Pressed({ id }))
            .children(h.text.style({ color: "#ffffff", fontSize: 18, margin: 8 }).children(String(count))),
        ),
      ),
})

describe("input", () => {
  it.live("a click hits the innermost element with a handler; only the clicked button is repainted", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const frames = yield* watchFrames
      const root = yield* mount(Buttons, {})
      yield* frames.take
      // The second button: the press lands on its text, which has no handler, and bubbles to the button.
      assert.isTrue(host.pointer("pointerdown", 110, 25))
      assert.isTrue(host.pointer("pointerup", 110, 25))
      const after = yield* frames.take
      assert.deepStrictEqual(root.model()?.counts, [0, 1, 0])
      assert.strictEqual(root.model()?.downs, 1, "pointerdown bubbled up to the background")
      assert.deepStrictEqual(
        after.map((frame) => frame.damage),
        [[boxOf(100, 10, 80, 80)]],
      )
      const snap = yield* host.snapshot
      assert.deepStrictEqual(pixel(snap, 300, 170, 80), [34, 197, 94, 255])
      assert.deepStrictEqual(snap, yield* freshPaint)

      // Released over another button: no click.
      host.pointer("pointerdown", 110, 25)
      host.pointer("pointerup", 200, 25)
      yield* frames.take
      assert.deepStrictEqual(root.model()?.counts, [0, 1, 0])
      // Nothing under the point handles it.
      assert.isFalse(host.pointer("pointerup", 299, 99) && host.pointer("pointerup", 400, 400))
    }).pipe(Effect.scoped, Effect.provide(layer(300, 100))),
  )
})
