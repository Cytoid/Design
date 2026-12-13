import { diagnoseSkin, NOTE_KINDS, toSVGMarkup } from '@cytoid/notes'
import { expect, it } from 'vitest'
import { createContext } from '../../skin-flat/src/render'
import { buildSkin } from '../scripts/gen-skin'
import { designs } from '../src'
import document from '../src/porcelain.skin.json'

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
