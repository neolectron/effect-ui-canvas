/**
 * The canvas vocabulary for effect/ui: `box`, `text`, `image` and `path`,
 * styled with typed `.style({...})` and painted by `CanvasHost`.
 */
// oxlint-disable typescript/no-explicit-any -- effect/ui's builder and handler generics are invariant; its own vocabularies (Html, OpenTui) write "any builder" with any.
import { Context, Schema } from "effect"
import { Component, Renderer, View } from "effect/ui"
import type { Rect } from "./Rect.ts"
import type { BoxStyle, ImageStyle, PathStyle, TextStyle } from "./Style.ts"
import type { Element } from "./Tree.ts"

/** Where a pointer event landed, in surface pixels. */
export const PointerPayload = Schema.Struct({ x: Schema.Number, y: Schema.Number })
export type PointerPayload = typeof PointerPayload.Type

/** A key, as DOM `KeyboardEvent` names it: `key` (`"a"`, `"Enter"`) and `code` (`"KeyA"`), and the modifiers held. */
export const KeyPayload = Schema.Struct({
  key: Schema.String,
  code: Schema.optional(Schema.String),
  shiftKey: Schema.optional(Schema.Boolean),
  ctrlKey: Schema.optional(Schema.Boolean),
  altKey: Schema.optional(Schema.Boolean),
  metaKey: Schema.optional(Schema.Boolean),
})
export type KeyPayload = typeof KeyPayload.Type

/**
 * The events every canvas element takes. The innermost element under the
 * point with a handler gets the pointer ones; `CanvasHost.dispatch` sends any
 * of them to an element, or to the element under a point.
 */
export interface Events {
  readonly pointerdown: PointerPayload
  readonly pointerup: PointerPayload
  /** A `pointerup` on the element the matching `pointerdown` hit. */
  readonly click: PointerPayload
  /** The pointer was taken away mid-press (a touch turned into a scroll): no `pointerup`, no `click`. */
  readonly pointercancel: PointerPayload
  /** A secondary click: the host fires it from `dispatch`, as the page decides when one happens. */
  readonly contextmenu: PointerPayload
  /** A key pressed, sent by the page with `dispatch` to the element it gives the keyboard to. */
  readonly keydown: KeyPayload
}

/** The canvas host marker, provided by `CanvasHost.layer`. */
export class Host extends Context.Service<
  Host,
  {
    /** The element's box at the last commit. */
    readonly box: (element: Element) => Rect | undefined
  }
>()("@neolectron/effect-ui-canvas/Canvas/Host") {}

const mergeStyle = <B extends View.ElementBuilder<any, any, any, any>>(
  builder: B,
  style: Readonly<Record<string, unknown>>,
): B => {
  let next: Record<string, unknown> | undefined
  for (const key in style) {
    if (!Object.hasOwn(style, key)) continue
    next ??= { ...builder.elementProps }
    if (style[key] === undefined) delete next[key]
    else next[key] = style[key]
  }
  return next === undefined ? builder : View.withFields(builder, { elementProps: next })
}

type StyleOf<B> = B extends { readonly "~Style"?: ((_: infer S) => void) | undefined } ? S : never

/** An element without children: `image`, `path`. */
export class VoidElement<
  out Msg,
  out R = never,
  in out E = Events,
  in out Node = Element,
  out Tag extends string = string,
  in Style extends object = Record<string, unknown>,
> extends View.ElementBuilder<Msg, R, E, Node, Tag> {
  declare readonly "~With"?: VoidElement<Msg, R | this["~Add"], E, Node, Tag, Style>
  /** Phantom: the style properties `style` takes. */
  declare readonly "~Style"?: (_: Style) => void

  /**
   * Merges style properties into the element; `undefined` removes one. Each
   * property is one host prop, so the host sees only the ones that change.
   * Like every chain method, it returns the builder: add children with
   * `.children(...)`.
   */
  style<This>(this: This, style: StyleOf<This>): View.WithRequirements<This, never>
  style(style: Readonly<Record<string, unknown>>): unknown {
    return mergeStyle(this, style)
  }
}

/** `box`: holds elements, never bare text. */
export class BoxElement<
  out Msg,
  out R = never,
  in out E = Events,
  in out Node = Element,
  out Tag extends string = string,
  in Style extends object = Record<string, unknown>,
> extends VoidElement<Msg, R, E, Node, Tag, Style> {
  declare readonly "~With"?: BoxElement<Msg, R | this["~Add"], E, Node, Tag, Style>

  children<This, const C extends ReadonlyArray<NoTextInput<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, vocabulary)
  }
}

/** `text`: holds text. */
export class TextElement<
  out Msg,
  out R = never,
  in out E = Events,
  in out Node = Element,
  out Tag extends string = string,
  in Style extends object = Record<string, unknown>,
> extends VoidElement<Msg, R, E, Node, Tag, Style> {
  declare readonly "~With"?: TextElement<Msg, R | this["~Add"], E, Node, Tag, Style>

  children<This, const C extends ReadonlyArray<View.Input<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withContent(this, inputs)
  }
}

type NoTextInput<Msg, R = never> =
  | View.Element<Msg, R>
  | View.Child<Msg, R>
  | View.Outlet
  | View.ElementBuilder<Msg, R, any, any>
  | false
  | null
  | undefined
  | ReadonlyArray<
      | View.Element<Msg, R>
      | View.Child<Msg, R>
      | View.Outlet
      | View.ElementBuilder<Msg, R, any, any>
      | false
      | null
      | undefined
    >

/** The builders the canvas vocabulary adds to `h`. */
export interface Tags<Msg> {
  readonly box: View.Shorthand<BoxElement<Msg, never, Events, Element, "box", BoxStyle>>
  readonly text: View.Shorthand<TextElement<Msg, never, Events, Element, "text", TextStyle>>
  readonly image: VoidElement<Msg, never, Events, Element, "image", ImageStyle>
  readonly path: VoidElement<Msg, never, Events, Element, "path", PathStyle>
}

export interface Elements extends View.Elements {
  readonly Tags: Tags<this["Msg"]>
  readonly Host: Host
}

/** The type of `h` for reusable view functions. */
export type H<Msg> = View.WithTags<Msg, unknown, Elements>

export const Elements: Elements | undefined = undefined

export const name = "canvas"

export const textParents = ["text"] as const

export const tags: Readonly<Record<string, View.ElementBuilder<any, any, any, any>>> = {
  box: View.shorthand(new BoxElement("box")),
  text: View.shorthand(new TextElement("text")),
  image: new VoidElement("image"),
  path: new VoidElement("path"),
}

export const vocabulary: View.Vocabulary<Elements> = { name, tags, textParents }

/** Defines a component that renders canvas elements. */
export const component: Component.Define<Elements> = Component.withElements(vocabulary)

/** A ref to a canvas element, for `Canvas.Host.box`. */
export const ref = (name: string): Renderer.Ref<Element> => Renderer.ref<Element>(name)
