import type { SceneNode } from '@cytoid/notes'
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

function polygons(node: SceneNode): [number, number][][] {
  if (node.type === 'group')
    return node.children.flatMap(polygons)
  return node.type === 'poly' ? [node.points] : []
}

it('keeps the six Click seams tangent during the quadratic rise', () => {
  const ctx = createContext('click')
  const sample = (p: number) => polygons(designs.click.enter!.draw(p, ctx))
    .filter(points => points.length === 4 && points[3]![1] === -0.79)
  const initial = sample(0.42)
  expect(initial).toHaveLength(6)
  for (let i = 0; i <= 64; i++) {
    const t = i / 64
    const frame = sample(0.42 + 0.52 * t)
    const radius = 0.65 * (0.36 + 0.64 * t * t)
    expect(frame).toHaveLength(6)
    for (const [j, points] of frame.entries()) {
      // A tangent at T is perpendicular to the radius from the origin to T.
      for (const k of [0, 1]) {
        const [x, y] = points[k]!
        const hinge = points[3 - k]!
        expect(hinge).toEqual(initial[j]![3 - k])
        expect(Math.hypot(x, y)).toBeCloseTo(radius, 3)
        expect(Math.abs(x * (hinge[0] - x) + y * (hinge[1] - y))).toBeLessThan(0.0002)
      }
    }
  }
  expect(sample(0.94)).toEqual(sample(1))
})

it('aligns the Flick timing corners with the square bezel while leaving the sides open', () => {
  const ctx = createContext('flick')
  const frame = (p: number) => polygons(designs.flick.enter!.draw(p, ctx))
  for (const p of [0.75, 0.9, 0.97]) {
    const corners = frame(p).slice(0, 4)
    const extent = 1.04 + (1 - p) * 0.48 / 0.36
    for (const points of corners) {
      expect(points).toHaveLength(4)
      expect(points[0]![1]).toBeCloseTo(-extent)
      expect(points[3]![0]).toBeCloseTo(extent)
    }
  }
  expect(frame(1)[0]).toHaveLength(8)
})

it('keeps Flick angular through approach, hit and release', () => {
  const ctx = createContext('flick')
  const { enter, clear } = designs.flick
  for (const p of [0.42, 0.72, 0.86, 1]) {
    const scene = enter!.draw(p, ctx)
    const blades = polygons(scene).filter(points => points.length === 6)
    expect(blades).toHaveLength(4)
    for (const points of blades) {
      const r = points[1]![0]
      expect(points[0]).toEqual([0, -r])
      expect(points[2]![0] - points[2]![1]).toBeCloseTo(r)
    }
    expect(toSVGMarkup(scene)).not.toContain('<circle')
    expect(toSVGMarkup(clear.perfect!.draw(p * 0.1, ctx))).not.toContain('<circle')
  }
})
