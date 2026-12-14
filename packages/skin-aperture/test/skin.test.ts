import { bounds, diagnoseSkin, NOTE_KINDS, toSVGMarkup } from '@cytoid/notes'
import { expect, it } from 'vitest'
import { createContext } from '../../skin-flat/src/render'
import { buildSkin } from '../scripts/gen-skin'
import { designs } from '../src'
import document from '../src/aperture.skin.json'

it('ships the deterministic, validated generator output', () => {
  expect(JSON.stringify(buildSkin())).toBe(JSON.stringify(document))
  expect(diagnoseSkin(document).errors).toEqual([])
})

it.each(NOTE_KINDS)('renders %s in both scan directions', (kind) => {
  const design = designs[kind]
  for (const direction of ['up', 'down'] as const) {
    const ctx = createContext(kind, { direction })
    const hit = toSVGMarkup(design.enter!.draw(1, ctx))
    expect(hit).toMatch(/<(circle|rect|path|polygon)/)
    expect(hit).not.toMatch(/NaN|Infinity/)
    for (const grade of ['perfect', 'great', 'good', 'bad'] as const) {
      const effect = design.clear[grade]!
      expect(toSVGMarkup(effect.draw(effect.duration * 0.15, ctx))).not.toMatch(/NaN|Infinity/)
    }
    if (kind.endsWith('head')) {
      const turned = createContext(kind, { direction, heading: Math.PI / 2 })
      expect(toSVGMarkup(design.enter!.draw(1, turned))).not.toBe(hit)
    }
  }
})

it.each(['hold', 'long-hold'] as const)('%s keeps moving on both sides of the pressed head', (kind) => {
  const ctx = createContext(kind)
  const { loopUnder, loopOver } = designs[kind].hold!
  for (const layer of [loopUnder!, loopOver!]) {
    const frame = (seconds: number) => toSVGMarkup(layer.draw(seconds, ctx))
    expect(layer.duration).toBeGreaterThan(0)
    expect(frame(layer.duration / 2)).not.toBe(frame(0))
    expect(frame(layer.duration)).toBe(frame(0))
  }
})

it('keeps the drag heading responsive during the running bezel loop', () => {
  const clip = designs['drag-head'].active!
  const draw = (heading: number, t: number) => toSVGMarkup(clip.draw(t, createContext('drag-head', { heading })))
  expect(draw(0, 0.2)).not.toBe(draw(0, 0))
  expect(draw(0, 0.2)).not.toBe(draw(Math.PI, 0.2))
})

it.each(['click', 'hold', 'long-hold', 'drag-head', 'click-drag-head'] as const)('contracts one timing ring onto the %s bezel', (kind) => {
  const ctx = createContext(kind)
  const extent = (p: number) => {
    const box = bounds(designs[kind].enter!.draw(p, ctx))!
    return Math.max(...box.map(Math.abs)) / (ctx.size / 2)
  }
  expect(extent(0.6)).toBeLessThan(1.16)
  let previous = extent(0.66)
  expect(previous).toBeGreaterThan(1.4)
  expect(previous).toBeLessThan(1.54)
  for (let i = 67; i <= 100; i++) {
    const current = extent(i / 100)
    expect(current).toBeLessThan(previous)
    previous = current
  }
  expect(previous).toBeCloseTo(1.04)
})

it('keeps the Perfect rim close to the Click footprint on dense charts', () => {
  const ctx = createContext('click')
  const effect = designs.click.clear.perfect!
  for (let i = 0; i <= 40; i++) {
    const box = bounds(effect.draw(i / 40 * effect.duration, ctx))
    if (box)
      expect(Math.max(...box.map(Math.abs))).toBeLessThan(ctx.size * 0.58)
  }
  expect(effect.draw(0.2, ctx).opacity).toBe(0)
})

it('opens six blades about fixed hinges with Flat’s uninterrupted quadratic rise', () => {
  const ctx = createContext('click')
  function blades(node: import('@cytoid/notes').SceneNode): [number, number][][] {
    if (node.type === 'group')
      return node.children.flatMap(blades)
    return node.type === 'poly' ? [node.points] : []
  }
  const sample = (p: number) => blades(designs.click.enter!.draw(p, ctx))
  const initial = sample(0.42)
  expect(initial).toHaveLength(6)
  for (let i = 0; i <= 32; i++) {
    const t = i / 32
    const frame = sample(0.42 + 0.52 * t)
    const [a, b, , hinge] = frame[0]!
    expect(hinge).toEqual(initial[0]![3])
    expect(Math.hypot(...a!)).toBeCloseTo(0.65 * (0.36 + 0.64 * t * t), 3)
    // The inner edge, extended back, must still pass through its hinge.
    const cross = (a![0] - hinge![0]) * (b![1] - hinge![1]) - (a![1] - hinge![1]) * (b![0] - hinge![0])
    expect(Math.abs(cross)).toBeLessThan(0.0005)
  }
  expect(sample(0.94)).toEqual(sample(1))
})
