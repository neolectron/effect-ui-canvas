import { Schema } from "effect"

/** A length in pixels, a percentage of the parent, or `"auto"`. */
export const Length = Schema.Union([
  Schema.Number,
  Schema.Literal("auto"),
  Schema.TemplateLiteral([Schema.Number, "%"]),
])
export type Length = typeof Length.Type

/** Any CSS colour string the 2D context understands, such as `#1e293b` or `rgb(0 0 0 / 50%)`. */
export const Color = Schema.String

/** A linear gradient: `angle` in degrees as in CSS (0 = to top, 90 = to right), stops at 0..1. */
export const LinearGradient = Schema.Struct({
  angle: Schema.Number,
  stops: Schema.Array(Schema.Tuple([Schema.Number, Color])),
})
export type LinearGradient = typeof LinearGradient.Type

/** Spacing for padding and margin: all sides, or `[vertical, horizontal]`, or `[top, right, bottom, left]`. */
export const Spacing = Schema.Union([
  Schema.Number,
  Schema.Tuple([Schema.Number, Schema.Number]),
  Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
])
export type Spacing = typeof Spacing.Type

/** One side of a margin: pixels, or `"auto"` to take the free space on that side, as in flexbox. */
export const MarginSide = Schema.Union([Schema.Number, Schema.Literal("auto")])
export type MarginSide = typeof MarginSide.Type

/**
 * The height of each line, as CSS `line-height`: a number multiplies the
 * font size (`1.5` is 1.5 × `fontSize`), `"20px"` is pixels, `"normal"` is
 * 1.25 × `fontSize` rounded up to a whole pixel, the default.
 */
export const LineHeight = Schema.Union([
  Schema.Number,
  Schema.TemplateLiteral([Schema.Number, "px"]),
  Schema.Literal("normal"),
])
export type LineHeight = typeof LineHeight.Type

/** Extra space after each character, as CSS `letter-spacing`: a number is pixels, `"0.05em"` a fraction of `fontSize`. */
export const LetterSpacing = Schema.Union([Schema.Number, Schema.TemplateLiteral([Schema.Number, "em"])])
export type LetterSpacing = typeof LetterSpacing.Type

const Align = Schema.Literals(["auto", "flex-start", "center", "flex-end", "stretch", "baseline"])

/** The flexbox properties, laid out by Yoga. Yoga's defaults apply: `flexDirection: "column"`, `flexShrink: 0`. */
export const LayoutStyle = Schema.Struct({
  width: Schema.optional(Length),
  height: Schema.optional(Length),
  minWidth: Schema.optional(Length),
  minHeight: Schema.optional(Length),
  maxWidth: Schema.optional(Length),
  maxHeight: Schema.optional(Length),
  flexDirection: Schema.optional(Schema.Literals(["row", "column", "row-reverse", "column-reverse"])),
  flexWrap: Schema.optional(Schema.Literals(["nowrap", "wrap"])),
  flexGrow: Schema.optional(Schema.Number),
  flexShrink: Schema.optional(Schema.Number),
  flexBasis: Schema.optional(Length),
  /** The space between items, both ways; `rowGap` (between rows, vertical) and `columnGap` (between columns) override it. */
  gap: Schema.optional(Schema.Number),
  rowGap: Schema.optional(Schema.Number),
  columnGap: Schema.optional(Schema.Number),
  /**
   * As in CSS: a side (`paddingTop`…) wins over `paddingBlock` (top and
   * bottom) or `paddingInline` (left and right), which win over `padding`.
   */
  padding: Schema.optional(Spacing),
  paddingTop: Schema.optional(Schema.Number),
  paddingRight: Schema.optional(Schema.Number),
  paddingBottom: Schema.optional(Schema.Number),
  paddingLeft: Schema.optional(Schema.Number),
  paddingInline: Schema.optional(Schema.Number),
  paddingBlock: Schema.optional(Schema.Number),
  /** The same precedence as padding; a side, `marginInline` and `marginBlock` also take `"auto"`. */
  margin: Schema.optional(Spacing),
  marginTop: Schema.optional(MarginSide),
  marginRight: Schema.optional(MarginSide),
  marginBottom: Schema.optional(MarginSide),
  marginLeft: Schema.optional(MarginSide),
  marginInline: Schema.optional(MarginSide),
  marginBlock: Schema.optional(MarginSide),
  alignItems: Schema.optional(Align),
  alignSelf: Schema.optional(Align),
  justifyContent: Schema.optional(
    Schema.Literals(["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"]),
  ),
  position: Schema.optional(Schema.Literals(["relative", "absolute"])),
  top: Schema.optional(Schema.Number),
  right: Schema.optional(Schema.Number),
  bottom: Schema.optional(Schema.Number),
  left: Schema.optional(Schema.Number),
  /**
   * `"hidden"` clips the children to the box; `"scroll"` clips them too, and
   * the wheel scrolls them, as far as they reach past the box.
   */
  overflow: Schema.optional(Schema.Literals(["visible", "hidden", "scroll"])),
  /** Insets the content like CSS `border-width`, and is drawn inside the box. */
  borderWidth: Schema.optional(Schema.Number),
})
export type LayoutStyle = typeof LayoutStyle.Type

/** The paint a state can change: no layout, so a state change repaints the element alone. */
export const StatePaint = Schema.Struct({
  background: Schema.optional(Schema.Union([Color, LinearGradient])),
  borderColor: Schema.optional(Color),
  borderRadius: Schema.optional(Schema.Number),
  opacity: Schema.optional(Schema.Number),
  color: Schema.optional(Color),
  fill: Schema.optional(Color),
  stroke: Schema.optional(Color),
})
export type StatePaint = typeof StatePaint.Type

/** What a box paints. Every element paints only inside its own box. */
export const BoxPaint = Schema.Struct({
  background: Schema.optional(Schema.Union([Color, LinearGradient])),
  borderRadius: Schema.optional(Schema.Number),
  borderColor: Schema.optional(Color),
  /** Multiplies the alpha of the element and everything inside it. */
  opacity: Schema.optional(Schema.Number),
  /**
   * Paints the element and everything inside it on a canvas of its own, kept
   * between frames and composited over everything outside it, in tree order.
   * A change inside it repaints only that canvas: for parts that animate.
   */
  layer: Schema.optional(Schema.Boolean),
  /**
   * The order among its siblings: a higher one paints over a lower one and is
   * hit first; equal ones keep tree order (0 by default). It never sends an
   * element below its parent or out of it: every element stacks its own
   * children. Layers are composited in this order too, over everything
   * outside them.
   */
  zIndex: Schema.optional(Schema.Int),
  /** Paint over the element's own while the pointer is over it or an element inside it. */
  hover: Schema.optional(StatePaint),
  /** Paint over the element's own, and its `hover`, while it is pressed. */
  active: Schema.optional(StatePaint),
})
export type BoxPaint = typeof BoxPaint.Type

/**
 * Text. It wraps to its width, between words, or inside a word too long for a
 * line; without a width it is as wide as its widest line.
 */
export const TextPaint = Schema.Struct({
  color: Schema.optional(Color),
  fontSize: Schema.optional(Schema.Number),
  fontWeight: Schema.optional(Schema.Union([Schema.Number, Schema.Literals(["normal", "bold"])])),
  fontFamily: Schema.optional(Schema.String),
  /** A multiple of `fontSize` (`1.5`), pixels (`"20px"`) or `"normal"`: 1.25 × `fontSize` rounded up, the default. */
  lineHeight: Schema.optional(LineHeight),
  /** Extra space after each character: pixels (`2`) or a fraction of `fontSize` (`"0.05em"`); negative tightens. */
  letterSpacing: Schema.optional(LetterSpacing),
  textAlign: Schema.optional(Schema.Literals(["left", "center", "right"])),
  /**
   * As in CSS: `"normal"` collapses spaces and newlines and wraps; `"nowrap"`
   * collapses them and never wraps; `"pre-wrap"` keeps spaces, tabs and
   * newlines, and wraps.
   */
  whiteSpace: Schema.optional(Schema.Literals(["normal", "nowrap", "pre-wrap"])),
  /** Shows at most this many lines; when text is cut, the last one shown ends in `…`. */
  maxLines: Schema.optional(Schema.Int),
})
export type TextPaint = typeof TextPaint.Type

/** A decoded image, as `Graphics.decodeImage` returns it. */
export interface Bitmap {
  readonly width: number
  readonly height: number
}

export const ImagePaint = Schema.Struct({
  /** Encoded bytes (PNG, JPEG, WebP), decoded once per array, or an already decoded image. */
  src: Schema.optional(
    Schema.Union([
      Schema.Uint8Array,
      Schema.declare((u): u is Bitmap => typeof u === "object" && u !== null && "width" in u && "height" in u),
    ]),
  ),
  fit: Schema.optional(Schema.Literals(["contain", "cover", "fill"])),
})
export type ImagePaint = typeof ImagePaint.Type

export const PathPaint = Schema.Struct({
  /** SVG path data. */
  d: Schema.optional(Schema.String),
  /** `[minX, minY, width, height]`: the path is scaled to fit the box, centred, as SVG's default `xMidYMid meet`. */
  viewBox: Schema.optional(Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number])),
  fill: Schema.optional(Color),
  stroke: Schema.optional(Color),
  /** In viewBox units. */
  strokeWidth: Schema.optional(Schema.Number),
  lineCap: Schema.optional(Schema.Literals(["butt", "round", "square"])),
  lineJoin: Schema.optional(Schema.Literals(["miter", "round", "bevel"])),
})
export type PathPaint = typeof PathPaint.Type

export const BoxStyle = Schema.Struct({ ...LayoutStyle.fields, ...BoxPaint.fields })
export type BoxStyle = typeof BoxStyle.Type
export const TextStyle = Schema.Struct({ ...LayoutStyle.fields, ...BoxPaint.fields, ...TextPaint.fields })
export type TextStyle = typeof TextStyle.Type
export const ImageStyle = Schema.Struct({ ...LayoutStyle.fields, ...BoxPaint.fields, ...ImagePaint.fields })
export type ImageStyle = typeof ImageStyle.Type
export const PathStyle = Schema.Struct({ ...LayoutStyle.fields, ...BoxPaint.fields, ...PathPaint.fields })
export type PathStyle = typeof PathStyle.Type
