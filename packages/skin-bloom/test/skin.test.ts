import { diagnoseSkin, NOTE_KINDS, toSVGMarkup } from '@cytoid/notes'
import { expect, it } from 'vitest'
import { createContext } from '../../skin-flat/src/render'
import { buildSkin } from '../scripts/gen-skin'
import { designs } from '../src'
import document from '../src/bloom.skin.json'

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

it.each(['hold', 'long-hold'] as const)('fills the %s body and animates both layers', (kind) => {
  const ctx = createContext(kind)
  const { body, hold } = designs[kind]
  const geometry = kind === 'hold' ? { length: 220 } : { top: 70, bottom: 150 }
  const draw = (progress: number) => toSVGMarkup(body!.draw({ ...geometry, progress }, ctx))
  expect(draw(0)).not.toBe(draw(0.5))
  expect(draw(1)).not.toMatch(/NaN|Infinity/)
  for (const clip of [hold!.loopOver!, hold!.loopUnder!, hold!.progress!])
    expect(toSVGMarkup(clip.draw(0.1, ctx))).not.toBe(toSVGMarkup(clip.draw(0.35, ctx)))
})

it.each(NOTE_KINDS)('keeps timing readable alongside the grade for %s', (kind) => {
  const ctx = createContext(kind)
  const feedback = designs[kind].feedback
  const combined = feedback.combined.great!
  const t = combined.fast!.duration * 0.32
  const fast = toSVGMarkup(combined.fast!.draw(t, ctx))
  expect(fast).not.toBe(toSVGMarkup(combined.slow!.draw(t, ctx)))
  expect(fast.length).toBeGreaterThan(toSVGMarkup(feedback.judgement.great!.draw(t, ctx)).length)
})

it('uses distinct outlines for the main flowers and carries each petal into its burst', () => {
  const petals = new Set<string>()
  for (const kind of ['click', 'hold', 'long-hold', 'flick', 'click-drag-head', 'click-drag-child', 'drag-child', 'drop-click', 'drop-drag'] as const) {
    const ctx = createContext(kind)
    const hit = toSVGMarkup(designs[kind].enter!.draw(1, ctx))
    const clear = designs[kind].clear.perfect!
    const burst = toSVGMarkup(clear.draw(clear.duration * 0.2, ctx))
    const contour = burst.match(/<polygon [^>]*points="([^"]+)"/)?.[1]
    expect(contour).toBeTruthy()
    expect(hit).toContain(`points="${contour}"`)
    expect(petals.has(contour!)).toBe(false)
    petals.add(contour!)
  }
})

it.each(['drop-click', 'drop-drag'] as const)('keeps %s horizontal and still throughout the fall', (kind) => {
  const ctx = createContext(kind)
  const clip = designs[kind].enter!
  const frame = (t: number) => toSVGMarkup(clip.draw(t, ctx))
  expect(clip.duration).toBe(0)
  expect(frame(0)).toContain('<rect')
  expect(frame(0)).toBe(frame(0.75))
  expect(frame(0).match(/<rect /g)).toHaveLength(kind === 'drop-click' ? 3 : 2)
})

it.each(NOTE_KINDS.filter(kind => !kind.startsWith('drop')))('opens %s early and holds the final pose through judgement', (kind) => {
  const clip = designs[kind].enter!
  for (const direction of ['up', 'down'] as const) {
    const ctx = createContext(kind, { direction, heading: 0.73 })
    const frame = (t: number) => toSVGMarkup(clip.draw(t, ctx))
    expect(frame(0.15)).not.toBe(frame(0.45))
    expect(frame(0.45)).not.toBe(frame(0.8))
    expect(frame(0.8)).toBe(frame(1))
  }
})
