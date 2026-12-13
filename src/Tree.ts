// oxlint-disable typescript/no-explicit-any -- effect/ui's builder and handler generics are invariant; its own vocabularies (Html, OpenTui) write "any builder" with any.
import type { Renderer, View } from "effect/ui"
import type { Path, Surface } from "./Graphics.ts"
import type { YogaNode } from "./Layout.ts"
import type { Rect } from "./Rect.ts"
import type { Bitmap } from "./Style.ts"
import type { Cache as TextCache } from "./TextLayout.ts"

/** An element of the retained tree: its style, its Yoga node and where it was last laid out. */
export class Element {
  readonly _tag = "Element"
  readonly tag: string
  /** The style the view set, `hover` and `active` included. */
  readonly declared: Record<string, unknown> = {}
  /** The style it shows: the declared one, with `hover` or `active` over it while hovered or pressed. */
  readonly style: Record<string, unknown> = {}
  hovered = false
  pressed = false
  /** How far its content is scrolled, in whole pixels, with `overflow: "scroll"`. */
  scrollLeft = 0
  scrollTop = 0
  readonly children: Array<Node> = []
  readonly yoga: YogaNode
  parent: Element | undefined = undefined
  /** The box Yoga gave it at the last commit, in surface pixels; `undefined` until laid out. */
  box: Rect | undefined = undefined
  /**
   * What its own paint covers at the last commit: its box, grown by its outer
   * shadows, outline and text overflow (`Paint.paintBounds`). What it damages.
   */
  paintBounds: Rect | undefined = undefined
  /** Its paint bounds and every descendant's, together: what it can paint. */
  bounds: Rect | undefined = undefined
  bitmap: Bitmap | undefined = undefined
  path: Path | undefined = undefined
  /** Its own paint, for an element with anti-aliased geometry, until its paint or size changes. */
  raster: Surface | undefined = undefined
  /** The mask of its overflow clip, when rounded, and the shape it was made for. */
  clipMask: { readonly key: string; readonly surface: Surface } | undefined = undefined
  /** A `text` element's prepared text and lines, kept until its text, font or width changes. */
  readonly typeset: TextCache = {}
  events:
    | {
        readonly handlers: Readonly<Record<string, View.Handler<unknown, any>>>
        readonly dispatch: Renderer.Dispatch
      }
    | undefined = undefined
  constructor(tag: string, yoga: YogaNode) {
    this.tag = tag
    this.yoga = yoga
  }
}

/** A text node. Only `text` elements hold them. */
export class Text {
  readonly _tag = "Text"
  text: string
  parent: Element | undefined = undefined
  constructor(text: string) {
    this.text = text
  }
}

export type Node = Element | Text

/** The text a `text` element shows: its text children, joined. */
export const textOf = (element: Element): string => {
  let out = ""
  for (const child of element.children) if (child._tag === "Text") out += child.text
  return out
}

/**
 * Whether the element shows, given whether its parent does: `visibility` is
 * inherited, as in CSS, so a child can set `"visible"` again.
 */
export const shows = (element: Element, parentShows: boolean): boolean =>
  element.style.visibility === undefined ? parentShows : element.style.visibility !== "hidden"

/** Whether the element's ancestors leave it visible: the visibility it inherits. */
export const inheritedShows = (element: Element): boolean => {
  for (let at = element.parent; at !== undefined; at = at.parent)
    if (at.style.visibility !== undefined) return at.style.visibility !== "hidden"
  return true
}

/** Whether the element clips what is inside it to its box: `overflow` `"hidden"` or `"scroll"`. */
export const clips = (element: Element): boolean =>
  element.style.overflow === "hidden" || element.style.overflow === "scroll"

const zIndexOf = (node: Element): number => (node.style.zIndex as number | undefined) ?? 0

/**
 * The element's child elements in the order they paint, back to front: by
 * `zIndex`, and in tree order among equals (a stable sort). Hit-testing goes
 * through them front to back.
 */
export const stacked = (element: Element): Array<Element> => {
  const children: Array<Element> = []
  let sorted = true
  for (const child of element.children)
    if (child._tag === "Element") {
      if (children.length > 0 && zIndexOf(child) < zIndexOf(children[children.length - 1]!)) sorted = false
      children.push(child)
    }
  return sorted ? children : children.sort((a, b) => zIndexOf(a) - zIndexOf(b))
}

/** Every element of a subtree, the root first. */
export const each = (element: Element, f: (element: Element) => void): void => {
  f(element)
  for (const child of element.children) if (child._tag === "Element") each(child, f)
}
