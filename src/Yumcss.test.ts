/**
 * yumcss styles on a real host: plain CSS through `yumcss/canvas`'s
 * `createCss` into its canvas paint format, read by `fromPaintStyle`, painted
 * by Skia (`NodeGraphics`). Asserts the mapping, then pixels and Yoga boxes:
 *
 * - token colours, a border, a gradient's ends, Yoga lengths and padding;
 * - `_hover` / `_active` after pointer input, and the click still landing;
 * - a shadow outside the box, dashed gaps, uppercase measured in capitals,
 *   per-corner radii;
 * - logical padding, row and column gaps, `z-index`, line heights and `em`
 *   letter spacing;
 * - the scene yumcss's Konva example paints, for a side-by-side screenshot.
 *
 * `YUMCSS_SCREENSHOTS=1` writes the frames to `docs/yumcss/`.
 */
import { NodeServices } from "@effect/platform-node"
import { Config, Effect, FileSystem, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { createCss } from "yumcss/canvas"
import { describe, expect, it } from "@effect/vitest"
import * as Canvas from "./Canvas.ts"
import * as CanvasHost from "./CanvasHost.ts"
import { layer } from "./testing/Harness.ts"
import { adapter, fromPaintStyle, fromPaintStyles } from "./Yumcss.ts"

const css = createCss()
type Host = CanvasHost.CanvasHost["Service"]
type HostElement = Host["root"]
type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Mounts what `mounting` mounts on a `width` × `height` host, paints it, then runs `body`. */
const render = <A, E, R>(
  mounting: Effect.Effect<unknown, never, R>,
  width: number,
  height: number,
  body: (host: Host) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const host = yield* CanvasHost.CanvasHost
    yield* mounting
    yield* host.flush
    return yield* body(host)
  }).pipe(Effect.scoped, Effect.provide(layer(width, height)))

const childElements = (element: HostElement): HostElement[] =>
  element.children.filter((child): child is HostElement => child._tag === "Element")

const boxOf = (element: HostElement | undefined): Box => ({ ...element!.box! })

const rgbaAt = (rgba: Uint8ClampedArray, width: number, x: number, y: number) => {
  const at = (Math.floor(y) * width + Math.floor(x)) * 4
  return [rgba[at], rgba[at + 1], rgba[at + 2], rgba[at + 3]]
}

const hex = (color: string) => {
  const value = Number.parseInt(color.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255, 255]
}

/** With `YUMCSS_SCREENSHOTS=1`, writes `png` to `docs/yumcss/{name}`. */
const screenshot = Effect.fnUntraced(
  function* (name: string, png: Uint8Array) {
    if (!(yield* Config.Boolean("YUMCSS_SCREENSHOTS").pipe(Config.withDefault(false)))) return
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory("docs/yumcss", { recursive: true })
    yield* fs.writeFile(`docs/yumcss/${name}`, png)
  },
  Effect.provide(NodeServices.layer),
  Effect.orDie,
)

describe("fromPaintStyle", () => {
  it("renames what differs and keeps the rest; layout spreads to Yoga's props", () => {
    expect(
      fromPaintStyle(
        css({
          backgroundColor: "#3b82f6",
          padding: "8px 16px",
          borderRadius: "6px 0",
          border: "1px dashed #fff",
          boxShadow: "0 4px 12px rgb(0 0 0 / 0.3), inset 0 0 0 1px red",
          lineHeight: "1.5",
          letterSpacing: "0.05em",
          textShadow: "0 1px 2px black",
          objectFit: "cover",
          _hover: { backgroundColor: "#2563eb", boxShadow: "none" },
        }),
      ),
    ).toEqual({
      background: "#3b82f6",
      borderRadius: [6, 0, 6, 0],
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: "#fff",
      boxShadow: [
        { offsetX: 0, offsetY: 4, blur: 12, spread: 0, color: "rgb(0 0 0 / 0.3)", inset: false },
        { offsetX: 0, offsetY: 0, blur: 0, spread: 1, color: "red", inset: true },
      ],
      lineHeight: 1.5,
      letterSpacing: "0.05em",
      textShadow: [{ offsetX: 0, offsetY: 1, blur: 2, color: "black" }],
      fit: "cover",
      paddingTop: 8,
      paddingRight: 16,
      paddingBottom: 8,
      paddingLeft: 16,
      hover: { background: "#2563eb", boxShadow: [] },
    })
  })

  it("gradients, pixel line heights and the ellipsis", () => {
    expect(fromPaintStyle(css({ background: "linear-gradient(90deg, red, blue 80%)" }))).toEqual({
      background: {
        angle: 90,
        stops: [
          [0, "red"],
          [0.8, "blue"],
        ],
      },
    })
    expect(fromPaintStyle(css({ background: "radial-gradient(circle at top left, red, blue)" }))).toEqual({
      background: {
        type: "radial",
        shape: "circle",
        size: "farthest-corner",
        at: ["0%", "0%"],
        stops: [
          [0, "red"],
          [1, "blue"],
        ],
      },
    })
    expect(fromPaintStyle(css({ background: "conic-gradient(from 90deg, red, blue)" }))).toEqual({
      background: {
        type: "conic",
        from: 90,
        at: ["50%", "50%"],
        stops: [
          [0, "red"],
          [1, "blue"],
        ],
      },
    })
    expect(fromPaintStyle(css({ lineHeight: "20px", fontWeight: "bold" }))).toEqual({
      lineHeight: "20px",
      fontWeight: 700,
    })
    expect(fromPaintStyle(css({ whiteSpace: "nowrap", textOverflow: "ellipsis" }))).toEqual({
      whiteSpace: "nowrap",
      maxLines: 1,
    })
    expect(fromPaintStyle(css({ textOverflow: "ellipsis", lineClamp: "3" })).maxLines).toBe(3)
  })

  it("fromPaintStyles reads every style css.create made, and wraps its style functions", () => {
    const made = css.create({
      plain: { color: "red", _hover: { color: "blue" } },
      fill: (percent: number) => ({ width: `${percent}%`, backgroundColor: "#00ff00" }),
    })
    const s = fromPaintStyles(made)
    expect(s.plain).toEqual({ color: "red", hover: { color: "blue" } })
    expect(s.fill(40)).toEqual({ width: "40%", background: "#00ff00" })
    expect(s.fill(40)).toEqual(fromPaintStyle(made.fill(40)))
  })

  it("is a yumcss canvas adapter for the format it reads", () => {
    expect(adapter.capabilities.format).toBe("yumcss.canvas-paint/1")
    expect(adapter.toNative(css({ color: "red" }))).toEqual({ color: "red" })
  })
})

describe("a card styled by yumcss", () => {
  const styles = css.create({
    card: {
      display: "flex",
      flexDirection: "column",
      gap: "12px",
      width: "320px",
      height: "160px",
      padding: "16px",
      borderRadius: "8px",
      backgroundColor: "#111827",
    },
    title: { color: "#ffffff", fontSize: "18px", fontWeight: "700" },
    button: {
      display: "flex",
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      padding: "8px 16px",
      borderRadius: "6px",
      border: "1px solid #63b3ed",
      backgroundColor: "#3182ce",
      _hover: { backgroundColor: "#2b6cb0" },
      _active: { backgroundColor: "#2a4365" },
    },
    label: { color: "#ffffff", fontSize: "14px", fontWeight: "600" },
    meter: { height: "8px", borderRadius: "9999px", background: "linear-gradient(135deg, #3182ce, #E53E3E)" },
  })
  const s = {
    card: fromPaintStyle(styles.card),
    title: fromPaintStyle(styles.title),
    button: fromPaintStyle(styles.button),
    label: fromPaintStyle(styles.label),
    meter: fromPaintStyle(styles.meter),
  }
  const Message = UiSchema.TaggedEnum({ Pressed: {} })
  const App = Canvas.component({ name: "App", model: Schema.Int, message: Message }).make({
    init: () => 0,
    update: { Pressed: ($) => $.set($.model + 1) },
    view: (h, presses) =>
      h.box.style(s.card).children(
        h.text.style(s.title).children("yumcss → canvas"),
        h.box
          .style(s.button)
          .on("click", Message.Pressed())
          .children(h.text.style(s.label).children(`Pressed ${presses}×`)),
        h.box.style(s.meter),
      ),
  })
  const WIDTH = 320
  const run = <A, E>(body: (host: Host) => Effect.Effect<A, E>) => render(CanvasHost.mount(App, {}), WIDTH, 160, body)
  const boxes = (host: Host) => {
    const [card] = childElements(host.root)
    const [, button, meter] = childElements(card!)
    return { card: boxOf(card), button: boxOf(button), meter: boxOf(meter) }
  }
  const pixel = (rgba: Uint8ClampedArray, x: number, y: number) => rgbaAt(rgba, WIDTH, x, y)
  const labelOf = (root: HostElement): string | undefined => {
    const texts: string[] = []
    const walk = (element: HostElement) => {
      for (const child of element.children)
        if (child._tag === "Text") texts.push(child.text)
        else walk(child)
    }
    walk(root)
    return texts.find((text) => text.startsWith("Pressed"))
  }

  it.live("pixel lengths and padding land in the Yoga layout", () =>
    Effect.gen(function* () {
      const { card, button, meter } = yield* run((host) => Effect.succeed(boxes(host)))
      expect(card).toEqual({ x: 0, y: 0, width: 320, height: 160 })
      expect(button.x).toBe(16)
      expect(button.width).toBe(320 - 2 * 16)
      expect(meter.height).toBe(8)
      expect(meter.width).toBe(288)
    }),
  )

  it.live("colours, the border, the gradient's ends and the radius are what Skia paints", () =>
    Effect.gen(function* () {
      const { rgba, found, png } = yield* run((host) =>
        Effect.gen(function* () {
          return { rgba: yield* host.snapshot, found: boxes(host), png: yield* host.png }
        }),
      )
      yield* screenshot("card.png", png)
      const { card, button, meter } = found
      expect(pixel(rgba, card.x + 8, card.y + card.height / 2)).toEqual(hex("#111827"))
      expect(pixel(rgba, button.x + 8, button.y + button.height / 2)).toEqual(hex("#3182ce"))
      expect(pixel(rgba, button.x + button.width / 2, button.y)).toEqual(hex("#63b3ed"))
      const start = pixel(rgba, meter.x + 4, meter.y + 4)
      const end = pixel(rgba, meter.x + meter.width - 4, meter.y + 4)
      expect(start[2]).toBeGreaterThan(start[0]!)
      expect(end[0]).toBeGreaterThan(end[2]!)
      expect(rgba[3]).toBe(0)
      expect(rgba[(8 * WIDTH + 8) * 4 + 3]).toBe(255)
    }),
  )

  it.live("hover under the pointer, active while pressed, and back", () =>
    Effect.gen(function* () {
      const result = yield* run((host) =>
        Effect.gen(function* () {
          const { button } = boxes(host)
          const x = button.x + 8
          const y = button.y + button.height / 2
          const rest = pixel(yield* host.snapshot, x, y)
          host.pointer("move", x, y)
          yield* host.flush
          const hovered = pixel(yield* host.snapshot, x, y)
          const hoverPng = yield* host.png
          host.pointer("down", x, y)
          yield* host.flush
          const pressed = pixel(yield* host.snapshot, x, y)
          host.pointer("up", x, y)
          yield* host.flush
          const released = pixel(yield* host.snapshot, x, y)
          host.pointer("leave", x, y)
          yield* host.flush
          const left = pixel(yield* host.snapshot, x, y)
          return { rest, hovered, pressed, released, left, hoverPng }
        }),
      )
      yield* screenshot("card-hover.png", result.hoverPng)
      expect(result.rest).toEqual(hex("#3182ce"))
      expect(result.hovered).toEqual(hex("#2b6cb0"))
      expect(result.pressed).toEqual(hex("#2a4365"))
      expect(result.released).toEqual(hex("#2b6cb0"))
      expect(result.left).toEqual(hex("#3182ce"))
    }),
  )

  it.live("the click reaches the component", () =>
    Effect.gen(function* () {
      const label = yield* run((host) =>
        Effect.gen(function* () {
          const { button } = boxes(host)
          const x = button.x + 8
          const y = button.y + button.height / 2
          host.pointer("down", x, y)
          host.pointer("up", x, y)
          for (let tick = 0; tick < 50 && labelOf(host.root) === "Pressed 0×"; tick++) {
            yield* Effect.yieldNow
            yield* host.flush
          }
          return labelOf(host.root)
        }),
      )
      expect(label).toBe("Pressed 1×")
    }),
  )
})

describe("paint effects from CSS", () => {
  const WIDTH = 240
  const styles = css.create({
    page: { width: "240px", height: "120px", alignItems: "flex-start", backgroundColor: "#ffffff" },
    shadowed: {
      position: "absolute",
      left: "20px",
      top: "20px",
      width: "40px",
      height: "30px",
      backgroundColor: "#3182ce",
      boxShadow: "0 10px 0 0 #E53E3E",
    },
    dashed: {
      position: "absolute",
      left: "80px",
      top: "20px",
      width: "60px",
      height: "30px",
      border: "2px dashed #111827",
    },
    solid: {
      position: "absolute",
      left: "80px",
      top: "70px",
      width: "60px",
      height: "30px",
      border: "2px solid #111827",
    },
    corners: {
      position: "absolute",
      left: "160px",
      top: "20px",
      width: "60px",
      height: "60px",
      backgroundColor: "#111827",
      borderRadius: "0 20px 0 20px",
    },
    label: (transform: "none" | "uppercase") => ({
      position: "absolute",
      left: "20px",
      top: "80px",
      fontSize: "16px",
      color: "#111827",
      textTransform: transform,
    }),
  })
  const make = (upper: boolean) =>
    Canvas.component({ name: "Effects", model: Schema.Null, message: UiSchema.TaggedEnum({ Noop: {} }) }).make({
      init: () => null,
      update: { Noop: ($) => $.set(null) },
      view: (h) =>
        h.box
          .style(fromPaintStyle(styles.page))
          .children(
            h.box.style(fromPaintStyle(styles.shadowed)),
            h.box.style(fromPaintStyle(styles.dashed)),
            h.box.style(fromPaintStyle(styles.solid)),
            h.box.style(fromPaintStyle(styles.corners)),
            h.text.style(fromPaintStyle(styles.label(upper ? "uppercase" : "none"))).children("status ok"),
          ),
    })
  const paint = (upper: boolean) =>
    render(CanvasHost.mount(make(upper), {}), WIDTH, 120, (host) =>
      Effect.gen(function* () {
        const rgba = yield* host.snapshot
        const [page] = childElements(host.root)
        const label = childElements(page!).at(-1)
        return {
          rgba,
          labelWidth: label?.box?.width,
          measure: (text: string) => {
            const context = host.surface.context
            context.font = "normal normal 16px sans-serif"
            return Math.ceil(context.measureText(text).width)
          },
        }
      }),
    )
  const at = (rgba: Uint8ClampedArray, x: number, y: number) => rgbaAt(rgba, WIDTH, x, y)

  it.live("box-shadow paints outside the box, offset by its y", () =>
    Effect.gen(function* () {
      const { rgba } = yield* paint(false)
      expect(at(rgba, 40, 30)).toEqual([49, 130, 206, 255])
      expect(at(rgba, 40, 55)).toEqual([229, 62, 62, 255])
      expect(at(rgba, 40, 59)).toEqual([229, 62, 62, 255])
      expect(at(rgba, 40, 60)).toEqual([255, 255, 255, 255])
      expect(at(rgba, 40, 18)).toEqual([255, 255, 255, 255])
    }),
  )

  it.live("a dashed border leaves gaps a solid one fills", () =>
    Effect.gen(function* () {
      const { rgba } = yield* paint(false)
      const runs = (y: number) => {
        let count = 0
        let inked = false
        for (let x = 80; x < 140; x++) {
          const now = (at(rgba, x, y)[0] ?? 255) < 128
          if (now && !inked) count++
          inked = now
        }
        return count
      }
      expect(runs(70)).toBe(1)
      expect(runs(20)).toBeGreaterThan(3)
    }),
  )

  it.live("uppercase text is measured in capitals", () =>
    Effect.gen(function* () {
      const plain = yield* paint(false)
      const upper = yield* paint(true)
      expect(plain.labelWidth).toBe(plain.measure("status ok"))
      expect(upper.labelWidth).toBe(upper.measure("STATUS OK"))
      expect(upper.labelWidth).toBeGreaterThan(plain.labelWidth!)
    }),
  )

  it.live("four radii cut each corner by its own", () =>
    Effect.gen(function* () {
      const { rgba } = yield* paint(false)
      expect(at(rgba, 160, 20)).toEqual([17, 24, 39, 255])
      expect(at(rgba, 219, 79)).toEqual([17, 24, 39, 255])
      expect(at(rgba, 219, 20)).toEqual([255, 255, 255, 255])
      expect(at(rgba, 160, 79)).toEqual([255, 255, 255, 255])
    }),
  )
})

describe("spacing, stacking and text spacing from CSS", () => {
  const WIDTH = 200
  const tile = fromPaintStyle(css({ backgroundColor: "#3182ce", width: "20px", height: "10px" }))
  const styles = {
    page: fromPaintStyle(css({ width: "200px", height: "160px", alignItems: "flex-start" })),
    // Wrapping row: 3 tiles fit per line of 80 - 2 × 8 px.
    grid: fromPaintStyle(
      css({
        width: "80px",
        padding: "2px",
        paddingInline: "8px",
        paddingBlock: "4px",
        display: "flex",
        flexDirection: "row",
        flexWrap: "wrap",
        gap: "1px",
        columnGap: "2px",
        rowGap: "6px",
      }),
    ),
    row: fromPaintStyle(
      css({
        padding: "2px",
        paddingInline: "8px",
        display: "flex",
        flexDirection: "row",
        gap: "1px",
        columnGap: "2px",
      }),
    ),
    red: fromPaintStyle(
      css({
        backgroundColor: "#E53E3E",
        width: "20px",
        height: "20px",
        zIndex: "1",
        position: "absolute",
        left: "120px",
        top: "0",
      }),
    ),
    blue: fromPaintStyle(
      css({ backgroundColor: "#3182ce", width: "20px", height: "20px", position: "absolute", left: "130px", top: "0" }),
    ),
    plain: fromPaintStyle(css({ fontSize: "16px", color: "#111827" })),
    loose: fromPaintStyle(css({ fontSize: "16px", color: "#111827", lineHeight: "2" })),
    wide: fromPaintStyle(css({ fontSize: "16px", color: "#111827", letterSpacing: "0.1em" })),
  }
  const App = Canvas.component({
    name: "Spacing",
    model: Schema.Null,
    message: UiSchema.TaggedEnum({ Noop: {} }),
  }).make({
    init: () => null,
    update: { Noop: ($) => $.set(null) },
    view: (h) =>
      h.box
        .style(styles.page)
        .children(
          h.box.style(styles.grid).children(...[0, 1, 2, 3].map(() => h.box.style(tile))),
          h.box.style(styles.row).children(h.box.style(tile), h.box.style(tile)),
          h.box.style(styles.red),
          h.box.style(styles.blue),
          h.text.style(styles.plain).children("Spacing"),
          h.text.style(styles.loose).children("Spacing"),
          h.text.style(styles.wide).children("Spacing"),
        ),
  })
  const layout = render(CanvasHost.mount(App, {}), WIDTH, 160, (host) =>
    Effect.gen(function* () {
      const [page] = childElements(host.root)
      const [grid, row, red, blue, plain, loose, wide] = childElements(page!)
      return {
        rgba: yield* host.snapshot,
        tiles: childElements(grid!).map(boxOf),
        grid: boxOf(grid),
        row: boxOf(row),
        red: boxOf(red),
        blue: boxOf(blue),
        plain: boxOf(plain),
        loose: boxOf(loose),
        wide: boxOf(wide),
      }
    }),
  )

  it.live("logical padding and row / column gaps override the shorthands per axis", () =>
    Effect.gen(function* () {
      const { tiles, grid, row } = yield* layout
      expect(row).toMatchObject({ width: 8 + 20 + 2 + 20 + 8, height: 2 + 10 + 2 })
      expect(tiles[0]).toEqual({ x: grid.x + 8, y: grid.y + 4, width: 20, height: 10 })
      expect(tiles[1]!.x - (tiles[0]!.x + 20)).toBe(2)
      expect(tiles[3]!.y - (tiles[0]!.y + 10)).toBe(6)
      expect(grid.height).toBe(4 + 10 + 6 + 10 + 4)
    }),
  )

  it.live("z-index paints an earlier sibling over a later one", () =>
    Effect.gen(function* () {
      const { rgba, red, blue } = yield* layout
      expect(blue.x).toBeLessThan(red.x + red.width)
      expect(rgbaAt(rgba, WIDTH, blue.x + 2, 10)).toEqual(hex("#e53e3e"))
      expect(rgbaAt(rgba, WIDTH, blue.x + 15, 10)).toEqual(hex("#3182ce"))
    }),
  )

  it.live("a unitless line height multiplies the font size; an em letter spacing widens", () =>
    Effect.gen(function* () {
      const { plain, loose, wide } = yield* layout
      expect(plain.height).toBe(20)
      expect(loose.height).toBe(32)
      expect(wide.width - plain.width).toBeGreaterThanOrEqual(Math.floor(7 * 1.6))
      expect(wide.width - plain.width).toBeLessThanOrEqual(Math.ceil(7 * 1.6) + 1)
    }),
  )
})

describe("the scene yumcss's Konva example paints", () => {
  // The same CSS as yumcss's examples/canvas-konva-example/src/styles.ts; the
  // positions are the ones its scene gives Konva's x / y.
  const styles = css.create({
    card: {
      width: "240px",
      height: "120px",
      backgroundColor: "#1e293b",
      borderRadius: "24px 4px",
      border: "4px dashed #f59e0b",
      boxShadow: "0 12px 0 #ef4444",
    },
    title: {
      color: "#ffffff",
      fontFamily: "Inter",
      fontSize: "24px",
      fontWeight: "700",
      lineHeight: "32px",
      letterSpacing: "1px",
    },
    button: {
      width: "120px",
      height: "40px",
      backgroundColor: "#3b82f6",
      borderRadius: "8px",
      boxShadow: "0 4px 0 #0f172a",
      _hover: { backgroundColor: "#2563eb" },
      _active: { backgroundColor: "#1e40af", boxShadow: "none" },
    },
    meter: {
      width: "200px",
      height: "12px",
      borderRadius: "9999px",
      background: "linear-gradient(90deg, #22c55e, #3b82f6)",
    },
  })
  const place = (left: number, top: number) => css({ position: "absolute", left: `${left}px`, top: `${top}px` })
  const at = (style: (typeof styles)[keyof typeof styles], left: number, top: number) =>
    fromPaintStyle({ ...style, layout: { ...style.layout, ...place(left, top).layout } })
  const SIZE = 280
  const Scene = Canvas.component({
    name: "Scene",
    model: Schema.Null,
    message: UiSchema.TaggedEnum({ Noop: {} }),
  }).make({
    init: () => null,
    update: { Noop: ($) => $.set(null) },
    view: (h) =>
      h.box
        .style(fromPaintStyle(css({ width: `${SIZE}px`, height: `${SIZE}px`, backgroundColor: "#ffffff" })))
        .children(
          h.box.style(at(styles.card, 20, 20)),
          h.text.style(at(styles.title, 40, 44)).children("yumcss"),
          h.box.style(at(styles.button, 20, 172)),
          h.box.style(at(styles.meter, 20, 244)),
        ),
  })

  it.live("background, per-corner radii, dashed border inside the box, shadow below, text", () =>
    Effect.gen(function* () {
      const { rgba, png } = yield* render(CanvasHost.mount(Scene, {}), SIZE, SIZE, (host) =>
        Effect.gen(function* () {
          return { rgba: yield* host.snapshot, png: yield* host.png }
        }),
      )
      yield* screenshot("konva-scene.png", png)
      const pixel = (x: number, y: number) => rgbaAt(rgba, SIZE, x, y)
      const near = (actual: ReadonlyArray<number | undefined>, color: string, tolerance = 3) =>
        actual.every((channel, index) => Math.abs(channel! - hex(color)[index]!) <= tolerance)
      expect(pixel(140, 80)).toEqual(hex("#1e293b"))
      expect(pixel(21, 21)).toEqual(hex("#ffffff"))
      expect(pixel(25, 25)).toEqual(hex("#ffffff"))
      const row = Array.from({ length: 160 }, (_, index) => pixel(60 + index, 21))
      expect(row.filter((color) => near(color, "#f59e0b")).length).toBeGreaterThan(60)
      expect(row.filter((color) => near(color, "#1e293b")).length).toBeGreaterThan(60)
      expect(pixel(140, 19)).toEqual(hex("#ffffff"))
      expect(pixel(140, 146)).toEqual(hex("#ef4444"))
      expect(pixel(140, 153)).toEqual(hex("#ffffff"))
      let glyphs = 0
      for (let y = 44; y < 76; y++) for (let x = 40; x < 150; x++) if (near(pixel(x, y), "#ffffff", 8)) glyphs++
      expect(glyphs).toBeGreaterThan(150)
    }),
  )
})
