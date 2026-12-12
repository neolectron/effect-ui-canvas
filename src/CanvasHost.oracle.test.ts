import { assert, it } from "@effect/vitest"
import { Config, Effect } from "effect"
import type { Frame } from "./CanvasHost.ts"
import { Graphics } from "./Graphics.ts"
import { freshLayout, freshPaint, layer, mountScene } from "./testing/Harness.ts"
import type { SceneNode } from "./testing/Scene.ts"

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
    const common: Array<() => [string, unknown]> = [
      () => ["width", pick([undefined, int(4, 90), "50%", "auto"])],
      () => ["height", pick([undefined, int(4, 60), "40%"])],
      () => ["flexDirection", pick(["row", "column", undefined])],
      () => ["flexGrow", pick([0, 1, undefined])],
      () => ["gap", pick([0, int(1, 6), undefined])],
      () => ["padding", pick([0, int(1, 6), [int(0, 4), int(0, 4)], undefined])],
      () => ["margin", pick([0, int(1, 4), undefined])],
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
      () => ["overflow", pick(["hidden", "visible", undefined])],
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
        () => ["lineHeight", pick([undefined, int(10, 24)])],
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

  return { node, mutate }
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

it.live(
  `incremental paint equals a fresh full paint, pixel for pixel (64 seeds × ${STEPS} random mutations)`,
  () =>
    Effect.gen(function* () {
      const SEEDS = yield* Seeds
      const graphics = yield* Graphics
      const sprite = graphics.make(6, 4)
      sprite.context.fillStyle = "#a855f7"
      sprite.context.rect(0, 0, 3, 4)
      sprite.context.fill()
      let partial = 0
      for (let seed = 1; seed <= SEEDS; seed++) {
        const random = prng(seed)
        const { node, mutate } = generator(random, sprite.canvas)
        let tree: SceneNode = {
          key: "root",
          tag: "box",
          style: { width: W, height: H, flexDirection: "row" },
          children: [node(1), node(1), node(1)],
        }
        yield* Effect.scoped(
          Effect.gen(function* () {
            const scene = yield* mountScene(tree)
            const device = new Uint8ClampedArray(W * H * 4)
            const check = Effect.fnUntraced(function* (step: number) {
              // Yoga lays out a percentage of a height that depends on the children differently
              // depending on what it laid out before; such trees aren't compared with a fresh layout.
              if (!hasPercentHeight(tree)) {
                const stale = yield* freshLayout
                assert.deepStrictEqual(stale, [], `seed ${seed} step ${step}: stale layout ${stale.join(" | ")}`)
              }
              const snapshot = yield* scene.host.snapshot
              const fresh = yield* freshPaint
              const off = diff(snapshot, fresh)
              assert.strictEqual(
                off.count,
                0,
                `seed ${seed} step ${step}: ${off.count} bytes differ, first at ${off.first?.x},${off.first?.y}`,
              )
              const mirror = diff(device, fresh)
              assert.strictEqual(
                mirror.count,
                0,
                `seed ${seed} step ${step}: device copy is off by ${mirror.count} bytes`,
              )
            })
            // Seed the device copy with a full snapshot, then only ever apply patches.
            device.set(yield* scene.host.snapshot)
            yield* check(0)
            for (let step = 1; step <= STEPS; step++) {
              tree = mutate(tree)
              const got = yield* scene.set(tree)
              for (const frame of got) {
                if (frame.damage.reduce((sum, r) => sum + r.width * r.height, 0) < W * H) partial++
                applyFrame(device, frame)
              }
              yield* check(step)
            }
          }),
        )
      }
      // The sequences must mostly exercise partial repaints, not full ones.
      assert.isAbove(partial, SEEDS * STEPS * 0.3)
    }).pipe(Effect.provide(layer(W, H))),
  120_000,
)
