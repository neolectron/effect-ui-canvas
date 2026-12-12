import { Effect, Layer, Stream } from "effect"
import { Edge, Gutter } from "yoga-layout"
import { CanvasHost, type Frame, layer as canvasLayer, mount } from "../CanvasHost.ts"
import { Graphics } from "../Graphics.ts"
import * as NodeGraphics from "../NodeGraphics.ts"
import * as Layout from "../Layout.ts"
import * as Paint from "../Paint.ts"
import * as Rect from "../Rect.ts"
import { each, type Element } from "../Tree.ts"
import { Message, Scene, type SceneNode } from "./Scene.ts"

/**
 * A canvas host on a `width` × `height` Skia surface, with `Graphics` for
 * fresh surfaces. It paints after every tick (`maxFps: Infinity`) unless
 * given a rate, so a test needn't wait out the frame interval.
 */
export const layer = (width: number, height: number, maxRects?: number, maxFps = Infinity) =>
  canvasLayer({ width, height, maxRects, maxFps }).pipe(Layer.provideMerge(NodeGraphics.layer()))

/** Lets the renderer flush what the last messages changed. */
export const settle = Effect.sleep("2 millis")

/** The current tree painted from scratch on a new surface: what the incremental surface must equal. */
export const freshPaint = Effect.gen(function* () {
  const host = yield* CanvasHost
  const graphics = yield* Graphics
  const fresh = graphics.make(host.surface.width, host.surface.height)
  // Lines broken again from scratch, so stale ones can't hide.
  each(host.root, (element) => {
    element.typeset.prepared = undefined
    element.typeset.lines = undefined
  })
  // Fresh rasters too, so a stale cached one can't hide.
  const all = { x: 0, y: 0, width: fresh.width, height: fresh.height }
  const raster: Paint.Raster = (element, box) => Paint.rasterize(graphics.make, element, box)
  // Neither the bounds nor the paint bounds the host keeps, so stale ones can't hide.
  const kept = new Map<Element, readonly [Rect.Rect | undefined, Rect.Rect | undefined]>()
  each(host.root, (element) => {
    kept.set(element, [element.bounds, element.paintBounds])
    element.bounds = undefined
    element.paintBounds = undefined
  })
  // Every canvas painted anew, then composited as the host does.
  const layers = Paint.layersOf(host.root)
  if (layers.length === 0) Paint.repaint(fresh.context, host.root, all, raster)
  else {
    const canvases = [undefined, ...layers].map((layer) => {
      const canvas = graphics.make(fresh.width, fresh.height)
      Paint.repaint(canvas.context, host.root, all, raster, layer)
      return canvas
    })
    Paint.composite(fresh.context, canvases, all)
  }
  for (const [element, [bounds, paintBounds]] of kept) {
    element.bounds = bounds
    element.paintBounds = paintBounds
  }
  return fresh.context.getImageData(0, 0, fresh.width, fresh.height).data
})

const allEdges = [
  Edge.Left,
  Edge.Top,
  Edge.Right,
  Edge.Bottom,
  Edge.Start,
  Edge.End,
  Edge.Horizontal,
  Edge.Vertical,
  Edge.All,
]

/** Everything a Yoga node was told about its style, as text to compare. */
const yogaStyleOf = (node: Layout.YogaNode): string =>
  JSON.stringify({
    size: [node.getWidth(), node.getHeight(), node.getMinWidth(), node.getMinHeight()],
    max: [node.getMaxWidth(), node.getMaxHeight(), node.getFlexBasis()],
    flex: [node.getFlexDirection(), node.getFlexWrap(), node.getFlexGrow(), node.getFlexShrink()],
    align: [node.getAlignItems(), node.getAlignSelf(), node.getJustifyContent(), node.getAlignContent()],
    box: [node.getAspectRatio(), node.getDisplay(), node.getBoxSizing(), node.getDirection()],
    position: [node.getPositionType(), node.getOverflow(), ...allEdges.map((e) => node.getPosition(e))],
    padding: allEdges.map((e) => node.getPadding(e)),
    margin: allEdges.map((e) => node.getMargin(e)),
    border: allEdges.map((e) => node.getBorder(e)),
    gap: [Gutter.All, Gutter.Row, Gutter.Column].map((g) => node.getGap(g)),
  })

/**
 * The elements whose Yoga style differs from a fresh node's given the
 * element's whole style at once: what a property applied out of order, or one
 * removed without bringing back the one it overrode, leaves behind.
 */
export const staleYogaStyles = Effect.gen(function* () {
  const host = yield* CanvasHost
  const stale: Array<string> = []
  each(host.root, (element) => {
    if (element === host.root) return
    const fresh = Layout.makeNode()
    for (const name of Object.keys(element.style)) Layout.apply(fresh, name, element.style)
    const want = yogaStyleOf(fresh)
    fresh.free()
    if (yogaStyleOf(element.yoga) !== want)
      stale.push(
        `${element.tag} ${JSON.stringify(element.style)}: yoga style ${yogaStyleOf(element.yoga)}, fresh ${want}`,
      )
  })
  return stale
})

/**
 * Lays the current tree out again from scratch, every text and image measured
 * anew, and returns the elements whose box differs from the one the host
 * keeps: what a stale measurement leaves behind.
 */
export const freshLayout = Effect.gen(function* () {
  const host = yield* CanvasHost
  const stale: Array<string> = []
  each(host.root, (element) => {
    element.typeset.prepared = undefined
    element.typeset.lines = undefined
    if (element.tag === "text" || element.tag === "image") element.yoga.markDirty()
  })
  Layout.calculate(host.root.yoga, host.surface.width, host.surface.height)
  const walk = (element: Element, x: number, y: number) => {
    for (const child of element.children) {
      if (child._tag !== "Element") continue
      // Taken out: neither it nor anything inside it has a box.
      if (child.style.display === "none") {
        each(child, (e) => {
          if (e.box !== undefined || e.paintBounds !== undefined)
            stale.push(`hidden ${e.tag} at ${JSON.stringify(e.box)}`)
        })
        continue
      }
      const l = child.yoga.getComputedLayout()
      // Scrolled as the host left it: whole pixels, within range.
      const box = {
        x: x + l.left - element.scrollLeft,
        y: y + l.top - element.scrollTop,
        width: l.width,
        height: l.height,
      }
      if (child.box === undefined || !Rect.equals(child.box, box))
        stale.push(`${child.tag} at ${JSON.stringify(child.box)}, fresh ${JSON.stringify(box)}`)
      // What it damages is what it paints now.
      const paint = Paint.paintBounds(child, box)
      if (child.paintBounds === undefined || !Rect.equals(child.paintBounds, paint))
        stale.push(`${child.tag} paints ${JSON.stringify(paint)}, kept ${JSON.stringify(child.paintBounds)}`)
      walk(child, box.x, box.y)
    }
  }
  walk(host.root, 0, 0)
  return stale
})

/** The RGBA of one pixel of a full surface snapshot. */
export const pixel = (rgba: Uint8ClampedArray, width: number, x: number, y: number) => {
  const i = (y * width + x) * 4
  return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]
}

/** Collects every frame the host publishes; `take` waits for the renderer, paints, then returns the frames since the last call. */
export const watchFrames = Effect.gen(function* () {
  const host = yield* CanvasHost
  const frames: Array<Frame> = []
  yield* host.frames.pipe(
    Stream.runForEach((frame) => Effect.sync(() => frames.push(frame))),
    Effect.forkScoped,
  )
  yield* settle
  // Paints what the renderer committed, then hands over the frames.
  return { take: Effect.map(Effect.andThen(settle, host.flush), () => frames.splice(0)) }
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
