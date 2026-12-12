/**
 * The canvas host: an effect/ui `Renderer.Host` over a retained tree that
 * Yoga lays out and a 2D context paints. The renderer calls the host only
 * for real changes, so each call marks what it invalidates; `commit` lays
 * out if it must, turns the marks into damage rectangles, repaints only
 * those, and publishes them as a `Frame`.
 */
// oxlint-disable typescript/no-explicit-any -- effect/ui's builder and handler generics are invariant; its own vocabularies (Html, OpenTui) write "any builder" with any.
import { Clock, Context, Effect, Equal, Layer, PubSub, Queue, Schema, type Scope, Stream } from "effect"
import { type Component, Renderer, type View } from "effect/ui"
import { MeasureMode } from "yoga-layout"
import * as Canvas from "./Canvas.ts"
import { Graphics, type GraphicsError, type Surface } from "./Graphics.ts"
import * as Layout from "./Layout.ts"
import * as Paint from "./Paint.ts"
import * as Rect from "./Rect.ts"
import * as TextLayout from "./TextLayout.ts"
import type { Bitmap } from "./Style.ts"
import { each, Element, type Node, Text } from "./Tree.ts"

/** The pixels of one damaged rectangle, as they are after the commit, row by row in RGBA. */
export const Patch = Schema.Struct({
  rect: Rect.Rect,
  rgba: Schema.instanceOf(Uint8ClampedArray),
})
export type Patch = typeof Patch.Type

/** One commit's damage: the rectangles that changed and their new pixels. */
export const Frame = Schema.Struct({
  damage: Schema.Array(Rect.Rect),
  patches: Schema.Array(Patch),
})
export type Frame = typeof Frame.Type

const measureKeys = new Set(["fontSize", "fontWeight", "fontFamily", "lineHeight", "whiteSpace", "maxLines"])

export class CanvasHost extends Context.Service<
  CanvasHost,
  {
    /** The container to mount on. */
    readonly root: Element
    readonly surface: Surface
    /** The whole surface as it is now, then the damage of every commit. */
    readonly frames: Stream.Stream<Frame>
    /**
     * The canvases the host keeps, as of the last frame: the base, with every
     * element outside a layer, then one per element styled `layer: true`, in
     * the order they are composited. Without layers the base is `surface`.
     */
    readonly canvases: () => ReadonlyArray<{ readonly element: Element | undefined; readonly surface: Surface }>
    /** Paints what the commits since the last frame changed now, without waiting for the frame interval. */
    readonly flush: Effect.Effect<void>
    /** The whole surface in RGBA. */
    readonly snapshot: Effect.Effect<Uint8ClampedArray<ArrayBuffer>>
    readonly png: Effect.Effect<Uint8Array, GraphicsError>
    /**
     * Fires a pointer event at a point: the innermost element under it with a
     * handler gets it. A `pointerup` on the element whose `click` handler the
     * last `pointerdown` hit also fires `click`. Returns whether a handler
     * produced a message.
     */
    readonly pointer: (type: "pointerdown" | "pointerup", x: number, y: number) => boolean
  }
>()("@neolectron/effect-ui-canvas/CanvasHost") {}

/**
 * A surface of `width` × `height` pixels with the canvas host on it, for
 * `mount`. `maxRects` caps the damage rectangles of one frame (4 by default).
 *
 * Commits don't paint at once. Each one adds its damage, and the host paints
 * them all as one frame once the commits of the current tick are in, and no
 * sooner than `1000 / maxFps` ms after the last frame (60 by default;
 * `Infinity` paints after every tick). Waiting goes through Effect's `Clock`,
 * so a `TestClock` drives it.
 */
export const layer = (options: {
  readonly width: number
  readonly height: number
  readonly maxRects?: number | undefined
  readonly maxFps?: number | undefined
}): Layer.Layer<CanvasHost | Renderer.Renderer | Canvas.Host, never, Graphics> =>
  Layer.effectContext(
    Effect.gen(function* () {
      const graphics = yield* Graphics
      const context = yield* Effect.context<never>()
      const { width, height } = options
      const maxRects = options.maxRects ?? 4
      const bounds: Rect.Rect = { x: 0, y: 0, width, height }
      const surface = graphics.make(width, height)
      const ctx = surface.context
      const frames = yield* PubSub.unbounded<Frame>()

      const root = new Element("surface", Layout.makeNode())
      root.yoga.setWidth(width)
      root.yoga.setHeight(height)
      root.box = bounds
      yield* Effect.addFinalizer(() => Effect.sync(() => root.yoga.freeRecursive()))

      let layoutDirty = false
      /** Elements whose own paint changed. */
      const dirty = new Set<Element>()
      /** Elements whose paint changed for everything inside them too. */
      const dirtySubtrees = new Set<Element>()
      const detached = new Set<Element>()
      const decoded = new WeakMap<Uint8Array, Bitmap>()

      /**
       * The canvases: the base, with every element outside a layer, then one
       * per layer, in tree order. Each keeps the rectangles to repaint on it.
       * Without layers the base is the surface itself; with them, the surface
       * is where they are composited.
       */
      interface Canvas {
        readonly root: Element | undefined
        surface: Surface
        readonly damage: Array<Rect.Rect>
      }
      const base: Canvas = { root: undefined, surface, damage: [] }
      let layers: Array<Canvas> = []
      /** Elements styled `layer: true`, attached or not. */
      const layerMarks = new Set<Element>()
      let layersDirty = false

      /** The canvas the element paints on. */
      const canvasOf = (element: Element): Canvas => {
        if (layers.length > 0)
          for (let at: Element | undefined = element; at !== undefined; at = at.parent) {
            const layer = Paint.isLayer(at) ? layers.find((l) => l.root === at) : undefined
            if (layer !== undefined) return layer
          }
        return base
      }

      /** Where the surface must be composited again though no canvas repaints there. */
      const recomposite: Array<Rect.Rect> = []

      /**
       * Finds the layers again. A subtree that gets a canvas of its own, or
       * loses it, is repainted on both canvases where it lies; a layer that
       * goes away is composited out where it was.
       */
      const syncLayers = () => {
        const roots = layerMarks.size === 0 ? [] : Paint.layersOf(root)
        if (roots.length === layers.length && roots.every((r, i) => layers[i]!.root === r)) return
        const before = layers
        const next = roots.map(
          (r) => before.find((l) => l.root === r) ?? { root: r, surface: graphics.make(width, height), damage: [] },
        )
        for (const layer of next)
          if (!before.includes(layer) && layer.root!.bounds !== undefined) {
            // Its pixels move from the canvas it was on, which canvasOf still finds, to its own.
            canvasOf(layer.root!).damage.push(layer.root!.bounds)
            layer.damage.push(layer.root!.bounds)
          }
        const gone = before.filter((l) => !next.includes(l))
        // Layers that stay but swap places are composited again where they lie.
        const kept = before.filter((l) => next.includes(l))
        if (kept.some((l, i) => next.filter((n) => kept.includes(n))[i] !== l))
          for (const l of kept) if (l.root!.bounds !== undefined) recomposite.push(l.root!.bounds)
        if (layers.length === 0 && next.length > 0) {
          // The surface held the base: it moves to a canvas of its own.
          const own = graphics.make(width, height)
          own.context.drawImage(surface.canvas as Bitmap, 0, 0, width, height, 0, 0, width, height)
          base.surface = own
        }
        layers = next
        for (const layer of gone) {
          recomposite.push(...layer.damage)
          if (layer.root!.bounds !== undefined && attached(layer.root!)) {
            recomposite.push(layer.root!.bounds)
            canvasOf(layer.root!).damage.push(layer.root!.bounds)
          }
        }
        if (layers.length === 0 && base.surface !== surface) {
          // Back to the base alone: the surface becomes the base again.
          Paint.composite(ctx, [base.surface], bounds)
          base.surface = surface
        }
      }

      const attached = (element: Element): boolean => {
        let at: Element | undefined = element
        while (at.parent !== undefined) at = at.parent
        return at === root
      }

      /** The element's own paint changed: drop its bitmap, repaint its box. */
      const repaint = (element: Element) => {
        element.raster = undefined
        dirty.add(element)
      }

      /** Its size may have changed too. Only `text` and `image` are measured; text elsewhere, such as the empty node a blank view leaves, isn't drawn. */
      const remeasure = (element: Element) => {
        repaint(element)
        if (element.tag !== "text" && element.tag !== "image") return
        element.yoga.markDirty()
        layoutDirty = true
      }

      /**
       * Breaks the text into lines at the width Yoga offers: all of it when it
       * fixes the width, as wide as the widest line when it caps it, and
       * unbroken when it leaves it open. The height is the lines'.
       */
      const measureText = (element: Element) => (w: number, wMode: MeasureMode) => {
        const open = wMode === MeasureMode.Undefined || Number.isNaN(w)
        const { width: widest, height } = TextLayout.lines(element, open ? Infinity : w, ctx)
        const width = Math.ceil(widest)
        return { width: wMode === MeasureMode.Exactly ? w : open ? width : Math.min(width, w), height }
      }

      /** Its own size, kept in proportion to a size the layout fixes, and shrunk to fit a maximum. */
      const measureImage = (element: Element) => (w: number, wMode: MeasureMode, h: number, hMode: MeasureMode) => {
        const image = element.bitmap
        if (image === undefined) return { width: 0, height: 0 }
        const ratio = image.width / image.height
        const width = wMode === MeasureMode.Exactly ? w : hMode === MeasureMode.Exactly ? h * ratio : image.width
        const height = hMode === MeasureMode.Exactly ? h : wMode === MeasureMode.Exactly ? w / ratio : image.height
        const fit = Math.min(
          1,
          wMode === MeasureMode.AtMost ? w / width : 1,
          hMode === MeasureMode.AtMost ? h / height : 1,
        )
        return { width: Math.round(width * fit), height: Math.round(height * fit) }
      }

      const setImage = (element: Element, src: unknown) => {
        if (src instanceof Uint8Array) {
          element.bitmap = decoded.get(src)
          if (element.bitmap === undefined) {
            Effect.runForkWith(context)(
              graphics.decodeImage(src).pipe(
                Effect.tap((bitmap) =>
                  Effect.sync(() => {
                    decoded.set(src, bitmap)
                    if (element.style.src !== src) return
                    element.bitmap = bitmap
                    remeasure(element)
                    commit()
                  }),
                ),
                Effect.catch((error) => Effect.logWarning("effect-ui-canvas: image decode failed", error)),
              ),
            )
          }
        } else {
          element.bitmap = src as Bitmap | undefined
        }
        remeasure(element)
      }

      const detach = (node: Node) => {
        const parent = node.parent
        if (parent === undefined) return
        parent.children.splice(parent.children.indexOf(node), 1)
        node.parent = undefined
        if (node._tag === "Element") {
          parent.yoga.removeChild(node.yoga)
          layoutDirty = true
        } else {
          remeasure(parent)
        }
      }

      /** Lays out, finds every element whose box moved, and records old and new box as damage. */
      const relayout = () => {
        Layout.calculate(root.yoga, width, height)
        /** Records moved boxes, and returns the element's bounds. */
        const walk = (element: Element, x: number, y: number): Rect.Rect => {
          let bounds = element.box!
          for (const child of element.children) {
            if (child._tag !== "Element") continue
            const l = child.yoga.getComputedLayout()
            const box = { x: x + l.left, y: y + l.top, width: l.width, height: l.height }
            if (child.box === undefined || !Rect.equals(child.box, box)) {
              if (child.box?.width !== box.width || child.box.height !== box.height) child.raster = undefined
              const canvas = canvasOf(child)
              if (child.box !== undefined) canvas.damage.push(child.box)
              canvas.damage.push(box)
              // A clip that moved changes what the layers inside it show.
              if (child.style.overflow === "hidden")
                for (const layer of layers)
                  if (layer !== canvas && contains(child, layer.root!)) {
                    if (child.box !== undefined) layer.damage.push(child.box)
                    layer.damage.push(box)
                  }
              child.box = box
            }
            bounds = Rect.union(bounds, walk(child, box.x, box.y))
          }
          element.bounds = bounds
          return bounds
        }
        walk(root, 0, 0)
      }

      const contains = (ancestor: Element, element: Element): boolean => {
        for (let at: Element | undefined = element; at !== undefined; at = at.parent) if (at === ancestor) return true
        return false
      }

      const raster: Paint.Raster = (element, box) => (element.raster ??= Paint.rasterize(graphics.make, element, box))

      /** Lays out and paints everything the commits since the last frame changed, as one frame. */
      const paint = (): boolean => {
        if (layoutDirty) relayout()
        layoutDirty = false
        if (layersDirty) syncLayers()
        layersDirty = false
        for (const element of dirty)
          if (element.box !== undefined && attached(element)) canvasOf(element).damage.push(element.box)
        for (const element of dirtySubtrees)
          if (attached(element)) each(element, (e) => e.box !== undefined && canvasOf(e).damage.push(e.box))
        dirty.clear()
        dirtySubtrees.clear()
        for (const element of detached) if (element.parent === undefined) element.yoga.freeRecursive()
        detached.clear()
        const canvases = [base, ...layers]
        // Each canvas repaints only its own damage; the surface shows all of it.
        const rects = Rect.merge([...recomposite, ...canvases.flatMap((c) => c.damage)], bounds, maxRects)
        recomposite.length = 0
        for (const canvas of canvases) {
          const own = layers.length === 0 ? rects : Rect.merge(canvas.damage, bounds, maxRects)
          for (const rect of own) Paint.repaint(canvas.surface.context, root, rect, raster, canvas.root)
          canvas.damage.length = 0
        }
        if (rects.length === 0) return false
        if (layers.length > 0)
          for (const rect of rects)
            Paint.composite(
              ctx,
              canvases.map((c) => c.surface),
              rect,
            )
        PubSub.publishUnsafe(frames, frameOf(rects))
        return true
      }

      // A commit wakes the painter; commits that come while it waits ride along.
      const wake = yield* Queue.sliding<void>(1)
      const commit = () => {
        Queue.offerUnsafe(wake, undefined)
      }
      const interval = 1000 / (options.maxFps ?? 60)
      let last = -Infinity
      const flush = Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Effect.sync(() => {
          if (paint()) last = now
        }),
      )
      yield* Queue.take(wake).pipe(
        // The rest of this tick's commits.
        Effect.andThen(Effect.yieldNow),
        Effect.andThen(Clock.currentTimeMillis),
        Effect.flatMap((now) => (last + interval > now ? Effect.sleep(last + interval - now) : Effect.void)),
        Effect.andThen(Queue.clear(wake)),
        Effect.andThen(flush),
        Effect.forever,
        Effect.forkScoped,
      )

      const frameOf = (rects: ReadonlyArray<Rect.Rect>): Frame => ({
        damage: rects,
        patches: rects.map((rect) => ({
          rect,
          rgba: ctx.getImageData(rect.x, rect.y, rect.width, rect.height).data,
        })),
      })

      /** The innermost element of `layer`'s canvas under the point, topmost first. */
      const hitIn = (element: Element, x: number, y: number, layer: Element | undefined): Element | undefined => {
        const box = element.box
        if (box === undefined || (element !== layer && Paint.isLayer(element))) return undefined
        const inside = Rect.containsPoint(box, x, y)
        if (element.style.overflow === "hidden" && !inside) return undefined
        for (let i = element.children.length - 1; i >= 0; i--) {
          const child = element.children[i]!
          const found = child._tag === "Element" ? hitIn(child, x, y, layer) : undefined
          if (found !== undefined) return found
        }
        return inside ? element : undefined
      }

      /** The element under the point: the layers on top first, as they are composited, then the base. */
      const hit = (x: number, y: number): Element | undefined => {
        for (let i = layers.length - 1; i >= 0; i--) {
          const layer = layers[i]!.root!
          let clipped = false
          for (let at = layer.parent; at !== undefined; at = at.parent)
            if (at.style.overflow === "hidden" && at.box !== undefined && !Rect.containsPoint(at.box, x, y))
              clipped = true
          const found = clipped ? undefined : hitIn(layer, x, y, layer)
          if (found !== undefined) return found
        }
        return hitIn(root, x, y, undefined)
      }

      /** The element from `start` up that handles `event`. */
      const handlerOf = (start: Element | undefined, event: string): Element | undefined => {
        for (let at = start; at !== undefined; at = at.parent) if (at.events?.handlers[event] !== undefined) return at
        return undefined
      }

      const fire = (element: Element | undefined, event: string, payload: Canvas.PointerPayload): boolean => {
        const events = element?.events
        const handler = events?.handlers[event]
        return events !== undefined && handler !== undefined && events.dispatch(event, handler, payload)
      }

      let pressed: Element | undefined
      const pointer = (type: "pointerdown" | "pointerup", x: number, y: number): boolean => {
        const target = hit(x, y)
        const payload = { x, y }
        if (type === "pointerdown") {
          pressed = handlerOf(target, "click")
          return fire(handlerOf(target, "pointerdown"), "pointerdown", payload)
        }
        const up = fire(handlerOf(target, "pointerup"), "pointerup", payload)
        const clicked = handlerOf(target, "click")
        const click = clicked !== undefined && clicked === pressed && fire(clicked, "click", payload)
        pressed = undefined
        return up || click
      }

      const host: Renderer.Host<Node> = {
        createElement: (tag) => {
          const element = new Element(tag, Layout.makeNode())
          if (tag === "text") element.yoga.setMeasureFunc(measureText(element))
          else if (tag === "image") element.yoga.setMeasureFunc(measureImage(element))
          return element
        },
        createText: (text) => new Text(text),
        setText: (node, text) => {
          if (node._tag !== "Text" || node.text === text) return
          node.text = text
          if (node.parent !== undefined) remeasure(node.parent)
        },
        setAttr: () => {},
        setProp: (node, name, value) => {
          if (node._tag !== "Element" || Equal.equals(node.style[name], value)) return
          if (value === undefined) delete node.style[name]
          else node.style[name] = value
          if (Layout.apply(node.yoga, name, value)) layoutDirty = true
          if (name === "opacity" || name === "overflow") dirtySubtrees.add(node)
          if (name === "layer") {
            if (value === true) layerMarks.add(node)
            else layerMarks.delete(node)
            layersDirty = true
          }
          if (name === "src") setImage(node, value)
          else if (name === "d") node.path = typeof value === "string" ? graphics.path(value) : undefined
          else if (measureKeys.has(name) && node.tag === "text") remeasure(node)
          repaint(node)
        },
        insertBefore: (parent, node, ref) => {
          if (parent._tag !== "Element") return
          detach(node)
          const index = ref === undefined ? -1 : parent.children.indexOf(ref)
          parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
          node.parent = parent
          if (node._tag === "Text") {
            remeasure(parent)
            return
          }
          detached.delete(node)
          let at = 0
          for (const sibling of parent.children) {
            if (sibling === node) break
            if (sibling._tag === "Element") at++
          }
          parent.yoga.insertChild(node.yoga, at)
          layoutDirty = true
          if (layerMarks.size > 0) layersDirty = true
          // Painting order changed even if no box moves.
          dirtySubtrees.add(node)
        },
        remove: (node) => {
          if (node._tag === "Element") {
            each(node, (element) => {
              if (element.box !== undefined) canvasOf(element).damage.push(element.box)
              element.box = undefined
            })
            detached.add(node)
            if (layerMarks.size > 0) layersDirty = true
          }
          detach(node)
        },
        parentOf: (node) => node.parent,
        nextOf: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1],
        setEvents: (node, handlers, dispatch) => {
          if (node._tag === "Element") node.events = { handlers, dispatch }
        },
        elements: [Canvas.name],
        controlled: new Set(),
        runsMounts: false,
        commit,
      }

      const service: CanvasHost["Service"] = {
        root,
        surface,
        // Subscribed before the surface is read, so no commit falls between them.
        frames: Stream.unwrap(
          Effect.map(PubSub.subscribe(frames), (subscription) =>
            Stream.concat(Stream.make(frameOf([bounds])), Stream.fromSubscription(subscription)),
          ),
        ),
        canvases: () => [base, ...layers].map((c) => ({ element: c.root, surface: c.surface })),
        flush,
        snapshot: Effect.sync(() => ctx.getImageData(0, 0, width, height).data),
        png: surface.png,
        pointer,
      }

      return Context.make(CanvasHost, service).pipe(
        Context.add(Renderer.Renderer, { host }),
        Context.add(Canvas.Host, { box: (element: Element) => element.box }),
      )
    }),
  )

/** Mounts a canvas component on the `CanvasHost` surface for the life of the current Scope, and paints it. */
export const mount: <Name extends string, Props, Model, Msg, Events, R, V extends View.Elements>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, never>,
) => Effect.Effect<
  Renderer.Root<Model, Msg, Props>,
  never,
  R | Renderer.HostOf<V> | Renderer.Renderer | CanvasHost | Scope.Scope
> = Effect.fnUntraced(function* (component, props) {
  const host = yield* CanvasHost
  const root = yield* Renderer.mount(component, props, host.root)
  yield* host.flush
  return root
})
