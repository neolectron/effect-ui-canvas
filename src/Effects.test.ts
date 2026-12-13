import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { CanvasHost } from "./CanvasHost.ts"
import { Graphics } from "./Graphics.ts"
import * as Paint from "./Paint.ts"
import * as Rect from "./Rect.ts"
import { freshLayout, freshPaint, layer, mountScene, pixel } from "./testing/Harness.ts"
import { box, image, type SceneNode, text } from "./testing/Scene.ts"
import type { BoxStyle } from "./Style.ts"

const W = 100
const H = 60
const clear = [0, 0, 0, 0]
const red = [255, 0, 0, 255]
const blue = [0, 0, 255, 255]

/** Paints `scene` in a 100 × 60 root, checks it against a full fresh paint, and returns its pixels. */
const paint = Effect.fnUntraced(
  function* (scene: SceneNode) {
    const { host } = yield* mountScene(box("root", { width: W, height: H, alignItems: "flex-start" }, scene))
    const snapshot = yield* host.snapshot
    assert.deepStrictEqual(snapshot, yield* freshPaint)
    return (x: number, y: number) => pixel(snapshot, W, x, y)
  },
  Effect.scoped,
  Effect.provide(layer(W, H)),
)

/** Whether every pixel of `rect` is inside one of `damage`. */
const covered = (damage: ReadonlyArray<Rect.Rect>, rect: Rect.Rect) => {
  for (let y = rect.y; y < rect.y + rect.height; y++)
    for (let x = rect.x; x < rect.x + rect.width; x++)
      if (!damage.some((d) => Rect.containsPoint(d, x + 0.5, y + 0.5))) return false
  return true
}

const alpha = (p: ReadonlyArray<number | undefined>) => p[3] ?? 0

describe("corner radii", () => {
  const corners = (at: (x: number, y: number) => ReadonlyArray<number | undefined>) =>
    [at(0, 0), at(39, 0), at(39, 39), at(0, 39)].map((p) => (alpha(p) === 255 ? "square" : "cut"))

  it.live("borderRadius takes 1 to 4 values in CSS order, and a corner's own property wins", () =>
    Effect.gen(function* () {
      const square = (style: BoxStyle) => paint(box("b", { width: 40, height: 40, background: "#ff0000", ...style }))
      assert.deepStrictEqual(corners(yield* square({ borderRadius: 12 })), ["cut", "cut", "cut", "cut"])
      // Top-left and bottom-right, then top-right and bottom-left.
      assert.deepStrictEqual(corners(yield* square({ borderRadius: [0, 12] })), ["square", "cut", "square", "cut"])
      // Top-left, top-right and bottom-left, bottom-right.
      assert.deepStrictEqual(corners(yield* square({ borderRadius: [12, 0, 12] })), ["cut", "square", "cut", "square"])
      assert.deepStrictEqual(corners(yield* square({ borderRadius: [12, 0, 0, 0] })), [
        "cut",
        "square",
        "square",
        "square",
      ])
      assert.deepStrictEqual(corners(yield* square({ borderRadius: [0, 0, 0, 12] })), [
        "square",
        "square",
        "square",
        "cut",
      ])
      assert.deepStrictEqual(
        corners(yield* square({ borderRadius: 12, borderTopLeftRadius: 0, borderBottomRightRadius: 0 })),
        ["square", "cut", "square", "cut"],
      )
      assert.deepStrictEqual(corners(yield* square({ borderTopRightRadius: 10 })), [
        "square",
        "cut",
        "square",
        "square",
      ])
    }),
  )

  it("radii are resolved as CSS: a side's sum never exceeds it", () => {
    assert.deepStrictEqual(Paint.radiiOf({ borderRadius: [1, 2, 3] }), [1, 2, 3, 2])
    assert.deepStrictEqual(Paint.radiiOf({ borderRadius: [1, 2], borderBottomLeftRadius: 9 }), [1, 2, 1, 9])
  })

  it.live("a hover borderRadius sets every corner, over the element's own corner properties", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      yield* mountScene(
        box(
          "root",
          { width: W, height: H },
          box("b", {
            width: 40,
            height: 40,
            background: "#ff0000",
            borderTopLeftRadius: 12,
            hover: { borderRadius: [0, 12, 0, 0] },
          }),
        ),
      )
      const at = (x: number, y: number) => Effect.map(host.snapshot, (s) => pixel(s, W, x, y))
      assert.deepStrictEqual(yield* at(0, 0), clear)
      host.pointer("move", 20, 20)
      yield* host.flush
      assert.deepStrictEqual(yield* at(0, 0), red, "the state's radius hides the corner's own")
      assert.deepStrictEqual(yield* at(39, 0), clear)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      host.pointer("leave", 0, 0)
      yield* host.flush
      assert.deepStrictEqual(yield* at(0, 0), clear)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})

describe("border and outline styles", () => {
  /** The runs of ink along a row: a solid line is one run, a dashed one several. */
  const runs = (
    at: (x: number, y: number) => ReadonlyArray<number | undefined>,
    y: number,
    from: number,
    to: number,
  ) => {
    let count = 0
    let inked = false
    for (let x = from; x < to; x++) {
      const now = alpha(at(x, y)) > 128
      if (now && !inked) count++
      inked = now
    }
    return count
  }
  const bordered = (style: BoxStyle) =>
    paint(box("b", { width: 80, height: 30, borderWidth: 2, borderColor: "#ff0000", ...style }))

  it.live("solid is one run; dashed and dotted break it, dots smaller than dashes", () =>
    Effect.gen(function* () {
      assert.strictEqual(runs(yield* bordered({}), 1, 0, 80), 1)
      const dashed = runs(yield* bordered({ borderStyle: "dashed" }), 1, 0, 80)
      const dotted = runs(yield* bordered({ borderStyle: "dotted" }), 1, 0, 80)
      // Dashes 6 px with 6 px gaps; dots every 4 px.
      assert.isTrue(dashed >= 6 && dashed <= 8, `${dashed} dashes`)
      assert.isTrue(dotted >= 17 && dotted <= 21, `${dotted} dots`)
      // A dot is round: it doesn't fill its whole 2 × 2 square.
      const at = yield* bordered({ borderStyle: "dotted" })
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((x) => alpha(at(x, 0)))
      assert.isTrue(
        corners.some((a) => a > 0 && a < 255),
        "anti-aliased round ends",
      )
    }),
  )

  it.live("an outline is outside the border, outlineOffset away, and follows rounded corners", () =>
    Effect.gen(function* () {
      const outlined = (style: BoxStyle) =>
        paint(
          box(
            "pad",
            { padding: 10 },
            box("b", {
              width: 40,
              height: 30,
              background: "#0000ff",
              outlineWidth: 2,
              outlineColor: "#ff0000",
              ...style,
            }),
          ),
        )
      // The box is at 10, 10; the outline right outside it.
      const plain = yield* outlined({})
      assert.deepStrictEqual([plain(9, 20), plain(8, 20), plain(7, 20)], [red, red, clear])
      assert.deepStrictEqual(plain(10, 20), blue)
      const offset = yield* outlined({ outlineOffset: 3 })
      assert.deepStrictEqual([offset(9, 20), offset(7, 20), offset(5, 20), offset(4, 20)], [clear, clear, red, clear])
      const inside = yield* outlined({ outlineOffset: -4 })
      // Its outer edge 2 px inside the box, its inner edge 4 px.
      assert.deepStrictEqual(
        [inside(9, 20), inside(11, 20), inside(12, 20), inside(13, 20), inside(14, 20)],
        [clear, blue, red, red, blue],
      )
      // Square corners stay square; rounded ones round the outline too.
      assert.deepStrictEqual(plain(8, 8), red)
      const rounded = yield* outlined({ borderRadius: 10 })
      assert.deepStrictEqual(rounded(8, 8), clear)
      assert.deepStrictEqual(rounded(8, 25), red)
      const dashed = yield* outlined({ outlineStyle: "dashed" })
      assert.isAbove(runs(dashed, 8, 8, 52), 2)
    }),
  )
})

describe("clipped repaints", () => {
  const at = { position: "absolute", left: 20, top: 15, width: 40, height: 20 } as const
  const cases: Record<string, SceneNode> = {
    "dotted border": box("b", { ...at, borderWidth: 3, borderStyle: "dotted", borderColor: "#ff0000" }),
    "dashed border, 1 px": box("b", { ...at, borderWidth: 1, borderStyle: "dashed", borderColor: "#ff0000" }),
    "dashed border, 3 px": box("b", { ...at, borderWidth: 3, borderStyle: "dashed", borderColor: "#ff0000" }),
    "dotted outline": box("b", { ...at, outlineWidth: 2, outlineStyle: "dotted", outlineColor: "#ff0000" }),
    "outline 1.5 px": box("b", { ...at, outlineWidth: 1.5, outlineOffset: 1, outlineColor: "#ff0000" }),
    "outline offset 0.5 px": box("b", { ...at, outlineWidth: 2, outlineOffset: 0.5, outlineColor: "#ff0000" }),
    "blurred shadow": box("b", {
      ...at,
      background: "#336699",
      boxShadow: [{ offsetX: 1.5, offsetY: 2.5, blur: 5, spread: 1, color: "#000000" }],
    }),
    "inset shadow": box("b", {
      ...at,
      background: "#ffffff",
      boxShadow: [{ offsetX: 2, offsetY: 3, blur: 4, color: "#000000", inset: true }],
    }),
    "rounded overflow clip": box(
      "b",
      { ...at, overflow: "hidden", borderRadius: [10, 3, 7, 0], borderWidth: 2, borderColor: "#00aa00" },
      box("c", { width: 60, height: 40, background: "#ff0000" }),
    ),
    "text shadow and underline": text(
      "t",
      {
        position: "absolute",
        left: 20,
        top: 15,
        fontSize: 16,
        textDecoration: "underline",
        textShadow: [{ offsetX: 2, offsetY: 2, blur: 3, color: "#0000ff" }],
      },
      "Hello",
    ),
  }

  it.live("every kind paints the same under any whole-pixel clip, whatever cuts it", () =>
    Effect.gen(function* () {
      const graphics = yield* Graphics
      const raster = Paint.fresh(graphics.make)
      for (const [name, node] of Object.entries(cases))
        yield* Effect.scoped(
          Effect.gen(function* () {
            const { host } = yield* mountScene(box("root", { width: W, height: H, background: "#e0e0e0" }, node))
            const want = yield* freshPaint
            const ctx = host.surface.context
            // Thin strips across every column and every row: a clip edge on every pixel of every edge.
            const strips: Array<Rect.Rect> = []
            for (let x = 0; x < 80; x++)
              for (const width of [1, 3]) strips.push({ x, y: 0, width, height: H }, { x, y: 12, width, height: 5 })
            for (let y = 0; y < H; y++)
              for (const height of [1, 2]) strips.push({ x: 0, y, width: W, height }, { x: 30, y, width: 7, height })
            for (const strip of strips) {
              Paint.repaint(ctx, host.root, strip, raster)
              const got = yield* host.snapshot
              assert.isTrue(
                got.every((v, i) => v === want[i]),
                `${name}: a repaint of ${strip.width} × ${strip.height} at ${strip.x}, ${strip.y} changes pixels`,
              )
            }
          }),
        )
    }).pipe(Effect.provide(layer(W, H))),
  )
})

describe("visibility", () => {
  it.live("hidden keeps its room but paints and hits nothing; a child can show again", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const page = (visibility?: "hidden" | "visible") =>
        box(
          "root",
          { width: W, height: H, alignItems: "flex-start" },
          box(
            "card",
            { width: 60, height: 30, padding: 5, background: "#ff0000", visibility },
            text("hidden", { width: 20, height: 20 }, "a"),
            text(
              "shown",
              {
                position: "absolute",
                left: 30,
                top: 5,
                width: 20,
                height: 20,
                background: "#0000ff",
                visibility: "visible",
              },
              "b",
            ),
          ),
          text("after", { width: 20, height: 20 }, "c"),
        )
      const scene = yield* mountScene(page())
      const at = (x: number, y: number) => Effect.map(host.snapshot, (s) => pixel(s, W, x, y))
      assert.deepStrictEqual(yield* at(2, 2), red)
      const [frame] = yield* scene.set(page("hidden"))
      assert.isTrue(covered(frame!.damage, { x: 0, y: 0, width: 60, height: 30 }))
      assert.deepStrictEqual(yield* at(2, 2), clear)
      assert.deepStrictEqual(yield* at(48, 22), blue, "the child set visible again")
      assert.deepStrictEqual(scene.at(1).box!.y, 30, "the room is kept")
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      for (const [x, y] of [
        [10, 10],
        [2, 2],
        [35, 10],
      ] as const) {
        host.pointer("down", x, y)
        host.pointer("up", x, y)
      }
      yield* scene.next
      assert.deepStrictEqual(scene.root.model()?.clicks, ["shown"], "hidden elements aren't hit")
      yield* scene.set(page())
      assert.deepStrictEqual(yield* at(2, 2), red)
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})

describe("gradients", () => {
  const stops: ReadonlyArray<readonly [number, string]> = [
    [0, "#ff0000"],
    [1, "#0000ff"],
  ]
  const near = (p: ReadonlyArray<number | undefined>, want: ReadonlyArray<number>, by = 20) =>
    want.every((v, i) => Math.abs((p[i] ?? 0) - v) <= by)

  it.live("radial: the first stop at the centre, the last at the farthest corner, or a circle of a radius", () =>
    Effect.gen(function* () {
      const at = yield* paint(box("b", { width: 60, height: 40, background: { type: "radial", stops } }))
      assert.isTrue(near(at(30, 20), red), "centre")
      assert.isTrue(near(at(0, 0), blue, 40), "corner")
      const circle = yield* paint(
        box("b", {
          width: 60,
          height: 40,
          background: { type: "radial", shape: "circle", size: 10, at: [0, 0], stops },
        }),
      )
      assert.isTrue(near(circle(0, 0), red, 40))
      assert.deepStrictEqual(circle(30, 30), blue, "past the radius: the last stop")
      // closest-side: the ellipse reaches the sides, so the middle of the left side is the last stop.
      const side = yield* paint(
        box("b", { width: 60, height: 40, background: { type: "radial", size: "closest-side", stops } }),
      )
      assert.isTrue(near(side(0, 20), blue, 30))
      assert.isTrue(near(side(30, 1), blue, 40))
    }),
  )

  it.live("conic: turns clockwise from the top, from `from`, around `at`", () =>
    Effect.gen(function* () {
      const at = yield* paint(box("b", { width: 60, height: 40, background: { type: "conic", stops } }))
      // Just right of 12 o'clock is the start, just left of it the end; 6 o'clock half way.
      assert.isTrue(near(at(32, 2), red, 30))
      assert.isTrue(near(at(28, 2), blue, 30))
      assert.isTrue(near(at(30, 38), [128, 0, 128, 255], 30))
      const turned = yield* paint(box("b", { width: 60, height: 40, background: { type: "conic", from: 180, stops } }))
      assert.isTrue(near(turned(28, 38), red, 30), "starts at 6 o'clock")
    }),
  )
})

describe("box shadows", () => {
  it.live("an outer shadow paints outside the box, offset, spread and blurred; never under it", () =>
    Effect.gen(function* () {
      const shadowed = (shadow: Record<string, unknown>, style: BoxStyle = {}) =>
        paint(
          box(
            "pad",
            { padding: 15 },
            box("b", {
              width: 40,
              height: 20,
              background: "rgba(255, 0, 0, 0.5)",
              boxShadow: [{ color: "#000000", ...shadow } as never],
              ...style,
            }),
          ),
        )
      // The box is at 15, 15, 40 × 20.
      const hard = yield* shadowed({ offsetX: 0, offsetY: 8 })
      assert.deepStrictEqual(hard(30, 40), [0, 0, 0, 255], "below the box")
      assert.deepStrictEqual(hard(30, 42), [0, 0, 0, 255])
      assert.deepStrictEqual(hard(30, 43), clear)
      assert.deepStrictEqual(hard(30, 12), clear, "nothing above")
      assert.deepStrictEqual(hard(30, 20), [255, 0, 0, 128], "nothing under the box, as CSS")
      const spread = yield* shadowed({ offsetX: 0, offsetY: 0, spread: 3 })
      assert.deepStrictEqual([spread(12, 25), spread(11, 25)], [[0, 0, 0, 255], clear])
      const blurred = yield* shadowed({ offsetX: 0, offsetY: 0, blur: 8 })
      const fade = [14, 11, 8, 5].map((x) => alpha(blurred(x, 25)))
      assert.isTrue(
        fade.every((a, i) => i === 0 || a < fade[i - 1]!),
        `fades out: ${fade}`,
      )
      assert.isTrue(fade[0]! > 64 && fade[0]! < 255)
      assert.deepStrictEqual(blurred(0, 25), clear)
      // Several: the first on top.
      const two = yield* shadowed(
        { offsetX: 0, offsetY: 6 },
        {
          boxShadow: [
            { offsetX: 0, offsetY: 6, color: "#00ff00" },
            { offsetX: 0, offsetY: 10, color: "#0000ff" },
          ],
        },
      )
      assert.deepStrictEqual(two(30, 38), [0, 255, 0, 255])
      assert.deepStrictEqual(two(30, 43), blue)
      assert.deepStrictEqual(two(30, 45), clear)
      // Rounded: the shadow follows the corners.
      const rounded = yield* shadowed({ offsetX: 0, offsetY: 0, spread: 4 }, { borderRadius: 10 })
      assert.deepStrictEqual(rounded(12, 25), [0, 0, 0, 255])
      assert.deepStrictEqual(rounded(12, 12), clear)
    }),
  )

  it.live("an inset shadow darkens the inside of the padding box, under the border", () =>
    Effect.gen(function* () {
      const at = yield* paint(
        box("b", {
          width: 60,
          height: 40,
          background: "#ffffff",
          borderWidth: 2,
          borderColor: "#ff0000",
          boxShadow: [{ offsetX: 0, offsetY: 6, color: "#000000", inset: true }],
        }),
      )
      assert.deepStrictEqual(at(30, 1), red, "the border")
      assert.deepStrictEqual(at(30, 4), [0, 0, 0, 255], "the shadow under the top edge")
      assert.deepStrictEqual(at(30, 7), [0, 0, 0, 255])
      assert.deepStrictEqual(at(30, 8), [255, 255, 255, 255])
      assert.deepStrictEqual(at(30, 36), [255, 255, 255, 255], "none at the bottom")
      assert.deepStrictEqual(at(30, 45), clear, "nothing outside")
    }),
  )

  it.live("paint bounds: moving, resizing and restyling a shadowed box damages its old and new shadow", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const page = (left: number, width: number, shadow: Record<string, unknown>) =>
        box(
          "root",
          { width: 200, height: 100, background: "#ffffff" },
          box("b", {
            position: "absolute",
            left,
            top: 30,
            width,
            height: 20,
            background: "#ff0000",
            boxShadow: [{ color: "#000000", ...shadow } as never],
          }),
          box("still", { position: "absolute", left: 180, top: 0, width: 10, height: 10, background: "#00ff00" }),
        )
      const blur = { offsetX: 4, offsetY: 6, blur: 5, spread: 2 }
      const scene = yield* mountScene(page(20, 40, blur))
      const element = scene.at(0)
      // Grown by spread and twice the blur, shifted by the offset.
      const reach = 2 + 2 * 5
      // The box at 20, 30, 40 × 20; each side less or more the offset, which only moves the shadow.
      assert.deepStrictEqual(element.paintBounds, {
        x: 20 - (reach - 4),
        y: 30 - (reach - 6),
        width: 40 + (reach - 4) + (reach + 4),
        height: 20 + (reach - 6) + (reach + 6),
      })
      const steps: ReadonlyArray<[number, number, Record<string, unknown>]> = [
        [90, 40, blur],
        [90, 70, blur],
        [90, 70, { offsetX: -8, offsetY: -8, blur: 0 }],
        [90, 70, { offsetX: 0, offsetY: 0, blur: 1 }],
      ]
      for (const [left, width, shadow] of steps) {
        const before = element.paintBounds!
        const [frame] = yield* scene.set(page(left, width, shadow))
        const after = element.paintBounds!
        assert.deepStrictEqual(after, Paint.paintBounds(element, element.box!))
        assert.isTrue(
          covered(frame!.damage, Rect.intersection(before, { x: 0, y: 0, width: 200, height: 100 })),
          "old shadow",
        )
        assert.isTrue(covered(frame!.damage, after), "new shadow")
        assert.isFalse(frame!.damage.some((d) => Rect.intersects(d, { x: 180, y: 0, width: 10, height: 10 })))
        assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
        assert.deepStrictEqual(yield* freshLayout, [])
      }
      // Removing it damages where its shadow was.
      const before = element.paintBounds!
      const [frame] = yield* scene.set(box("root", { width: 200, height: 100, background: "#ffffff" }))
      assert.isTrue(covered(frame!.damage, before))
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(200, 100))),
  )

  it.live("a shadow restyled past its parent's bounds is still painted when a later repaint only touches it", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const page = (shadow: boolean, under: string) =>
        box(
          "root",
          { width: W, height: H, background: "#ffffff" },
          // Painted first, under the shadow; repainting it repaints the shadow over it.
          box("under", { position: "absolute", left: 60, top: 10, width: 20, height: 20, background: under }),
          box(
            "parent",
            { position: "absolute", left: 10, top: 10, width: 20, height: 20 },
            box("c", {
              width: 20,
              height: 20,
              background: "#ff0000",
              boxShadow: shadow ? [{ offsetX: 50, offsetY: 0, color: "rgba(0, 0, 0, 0.5)" }] : undefined,
            }),
          ),
        )
      const scene = yield* mountScene(page(false, "#00ff00"))
      // Paint only: no layout runs, so the parent's bounds must grow with its child's shadow.
      yield* scene.set(page(true, "#00ff00"))
      yield* scene.set(page(true, "#0000ff"))
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
      const [r, g, b] = pixel(yield* host.snapshot, W, 70, 20)
      assert.deepStrictEqual([r, g], [0, 0])
      assert.closeTo(b!, 128, 1, "half-black shadow over blue")
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("the blur never reaches past the paint bounds (Skia's reach, measured, is under twice the blur)", () =>
    Effect.gen(function* () {
      for (const blur of [1, 2.5, 4, 8, 16]) {
        const { host } = yield* mountScene(
          box(
            "root",
            { width: 200, height: 200 },
            box("b", {
              position: "absolute",
              left: 80,
              top: 80,
              width: 40,
              height: 40,
              boxShadow: [{ offsetX: 0, offsetY: 0, blur, color: "#000000" }],
            }),
          ),
        )
        const snapshot = yield* host.snapshot
        let reach = 0
        for (let x = 0; x < 80; x++) if (alpha(pixel(snapshot, 200, x, 100)) > 0) reach = Math.max(reach, 80 - x)
        assert.isAbove(reach, 0)
        assert.isAtMost(reach, 2 * blur, `blur ${blur} reaches ${reach}`)
      }
    }).pipe(Effect.scoped, Effect.provide(layer(200, 200))),
  )
})

describe("text effects", () => {
  const bands = (at: (x: number, y: number) => ReadonlyArray<number | undefined>, x0: number, x1: number) => {
    const rows: Array<number> = []
    for (let y = 0; y < H; y++) {
      let all = true
      for (let x = x0; x < x1; x++) if (alpha(at(x, y)) < 128) all = false
      if (all) rows.push(y)
    }
    return rows
  }

  it.live("underline and line-through run the whole line, gaps between words too, from the font's metrics", () =>
    Effect.gen(function* () {
      const plain = yield* paint(text("t", { fontSize: 20 }, "ab  cd"))
      assert.deepStrictEqual(bands(plain, 2, 50), [], "no full-width row without a decoration")
      const under = yield* paint(text("t", { fontSize: 20, textDecoration: "underline" }, "ab  cd"))
      const through = yield* paint(text("t", { fontSize: 20, textDecoration: "line-through" }, "ab  cd"))
      const u = bands(under, 2, 50)
      const t = bands(through, 2, 50)
      assert.isAbove(u.length, 0)
      assert.isAbove(t.length, 0)
      // DejaVu at 20 px in a 25 px line: the baseline is near 17; the underline below it, the line-through above.
      assert.isAbove(u[0]!, 17)
      assert.isTrue(t[0]! > 6 && t.at(-1)! < 15, `line-through at ${t}`)
      const colored = yield* paint(
        text(
          "t",
          { fontSize: 20, color: "#000000", textDecoration: "underline", textDecorationColor: "#ff0000" },
          "ab  cd",
        ),
      )
      assert.deepStrictEqual(colored(20, u[0]!), red)
    }),
  )

  it.live("a decoration below a tight line box grows the paint bounds, and is repainted with it", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const page = (color: string) =>
        box(
          "root",
          { width: W, height: H, padding: 10, alignItems: "flex-start", background: "#ffffff" },
          text(
            "t",
            {
              fontSize: 20,
              lineHeight: "8px",
              color: "#000000",
              textDecoration: "underline",
              textDecorationColor: color,
            },
            "Hello",
          ),
        )
      const scene = yield* mountScene(page("#ff0000"))
      const t = scene.at(0)
      assert.strictEqual(t.box!.height, 8)
      assert.isAbove(t.paintBounds!.y + t.paintBounds!.height, t.box!.y + t.box!.height)
      // The underline is under the line box: its pixels are outside the box, inside the paint bounds.
      const underline = (rgba: Uint8ClampedArray) => {
        const rows: Array<number> = []
        for (let y = t.box!.y + t.box!.height; y < H; y++)
          if (pixel(rgba, W, 20, y)[1] === 0 && pixel(rgba, W, 20, y)[0]! > 200) rows.push(y)
        return rows
      }
      const rows = underline(yield* host.snapshot)
      assert.isAbove(rows.length, 0)
      assert.isBelow(rows.at(-1)!, t.paintBounds!.y + t.paintBounds!.height)
      const [frame] = yield* scene.set(page("#00ff00"))
      assert.isTrue(covered(frame!.damage, t.paintBounds!))
      assert.deepStrictEqual(underline(yield* host.snapshot), [], "the old colour is repainted")
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )

  it.live("each wrapped line is decorated, as wide as its own text", () =>
    Effect.gen(function* () {
      const at = yield* paint(text("t", { fontSize: 14, width: 60, textDecoration: "underline" }, "one two three four"))
      const rows = (x: number) => {
        let n = 0
        for (let y = 0; y < H; y++)
          if (alpha(at(x, y)) > 200 && alpha(at(x + 1, y)) > 200 && alpha(at(x + 2, y)) > 200) n++
        return n
      }
      assert.isAtLeast(rows(2), 2, "an underline on several lines")
    }),
  )

  it.live("a text shadow paints the glyphs offset, under them, and grows the paint bounds", () =>
    Effect.gen(function* () {
      const host = yield* CanvasHost
      const scene = yield* mountScene(
        box(
          "root",
          { width: W, height: H, padding: 10 },
          text(
            "t",
            { fontSize: 20, color: "#ff0000", textShadow: [{ offsetX: 0, offsetY: 15, color: "#0000ff" }] },
            "H",
          ),
        ),
      )
      const snapshot = yield* host.snapshot
      const t = scene.at(0)
      assert.deepStrictEqual(t.paintBounds, { ...t.box!, height: t.box!.height + 15 })
      let shadow = 0
      for (let y = t.box!.y + t.box!.height; y < t.box!.y + t.box!.height + 15; y++)
        for (let x = 0; x < W; x++) if (pixel(snapshot, W, x, y)[2]! > 200) shadow++
      assert.isAbove(shadow, 10, "blue shadow below the box")
      assert.deepStrictEqual(snapshot, yield* freshPaint)
      // Moving it damages the old shadow too.
      const before = t.paintBounds!
      const [frame] = yield* scene.set(
        box(
          "root",
          { width: W, height: H, padding: 10, alignItems: "flex-end" },
          text(
            "t",
            { fontSize: 20, color: "#ff0000", textShadow: [{ offsetX: 0, offsetY: 15, color: "#0000ff" }] },
            "H",
          ),
        ),
      )
      assert.isTrue(covered(frame!.damage, before) && covered(frame!.damage, t.paintBounds!))
      assert.deepStrictEqual(yield* host.snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H))),
  )
})

describe("objectPosition", () => {
  /** A 6 × 4 sprite: red on the left half, blue on the right. */
  const sprite = Effect.gen(function* () {
    const surface = (yield* Graphics).make(6, 4)
    surface.context.fillStyle = "#ff0000"
    surface.context.fillRect(0, 0, 3, 4)
    surface.context.fillStyle = "#0000ff"
    surface.context.fillRect(3, 0, 3, 4)
    return surface.canvas
  }).pipe(Effect.provide(layer(1, 1)))

  it.live("places a covering or contained image in its box, by pixels or percentages", () =>
    Effect.gen(function* () {
      const src = (yield* sprite) as never
      // Covering 40 × 40, the image is 60 × 40: red is 30 px wide, 20 left of the box when centred.
      const cover = (objectPosition?: readonly [number | `${number}%`, number | `${number}%`]) =>
        paint(image("i", { width: 40, height: 40, src, fit: "cover", objectPosition }))
      const redUntil = (at: (x: number, y: number) => ReadonlyArray<number | undefined>) => {
        let x = 0
        // The image is scaled smoothly: red ends where it stops outweighing blue.
        while (x < 40 && at(x, 20)[0]! > at(x, 20)[2]!) x++
        return x
      }
      assert.strictEqual(redUntil(yield* cover()), 20)
      assert.strictEqual(redUntil(yield* cover([0, 0])), 30)
      assert.strictEqual(redUntil(yield* cover(["100%", 0])), 10)
      assert.strictEqual(redUntil(yield* cover([-5, 0])), 25)
      assert.strictEqual(redUntil(yield* cover(["25%", "50%"])), 25)
      // Contained in 40 × 40, it is 40 × 26.67: at the top, or the bottom.
      const top = yield* paint(image("i", { width: 40, height: 40, src, fit: "contain", objectPosition: ["50%", 0] }))
      assert.deepStrictEqual([top(5, 1), top(5, 38)], [red, clear])
      const bottom = yield* paint(
        image("i", { width: 40, height: 40, src, fit: "contain", objectPosition: [0, "100%"] }),
      )
      assert.deepStrictEqual([bottom(5, 1), bottom(5, 38)], [clear, red])
    }),
  )
})
