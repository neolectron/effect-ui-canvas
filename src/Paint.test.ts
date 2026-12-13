import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CanvasHost } from "./CanvasHost.ts"
import { Graphics } from "./Graphics.ts"
import * as Paint from "./Paint.ts"
import { freshPaint, layer, mountScene, pixel, settle } from "./testing/Harness.ts"
import { box, image, path, type SceneNode, text } from "./testing/Scene.ts"

const W = 100
const H = 60

/** Paints `scene` on a 100 × 60 surface and returns its pixels. */
const paint = Effect.fnUntraced(
  function* (scene: SceneNode) {
    const { host } = yield* mountScene(box("root", { width: W, height: H }, scene))
    const snapshot = yield* host.snapshot
    // Every feature paints the same incrementally as from scratch.
    assert.deepStrictEqual(snapshot, yield* freshPaint)
    return (x: number, y: number) => pixel(snapshot, W, x, y)
  },
  Effect.scoped,
  Effect.provide(layer(W, H)),
)

/** The columns where `rgba` has any opaque-ish pixel. */
const inkColumns = (at: (x: number, y: number) => ReadonlyArray<number | undefined>) => {
  const columns: Array<number> = []
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++)
      if ((at(x, y)[3] ?? 0) > 64) {
        columns.push(x)
        break
      }
  return columns
}

/** A 6 × 4 sprite: red on the left half, blue on the right. */
const sprite = Effect.gen(function* () {
  const graphics = yield* Graphics
  const surface = graphics.make(6, 4)
  surface.context.fillStyle = "#ff0000"
  surface.context.rect(0, 0, 3, 4)
  surface.context.fill()
  surface.context.beginPath()
  surface.context.fillStyle = "#0000ff"
  surface.context.rect(3, 0, 3, 4)
  surface.context.fill()
  return surface
}).pipe(Effect.provide(layer(1, 1)))

describe("paint", () => {
  it.live("solid and linear-gradient backgrounds", () =>
    Effect.gen(function* () {
      const solid = yield* paint(box("b", { width: 40, height: 20, background: "#336699" }))
      assert.deepStrictEqual(solid(20, 10), [51, 102, 153, 255])
      assert.deepStrictEqual(solid(41, 10), [0, 0, 0, 0])
      const gradient = yield* paint(
        box("b", {
          width: 100,
          height: 20,
          background: {
            angle: 90,
            stops: [
              [0, "#ff0000"],
              [1, "#0000ff"],
            ],
          },
        }),
      )
      const [lr, , lb] = gradient(1, 10)
      const [rr, , rb] = gradient(98, 10)
      assert.isTrue(lr! > 240 && lb! < 15, "red on the left")
      assert.isTrue(rb! > 240 && rr! < 15, "blue on the right")
    }),
  )

  it.live("rounded corners and borders stay inside the box", () =>
    Effect.gen(function* () {
      const at = yield* paint(
        box("b", {
          width: 40,
          height: 40,
          background: "#ffffff",
          borderRadius: 12,
          borderWidth: 4,
          borderColor: "#ff0000",
        }),
      )
      assert.deepStrictEqual(at(0, 0), [0, 0, 0, 0], "the corner is cut")
      assert.deepStrictEqual(at(20, 1), [255, 0, 0, 255], "the border")
      assert.deepStrictEqual(at(20, 20), [255, 255, 255, 255], "the inside")
      assert.deepStrictEqual(at(41, 20), [0, 0, 0, 0], "nothing outside")
    }),
  )

  it.live("opacity applies to the element and everything inside it", () =>
    Effect.gen(function* () {
      const at = yield* paint(
        box("b", { width: 40, height: 40, opacity: 0.5 }, box("c", { width: 20, height: 20, background: "#00ff00" })),
      )
      const [, g, , a] = at(10, 10)
      assert.strictEqual(g, 255)
      assert.closeTo(a!, 128, 1)
    }),
  )

  it.live("overflow hidden clips the children to the box", () =>
    Effect.gen(function* () {
      const tree = (overflow: "hidden" | "visible") =>
        box(
          "b",
          { width: 20, height: 20, overflow },
          box("c", { width: 60, height: 60, flexShrink: 0, background: "#ff00ff" }),
        )
      const clipped = yield* paint(tree("hidden"))
      const visible = yield* paint(tree("visible"))
      assert.deepStrictEqual(clipped(10, 10), [255, 0, 255, 255])
      assert.deepStrictEqual(clipped(30, 30), [0, 0, 0, 0])
      assert.deepStrictEqual(visible(30, 30), [255, 0, 255, 255])
    }),
  )

  it.live("text: colour, alignment and ellipsis", () =>
    Effect.gen(function* () {
      const left = yield* paint(text("t", { width: 100, fontSize: 16, color: "#ff0000" }, "Hi"))
      const columns = inkColumns(left)
      assert.isAbove(columns.length, 5)
      const red = columns.map((x) => left(x, 8)).find((p) => (p[3] ?? 0) > 200)
      assert.isDefined(red)
      const right = inkColumns(yield* paint(text("t", { width: 100, fontSize: 16, textAlign: "right" }, "Hi")))
      const center = inkColumns(yield* paint(text("t", { width: 100, fontSize: 16, textAlign: "center" }, "Hi")))
      assert.isBelow(columns[0]!, 5)
      assert.isAbove(right[0]!, 80)
      assert.isTrue(center[0]! > 30 && center[0]! < 60)

      const long = "a label far too long for its box"
      const cut = inkColumns(yield* paint(text("t", { width: 60, fontSize: 12, maxLines: 1 }, long)))
      const clipped = inkColumns(yield* paint(text("t", { width: 60, fontSize: 12, whiteSpace: "nowrap" }, long)))
      assert.isAtMost(cut.at(-1)!, 59)
      assert.notDeepEqual(cut, clipped, "the ellipsis replaces the cut-off end")
    }),
  )

  it.live("images: contain, cover and fill, from a decoded image", () =>
    Effect.gen(function* () {
      const src = (yield* sprite).canvas
      const contain = yield* paint(image("i", { width: 40, height: 40, src: src as never, fit: "contain" }))
      assert.deepStrictEqual(contain(5, 2), [0, 0, 0, 0], "letterboxed")
      assert.deepStrictEqual(contain(5, 20), [255, 0, 0, 255])
      assert.deepStrictEqual(contain(35, 20), [0, 0, 255, 255])
      const cover = yield* paint(image("i", { width: 40, height: 40, src: src as never, fit: "cover" }))
      assert.deepStrictEqual(cover(5, 2), [255, 0, 0, 255], "no letterbox")
      assert.deepStrictEqual(cover(35, 38), [0, 0, 255, 255])
      const fill = yield* paint(image("i", { width: 40, height: 20, src: src as never, fit: "fill" }))
      assert.deepStrictEqual(fill(2, 1), [255, 0, 0, 255])
      assert.deepStrictEqual(fill(38, 18), [0, 0, 255, 255])
    }),
  )

  it.live("images: from encoded bytes, decoded once and painted when ready", () =>
    Effect.gen(function* () {
      const png = yield* (yield* sprite).png
      const scene = yield* mountScene(
        box("root", { width: W, height: H, alignItems: "flex-start" }, image("i", { src: png, fit: "fill" })),
      )
      yield* settle
      yield* scene.next
      // Without a size, the image lays out at its own 6 × 4.
      assert.deepStrictEqual(scene.at(0).box, { x: 0, y: 0, width: 6, height: 4 })
      const snapshot = yield* scene.host.snapshot
      assert.deepStrictEqual(pixel(snapshot, W, 1, 1), [255, 0, 0, 255])
      assert.deepStrictEqual(snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("paths: fill and stroke, scaled from their viewBox", () =>
    Effect.gen(function* () {
      const filled = yield* paint(
        path("p", { width: 50, height: 50, d: "M0 0 L10 0 L10 10 Z", viewBox: [0, 0, 10, 10], fill: "#00ff00" }),
      )
      assert.deepStrictEqual(filled(45, 5), [0, 255, 0, 255])
      assert.deepStrictEqual(filled(5, 45), [0, 0, 0, 0])
      const stroked = yield* paint(
        path("p", {
          width: 50,
          height: 50,
          d: "M0 5 L10 5",
          viewBox: [0, 0, 10, 10],
          stroke: "#0000ff",
          strokeWidth: 2,
        }),
      )
      assert.deepStrictEqual(stroked(25, 25), [0, 0, 255, 255], "2 viewBox units = 10 px thick")
      assert.deepStrictEqual(stroked(25, 31), [0, 0, 0, 0])
    }),
  )

  it.live("overflow hidden clips children to the padding box and its rounded corners, each its own", () =>
    Effect.gen(function* () {
      const red = [255, 0, 0, 255]
      const clear = [0, 0, 0, 0]
      const at = yield* paint(
        box(
          "clip",
          { width: 60, height: 40, overflow: "hidden", borderRadius: [20, 0, 20, 0] },
          box("c", { width: 60, height: 40, background: "#ff0000" }),
        ),
      )
      assert.deepStrictEqual(at(1, 1), clear, "the round top-left corner cuts the child")
      assert.deepStrictEqual(at(58, 38), clear, "the round bottom-right corner cuts it")
      assert.deepStrictEqual(at(58, 1), red, "the square top-right corner keeps it")
      assert.deepStrictEqual(at(1, 38), red, "the square bottom-left corner keeps it")
      assert.deepStrictEqual(at(30, 20), red)
      // A border insets the clip: the child shows inside it only, and the corners shrink by it.
      const bordered = yield* paint(
        box(
          "clip",
          { width: 60, height: 40, overflow: "scroll", borderWidth: 4, borderColor: "#0000ff", borderRadius: 12 },
          box("c", { position: "absolute", left: -4, top: -4, width: 80, height: 60, background: "#ff0000" }),
        ),
      )
      assert.deepStrictEqual(bordered(30, 1), [0, 0, 255, 255], "the border shows over no child")
      assert.deepStrictEqual(bordered(30, 5), red)
      assert.deepStrictEqual(bordered(5, 5), [0, 0, 255, 255], "the inner corner (radius 8) cuts the child")
    }),
  )

  it.live("a hover state rounding a clipping box repaints its children, exactly", () =>
    Effect.gen(function* () {
      const { host } = yield* mountScene(
        box(
          "root",
          { width: W, height: H },
          box(
            "clip",
            { width: 60, height: 40, overflow: "hidden", hover: { borderRadius: 16 } },
            box("c", { width: 60, height: 40, background: "#ff0000" }),
          ),
        ),
      )
      assert.deepStrictEqual(pixel(yield* host.snapshot, W, 1, 1), [255, 0, 0, 255])
      host.pointer("move", 30, 20)
      yield* settle
      yield* host.flush
      const hovered = yield* host.snapshot
      assert.deepStrictEqual(pixel(hovered, W, 1, 1), [0, 0, 0, 0])
      assert.deepStrictEqual(hovered, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("text sits in its line box as CSS places it: the half-leading split above and below, as Chromium", () =>
    Effect.gen(function* () {
      // [fontSize, lineHeight, first ink row, last ink row] of "Hxg" in DejaVu Sans, rows from the top of the line
      // box, measured in headless Chrome (`google-chrome-stable --headless=new --screenshot`, device scale 1).
      const chromium = [
        [20, 40, 13, 30],
        [13, 19, 5, 16],
        [30, 30, 3, 29],
        [15, 22, 4, 18],
        [17, 20, 3, 19],
        [11, 16, 3, 12],
        [24, 31, 5, 27],
        [14, 18, 4, 16],
        [9, 13, 2, 10],
        [22, 23, 3, 22],
        [16, 21, 4, 18],
        [28, 40, 8, 34],
      ] as const
      for (const [fontSize, lineHeight, first, last] of chromium) {
        const at = yield* paint(
          box(
            "line",
            { width: W, height: H, background: "#ffffff" },
            text("t", { fontSize, lineHeight: `${lineHeight}px`, color: "#000000" }, "Hxg"),
          ),
        )
        const ink: Array<number> = []
        for (let y = 0; y < lineHeight; y++)
          for (let x = 0; x < W; x++)
            if ((at(x, y)[0] ?? 255) < 200) {
              ink.push(y)
              break
            }
        assert.deepStrictEqual([ink[0], ink.at(-1)], [first, last], `${fontSize}px on a ${lineHeight}px line`)
      }
    }),
  )

  it.live('fill and stroke "none" paint nothing, as in SVG, also from a hover state', () =>
    Effect.gen(function* () {
      const d = "M0 0 L10 0 L10 10 Z"
      const outlined = yield* paint(
        path("p", { width: 50, height: 50, d, viewBox: [0, 0, 10, 10], fill: "none", stroke: "#0000ff" }),
      )
      assert.deepStrictEqual(outlined(45, 5), [0, 0, 0, 0], "inside the triangle: no fill")
      assert.deepStrictEqual(outlined(25, 1), [0, 0, 255, 255], "its edge: the stroke")
      const filled = yield* paint(
        path("p", { width: 50, height: 50, d, viewBox: [0, 0, 10, 10], fill: "#00ff00", stroke: "none" }),
      )
      assert.deepStrictEqual(filled(45, 5), [0, 255, 0, 255])
      // The hover state takes the fill away; the stroke stays.
      const { host } = yield* mountScene(
        box(
          "root",
          { width: W, height: H },
          path("p", {
            width: 50,
            height: 50,
            d,
            viewBox: [0, 0, 10, 10],
            fill: "#00ff00",
            stroke: "#0000ff",
            hover: { fill: "none" },
          }),
        ),
      )
      assert.deepStrictEqual(pixel(yield* host.snapshot, W, 45, 5), [0, 255, 0, 255])
      host.pointer("move", 45, 5)
      yield* settle
      yield* host.flush
      const hovered = yield* host.snapshot
      assert.deepStrictEqual(pixel(hovered, W, 45, 5), [0, 0, 0, 0], "hovered: no fill")
      assert.deepStrictEqual(pixel(hovered, W, 25, 1), [0, 0, 255, 255], "hovered: the stroke")
      assert.deepStrictEqual(hovered, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("a repaint rectangle partway through pixels is grown to whole pixels before the clip and the clear", () =>
    Effect.gen(function* () {
      const { host } = yield* mountScene(
        box(
          "root",
          { width: W, height: H, background: "#102030" },
          box("b", { width: 40, height: 30, background: "#ff0000" }),
        ),
      )
      const graphics = yield* Graphics
      const ctx = host.surface.context
      // Scribble over the surface, then repaint a rectangle that starts and ends inside pixels.
      ctx.fillStyle = "#00ff00"
      ctx.beginPath()
      ctx.rect(0, 0, W, H)
      ctx.fill()
      Paint.repaint(ctx, host.root, { x: 10.6, y: 5.2, width: 20.1, height: 10.5 }, Paint.fresh(graphics.make))
      const snapshot = yield* host.snapshot
      // Every pixel the rectangle touches, edges included, is fully repainted; the ones next to it are not.
      for (const [x, y] of [
        [10, 5],
        [30, 15],
        [10, 15],
        [30, 5],
        [20, 10],
      ] as const)
        assert.deepStrictEqual(pixel(snapshot, W, x, y), [255, 0, 0, 255], `${x},${y}`)
      for (const [x, y] of [
        [9, 10],
        [31, 10],
        [20, 4],
        [20, 16],
      ] as const)
        assert.deepStrictEqual(pixel(snapshot, W, x, y), [0, 255, 0, 255], `${x},${y}`)
      void (yield* CanvasHost)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live(
    "a border of a fractional width blends the same under a repaint whose edge falls on its half-covered pixels",
    () =>
      Effect.gen(function* () {
        const graphics = yield* Graphics
        const { host } = yield* mountScene(
          box(
            "root",
            { width: 100, height: 60 },
            box("b", { margin: 1, width: 79, height: 50, borderWidth: 1.5, borderColor: "#3b82f6" }),
          ),
        )
        // The right border runs from 78.5 to 80: pixel column 78 is half covered.
        const raster = Paint.fresh(graphics.make)
        Paint.repaint(host.surface.context, host.root, { x: 78, y: 0, width: 18, height: 26 }, raster)
        assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      }).pipe(Effect.scoped, Effect.provide(layer(100, 60))),
  )
})
