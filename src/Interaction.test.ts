import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import * as Canvas from "./Canvas.ts"
import { CanvasHost, mount } from "./CanvasHost.ts"
import type { Rect } from "./Rect.ts"
import type { Element } from "./Tree.ts"
import { freshPaint, layer, mountScene, pixel, watchFrames } from "./testing/Harness.ts"
import { box, type SceneNode, text } from "./testing/Scene.ts"

const W = 200
const H = 120
const rows = ["#ef4444", "#22c55e", "#3b82f6", "#eab308"] as const
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255)

const inside = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

/** A list of `n` rows of 20 px in a 100 × 60 viewport with 2 px padding: it scrolls 20n + 4 − 60 px. */
const list = (n: number, key = "list", left = 10, top = 10): SceneNode =>
  box(
    key,
    { position: "absolute", left, top, width: 100, height: 60, padding: 2, overflow: "scroll", background: "#111111" },
    ...Array.from({ length: n }, (_, i) =>
      text(`${key}${i}`, { height: 20, color: "#ffffff", background: rows[i % 4] }, `row ${i}`),
    ),
  )

const page = (...children: Array<SceneNode>) => box("root", { width: W, height: H, background: "#000000" }, ...children)

describe("scrolling", () => {
  it.live("the wheel scrolls in whole pixels, clamped to the content, and a smaller content clamps it again", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(page(list(10)))
      const viewport = scene.at(0)
      assert.isTrue(host.wheel(50, 30, 0, 1000))
      yield* scene.next
      assert.strictEqual(viewport.scrollTop, 144)
      assert.strictEqual(scene.at(0, 9).box!.y + 20, 10 + 60 - 2, "the last row ends at the padding")
      assert.isFalse(host.wheel(50, 30, 0, 10), "at the end, nothing scrolls")
      assert.isTrue(host.wheel(50, 30, 0, -10_000))
      yield* scene.next
      assert.strictEqual(viewport.scrollTop, 0)
      assert.isTrue(host.wheel(50, 30, 0, 10.4))
      yield* scene.next
      assert.strictEqual(viewport.scrollTop, 10)
      assert.strictEqual(scene.at(0, 0).box!.y, 10 + 2 - 10)
      // Nothing scrolls sideways, or outside the list.
      assert.isFalse(host.wheel(50, 30, 30, 0))
      assert.isFalse(host.wheel(150, 100, 0, 30))
      // Fewer rows: it can scroll 4 × 20 + 4 − 60 = 24 px at most.
      yield* host.wheel(50, 30, 0, 100) ? scene.next : Effect.void
      yield* scene.set(page(list(4)))
      assert.strictEqual(viewport.scrollTop, 24)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("a scroll damages only the viewport, and the content shows shifted", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(page(list(10), box("other", { width: 30, height: 30, background: "#ffffff" })))
      const viewport = scene.at(0).box!
      // At the top of the viewport, the first row.
      assert.deepStrictEqual(pixel(yield* host.snapshot, W, 105, 15), rgb(rows[0]))
      host.wheel(50, 30, 0, 20)
      const frames = yield* scene.next
      assert.strictEqual(frames.length, 1)
      for (const rect of frames[0]!.damage) assert.isTrue(inside(viewport, rect), "inside the viewport")
      const snapshot = yield* host.snapshot
      assert.deepStrictEqual(pixel(snapshot, W, 105, 15), rgb(rows[1]), "the second row moved up there")
      assert.deepStrictEqual(snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("nested: the inner list scrolls first, and hands what it can't take to the outer one", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const outer = box(
        "outer",
        { position: "absolute", left: 0, top: 0, width: 150, height: 100, overflow: "scroll" },
        box("header", { height: 50, background: "#334155" }),
        box("holder", { height: 70 }, list(6, "inner", 0, 0)),
        box("footer", { height: 50, background: "#475569" }),
      )
      const scene = yield* mountScene(page(outer))
      const [o, inner] = [scene.at(0), scene.at(0, 1, 0)]
      // The inner list (6 rows: 64 px of scroll) is at 50..110; scroll it by 100.
      assert.isTrue(host.wheel(20, 60, 0, 100))
      yield* scene.next
      assert.strictEqual(inner.scrollTop, 64)
      // Outer content: 50 + 70 + 50 = 170 in 100: 70 of scroll, of which it took the 36 left.
      assert.strictEqual(o.scrollTop, 36)
      assert.isTrue(host.wheel(20, 60, 0, 100))
      yield* scene.next
      assert.strictEqual(o.scrollTop, 70)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("hit-testing finds what is under the point after a scroll", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(page(list(10)))
      host.wheel(50, 30, 0, 40)
      yield* scene.next
      // 15 px into the viewport: two rows of 20 scrolled past, so the third.
      host.pointer("down", 50, 10 + 2 + 5)
      host.pointer("up", 50, 10 + 2 + 5)
      yield* scene.next
      assert.deepStrictEqual(scene.root.model()?.clicks, ["list2"])
      // Rows scrolled out of the viewport can't be hit through its clip.
      host.pointer("down", 50, 9)
      host.pointer("up", 50, 9)
      yield* scene.next
      assert.deepStrictEqual(scene.root.model()?.clicks, ["list2"])
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})

const Message = UiSchema.TaggedEnum({ Clicked: {} })

/** Counts its view runs: hover and active states must not run it. */
let views = 0
const Button = Canvas.component({ name: "Button", model: Schema.Int, message: Message }).make({
  init: () => 0,
  update: { Clicked: ($) => $.set($.model + 1) },
  view: (h, clicks) => {
    views++
    return h.box.style({ width: W, height: H, background: "#000000" }).children(
      h.box
        .style({
          position: "absolute",
          left: 20,
          top: 20,
          width: 80,
          height: 40,
          padding: 10,
          background: "#334155",
          hover: { background: "#475569" },
          active: { background: "#38bdf8", borderRadius: 8 },
        })
        .on("click", Message.Clicked())
        .children(h.text.style({ color: "#ffffff", hover: { color: "#fbbf24" } }).children(String(clicks))),
      h.box.style({ position: "absolute", left: 120, top: 20, width: 40, height: 40, background: "#64748b" }),
    )
  },
})

describe("hover and active", () => {
  it.live(
    "the host paints hover and active from pointer input, without running the view, damaging only the element",
    () =>
      Effect.gen(function* () {
        const host = yield* CanvasHost
        const frames = yield* watchFrames
        const root = yield* mount(Button, {})
        yield* frames.take
        const button = { x: 20, y: 20, width: 80, height: 40 }
        const color = Effect.map(host.snapshot, (s) => pixel(s, W, 85, 45))
        const before = views
        const check = Effect.gen(function* () {
          assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
        })

        // Over the button: it, and only it, repaints in its hover colour.
        host.pointer("move", 25, 25)
        const enter = yield* frames.take
        assert.deepStrictEqual(
          enter.map((f) => f.damage),
          [[button]],
        )
        assert.deepStrictEqual(yield* color, rgb("#475569"))
        yield* check
        // Over its label: still over the button too. The label shows its own hover.
        host.pointer("move", 32, 32)
        const label = yield* frames.take
        for (const rect of label.flatMap((f) => f.damage)) assert.isTrue(inside(button, rect))
        assert.deepStrictEqual(yield* color, rgb("#475569"))
        // Moving within the same elements changes nothing.
        host.pointer("move", 33, 33)
        assert.deepStrictEqual(yield* frames.take, [])
        // Pressed: active over hover, and its own paint changes too (rounded corners).
        host.pointer("down", 25, 25)
        yield* frames.take
        assert.deepStrictEqual(yield* color, rgb("#38bdf8"))
        assert.deepStrictEqual(pixel(yield* host.snapshot, W, 20, 20), [0, 0, 0, 255], "a rounded corner")
        yield* check
        // Released over it: hover again, and a click.
        host.pointer("up", 25, 25)
        yield* frames.take
        assert.deepStrictEqual(yield* color, rgb("#475569"))
        assert.strictEqual(root.model(), 1)
        // Out of it, onto the other box, which has no states: back to its own paint.
        host.pointer("move", 130, 30)
        const leave = yield* frames.take
        for (const rect of leave.flatMap((f) => f.damage)) assert.isTrue(inside(button, rect))
        assert.deepStrictEqual(yield* color, rgb("#334155"))
        // Pressed, dragged out and released elsewhere: no click, and the active paint goes.
        host.pointer("down", 25, 25)
        host.pointer("move", 130, 30)
        yield* frames.take
        assert.deepStrictEqual(yield* color, rgb("#38bdf8"), "still pressed while the pointer is down")
        host.pointer("up", 130, 30)
        yield* frames.take
        assert.deepStrictEqual(yield* color, rgb("#334155"))
        assert.strictEqual(root.model(), 1)
        // Hovered, then the pointer leaves the surface.
        host.pointer("move", 25, 25)
        yield* frames.take
        host.pointer("leave", 0, 0)
        yield* frames.take
        assert.deepStrictEqual(yield* color, rgb("#334155"))
        yield* check
        // Only the click ran the view.
        assert.strictEqual(views - before, 1)
      }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})

const Log = UiSchema.TaggedEnum({ Got: { what: Schema.String } })

const Logger = Canvas.component({ name: "Logger", model: Schema.Array(Schema.String), message: Log }).make({
  init: () => [],
  update: { Got: ($, { what }) => $.set([...$.model, what]) },
  view: (h) =>
    h.box.style({ width: W, height: H, background: "#000000" }).children(
      h.box
        .style({
          position: "absolute",
          left: 20,
          top: 20,
          width: 80,
          height: 40,
          background: "#334155",
          active: { background: "#38bdf8" },
        })
        .on("click", Log.Got({ what: "click" }))
        .on("pointercancel", (p) => Log.Got({ what: `cancel ${p.x},${p.y}` }))
        .on("contextmenu", (p) => Log.Got({ what: `menu ${p.x},${p.y}` }))
        .on("keydown", (k) => Log.Got({ what: `key ${k.key}${k.ctrlKey === true ? "+ctrl" : ""}` }))
        // A child without handlers: its events go to the box around it.
        .children(h.box.style({ width: 20, height: 20, background: "#ffffff" })),
    ),
})

describe("typed events", () => {
  it.live("pointercancel ends a press without a click; contextmenu and keydown reach handlers through dispatch", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const frames = yield* watchFrames
      const root = yield* mount(Logger, {})
      yield* frames.take
      const color = Effect.map(host.snapshot, (s) => pixel(s, W, 85, 45))
      host.pointer("down", 50, 40)
      yield* frames.take
      assert.deepStrictEqual(yield* color, rgb("#38bdf8"))
      assert.isTrue(host.pointer("cancel", 50, 40))
      yield* frames.take
      assert.deepStrictEqual(yield* color, rgb("#334155"), "the active paint goes")
      // The release that follows a cancel clicks nothing.
      host.pointer("up", 50, 40)
      yield* frames.take
      assert.deepStrictEqual(root.model(), ["cancel 50,40"])
      // At a point: on the child, handled by the box around it.
      assert.isTrue(host.dispatch({ x: 25, y: 25 }, "contextmenu", { x: 25, y: 25 }))
      assert.isFalse(host.dispatch({ x: 150, y: 100 }, "contextmenu", { x: 150, y: 100 }), "nothing handles it there")
      // To an element: the page's focused one.
      const page = host.root.children[0] as Element
      const inner = (page.children[0] as Element).children[0] as Element
      assert.strictEqual(inner.events, undefined, "the child has no handlers of its own")
      assert.isTrue(host.dispatch(inner, "keydown", { key: "Enter", code: "Enter", ctrlKey: true }))
      yield* frames.take
      assert.deepStrictEqual(root.model(), ["cancel 50,40", "menu 25,25", "key Enter+ctrl"])
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})
