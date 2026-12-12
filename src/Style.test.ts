import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CanvasHost } from "./CanvasHost.ts"
import * as Paint from "./Paint.ts"
import * as Rect from "./Rect.ts"
import { freshPaint, layer, mountScene, pixel, staleYogaStyles } from "./testing/Harness.ts"
import { box, type SceneNode, text } from "./testing/Scene.ts"
import type { BoxStyle, TextStyle } from "./Style.ts"

const boxOf = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

/** Whether every pixel of `rect` is inside one of `damage`. */
const covered = (damage: ReadonlyArray<Rect.Rect>, rect: Rect.Rect) => {
  for (let y = rect.y; y < rect.y + rect.height; y++)
    for (let x = rect.x; x < rect.x + rect.width; x++)
      if (!damage.some((d) => Rect.containsPoint(d, x + 0.5, y + 0.5))) return false
  return true
}

/** A 100 × 60 box holding one child that stretches into its content box, and a still marker off to the side. */
const padded = (style: BoxStyle) =>
  box(
    "root",
    { width: 200, height: 100, flexDirection: "row", alignItems: "flex-start" },
    box("p", { width: 100, height: 60, ...style }, box("c", { flexGrow: 1, background: "#ff0000" })),
    box("still", { position: "absolute", left: 150, top: 10, width: 20, height: 20, background: "#00ff00" }),
  )

describe("padding and margin per side", () => {
  it.live("a side wins over the logical axis, which wins over the shorthand; removing one brings back the next", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(padded({ padding: [10, 20], paddingBlock: 4, paddingTop: 1 }))
      const child = () => scene.at(0, 0).box
      // Top 1 (side), bottom 4 (block), left and right 20 (shorthand).
      assert.deepStrictEqual(child(), boxOf(20, 1, 60, 55))
      const steps: ReadonlyArray<[BoxStyle, Rect.Rect]> = [
        [{ padding: [10, 20], paddingBlock: 4 }, boxOf(20, 4, 60, 52)],
        [{ padding: [10, 20] }, boxOf(20, 10, 60, 40)],
        [{ padding: [10, 20], paddingInline: 3, paddingRight: 7 }, boxOf(3, 10, 90, 40)],
        [{ paddingLeft: 5, paddingBottom: 2 }, boxOf(5, 0, 95, 58)],
        [{}, boxOf(0, 0, 100, 60)],
      ]
      for (const [style, want] of steps) {
        const before = child()!
        const [frame] = yield* scene.set(padded(style))
        assert.deepStrictEqual(child(), want, Object.keys(style).join())
        // The child moved: its old and new box are damaged, the still box isn't.
        assert.isTrue(covered(frame!.damage, before) && covered(frame!.damage, want), Object.keys(style).join())
        assert.isFalse(frame!.damage.some((d) => Rect.intersects(d, boxOf(150, 10, 20, 20))))
        assert.deepStrictEqual(yield* staleYogaStyles, [])
        assert.deepStrictEqual(yield* scene.host.snapshot, yield* freshPaint)
      }
    }).pipe(Effect.scoped, Effect.provide(layer(200, 100))),
  )

  const row = (style: BoxStyle) =>
    box(
      "root",
      { width: 200, height: 100, flexDirection: "row" },
      box("a", { width: 20, height: 20, background: "#ff0000", ...style }),
      box("b", { width: 20, height: 20, background: "#0000ff" }),
    )

  it.live("margins per side, logical pairs and auto, as flexbox places them", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(row({ margin: 4, marginLeft: 10, marginBlock: 6 }))
      const a = () => scene.at(0).box
      const b = () => scene.at(1).box
      assert.deepStrictEqual(a(), boxOf(10, 6, 20, 20))
      assert.deepStrictEqual(b(), boxOf(34, 0, 20, 20), "after a's right margin of 4")
      // An auto left margin takes the free space: a goes right, before b.
      yield* scene.set(row({ marginLeft: "auto" }))
      assert.deepStrictEqual(a(), boxOf(160, 0, 20, 20))
      assert.deepStrictEqual(b(), boxOf(180, 0, 20, 20))
      // Auto on both sides along the row and on the cross axis.
      yield* scene.set(row({ marginInline: "auto", marginBlock: "auto" }))
      assert.deepStrictEqual(a(), boxOf(80, 40, 20, 20))
      assert.deepStrictEqual(b(), boxOf(180, 0, 20, 20))
      // A side wins over the pair: the right margin is 0, the left one still auto.
      const [frame] = yield* scene.set(row({ marginInline: "auto", marginRight: 0 }))
      assert.deepStrictEqual(a(), boxOf(160, 0, 20, 20))
      assert.isTrue(covered(frame!.damage, boxOf(80, 40, 20, 20)) && covered(frame!.damage, a()!))
      yield* scene.set(row({ marginTop: 3, marginBottom: "auto" }))
      assert.deepStrictEqual(a(), boxOf(0, 3, 20, 20))
      assert.deepStrictEqual(yield* staleYogaStyles, [])
      assert.deepStrictEqual(yield* scene.host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(200, 100))),
  )
})

describe("rowGap and columnGap", () => {
  const grid = (style: BoxStyle) =>
    box(
      "root",
      { width: 200, height: 100 },
      box(
        "g",
        { width: 70, flexDirection: "row", flexWrap: "wrap", ...style },
        ...[0, 1, 2, 3].map((i) => box(`i${i}`, { width: 30, height: 10, background: "#ff0000" })),
      ),
    )

  it.live("each overrides gap on its own axis; removing it brings gap back", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(grid({ gap: 2 }))
      const item = (i: number) => scene.at(0, i).box
      assert.deepStrictEqual([item(1), item(2)], [boxOf(32, 0, 30, 10), boxOf(0, 12, 30, 10)])
      yield* scene.set(grid({ gap: 2, rowGap: 8 }))
      assert.deepStrictEqual([item(1), item(2)], [boxOf(32, 0, 30, 10), boxOf(0, 18, 30, 10)], "rows 8 apart")
      const [frame] = yield* scene.set(grid({ gap: 2, rowGap: 8, columnGap: 6 }))
      assert.deepStrictEqual([item(1), item(3)], [boxOf(36, 0, 30, 10), boxOf(36, 18, 30, 10)], "columns 6 apart")
      assert.isTrue(covered(frame!.damage, boxOf(32, 0, 30, 10)) && covered(frame!.damage, boxOf(36, 18, 30, 10)))
      yield* scene.set(grid({ gap: 2, columnGap: 6 }))
      assert.deepStrictEqual(item(3), boxOf(36, 12, 30, 10))
      yield* scene.set(grid({ rowGap: 5 }))
      assert.deepStrictEqual([item(1), item(2)], [boxOf(30, 0, 30, 10), boxOf(0, 15, 30, 10)])
      assert.deepStrictEqual(yield* staleYogaStyles, [])
      assert.deepStrictEqual(yield* scene.host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(200, 100))),
  )
})

describe("text spacing", () => {
  const para = (style: TextStyle) =>
    box(
      "root",
      { width: 300, height: 200, alignItems: "flex-start" },
      text("t", { width: 60, fontSize: 20, ...style }, "one two three"),
      box("after", { width: 10, height: 10, background: "#ff0000" }),
    )

  it.live(
    "lineHeight: a number multiplies the font size, a px string is pixels, the default is 1.25 × rounded up",
    () =>
      Effect.gen(function* () {
        const scene = yield* mountScene(para({}))
        const lines = scene.at(0).box!.height / 25
        assert.isTrue(Number.isInteger(lines) && lines >= 2, `${lines} lines of 25 px`)
        yield* scene.set(para({ lineHeight: 1.5 }))
        assert.strictEqual(scene.at(0).box!.height, lines * 30)
        const [frame] = yield* scene.set(para({ lineHeight: "18px" }))
        assert.strictEqual(scene.at(0).box!.height, lines * 18)
        // The box after it moved up: its old and new place are damaged.
        assert.strictEqual(scene.at(1).box!.y, lines * 18)
        assert.isTrue(covered(frame!.damage, boxOf(0, lines * 30, 10, 10)) && covered(frame!.damage, scene.at(1).box!))
        // "normal" is the default.
        yield* scene.set(para({ lineHeight: "normal" }))
        assert.strictEqual(scene.at(0).box!.height, lines * 25)
        // A fractional line height places lines exactly, but the box is whole pixels, rounded up.
        yield* scene.set(para({ lineHeight: 1.33 }))
        assert.strictEqual(scene.at(0).box!.height, Math.ceil(lines * 20 * 1.33))
        // A multiple follows the font size.
        yield* scene.set(para({ lineHeight: 2, fontSize: 10 }))
        assert.strictEqual(scene.at(0).box!.height / 20, Math.round(scene.at(0).box!.height / 20))
        assert.deepStrictEqual(yield* scene.host.snapshot, yield* freshPaint)
      }).pipe(Effect.scoped, Effect.provide(layer(300, 200))),
  )

  it.live("letterSpacing widens the text as the canvas spaces it, and wraps it sooner", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const line = (style: TextStyle, content = "Hello") =>
        box(
          "root",
          { width: 300, height: 100, alignItems: "flex-start" },
          text("t", { fontSize: 20, ...style }, content),
        )
      const scene = yield* mountScene(line({}))
      const ctx = host.surface.context
      ctx.font = "normal 20px sans-serif"
      const plain = Math.ceil(ctx.measureText("Hello").width)
      assert.strictEqual(scene.at(0).box!.width, plain)
      const [frame] = yield* scene.set(line({ letterSpacing: 4 }))
      ctx.letterSpacing = "4px"
      const spaced = Math.ceil(ctx.measureText("Hello").width)
      ctx.letterSpacing = "0px"
      assert.isAtLeast(spaced, plain + 16, "4 px after each of 5 letters, at least 4 between them")
      assert.closeTo(scene.at(0).box!.width, spaced, 4)
      assert.isTrue(covered(frame!.damage, scene.at(0).box!))
      // In em, a fraction of the font size: 0.2em of 20 px is 4 px; of 10 px, 2 px.
      const at4 = scene.at(0).box
      yield* scene.set(line({ letterSpacing: "0.2em" }))
      assert.deepStrictEqual(scene.at(0).box, at4)
      yield* scene.set(line({ letterSpacing: "0.2em", fontSize: 10 }))
      ctx.font = "normal 10px sans-serif"
      ctx.letterSpacing = "2px"
      assert.strictEqual(scene.at(0).box!.width, Math.ceil(ctx.measureText("Hello").width))
      ctx.letterSpacing = "0px"
      ctx.font = "normal 20px sans-serif"
      yield* scene.set(line({ letterSpacing: 4 }))
      // The ink reaches further right.
      const inkRight = (rgba: Uint8ClampedArray) => {
        let right = 0
        for (let x = 0; x < 300; x++) for (let y = 0; y < 25; y++) if ((pixel(rgba, 300, x, y)[3] ?? 0) > 64) right = x
        return right
      }
      const wide = inkRight(yield* host.snapshot)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      yield* scene.set(line({}))
      assert.isAbove(wide, inkRight(yield* host.snapshot) + 12)
      // At a fixed width, spaced text breaks into more lines.
      const width = Math.ceil(ctx.measureText("Hello Hello").width) + 10
      yield* scene.set(line({ width }, "Hello Hello"))
      assert.strictEqual(scene.at(0).box!.height, 25, "one line")
      yield* scene.set(line({ width, letterSpacing: 4 }, "Hello Hello"))
      assert.strictEqual(scene.at(0).box!.height, 50, "two lines")
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(300, 100))),
  )
})

describe("zIndex", () => {
  const card = (key: string, left: number, color: string, z?: number, ...children: Array<SceneNode>) =>
    box(key, { position: "absolute", left, top: 10, width: 40, height: 40, background: color, zIndex: z }, ...children)
  const stack = (redZ?: number, blueZ?: number, inner?: number) =>
    box(
      "root",
      { width: 120, height: 60, background: "#000000" },
      // Red overlaps blue from 30 to 50; the red card carries a white child reaching into blue too.
      card(
        "red",
        10,
        "#ff0000",
        redZ,
        box("w", {
          position: "absolute",
          left: 30,
          top: 25,
          width: 20,
          height: 10,
          background: "#ffffff",
          zIndex: inner,
        }),
      ),
      card("blue", 30, "#0000ff", blueZ),
      text("label", { position: "absolute", left: 100, top: 0, fontSize: 10 }, "z"),
    )

  it.live("orders siblings: higher paints over; ties keep tree order; children stay inside their parent", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(stack())
      const at = (x: number, y: number) => Effect.map(host.snapshot, (rgba) => pixel(rgba, 120, x, y))
      // Tree order: blue, the later sibling, over red.
      assert.deepStrictEqual(yield* at(40, 15), [0, 0, 255, 255])
      const [frame] = yield* scene.set(stack(1))
      assert.deepStrictEqual(yield* at(40, 15), [255, 0, 0, 255], "red now on top")
      assert.deepStrictEqual(yield* at(45, 40), [255, 255, 255, 255], "its child with it")
      assert.deepStrictEqual(yield* at(55, 40), [255, 255, 255, 255], "even past red's box")
      // Nothing moved: the damage is red's subtree, its child past its box too, not the label.
      assert.isTrue(covered(frame!.damage, boxOf(10, 10, 40, 40)) && covered(frame!.damage, boxOf(40, 35, 20, 10)))
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      assert.isFalse(frame!.damage.some((d) => Rect.intersects(d, scene.at(2).box!)))
      // A huge zIndex inside red can't lift its child over blue while red is under blue.
      yield* scene.set(stack(-1, undefined, 99))
      assert.deepStrictEqual(yield* at(45, 40), [0, 0, 255, 255])
      // Equal values keep tree order.
      yield* scene.set(stack(2, 2))
      assert.deepStrictEqual(yield* at(40, 15), [0, 0, 255, 255])
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(120, 60))),
  )

  it.live("hit-testing goes front to back in zIndex order", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const tiles = (z: number) =>
        box(
          "root",
          { width: 100, height: 50 },
          text("a", { position: "absolute", left: 0, top: 0, width: 50, height: 50, zIndex: z }, "a"),
          text("b", { position: "absolute", left: 20, top: 0, width: 50, height: 50 }, "b"),
        )
      const scene = yield* mountScene(tiles(0))
      host.pointer("down", 30, 20)
      host.pointer("up", 30, 20)
      yield* scene.set(tiles(1))
      host.pointer("down", 30, 20)
      host.pointer("up", 30, 20)
      yield* scene.next
      assert.deepStrictEqual(scene.root.model()?.clicks, ["b", "a"])
    }).pipe(Effect.scoped, Effect.provide(layer(100, 50))),
  )

  it.live("layers are composited in zIndex order", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const layers = (z: number) =>
        box(
          "root",
          { width: 100, height: 50 },
          box("a", {
            position: "absolute",
            left: 0,
            width: 50,
            height: 50,
            background: "#ff0000",
            layer: true,
            zIndex: z,
          }),
          box("b", { position: "absolute", left: 20, width: 50, height: 50, background: "#0000ff", layer: true }),
        )
      const scene = yield* mountScene(layers(0))
      assert.deepStrictEqual(pixel(yield* host.snapshot, 100, 30, 20), [0, 0, 255, 255])
      yield* scene.set(layers(1))
      assert.deepStrictEqual(
        Paint.layersOf(host.root).map((e) => e.style.background),
        ["#0000ff", "#ff0000"],
      )
      assert.deepStrictEqual(pixel(yield* host.snapshot, 100, 30, 20), [255, 0, 0, 255])
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(100, 50))),
  )
})
