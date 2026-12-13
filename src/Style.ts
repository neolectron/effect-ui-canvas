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

/**
 * A point in a box, one axis: pixels from its left (or top) edge, or a
 * percentage, as CSS `background-position` and `object-position` take it.
 */
export const Position = Schema.Union([Schema.Number, Schema.TemplateLiteral([Schema.Number, "%"])])
export type Position = typeof Position.Type

/** Colour stops: an offset from 0 to 1, and a colour. */
export const Stops = Schema.Array(Schema.Tuple([Schema.Number, Color]))

/** A linear gradient: `angle` in degrees as in CSS (0 = to top, 90 = to right), stops at 0..1. */
export const LinearGradient = Schema.Struct({
  angle: Schema.Number,
  stops: Stops,
})
export type LinearGradient = typeof LinearGradient.Type

/**
 * A radial gradient, as CSS `radial-gradient`: centred `at` a point of the
 * box (`["50%", "50%"]` by default), an `"ellipse"` (the default) or a
 * `"circle"`, its last stop where `size` says (`"farthest-corner"` by
 * default; a number is a circle's radius in pixels).
 */
export const RadialGradient = Schema.Struct({
  type: Schema.Literal("radial"),
  shape: Schema.optional(Schema.Literals(["circle", "ellipse"])),
  size: Schema.optional(
    Schema.Union([
      Schema.Literals(["closest-side", "closest-corner", "farthest-side", "farthest-corner"]),
      Schema.Number,
    ]),
  ),
  at: Schema.optional(Schema.Tuple([Position, Position])),
  stops: Stops,
})
export type RadialGradient = typeof RadialGradient.Type

/** A conic gradient, as CSS `conic-gradient`: turning clockwise `from` an angle in degrees (0 = up), around `at`. */
export const ConicGradient = Schema.Struct({
  type: Schema.Literal("conic"),
  from: Schema.optional(Schema.Number),
  at: Schema.optional(Schema.Tuple([Position, Position])),
  stops: Stops,
})
export type ConicGradient = typeof ConicGradient.Type

/** A colour, or a linear, radial or conic gradient. */
export const Background = Schema.Union([Color, LinearGradient, RadialGradient, ConicGradient])
export type Background = typeof Background.Type

/**
 * Corner radii in pixels, as CSS `border-radius`: one for all corners;
 * `[top-left and bottom-right, top-right and bottom-left]`;
 * `[top-left, top-right and bottom-left, bottom-right]`; or
 * `[top-left, top-right, bottom-right, bottom-left]`.
 */
export const Radius = Schema.Union([
  Schema.Number,
  Schema.Tuple([Schema.Number, Schema.Number]),
  Schema.Tuple([Schema.Number, Schema.Number, Schema.Number]),
  Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
])
export type Radius = typeof Radius.Type

/** How a border or an outline is stroked. */
export const LineStyle = Schema.Literals(["solid", "dashed", "dotted"])
export type LineStyle = typeof LineStyle.Type

/**
 * One shadow of a box, as CSS `box-shadow`: offset, blur radius (a Gaussian
 * of half its size, as CSS and the canvas blur it), spread, colour. `inset`
 * casts it inside the padding box instead of around the box.
 */
export const BoxShadow = Schema.Struct({
  offsetX: Schema.Number,
  offsetY: Schema.Number,
  blur: Schema.optional(Schema.Number),
  spread: Schema.optional(Schema.Number),
  color: Color,
  inset: Schema.optional(Schema.Boolean),
})
export type BoxShadow = typeof BoxShadow.Type

/** One shadow of text, as CSS `text-shadow`. */
export const TextShadow = Schema.Struct({
  offsetX: Schema.Number,
  offsetY: Schema.Number,
  blur: Schema.optional(Schema.Number),
  color: Color,
})
export type TextShadow = typeof TextShadow.Type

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
const Distribute = Schema.Literals([
  "flex-start",
  "center",
  "flex-end",
  "space-between",
  "space-around",
  "space-evenly",
])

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
  justifyContent: Schema.optional(Distribute),
  /** How the lines of a wrapping container share its cross axis (`"flex-start"` by default, as in Yoga). */
  alignContent: Schema.optional(Schema.Union([Distribute, Schema.Literal("stretch")])),
  /** Width over height, kept when only one of them is set or stretched. */
  aspectRatio: Schema.optional(Schema.Number),
  /** `"none"` takes the element and everything inside it out: no layout, no paint, no hits. */
  display: Schema.optional(Schema.Literals(["flex", "none"])),
  /** Whether `width` and `height` include padding and border (`"border-box"`, the default) or not. */
  boxSizing: Schema.optional(Schema.Literals(["border-box", "content-box"])),
  /** Inherited, as CSS: `"rtl"` lays rows out from the right. It doesn't change text. */
  direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
  position: Schema.optional(Schema.Literals(["relative", "absolute"])),
  top: Schema.optional(Schema.Number),
  right: Schema.optional(Schema.Number),
  bottom: Schema.optional(Schema.Number),
  left: Schema.optional(Schema.Number),
  /**
   * `"hidden"` clips the children to the padding box and its rounded corners
   * (less the border), as CSS; `"scroll"` clips them too, and the wheel
   * scrolls them, as far as they reach past the box.
   */
  overflow: Schema.optional(Schema.Literals(["visible", "hidden", "scroll"])),
  /** Insets the content like CSS `border-width`, and is drawn inside the box. */
  borderWidth: Schema.optional(Schema.Number),
})
export type LayoutStyle = typeof LayoutStyle.Type

/** The paint a state can change: no layout, so a state change repaints the element alone. */
export const StatePaint = Schema.Struct({
  background: Schema.optional(Background),
  borderColor: Schema.optional(Color),
  /** As CSS: a state's `borderRadius` overrides the element's own corner longhands too. */
  borderRadius: Schema.optional(Radius),
  opacity: Schema.optional(Schema.Number),
  color: Schema.optional(Color),
  /** `"none"` takes the path's fill (or stroke) away while the state holds. */
  fill: Schema.optional(Color),
  stroke: Schema.optional(Color),
  /** A state may grow or shrink what the element paints: its old and new paint bounds are repainted. */
  boxShadow: Schema.optional(Schema.Array(BoxShadow)),
  outlineColor: Schema.optional(Color),
})
export type StatePaint = typeof StatePaint.Type

/**
 * What a box paints. Every element paints only inside its paint bounds: its
 * box, grown by its outer shadows and its outline.
 */
export const BoxPaint = Schema.Struct({
  background: Schema.optional(Background),
  /** One to four radii, as CSS; a corner's own property wins over it. */
  borderRadius: Schema.optional(Radius),
  borderTopLeftRadius: Schema.optional(Schema.Number),
  borderTopRightRadius: Schema.optional(Schema.Number),
  borderBottomRightRadius: Schema.optional(Schema.Number),
  borderBottomLeftRadius: Schema.optional(Schema.Number),
  borderColor: Schema.optional(Color),
  /** `"solid"` by default. Dashes and dots run once around the box, from its top-left corner. */
  borderStyle: Schema.optional(LineStyle),
  /** Outer shadows paint around the box, under it; `inset` ones inside the padding box, over the background. The first is on top. */
  boxShadow: Schema.optional(Schema.Array(BoxShadow)),
  /** Drawn outside the border, `outlineOffset` pixels away (negative: inside), following the corners. Takes no room. */
  outlineWidth: Schema.optional(Schema.Number),
  outlineColor: Schema.optional(Color),
  /** `"solid"` by default. */
  outlineStyle: Schema.optional(LineStyle),
  outlineOffset: Schema.optional(Schema.Number),
  /**
   * Inherited, as CSS: `"hidden"` keeps the room but paints nothing and takes
   * no pointer, in the element and every element inside it that doesn't set
   * `"visible"` again.
   */
  visibility: Schema.optional(Schema.Literals(["visible", "hidden"])),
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
  /** `"italic"` uses the family's italic face, or slants the regular one (Skia does) when it has none. */
  fontStyle: Schema.optional(Schema.Literals(["normal", "italic"])),
  /** Changes the case before the text is measured and broken into lines; `"capitalize"` uppercases each word's first letter. */
  textTransform: Schema.optional(Schema.Literals(["none", "uppercase", "lowercase", "capitalize"])),
  /** Under or through each line, as wide as the line, in `textDecorationColor` (the text's colour by default). */
  textDecoration: Schema.optional(Schema.Literals(["none", "underline", "line-through"])),
  textDecorationColor: Schema.optional(Color),
  /** Shadows of the glyphs and their decoration; the first is on top. */
  textShadow: Schema.optional(Schema.Array(TextShadow)),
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
  /**
   * Where a `"contain"` or `"cover"` image sits in its box, as CSS
   * `object-position`: pixels from the left and top, or percentages of the
   * room left over (`["50%", "50%"]`, centred, by default).
   */
  objectPosition: Schema.optional(Schema.Tuple([Position, Position])),
})
export type ImagePaint = typeof ImagePaint.Type

export const PathPaint = Schema.Struct({
  /** SVG path data. */
  d: Schema.optional(Schema.String),
  /** `[minX, minY, width, height]`: the path is scaled to fit the box, centred, as SVG's default `xMidYMid meet`. */
  viewBox: Schema.optional(Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number])),
  /** A colour, or `"none"` (as SVG) for no fill. */
  fill: Schema.optional(Color),
  /** A colour, or `"none"` for no stroke. */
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
