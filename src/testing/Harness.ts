import { Effect, Layer, Stream } from "effect"
import { CanvasHost, type Frame, layer as canvasLayer, mount } from "../CanvasHost.ts"
import { Graphics } from "../Graphics.ts"
import * as NodeGraphics from "../NodeGraphics.ts"
import * as Paint from "../Paint.ts"
import type { Element } from "../Tree.ts"
import { Message, Scene, type SceneNode } from "./Scene.ts"

/** A canvas host on a `width` × `height` Skia surface, with `Graphics` for fresh surfaces. */
export const layer = (width: number, height: number, maxRects?: number) =>
  canvasLayer({ width, height, maxRects }).pipe(Layer.provideMerge(NodeGraphics.layer()))

/** Lets the renderer flush what the last messages changed. */
export const settle = Effect.sleep("2 millis")

/** The current tree painted from scratch on a new surface: what the incremental surface must equal. */
export const freshPaint = Effect.gen(function* () {
  const host = yield* CanvasHost
  const graphics = yield* Graphics
  const fresh = graphics.make(host.surface.width, host.surface.height)
  // Fresh rasters too, so a stale cached one can't hide.
  Paint.repaint(fresh.context, host.root, { x: 0, y: 0, width: fresh.width, height: fresh.height }, (element, box) =>
    Paint.rasterize(graphics.make, element, box),
  )
  return fresh.context.getImageData(0, 0, fresh.width, fresh.height).data
})

/** The RGBA of one pixel of a full surface snapshot. */
export const pixel = (rgba: Uint8ClampedArray, width: number, x: number, y: number) => {
  const i = (y * width + x) * 4
  return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]
}

/** Collects every frame the host publishes; `take` waits for the renderer, then returns the frames since the last call. */
export const watchFrames = Effect.gen(function* () {
  const host = yield* CanvasHost
  const frames: Array<Frame> = []
  yield* host.frames.pipe(
    Stream.runForEach((frame) => Effect.sync(() => frames.push(frame))),
    Effect.forkScoped,
  )
  yield* settle
  return { take: Effect.map(settle, () => frames.splice(0)) }
})

/**
 * Mounts `Scene` with `scene` and collects every frame from then on. `next`
 * waits for the renderer, then returns the frames since the last call.
 */
export const mountScene = Effect.fnUntraced(function* (scene: SceneNode) {
  const host = yield* CanvasHost
  const { take } = yield* watchFrames
  const root = yield* mount(Scene, { scene })
  yield* take
  return {
    host,
    root,
    next: take,
    set: (scene: SceneNode) =>
      Effect.andThen(
        Effect.sync(() => root.send(Message.Set({ scene }))),
        take,
      ),
    /** The element at `path` of child indexes from the scene's root element. */
    at: (...path: ReadonlyArray<number>): Element => {
      let element = host.root.children.find((c) => c._tag === "Element") as Element
      for (const index of path) element = element.children.filter((c) => c._tag === "Element")[index] as Element
      return element
    },
  }
})
