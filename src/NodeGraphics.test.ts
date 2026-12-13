import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
// @effect-diagnostics-next-line nodeBuiltinImport:off -- reads the bundled font files.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { layer as canvasLayer } from "./CanvasHost.ts"
import * as NodeGraphics from "./NodeGraphics.ts"
import { freshPaint, mountScene } from "./testing/Harness.ts"
import { box, text } from "./testing/Scene.ts"

const font = (file: string) => fileURLToPath(new URL(`../fonts/${file}`, import.meta.url))
const regular = font("DejaVuSans.ttf")
const bold = font("DejaVuSans-Bold.ttf")

const W = 200
const H = 30

/** Paints `Hello world` in `family` at `fontWeight` and returns its pixels and the text's width. */
const hello = (fonts: ReadonlyArray<NodeGraphics.FontFile>, family: string, fontWeight: "normal" | "bold") =>
  Effect.gen(function* () {
    const { host, at } = yield* mountScene(
      box(
        "root",
        { width: W, height: H, alignItems: "flex-start" },
        text("t", { fontFamily: family, fontSize: 20, fontWeight }, "Hello world"),
      ),
    )
    const snapshot = yield* host.snapshot
    assert.deepStrictEqual(snapshot, yield* freshPaint)
    return { pixels: snapshot, width: at(0).box!.width }
  }).pipe(
    Effect.scoped,
    Effect.provide(
      canvasLayer({ width: W, height: H, maxFps: Infinity }).pipe(Layer.provideMerge(NodeGraphics.layer({ fonts }))),
    ),
  )

describe("NodeGraphics fonts", () => {
  it("reads a font file's weight and style from its OS/2 table", () => {
    assert.deepStrictEqual(NodeGraphics.faceOf(readFileSync(regular)), { weight: 400, style: "normal" })
    assert.deepStrictEqual(NodeGraphics.faceOf(readFileSync(bold)), { weight: 700, style: "normal" })
    assert.strictEqual(NodeGraphics.faceOf(new Uint8Array(8)), undefined)
  })

  it.live("several weights of one family each draw with their own file, in any order", () =>
    Effect.gen(function* () {
      // Each file alone under a family of its own: what its weight must look like.
      const onlyRegular = yield* hello([{ path: regular, family: "Only Regular" }], "Only Regular", "normal")
      const onlyBold = yield* hello([{ path: bold, family: "Only Bold" }], "Only Bold", "bold")
      assert.isAbove(onlyBold.width, onlyRegular.width, "the bold face is wider")
      for (const [family, files] of [
        ["Pair A", [regular, bold]],
        ["Pair B", [bold, regular]],
      ] as const) {
        const fonts = files.map((path) => ({ path, family }))
        const normal = yield* hello(fonts, family, "normal")
        const heavy = yield* hello(fonts, family, "bold")
        assert.strictEqual(normal.width, onlyRegular.width, `${family}: normal is the regular face's width`)
        assert.strictEqual(heavy.width, onlyBold.width, `${family}: bold is the bold face's width`)
        assert.deepStrictEqual(normal.pixels, onlyRegular.pixels, `${family}: normal draws the regular face`)
        assert.deepStrictEqual(heavy.pixels, onlyBold.pixels, `${family}: bold draws the bold face`)
      }
    }),
  )

  it.live("a weight given with the file wins over the file's own", () =>
    Effect.gen(function* () {
      const onlyRegular = yield* hello([{ path: regular, family: "Solo" }], "Solo", "normal")
      // The regular file declared bold: a bold request finds it, not the bold file registered as normal.
      const fonts = [
        { path: regular, family: "Swapped", weight: 700 },
        { path: bold, family: "Swapped", weight: 400 },
      ]
      const heavy = yield* hello(fonts, "Swapped", "bold")
      assert.deepStrictEqual(heavy.pixels, onlyRegular.pixels)
    }),
  )
})
