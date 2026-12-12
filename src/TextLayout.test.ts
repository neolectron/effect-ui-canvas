import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CanvasHost } from "./CanvasHost.ts"
import * as TextLayout from "./TextLayout.ts"
import { freshPaint, layer, mountScene, pixel } from "./testing/Harness.ts"
import { box, type SceneNode, text } from "./testing/Scene.ts"
import type { TextStyle } from "./Style.ts"

const W = 300
const H = 200
const sentence = "The quick brown fox jumps over the lazy dog, again and again"
const style: TextStyle = { fontSize: 14, color: "#ffffff" }
/** 1.25 × 14, rounded up. */
const lh = 18

/** The lines the host laid the element out with. */
const linesOf = Effect.fnUntraced(function* (
  scene: { at: (...path: ReadonlyArray<number>) => unknown },
  ...path: Array<number>
) {
  const host = yield* CanvasHost
  const element = scene.at(...path) as Parameters<typeof TextLayout.lines>[0]
  const box = element.box!
  return TextLayout.lines(element, box.width, host.surface.context).lines.map((l) => l.text)
})

/** The rows of the surface with any ink in `[x0, x1)`. */
const inkRows = (rgba: Uint8ClampedArray, x0: number, x1: number) => {
  const rows: Array<number> = []
  for (let y = 0; y < H; y++)
    for (let x = x0; x < x1; x++)
      if ((pixel(rgba, W, x, y)[3] ?? 0) > 64) {
        rows.push(y)
        break
      }
  return rows
}

const root = (...children: Array<SceneNode>) =>
  box("root", { width: W, height: H, alignItems: "flex-start" }, ...children)

describe("text layout", () => {
  it.live("wraps to its width: as many lines as it takes, each as wide as fits", () =>
    Effect.gen(function* () {
      const scene = yield* mountScene(root(text("t", { ...style, width: 100 }, sentence)))
      const lines = yield* linesOf(scene, 0)
      assert.isAbove(lines.length, 3)
      assert.strictEqual(lines.join("").replace(/\s+/g, " ").trim(), sentence)
      assert.deepStrictEqual(scene.at(0).box, { x: 0, y: 0, width: 100, height: lines.length * lh })
      const host = yield* CanvasHost
      const snapshot = yield* host.snapshot
      // Ink in every line's band, none below the last.
      const rows = inkRows(snapshot, 0, 100)
      for (let i = 0; i < lines.length; i++)
        assert.isTrue(
          rows.some((y) => y >= i * lh && y < (i + 1) * lh),
          `line ${i} is painted`,
        )
      assert.isBelow(rows.at(-1)!, lines.length * lh)
      assert.deepStrictEqual(snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("without a width, shrinks to its widest line under a maximum, or takes its natural width", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const ctx = host.surface.context
      const scene = yield* mountScene(
        root(
          // Capped by its parent: an "at most" width.
          box("cap", { width: 130, alignItems: "flex-start" }, text("t", style, sentence)),
          // Nothing caps it in a row: its natural width.
          box("row", { flexDirection: "row" }, text("u", style, "short label")),
        ),
      )
      const capped = scene.at(0, 0)
      const lines = yield* linesOf(scene, 0, 0)
      assert.isAbove(lines.length, 2)
      ctx.font = TextLayout.fontOf(style)
      const widest = Math.max(...lines.map((l) => ctx.measureText(l.trimEnd()).width))
      assert.strictEqual(capped.box!.width, Math.ceil(widest))
      assert.isBelow(capped.box!.width, 130, "narrower than the room it had")
      assert.strictEqual(capped.box!.height, lines.length * lh)
      const natural = scene.at(1, 0)
      assert.strictEqual(natural.box!.width, Math.ceil(ctx.measureText("short label").width))
      assert.strictEqual(natural.box!.height, lh)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("maxLines keeps the first lines and ends the last one in an ellipsis that fits", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(root(text("t", { ...style, width: 100 }, sentence)))
      assert.isAbove(scene.at(0).box!.height, 2 * lh)
      // Set later, it lays the text out again.
      yield* scene.set(root(text("t", { ...style, width: 100, maxLines: 2 }, sentence)))
      const lines = yield* linesOf(scene, 0)
      assert.strictEqual(lines.length, 2)
      assert.isTrue(lines[1]!.endsWith("…"))
      assert.isFalse(lines[0]!.endsWith("…"))
      const ctx = host.surface.context
      ctx.font = TextLayout.fontOf(style)
      assert.isAtMost(ctx.measureText(lines[1]!).width, 100)
      assert.strictEqual(scene.at(0).box!.height, 2 * lh)
      // Text that fits isn't cut, and gets no ellipsis.
      yield* scene.set(root(text("t", { ...style, width: 100, maxLines: 2 }, "two words")))
      assert.deepStrictEqual(yield* linesOf(scene, 0), ["two words"])
      // One line that never wraps is cut at the width.
      yield* scene.set(root(text("t", { ...style, width: 100, maxLines: 1, whiteSpace: "nowrap" }, sentence)))
      const [cut] = yield* linesOf(scene, 0)
      assert.isTrue(cut!.endsWith("…"))
      assert.isAtMost(ctx.measureText(cut!).width, 100)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("white-space: pre-wrap keeps newlines and spaces, normal collapses them, nowrap never breaks", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const content = "first   line\n\nthird"
      const scene = yield* mountScene(
        root(
          text("pre", { ...style, width: 200, whiteSpace: "pre-wrap" }, content),
          text("normal", { ...style, width: 200 }, content),
          text("nowrap", { ...style, width: 60, whiteSpace: "nowrap" }, sentence),
        ),
      )
      assert.deepStrictEqual(yield* linesOf(scene, 0), ["first   line", "", "third"])
      assert.strictEqual(scene.at(0).box!.height, 3 * lh)
      assert.deepStrictEqual(yield* linesOf(scene, 1), ["first line third"])
      assert.strictEqual(scene.at(1).box!.height, lh)
      assert.deepStrictEqual(yield* linesOf(scene, 2), [sentence])
      assert.strictEqual(scene.at(2).box!.height, lh)
      // Wrapping turned on at the same width breaks the lines again.
      yield* scene.set(
        root(
          text("pre", { ...style, width: 200, whiteSpace: "pre-wrap" }, content),
          text("normal", { ...style, width: 200 }, content),
          text("nowrap", { ...style, width: 60 }, sentence),
        ),
      )
      assert.isAbove((yield* linesOf(scene, 2)).length, 3)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("breaks CJK between characters and never splits an emoji or a long word's graphemes", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const cjk = "春天到了万物复苏大地一片生机"
      const emoji = "👍🏽👨‍👩‍👧😀🚀🎉👍🏽👨‍👩‍👧😀🚀🎉"
      const long = "Supercalifragilisticexpialidocious"
      const scene = yield* mountScene(
        root(
          text("cjk", { ...style, width: 60 }, cjk),
          text("emoji", { ...style, width: 40 }, emoji),
          text("long", { ...style, width: 60 }, long),
        ),
      )
      const graphemes = (s: string) => Array.from(new Intl.Segmenter().segment(s), (g) => g.segment)
      for (const [i, source] of [cjk, emoji, long].entries()) {
        const lines = yield* linesOf(scene, i)
        assert.isAbove(lines.length, 1, `${source} wraps`)
        assert.strictEqual(lines.join(""), source)
        // Every line is whole graphemes of the source, in order.
        assert.deepStrictEqual(lines.flatMap(graphemes), graphemes(source))
      }
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("each line is aligned within the width", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const tree = (textAlign: "left" | "center" | "right") =>
        root(text("t", { ...style, width: W, textAlign, whiteSpace: "pre-wrap" }, "wide line of text here\nhi"))
      const at = Effect.fnUntraced(function* (textAlign: "left" | "center" | "right") {
        yield* mountScene(tree(textAlign))
        const snapshot = yield* host.snapshot
        // The ink of the second line, "hi".
        const columns: Array<number> = []
        for (let x = 0; x < W; x++)
          for (let y = lh; y < 2 * lh; y++)
            if ((pixel(snapshot, W, x, y)[3] ?? 0) > 64) {
              columns.push(x)
              break
            }
        return columns
      })
      const left = yield* at("left").pipe(Effect.scoped)
      const center = yield* at("center").pipe(Effect.scoped)
      const right = yield* at("right").pipe(Effect.scoped)
      assert.isBelow(left[0]!, 3)
      assert.isAbove(right.at(-1)!, W - 4)
      assert.closeTo((center[0]! + center.at(-1)!) / 2, W / 2, 3)
    }).pipe(Effect.provide(layer(W, H))),
  )

  it.live("the lines' height feeds the layout, and a reflow damages what moved", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const tree = (width: number) =>
        root(
          text("t", { ...style, width, background: "#1e293b" }, sentence),
          box("below", { width: 40, height: 10, background: "#ef4444" }),
        )
      const scene = yield* mountScene(tree(200))
      const before = scene.at(0).box!
      assert.strictEqual(scene.at(1).box!.y, before.height, "the sibling sits under the last line")
      const prepared = scene.at(0).typeset.prepared
      const frames = yield* scene.set(tree(90))
      const after = scene.at(0).box!
      assert.isAbove(after.height, before.height, "narrower text takes more lines")
      assert.strictEqual(scene.at(1).box!.y, after.height)
      // Same text and font: prepared once, only broken again at the new width.
      assert.strictEqual(scene.at(0).typeset.prepared, prepared)
      assert.strictEqual(scene.at(0).typeset.lines?.key.startsWith("90\u0000"), true)
      // The damage covers the text's old and new box and both places of the sibling, and no more.
      const damage = frames.flatMap((f) => f.damage)
      const covers = (r: { x: number; y: number; width: number; height: number }) =>
        damage.some(
          (d) => d.x <= r.x && d.y <= r.y && d.x + d.width >= r.x + r.width && d.y + d.height >= r.y + r.height,
        )
      assert.isTrue(covers(before) && covers(after) && covers({ x: 0, y: before.height, width: 40, height: 10 }))
      assert.isTrue(covers(scene.at(1).box!))
      const pixels = damage.reduce((sum, r) => sum + r.width * r.height, 0)
      assert.isBelow(pixels, 200 * (after.height + 10), "only the text's column and the sibling")
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})
