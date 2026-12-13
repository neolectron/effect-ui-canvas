/**
 * Styles from [yumcss](https://github.com/astahmer/yumcss): its canvas paint
 * format (`yumcss/canvas`, format `yumcss.canvas-paint/1`) read into the
 * props `.style({...})` takes. yumcss resolves CSS (shorthands, units,
 * gradients, shadows) into that format for any canvas library; this module
 * is effect-ui-canvas's side of it. yumcss is an optional peer, used here for
 * its types only.
 *
 * ```ts
 * import { createCss } from "yumcss/canvas"
 * import { fromPaintStyle } from "@neolectron/effect-ui-canvas/yumcss"
 *
 * const css = createCss()
 * const button = fromPaintStyle(css({ padding: "8px 16px", backgroundColor: "#3b82f6",
 *   _hover: { backgroundColor: "#2563eb" } }))
 * h.box.style(button)
 * ```
 *
 * effect-ui-canvas draws everything the format carries: Yoga layout, every
 * gradient, shadow lists with spread and `inset`, outlines, text effects,
 * and `hover` / `active` as its own paint states. One difference:
 * `textOverflow: "ellipsis"` becomes `maxLines: 1` (the last line kept ends
 * in `…`), which is CSS's ellipsis on text that does not wrap.
 */
import type {
  CanvasAdapter,
  CanvasColorStop,
  CanvasFill,
  CanvasPaintState,
  CanvasPaintStyle,
  CanvasShadow,
} from "yumcss/canvas"
import type { Background, BoxShadow, ImagePaint, LayoutStyle, PathPaint, StatePaint, TextStyle } from "./Style.ts"

/** What `fromPaintStyle` returns: props for `h.box`, `h.text`, `h.image` and `h.path` alike. */
export type PaintedStyle = TextStyle & Omit<ImagePaint, "src"> & Omit<PathPaint, "d" | "viewBox">

type Writable<A> = { -readonly [K in keyof A]?: A[K] }

const stops = (list: ReadonlyArray<CanvasColorStop>) => list.map((stop) => [stop.offset, stop.color] as const)

const background = (fill: CanvasFill): Background => {
  if (typeof fill === "string") return fill
  if (fill.kind === "linear") return { angle: fill.angle, stops: stops(fill.stops) }
  if (fill.kind === "radial")
    return { type: "radial", shape: fill.shape, size: fill.size, at: fill.center, stops: stops(fill.stops) }
  return { type: "conic", from: fill.from, at: fill.center, stops: stops(fill.stops) }
}

const shadow = (item: CanvasShadow): BoxShadow => ({
  offsetX: item.x,
  offsetY: item.y,
  blur: item.blur,
  spread: item.spread,
  color: item.color,
  inset: item.inset,
})

/** The paint a state may change, the same keys at both ends but for the renamed ones. */
const statePaint = (paint: CanvasPaintState): StatePaint => {
  const out: Writable<StatePaint> = {}
  if (paint.background !== undefined) out.background = background(paint.background)
  if (paint.borderColor !== undefined) out.borderColor = paint.borderColor
  if (paint.radius !== undefined) out.borderRadius = paint.radius
  if (paint.opacity !== undefined) out.opacity = paint.opacity
  if (paint.color !== undefined) out.color = paint.color
  if (paint.fill !== undefined) out.fill = paint.fill
  if (paint.stroke !== undefined) out.stroke = paint.stroke
  if (paint.shadows !== undefined) out.boxShadow = paint.shadows.map(shadow)
  if (paint.outlineColor !== undefined) out.outlineColor = paint.outlineColor
  return out
}

/** Keys whose name and value are the same on both sides. */
const SAME = [
  "borderWidth",
  "borderStyle",
  "outlineWidth",
  "outlineStyle",
  "outlineOffset",
  "visibility",
  "zIndex",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontFamily",
  "textTransform",
  "textDecoration",
  "textDecorationColor",
  "textAlign",
  "whiteSpace",
  "maxLines",
  "strokeWidth",
  "lineCap",
  "lineJoin",
  "objectPosition",
] as const

/** A yumcss canvas paint style as `.style({...})` props. */
export const fromPaintStyle = (style: CanvasPaintStyle): PaintedStyle => {
  const out: Record<string, unknown> = { ...statePaint(style) }
  for (const key of SAME) if (style[key] !== undefined) out[key] = style[key]
  if (style.lineHeight !== undefined) {
    const value = style.lineHeight
    out.lineHeight = value === "normal" ? value : "multiple" in value ? value.multiple : `${value.px}px`
  }
  if (style.letterSpacing !== undefined) {
    const value = style.letterSpacing
    out.letterSpacing = typeof value === "number" ? value : `${value.em}em`
  }
  if (style.textShadows !== undefined)
    out.textShadow = style.textShadows.map((item) => ({
      offsetX: item.x,
      offsetY: item.y,
      blur: item.blur,
      color: item.color,
    }))
  if (style.textOverflow === "ellipsis" && style.maxLines === undefined) out.maxLines = 1
  if (style.objectFit !== undefined) out.fit = style.objectFit
  // Yoga's names: the format's layout is LayoutStyle's, every edge resolved.
  const layout: LayoutStyle = style.layout ?? {}
  Object.assign(out, layout)
  if (style.hover !== undefined) out.hover = statePaint(style.hover)
  if (style.active !== undefined) out.active = statePaint(style.active)
  return out as PaintedStyle
}

/** What `fromPaintStyles` makes of `css.create`'s styles: each as props, a style function as one returning props. */
export type PaintedStyles<Styles> = {
  readonly [K in keyof Styles]: Styles[K] extends (...args: infer Args) => CanvasPaintStyle
    ? (...args: Args) => PaintedStyle
    : PaintedStyle
}

/**
 * Every style `css.create` made, as `.style({...})` props; a style function
 * (`(percent: number) => ({ width: \`${percent}%\` })`) becomes one that
 * returns props.
 */
export const fromPaintStyles = <
  Styles extends Record<string, CanvasPaintStyle | ((...args: never) => CanvasPaintStyle)>,
>(
  styles: Styles,
): PaintedStyles<Styles> => {
  const out: Record<string, unknown> = {}
  for (const [name, style] of Object.entries(styles))
    out[name] =
      typeof style === "function"
        ? // The function's own parameters: `PaintedStyles` gives the result the same ones.
          (...args: ReadonlyArray<unknown>) => fromPaintStyle(style(...(args as never)))
        : fromPaintStyle(style)
  return out as PaintedStyles<Styles>
}

/** effect-ui-canvas as a yumcss canvas adapter: it draws every feature of the format. */
export const adapter: CanvasAdapter<PaintedStyle> = {
  id: "effect-ui-canvas",
  capabilities: {
    schema: "yumcss.canvas-adapter-capabilities/1",
    format: "yumcss.canvas-paint/1",
    features: {
      background: "exact",
      "linear-gradient": "exact",
      "radial-gradient": "exact",
      "conic-gradient": "exact",
      border: "exact",
      "border-pattern": "exact",
      radius: "exact",
      shadow: "exact",
      "shadow-list": "exact",
      "shadow-spread": "exact",
      "inset-shadow": "exact",
      outline: "exact",
      opacity: "exact",
      visibility: "exact",
      "z-index": "exact",
      text: "exact",
      "letter-spacing": "exact",
      "text-transform": "exact",
      "text-decoration": "exact",
      "text-decoration-color": "exact",
      "text-shadow": "exact",
      "text-shadow-list": "exact",
      "text-wrap": "exact",
      // `ellipsis` is `maxLines: 1`: CSS's ellipsis on text that does not wrap.
      "text-overflow": "partial",
      path: "exact",
      "object-fit": "exact",
      layout: "exact",
      states: "exact",
    },
  },
  toNative: fromPaintStyle,
}
