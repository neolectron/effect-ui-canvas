import Yoga, {
  Align,
  BoxSizing,
  Direction,
  Display,
  Edge,
  FlexDirection,
  Gutter,
  Justify,
  Overflow,
  PositionType,
  Wrap,
  type Node as YogaNode,
} from "yoga-layout"
import type { Length, MarginSide, Spacing } from "./Style.ts"

export type { YogaNode }

/** Yoga rounds every computed box to whole pixels, so damage and clips stay pixel aligned. */
const config = Yoga.Config.create()
config.setPointScaleFactor(1)

export const makeNode = (): YogaNode => Yoga.Node.create(config)

export const calculate = (root: YogaNode, width: number, height: number): void =>
  root.calculateLayout(width, height, Direction.LTR)

const minMax = (value: unknown): number | `${number}%` | undefined =>
  value === "auto" ? undefined : (value as Exclude<Length, "auto"> | undefined)

const align = (value: unknown, fallback: Align): Align => {
  switch (value) {
    case "auto":
      return Align.Auto
    case "flex-start":
      return Align.FlexStart
    case "center":
      return Align.Center
    case "flex-end":
      return Align.FlexEnd
    case "stretch":
      return Align.Stretch
    case "baseline":
      return Align.Baseline
    case "space-between":
      return Align.SpaceBetween
    case "space-around":
      return Align.SpaceAround
    case "space-evenly":
      return Align.SpaceEvenly
    default:
      return fallback
  }
}

const justify = (value: unknown): Justify => {
  switch (value) {
    case "center":
      return Justify.Center
    case "flex-end":
      return Justify.FlexEnd
    case "space-between":
      return Justify.SpaceBetween
    case "space-around":
      return Justify.SpaceAround
    case "space-evenly":
      return Justify.SpaceEvenly
    default:
      return Justify.FlexStart
  }
}

const direction = (value: unknown): FlexDirection => {
  switch (value) {
    case "row":
      return FlexDirection.Row
    case "row-reverse":
      return FlexDirection.RowReverse
    case "column-reverse":
      return FlexDirection.ColumnReverse
    default:
      return FlexDirection.Column
  }
}

/** Top, right, bottom, left. */
const sides = (value: unknown): readonly [number, number, number, number] | readonly [] => {
  if (value === undefined) return []
  const spacing = value as Spacing
  if (typeof spacing === "number") return [spacing, spacing, spacing, spacing]
  if (spacing.length === 2) return [spacing[0], spacing[1], spacing[0], spacing[1]]
  return spacing
}

const edges = [Edge.Top, Edge.Right, Edge.Bottom, Edge.Left] as const

/** The longhands of `padding` or `margin`, top, right, bottom, left, and the logical pairs. */
const family = (prefix: "padding" | "margin") => ({
  sides: [`${prefix}Top`, `${prefix}Right`, `${prefix}Bottom`, `${prefix}Left`] as const,
  block: `${prefix}Block`,
  inline: `${prefix}Inline`,
})
const families = { padding: family("padding"), margin: family("margin") }

/**
 * Each side of `padding` or `margin` as CSS resolves it: the side's own
 * property, else the logical one for its axis (block: top and bottom, inline:
 * left and right, in horizontal left-to-right text), else the shorthand.
 */
export const resolveSides = (
  prefix: "padding" | "margin",
  style: Readonly<Record<string, unknown>>,
): ReadonlyArray<MarginSide | undefined> => {
  const { sides: names, block, inline } = families[prefix]
  const shorthand = sides(style[prefix])
  const side = (i: 0 | 1 | 2 | 3) =>
    (style[names[i]] ?? style[i % 2 === 0 ? block : inline] ?? shorthand[i]) as MarginSide | undefined
  return [side(0), side(1), side(2), side(3)]
}

const paddingKeys = new Set(["padding", ...families.padding.sides, families.padding.block, families.padding.inline])
const marginKeys = new Set(["margin", ...families.margin.sides, families.margin.block, families.margin.inline])
const gapKeys = new Set(["gap", "rowGap", "columnGap"])

/**
 * Applies one layout property to a Yoga node, read from the element's whole
 * `style`: properties that share a side or an axis (`padding`,
 * `paddingInline`, `paddingLeft`; `gap`, `columnGap`) are resolved together,
 * so removing the more specific one brings back the other. A property no
 * longer in `style` restores Yoga's default. Returns `false` for a property
 * that isn't a layout property.
 */
export const apply = (node: YogaNode, name: string, style: Readonly<Record<string, unknown>>): boolean => {
  if (paddingKeys.has(name)) {
    const values = resolveSides("padding", style)
    edges.forEach((edge, i) => node.setPadding(edge, values[i] as number | undefined))
    return true
  }
  if (marginKeys.has(name)) {
    const values = resolveSides("margin", style)
    edges.forEach((edge, i) => node.setMargin(edge, values[i]))
    return true
  }
  if (gapKeys.has(name)) {
    // Gutter.Row is the space between rows, CSS `row-gap`.
    node.setGap(Gutter.Row, (style.rowGap ?? style.gap) as number | undefined)
    node.setGap(Gutter.Column, (style.columnGap ?? style.gap) as number | undefined)
    return true
  }
  const value = style[name]
  switch (name) {
    case "width":
      node.setWidth((value ?? "auto") as Length)
      return true
    case "height":
      node.setHeight((value ?? "auto") as Length)
      return true
    case "minWidth":
      node.setMinWidth(minMax(value))
      return true
    case "minHeight":
      node.setMinHeight(minMax(value))
      return true
    case "maxWidth":
      node.setMaxWidth(minMax(value))
      return true
    case "maxHeight":
      node.setMaxHeight(minMax(value))
      return true
    case "flexDirection":
      node.setFlexDirection(direction(value))
      return true
    case "flexWrap":
      node.setFlexWrap(value === "wrap" ? Wrap.Wrap : Wrap.NoWrap)
      return true
    case "flexGrow":
      node.setFlexGrow(value as number | undefined)
      return true
    case "flexShrink":
      node.setFlexShrink(value as number | undefined)
      return true
    case "flexBasis":
      node.setFlexBasis((value ?? "auto") as Length)
      return true
    case "borderWidth":
      node.setBorder(Edge.All, value as number | undefined)
      return true
    case "alignItems":
      node.setAlignItems(align(value, Align.Stretch))
      return true
    case "alignSelf":
      node.setAlignSelf(align(value, Align.Auto))
      return true
    case "justifyContent":
      node.setJustifyContent(justify(value))
      return true
    case "alignContent":
      node.setAlignContent(align(value, Align.FlexStart))
      return true
    case "aspectRatio":
      node.setAspectRatio(value as number | undefined)
      return true
    case "display":
      node.setDisplay(value === "none" ? Display.None : Display.Flex)
      return true
    case "boxSizing":
      node.setBoxSizing(value === "content-box" ? BoxSizing.ContentBox : BoxSizing.BorderBox)
      return true
    case "direction":
      node.setDirection(value === "rtl" ? Direction.RTL : value === "ltr" ? Direction.LTR : Direction.Inherit)
      return true
    case "position":
      node.setPositionType(value === "absolute" ? PositionType.Absolute : PositionType.Relative)
      return true
    case "top":
      node.setPosition(Edge.Top, value as number | undefined)
      return true
    case "right":
      node.setPosition(Edge.Right, value as number | undefined)
      return true
    case "bottom":
      node.setPosition(Edge.Bottom, value as number | undefined)
      return true
    case "left":
      node.setPosition(Edge.Left, value as number | undefined)
      return true
    case "overflow":
      node.setOverflow(value === "hidden" ? Overflow.Hidden : value === "scroll" ? Overflow.Scroll : Overflow.Visible)
      return true
    default:
      return false
  }
}
