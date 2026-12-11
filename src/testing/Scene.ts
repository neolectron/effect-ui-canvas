// oxlint-disable typescript/no-explicit-any -- effect/ui's builder and handler generics are invariant; its own vocabularies (Html, OpenTui) write "any builder" with any.
import { Schema } from "effect"
import { UiSchema, type View } from "effect/ui"
import * as Canvas from "../Canvas.ts"
import type { BoxStyle, ImageStyle, PathStyle, TextStyle } from "../Style.ts"

// A recursive shape: Schema.suspend needs its type spelled out once.
export interface SceneNode {
  readonly key: string
  readonly tag: "box" | "text" | "image" | "path"
  readonly style: Readonly<Record<string, unknown>>
  readonly text?: string | undefined
  readonly children: ReadonlyArray<SceneNode>
}

/** A tree of canvas elements as data, so a test can set any tree it likes. */
export const SceneNode: Schema.Codec<SceneNode> = Schema.Struct({
  key: Schema.String,
  tag: Schema.Literals(["box", "text", "image", "path"]),
  style: Schema.Record(Schema.String, Schema.Any),
  text: Schema.optional(Schema.String),
  children: Schema.Array(Schema.suspend((): Schema.Codec<SceneNode> => SceneNode)),
})

export const Message = UiSchema.TaggedEnum({
  Set: { scene: SceneNode },
  /** Sent by `click` on any element; the scene records the key. */
  Clicked: { key: Schema.String },
})

const draw = (
  h: Canvas.H<typeof Message.Type>,
  node: SceneNode,
): View.ElementBuilder<typeof Message.Type, never, any, any> => {
  switch (node.tag) {
    case "text":
      return h.text
        .key(node.key)
        .style(node.style as TextStyle)
        .on("click", Message.Clicked({ key: node.key }))
        .children(node.text ?? "")
    case "image":
      return h.image.key(node.key).style(node.style as ImageStyle)
    case "path":
      return h.path.key(node.key).style(node.style as PathStyle)
    case "box":
      return h.box
        .key(node.key)
        .style(node.style as BoxStyle)
        .children(...node.children.map((child) => draw(h, child)))
  }
}

/** Renders whatever scene it's given; `Clicked` appends to `clicks`. */
export const Scene = Canvas.component({
  name: "Scene",
  props: Schema.Struct({ scene: SceneNode }),
  model: Schema.Struct({ scene: SceneNode, clicks: Schema.Array(Schema.String) }),
  message: Message,
}).make({
  init: ($) => ({ scene: $.props.scene, clicks: [] }),
  update: {
    Set: ($, { scene }) => $.evolve({ scene }),
    Clicked: ($, { key }) => $.evolve({ clicks: (clicks) => [...clicks, key] }),
  },
  view: (h, model) => draw(h, model.scene),
})

/** Shorthands for writing scenes. */
export const box = (key: string, style: BoxStyle, ...children: ReadonlyArray<SceneNode>): SceneNode => ({
  key,
  tag: "box",
  style,
  children,
})
export const text = (key: string, style: TextStyle, content: string): SceneNode => ({
  key,
  tag: "text",
  style,
  text: content,
  children: [],
})
export const image = (key: string, style: ImageStyle): SceneNode => ({ key, tag: "image", style, children: [] })
export const path = (key: string, style: PathStyle): SceneNode => ({ key, tag: "path", style, children: [] })
