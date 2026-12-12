import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, Stream } from "effect"
import { TestClock } from "effect/testing"
import { Renderer } from "effect/ui"
import { CanvasHost, type Frame, mount } from "./CanvasHost.ts"
import { freshPaint, layer, pixel } from "./testing/Harness.ts"
import { box, Scene } from "./testing/Scene.ts"
import type { Element, Node } from "./Tree.ts"

const W = 120
const H = 40
const colors = ["#ff0000", "#00ff00", "#0000ff"] as const
const rgba = { "#ff0000": [255, 0, 0, 255], "#00ff00": [0, 255, 0, 255], "#0000ff": [0, 0, 255, 255] }

/** Mounts two boxes at 60 fps under the TestClock and records every frame after the first paint, with its time. */
const setup = Effect.gen(function* () {
  const host = yield* CanvasHost
  const renderer = (yield* Renderer.Renderer).host as Renderer.Host<Node>
  yield* mount(Scene, {
    scene: box(
      "root",
      { width: W, height: H, flexDirection: "row", background: "#000000" },
      box("a", { width: 20, height: 20, background: "#ffffff" }),
      box("b", { position: "absolute", left: 60, top: 10, width: 10, height: 10, background: "#ffffff" }),
    ),
  })
  const frames: Array<{ readonly at: number; readonly frame: Frame }> = []
  yield* host.frames.pipe(
    Stream.drop(1),
    Stream.runForEach((frame) => Effect.map(Clock.currentTimeMillis, (at) => frames.push({ at, frame }))),
    Effect.forkScoped,
  )
  yield* Effect.yieldNow
  const scene = host.root.children[0] as Element
  const [a, b] = scene.children as Array<Element>
  /** One host commit, as the renderer makes at the end of a flush. */
  const commit = (element: Element, name: string, value: unknown) => {
    renderer.setProp(element, name, value)
    renderer.commit?.()
  }
  return { host, frames, a: a!, b: b!, commit }
})

describe("frame rate", () => {
  it.effect("100 commits in one tick make one frame, painted with the last state", () =>
    Effect.gen(function* () {
      const { host, frames, a, commit } = yield* setup
      for (let i = 0; i < 100; i++) commit(a, "background", colors[i % 3])
      yield* Effect.yieldNow
      // The mount just painted: the next frame waits out the interval.
      assert.strictEqual(frames.length, 0)
      yield* TestClock.adjust("17 millis")
      assert.strictEqual(frames.length, 1)
      assert.deepStrictEqual(frames[0]!.frame.damage, [{ x: 0, y: 0, width: 20, height: 20 }])
      const snapshot = yield* host.snapshot
      assert.deepStrictEqual(pixel(snapshot, W, 5, 5), rgba[colors[99 % 3]!])
      assert.deepStrictEqual(snapshot, yield* freshPaint)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H, 4, 60))),
  )

  it.effect("a burst over 100 ms makes at most one frame per interval, and the last state is painted", () =>
    Effect.gen(function* () {
      const { host, frames, a, commit } = yield* setup
      for (let i = 0; i < 100; i++) {
        commit(a, "background", colors[i % 3])
        yield* TestClock.adjust("1 millis")
      }
      yield* TestClock.adjust("40 millis")
      // 100 ms at 60 fps: 6 intervals, plus the trailing frame.
      assert.isAtLeast(frames.length, 5)
      assert.isAtMost(frames.length, 7)
      for (let i = 1; i < frames.length; i++) assert.isAtLeast(frames[i]!.at - frames[i - 1]!.at, 1000 / 60)
      const snapshot = yield* host.snapshot
      assert.deepStrictEqual(pixel(snapshot, W, 5, 5), rgba[colors[99 % 3]!])
      assert.deepStrictEqual(snapshot, yield* freshPaint)
      // Nothing more is pending: no frame comes later.
      yield* TestClock.adjust("1 second")
      assert.isAtMost(frames.length, 7)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H, 4, 60))),
  )

  it.effect("the damage of coalesced commits is their union: a device fed only patches matches", () =>
    Effect.gen(function* () {
      const { host, frames, b, commit } = yield* setup
      const device = new Uint8ClampedArray(yield* host.snapshot)
      // Moved twice and recoloured in one interval: the frame must cover where it was first and where it ends.
      commit(b, "left", 90)
      commit(b, "background", "#ff0000")
      commit(b, "left", 30)
      yield* TestClock.adjust("17 millis")
      assert.strictEqual(frames.length, 1)
      const damage = frames[0]!.frame.damage
      const covers = (x: number, y: number) =>
        damage.some((r) => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height)
      assert.isTrue(covers(60, 10) && covers(69, 19), "where it was at the last frame")
      assert.isTrue(covers(30, 10) && covers(39, 19), "where it is now")
      assert.isFalse(covers(95, 15), "where it never was at a frame")
      for (const { rect, rgba } of frames[0]!.frame.patches)
        for (let row = 0; row < rect.height; row++)
          device.set(rgba.subarray(row * rect.width * 4, (row + 1) * rect.width * 4), ((rect.y + row) * W + rect.x) * 4)
      assert.deepStrictEqual(device, yield* freshPaint)
      assert.deepStrictEqual(pixel(device, W, 35, 15), [255, 0, 0, 255])
    }).pipe(Effect.scoped, Effect.provide(layer(W, H, 4, 60))),
  )

  it.effect("flush paints what is pending at once", () =>
    Effect.gen(function* () {
      const { host, frames, a, commit } = yield* setup
      commit(a, "background", "#0000ff")
      yield* host.flush
      yield* Effect.yieldNow
      assert.strictEqual(frames.length, 1)
      assert.deepStrictEqual(pixel(yield* host.snapshot, W, 5, 5), [0, 0, 255, 255])
      // The painter wakes to nothing left.
      yield* TestClock.adjust("1 second")
      assert.strictEqual(frames.length, 1)
    }).pipe(Effect.scoped, Effect.provide(layer(W, H, 4, 60))),
  )
})
