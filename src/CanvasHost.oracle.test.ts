import { assert, it } from "@effect/vitest"
import { Config, Effect, Layer, Stream } from "effect"
import { TestClock } from "effect/testing"
import { Renderer } from "effect/ui"
import { CanvasHost, type Frame, mount } from "./CanvasHost.ts"
import { Graphics } from "./Graphics.ts"
import * as Paint from "./Paint.ts"
import * as Rect from "./Rect.ts"
import { freshLayout, freshPaint, layer, mountScene, staleYogaStyles } from "./testing/Harness.ts"
import { Message, Scene, type SceneNode } from "./testing/Scene.ts"
import { each, type Element } from "./Tree.ts"

const W = 160
const H = 120

/** mulberry32: a small seeded PRNG, so a failing sequence can be replayed. */
const prng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const colors = ["#ef4444", "#22c55e", "#3b82f6", "#eab308", "rgba(0, 0, 0, 0.4)", "#ffffff", "#0f172a"]
const paths = ["M2 2 L22 2 L12 20 Z", "M12 2 A10 10 0 1 0 12.01 2", "M2 12 L22 12 M12 2 L12 22"]
const words = [
  "CPU",
  "42%",
  "a much longer label that overflows",
  "∑ 12.5 GB",
  "ok",
  "",
  "a paragraph long enough to wrap over several lines in any of these narrow boxes, and then some more",
  "line one\n  indented line two\n\nline four",
  "春天到了万物复苏 🚀🎉 emoji and CJK",
  "Supercalifragilisticexpialidocious",
]

const generator = (random: () => number, bitmap: unknown) => {
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1))
  const pick = <A>(values: ReadonlyArray<A>): A => values[Math.floor(random() * values.length)]!
  let next = 0
  const key = () => `n${next++}`

  /** One style property, chosen at random: the name and a value, or `undefined` to remove it. */
  const property = (tag: SceneNode["tag"]): [string, unknown] => {
    const states: Array<() => [string, unknown]> = [
      () => ["hover", pick([undefined, { background: pick(colors) }, { opacity: 0.5, borderColor: pick(colors) }])],
      () => [
        "active",
        pick([undefined, { background: pick(colors), borderRadius: int(2, 8) }, { color: pick(colors) }]),
      ],
    ]
    const common: Array<() => [string, unknown]> = [
      () => ["width", pick([undefined, int(4, 90), "50%", "auto"])],
      () => ["height", pick([undefined, int(4, 60), "40%"])],
      () => ["flexDirection", pick(["row", "column", undefined])],
      () => ["flexGrow", pick([0, 1, undefined])],
      () => ["gap", pick([0, int(1, 6), undefined])],
      () => [pick(["rowGap", "columnGap"]), pick([0, int(1, 8), undefined])],
      () => ["padding", pick([0, int(1, 6), [int(0, 4), int(0, 4)], undefined])],
      () => [
        pick(["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "paddingInline", "paddingBlock"]),
        pick([0, int(1, 8), undefined]),
      ],
      () => ["margin", pick([0, int(1, 4), undefined])],
      () => [
        pick(["marginTop", "marginRight", "marginBottom", "marginLeft", "marginInline", "marginBlock"]),
        pick([0, int(1, 6), "auto", undefined]),
      ],
      () => ["zIndex", pick([-1, 0, 1, 2, undefined])],
      () => ["alignItems", pick(["flex-start", "center", "stretch", undefined])],
      () => ["justifyContent", pick(["flex-start", "center", "space-between", undefined])],
      () => ["position", pick(["absolute", "relative", undefined])],
      () => ["left", pick([int(-20, W), undefined])],
      () => ["top", pick([int(-20, H), undefined])],
      () => [
        "background",
        pick([
          undefined,
          pick(colors),
          {
            angle: int(0, 359),
            stops: [
              [0, pick(colors)],
              [1, pick(colors)],
            ],
          },
        ]),
      ],
      () => ["borderRadius", pick([0, int(2, 14), undefined])],
      () => ["borderWidth", pick([0, int(1, 3), 1.5, undefined])],
      () => ["borderColor", pick([undefined, pick(colors)])],
      () => ["opacity", pick([undefined, 1, 0.5, 0.2, 0])],
      () => ["overflow", pick(["hidden", "visible", "scroll", "scroll", undefined])],
      () => ["layer", pick([true, undefined, undefined])],
      // Twice, so input often has a state to show among the many layout properties.
      ...states,
      ...states,
    ]
    const own: Record<SceneNode["tag"], Array<() => [string, unknown]>> = {
      box: [],
      text: [
        () => ["fontSize", int(8, 20)],
        () => ["color", pick(colors)],
        () => ["fontWeight", pick(["normal", "bold", undefined])],
        () => ["textAlign", pick(["left", "center", "right", undefined])],
        () => ["maxLines", pick([1, 2, undefined])],
        () => ["whiteSpace", pick(["normal", "nowrap", "pre-wrap", undefined])],
        () => ["lineHeight", pick([undefined, "normal", `${int(10, 24)}px`, pick([0.9, 1, 1.25, 1.5, 1.7])])],
        () => ["letterSpacing", pick([undefined, 0, 0.5, int(1, 4), -1, pick(["0.1em", "-0.05em", "0.25em"])])],
      ],
      image: [() => ["fit", pick(["contain", "cover", "fill", undefined])]],
      path: [
        () => ["d", pick(paths)],
        () => ["fill", pick([undefined, pick(colors)])],
        () => ["stroke", pick([undefined, pick(colors)])],
        () => ["strokeWidth", int(1, 4)],
        () => ["lineCap", pick(["butt", "round", undefined])],
      ],
    }
    return pick([...common, ...own[tag], ...own[tag]])()
  }

  const node = (depth: number): SceneNode => {
    const tag =
      depth >= 3 ? pick(["text", "image", "path"] as const) : pick(["box", "box", "text", "image", "path"] as const)
    const style: Record<string, unknown> = {}
    for (let i = int(1, 5); i > 0; i--) {
      const [name, value] = property(tag)
      if (value !== undefined) style[name] = value
    }
    if (tag === "image") Object.assign(style, { src: bitmap, width: int(8, 40), height: int(8, 40) })
    if (tag === "path")
      Object.assign(style, {
        d: pick(paths),
        viewBox: [0, 0, 24, 24],
        width: int(10, 40),
        height: int(10, 40),
        fill: pick(colors),
      })
    return {
      key: key(),
      tag,
      style,
      text: tag === "text" ? pick(words) : undefined,
      children: tag === "box" ? Array.from({ length: int(0, 4) }, () => node(depth + 1)) : [],
    }
  }

  /** A copy of `tree` with one random change. */
  const mutate = (tree: SceneNode): SceneNode => {
    const all: Array<SceneNode> = []
    const walk = (n: SceneNode) => {
      all.push(n)
      n.children.forEach(walk)
    }
    walk(tree)
    const target = pick(all)
    const boxes = all.filter((n) => n.tag === "box")
    const kind = int(0, 9)
    const change = (n: SceneNode): SceneNode | undefined => {
      if (n === target) {
        if (kind <= 4) {
          const [name, value] = property(n.tag)
          const style = { ...n.style }
          if (value === undefined) delete style[name]
          else style[name] = value
          return { ...n, style }
        }
        if (kind === 5 && n.tag === "text") return { ...n, text: pick(words) }
        if (kind === 6 && n !== tree) return undefined
      }
      let children = n.children.flatMap((child) => {
        const changed = change(child)
        return changed === undefined ? [] : [changed]
      })
      if (n === pick(boxes) && kind === 7) children = [...children.slice(0, 1), node(2), ...children.slice(1)]
      if (n === target && kind >= 8) children = [...children].sort(() => random() - 0.5)
      return { ...n, children }
    }
    return change(tree) ?? tree
  }

  /**
   * Pointer or wheel input, as the host gets it from a device, at a point in
   * a random element: a scroll container for the wheel, when there is one.
   */
  const input = (host: CanvasHost["Service"]) => {
    const elements: Array<Element> = []
    each(host.root, (e) => {
      if (e.box !== undefined && !Rect.isEmpty(Rect.intersection(e.box, { x: 0, y: 0, width: W, height: H })))
        elements.push(e)
    })
    const scrollers = elements.filter((e) => e.style.overflow === "scroll")
    const kind = int(0, 5)
    const target = kind <= 1 && scrollers.length > 0 ? pick(scrollers) : pick(elements)
    const area = Rect.intersection(target.box!, { x: 0, y: 0, width: W, height: H })
    const x = int(area.x, area.x + area.width - 1)
    const y = int(area.y, area.y + area.height - 1)
    switch (kind) {
      case 0:
      case 1:
        return host.wheel(x, y, pick([0, int(-60, 60)]), int(-60, 60))
      case 2:
        return host.pointer("move", x, y)
      case 3:
        return host.pointer("down", x, y)
      case 4:
        return host.pointer("up", x, y)
      default:
        return host.pointer("leave", x, y)
    }
  }

  return { node, mutate, input, random }
}

const hasPercentHeight = (node: SceneNode): boolean =>
  String(node.style.height).endsWith("%") || node.children.some(hasPercentHeight)

const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  let count = 0
  let first = -1
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i]) {
      count++
      if (first < 0) first = i
    }
  return { count, first: first < 0 ? undefined : { x: (first >> 2) % W, y: Math.floor((first >> 2) / W) } }
}

/** Writes a frame's patches into a device-side copy of the surface, as a consumer would. */
const applyFrame = (device: Uint8ClampedArray, frame: Frame) => {
  for (const { rect, rgba } of frame.patches)
    for (let row = 0; row < rect.height; row++)
      device.set(rgba.subarray(row * rect.width * 4, (row + 1) * rect.width * 4), ((rect.y + row) * W + rect.x) * 4)
}

/** 64 by default; `SEEDS=400 pnpm vitest run src/CanvasHost.oracle.test.ts` for a longer run. */
const Seeds = Config.Int("SEEDS").pipe(Config.withDefault(64))
const STEPS = 40

/** A 6 × 4 sprite, half purple, half transparent, for the images. */
const sprite = Effect.gen(function* () {
  const surface = (yield* Graphics).make(6, 4)
  surface.context.fillStyle = "#a855f7"
  surface.context.rect(0, 0, 3, 4)
  surface.context.fill()
  return surface.canvas
})

/** The random tree of `seed`, and its mutations. */
const sequence = (seed: number, bitmap: unknown) => {
  const { node, mutate, input, random } = generator(prng(seed), bitmap)
  const tree: SceneNode = {
    key: "root",
    tag: "box",
    style: { width: W, height: H, flexDirection: "row" },
    children: [node(1), node(1), node(1)],
  }
  return { tree, mutate, input, random }
}

/**
 * Checks the host after a step: its layout against a fresh one, its surface
 * against a fresh full paint, and a device copy built only from patches
 * against the same.
 */
const check = Effect.fnUntraced(function* (seed: number, step: number, tree: SceneNode, device: Uint8ClampedArray) {
  // Yoga lays out a percentage of a height that depends on the children differently
  // depending on what it laid out before; such trees aren't compared with a fresh layout.
  const styles = yield* staleYogaStyles
  assert.deepStrictEqual(styles, [], `seed ${seed} step ${step}: stale yoga style ${styles.join(" | ")}`)
  if (!hasPercentHeight(tree)) {
    const stale = yield* freshLayout
    assert.deepStrictEqual(stale, [], `seed ${seed} step ${step}: stale layout ${stale.join(" | ")}`)
  }
  const host = yield* CanvasHost
  const snapshot = yield* host.snapshot
  const fresh = yield* freshPaint
  const off = diff(snapshot, fresh)
  assert.strictEqual(
    off.count,
    0,
    `seed ${seed} step ${step}: ${off.count} bytes differ, first at ${off.first?.x},${off.first?.y}`,
  )
  const mirror = diff(device, fresh)
  assert.strictEqual(mirror.count, 0, `seed ${seed} step ${step}: device copy is off by ${mirror.count} bytes`)
})

it.live(
  `incremental paint equals a fresh full paint, pixel for pixel (64 seeds by default × ${STEPS} random steps)`,
  () =>
    Effect.gen(function* () {
      const seeds = yield* Seeds
      const bitmap = yield* sprite
      let partial = 0
      let layered = 0
      let inputs = 0
      let frames = 0
      for (let seed = 1; seed <= seeds; seed++) {
        let { tree, mutate, input, random } = sequence(seed, bitmap)
        yield* Effect.scoped(
          Effect.gen(function* () {
            const scene = yield* mountScene(tree)
            // Seed the device copy with a full snapshot, then only ever apply patches.
            const device = new Uint8ClampedArray(yield* scene.host.snapshot)
            yield* check(seed, 0, tree, device)
            for (let step = 1; step <= STEPS; step++) {
              // A quarter of the steps are input: wheel turns, pointer moves, presses and releases.
              const isInput = random() < 0.25
              const got = isInput
                ? yield* Effect.andThen(
                    Effect.sync(() => input(scene.host)),
                    scene.next,
                  )
                : yield* scene.set((tree = mutate(tree)))
              if (isInput && got.length > 0) inputs++
              for (const frame of got) {
                frames++
                if (frame.damage.reduce((sum, r) => sum + r.width * r.height, 0) < W * H) partial++
                applyFrame(device, frame)
              }
              yield* check(seed, step, tree, device)
              if (Paint.layersOf(scene.host.root).length > 0) layered++
            }
          }),
        )
      }
      // The sequences must mostly exercise partial repaints, not full ones, often layers,
      // and input that changed what shows: scrolls, hovers and presses.
      assert.isAbove(frames, seeds * STEPS * 0.25)
      assert.isAbove(partial, frames * 0.5)
      assert.isAbove(layered, seeds * STEPS * 0.2)
      assert.isAbove(inputs, seeds * STEPS * 0.02)
    }).pipe(Effect.provide(layer(W, H))),
  120_000,
)

it.effect(
  "at 60 fps, commits coalesced into one frame still paint exactly (16 seeds × 20 frames of 1–4 updates)",
  () => {
    let commits = 0
    // Counts the renderer's commits, to prove several went into one frame.
    const counting = Layer.effect(
      Renderer.Renderer,
      Effect.gen(function* () {
        const renderer = yield* Renderer.Renderer
        return {
          ...renderer,
          host: {
            ...renderer.host,
            commit: () => {
              commits++
              renderer.host.commit?.()
            },
          },
        }
      }),
    )
    return Effect.gen(function* () {
      const host = yield* CanvasHost
      const bitmap = yield* sprite
      let frameCount = 0
      for (let seed = 1; seed <= 16; seed++) {
        let { tree, mutate } = sequence(seed, bitmap)
        const burst = prng(seed + 1000)
        yield* Effect.scoped(
          Effect.gen(function* () {
            const root = yield* mount(Scene, { scene: tree })
            const frames: Array<Frame> = []
            yield* host.frames.pipe(
              Stream.drop(1),
              Stream.runForEach((frame) => Effect.sync(() => frames.push(frame))),
              Effect.forkScoped,
            )
            yield* Effect.yieldNow
            const device = new Uint8ClampedArray(yield* host.snapshot)
            for (let step = 1; step <= 20; step++) {
              for (let k = 1 + Math.floor(burst() * 4); k > 0; k--) {
                tree = mutate(tree)
                root.send(Message.Set({ scene: tree }))
                yield* TestClock.adjust("2 millis")
              }
              yield* TestClock.adjust("17 millis")
              frameCount += frames.length
              for (const frame of frames.splice(0)) applyFrame(device, frame)
              yield* check(seed, step, tree, device)
            }
          }),
        )
      }
      assert.isAbove(commits, frameCount * 1.5, "most frames carry several commits")
    }).pipe(Effect.provide(counting.pipe(Layer.provideMerge(layer(W, H, 4, 60)))))
  },
  60_000,
)
