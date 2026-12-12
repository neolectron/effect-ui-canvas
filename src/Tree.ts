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
  readonly style: Record<string, unknown> = {}
  readonly children: Array<Node> = []
  readonly yoga: YogaNode
  parent: Element | undefined = undefined
  /** The box Yoga gave it at the last commit, in surface pixels; `undefined` until laid out. */
  box: Rect | undefined = undefined
  /** Its box and every descendant's, together: what it can paint. */
  bounds: Rect | undefined = undefined
  bitmap: Bitmap | undefined = undefined
  path: Path | undefined = undefined
  /** Its own paint, for an element with anti-aliased geometry, until its paint or size changes. */
  raster: Surface | undefined = undefined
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

/** Every element of a subtree, the root first. */
export const each = (element: Element, f: (element: Element) => void): void => {
  f(element)
  for (const child of element.children) if (child._tag === "Element") each(child, f)
}
