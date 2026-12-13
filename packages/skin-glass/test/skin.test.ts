import { diagnoseSkin, NOTE_KINDS, toSVGMarkup } from '@cytoid/notes'
import { expect, it } from 'vitest'
import { createContext } from '../../skin-flat/src/render'
import { buildSkin } from '../scripts/gen-skin'
import { designs } from '../src'
import document from '../src/glass.skin.json'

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

it.each(['click', 'hold', 'long-hold', 'flick'] as const)('keeps the %s hit pose continuous', (kind) => {
  const ctx = createContext(kind)
  const d = designs[kind]
  const hit = toSVGMarkup(d.enter!.draw(1, ctx))
  expect(hit).not.toBe(toSVGMarkup(d.enter!.draw(0.82, ctx)))
  expect(hit).not.toMatch(/stroke="(?!none)|gradient|filter=/)
  for (const clip of [d.exit!, ...(d.hold ? [d.hold.press!] : [])]) {
    expect(toSVGMarkup(clip.draw(0, ctx))).toBe(hit)
    expect(toSVGMarkup(clip.draw(clip.duration * 0.6, ctx))).not.toBe(hit)
  }
})

it.each(['hold', 'long-hold', 'flick'] as const)('removes the %s intersection when its panes separate', (kind) => {
  const clip = designs[kind].exit!
  const sample = (p: number) => toSVGMarkup(clip.draw(p * clip.duration, createContext(kind)))
  const fill = kind === 'hold' ? '#503377' : kind === 'long-hold' ? '#087856' : '#F16A1D'
  expect(sample(0)).toContain(fill)
  expect(sample(0.75)).not.toContain(fill)
  expect(sample(0.75)).not.toMatch(/(?:width|height)="-/)
})
