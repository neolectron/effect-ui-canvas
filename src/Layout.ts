import Yoga, {
  Align,
  Direction,
  Edge,
  FlexDirection,
  Gutter,
  Justify,
  Overflow,
  PositionType,
  Wrap,
  type Node as YogaNode,
} from "yoga-layout"
import type { Length, Spacing } from "./Style.ts"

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
const sides = (value: unknown): readonly [number, number, number, number] => {
  const spacing = (value ?? 0) as Spacing
  if (typeof spacing === "number") return [spacing, spacing, spacing, spacing]
  if (spacing.length === 2) return [spacing[0], spacing[1], spacing[0], spacing[1]]
  return spacing
}

const edges = [Edge.Top, Edge.Right, Edge.Bottom, Edge.Left] as const

const setSides = (value: unknown, set: (edge: Edge, value: number) => void) => {
  const values = sides(value)
  edges.forEach((edge, i) => set(edge, values[i]!))
}

/**
 * Applies one layout property to a Yoga node; `undefined` restores Yoga's
 * default. Returns `false` for a property that isn't a layout property.
 */
export const apply = (node: YogaNode, name: string, value: unknown): boolean => {
  switch (name) {
    case "width":
      node.setWidth(value as Length | undefined)
      return true
    case "height":
      node.setHeight(value as Length | undefined)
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
      node.setFlexBasis(value as Length | undefined)
      return true
    case "gap":
      node.setGap(Gutter.All, value as number | undefined)
      return true
    case "padding":
      setSides(value, (edge, v) => node.setPadding(edge, v))
      return true
    case "margin":
      setSides(value, (edge, v) => node.setMargin(edge, v))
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
