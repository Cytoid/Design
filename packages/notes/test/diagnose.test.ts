import type { Skin } from '../src'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { diagnoseSkin, MAX_DRAW_DEPTH } from '../src'

let flatCache: unknown

/** The shipped Flat document, read once per run. */
async function flatDocument(): Promise<unknown> {
  flatCache ??= JSON.parse(await readFile(new URL('../../skin-flat/src/flat.skin.json', import.meta.url), 'utf8'))
  return flatCache
}

/** A tiny valid document: one vector clip bound to `click:enter`. */
function baseSkin(): Skin {
  return {
    schemaVersion: 2,
    id: 'diagnose-fixture',
    name: 'Diagnose fixture',
    frames: {
      dot: { type: 'circle', r: 24, fill: '#ffffff' },
    },
    animations: {
      pulse: {
        type: 'layers',
        tracks: { grow: { keys: [{ at: 0, value: 0.8 }, { at: 1, value: 1 }] } },
        layers: [{ source: { frame: 'dot' }, properties: { r: { multiply: [{ input: 'R' }, { track: 'grow' }] } } }],
      },
    },
    slots: { 'click:enter': { animation: 'pulse' } },
  }
}

function codes(diagnostics: { code: string }[]): string[] {
  return diagnostics.map(d => d.code)
}

describe('diagnoseSkin', () => {
  it('accepts the shipped Flat skin with zero errors', async () => {
    const diagnosis = diagnoseSkin(await flatDocument())
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.valid).toBe(true)
    expect(diagnosis.skin?.id).toBe('flat')
    expect(diagnosis.stats.frameCount).toBeGreaterThan(0)
    expect(diagnosis.stats.missingSlotCount).toBe(0)
  })

  it('collects every schema error in one pass', () => {
    const diagnosis = diagnoseSkin({
      schemaVersion: 3,
      id: 'constructor',
      name: 42,
      frames: { bad: { type: 'circle', r: 'big' } },
      animations: {},
      slots: {},
    })
    expect(diagnosis.valid).toBe(false)
    expect(diagnosis.skin).toBeNull()
    expect(diagnosis.errors.length).toBeGreaterThanOrEqual(3)
    expect(new Set(codes(diagnosis.errors))).toEqual(new Set(['schema']))
    const paths = diagnosis.errors.map(e => e.path)
    expect(paths).toContain('schemaVersion')
    expect(paths).toContain('id')
    expect(paths).toContain('name')
  })

  it('accepts tolerant meta fields, including custom keys', () => {
    const skin = baseSkin()
    skin.meta = {
      author: 'Skin Author',
      version: '2.1.0',
      description: 'A tolerant meta block.',
      license: 'CC-BY-4.0',
      tags: ['demo', 'vector'],
      homepage: 'https://example.com/skin',
      presets: { alt: { ring: '#ffffff' } },
    }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.skin?.meta).toMatchObject({
      author: 'Skin Author',
      version: '2.1.0',
      homepage: 'https://example.com/skin',
      presets: { alt: { ring: '#ffffff' } },
    })
  })

  it('reports the Cytoid standard curved-dash gate', () => {
    const skin = baseSkin()
    skin.frames.arc = { type: 'arc', r: 40, start: 0, end: Math.PI, stroke: '#ffffff', strokeWidth: 4, dash: [6, 6] }
    skin.animations.dashed = { type: 'layers', layers: [{ source: { frame: 'arc' } }] }
    skin.slots['click:clear:great'] = { animation: 'dashed' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(codes(diagnosis.warnings)).toContain('curved-dash')
    const warning = diagnosis.warnings.find(w => w.code === 'curved-dash')!
    expect(warning.severity).toBe('warning')
    expect(warning.slot).toBe('click:clear:great')
  })

  it('reports the Cytoid standard ring-dash downgrade', () => {
    const skin = baseSkin()
    skin.frames.ring = { type: 'ring', r: 40, width: 8, segments: 8, assemble: 1, stroke: '#ffffff', strokeWidth: 4 }
    skin.animations.dotted = { type: 'layers', layers: [{ source: { frame: 'ring' }, properties: { dash: [4, 4] } }] }
    skin.slots['click:clear:good'] = { animation: 'dotted' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(codes(diagnosis.warnings)).toContain('ring-dash')
  })

  it('reports image frames bound to a non-FX slot', () => {
    const skin = baseSkin()
    skin.frames.img = { type: 'image', src: 'assets/spark/000.png', x: -64, y: -64, w: 128, h: 128 }
    skin.animations.spark = { type: 'sequence', fps: 12, frames: ['img'] }
    skin.slots['click:enter'] = { animation: 'spark' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(codes(diagnosis.warnings)).toContain('image-non-fx')
    expect(diagnosis.stats.usesImages).toBe(true)
    expect(diagnosis.stats.usesSequences).toBe(true)
  })

  it('accepts images on clear / feedback FX slots without the non-FX warning', () => {
    const skin = baseSkin()
    skin.frames.img = { type: 'image', src: 'assets/spark/000.png', x: -64, y: -64, w: 128, h: 128 }
    skin.animations.spark = { type: 'sequence', fps: 12, frames: ['img'] }
    skin.slots['click:clear:perfect'] = { animation: 'spark' }
    skin.slots['click:feedback:judgement:perfect'] = { animation: 'spark' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(codes(diagnosis.warnings)).not.toContain('image-non-fx')
  })

  it('reports group nesting past the standard draw depth limit', () => {
    const skin = baseSkin()
    let frame: Skin['frames'][string] = { type: 'circle', r: 4, fill: '#ffffff' }
    for (let i = 0; i < 28; i++)
      frame = { type: 'group', children: [frame] }
    skin.frames.deep = frame
    skin.animations.deep = { type: 'layers', layers: [{ source: { frame: 'deep' } }] }
    let previous = 'deep'
    for (let i = 0; i < 5; i++) {
      const id = `deep-${i}`
      skin.animations[id] = { type: 'layers', layers: [{ source: { animation: previous }, properties: { opacity: 0.98 } }] }
      previous = id
    }
    skin.slots['click:enter'] = { animation: previous }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(codes(diagnosis.warnings)).toContain('draw-depth')
    expect(diagnosis.stats.maxDrawDepth).toBeGreaterThan(MAX_DRAW_DEPTH)
    const warning = diagnosis.warnings.find(w => w.code === 'draw-depth')!
    expect(warning.message).toContain(String(MAX_DRAW_DEPTH))
  })

  it('reports a drop miss clip without the standard exit ride', () => {
    const skin = baseSkin()
    skin.slots['drop-click:miss'] = { animation: 'pulse' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(codes(diagnosis.warnings)).toContain('drop-exit-contract')
    const warning = diagnosis.warnings.find(w => w.code === 'drop-exit-contract')!
    expect(warning.slot).toBe('drop-click:miss')
  })

  it('does not report the drop exit contract once the exit slot is bound', () => {
    const skin = baseSkin()
    skin.slots['drop-click:miss'] = { animation: 'pulse' }
    skin.slots['drop-click:exit'] = { animation: 'pulse' }
    expect(codes(diagnoseSkin(skin).warnings)).not.toContain('drop-exit-contract')
  })

  it('ranks inherited coverage as fallback or missing depending on the option', () => {
    const skin = baseSkin()
    const withFallback = diagnoseSkin(skin, { fallback: true })
    expect(withFallback.errors).toEqual([])
    const clear = withFallback.slots.find(s => s.slot === 'click:clear:perfect')!
    expect(clear.status).toBe('fallback')
    expect(clear.required).toBe(true)
    // a kind with any required slot missing is inherited as a whole
    expect(withFallback.slots.find(s => s.slot === 'click:enter')!.status).toBe('fallback')
    expect(withFallback.slots.find(s => s.slot === 'hold:enter')!.status).toBe('fallback')
    expect(withFallback.stats.missingSlotCount).toBe(0)
    expect(withFallback.stats.fallbackSlotCount).toBeGreaterThan(0)

    const withoutFallback = diagnoseSkin(skin, { fallback: false })
    expect(withoutFallback.valid).toBe(false)
    // every kind inherits: one error each, none of them feedback-specific
    expect(codes(withoutFallback.errors)).toEqual(Array.from({ length: 10 }).fill('missing-required-slots'))
    expect(withoutFallback.slots.find(s => s.slot === 'click:clear:perfect')!.status).toBe('missing')
    expect(withoutFallback.stats.missingSlotCount).toBeGreaterThan(0)
  })

  it('keeps a complete kind bound under fallback: false', () => {
    const skin = baseSkin()
    for (const grade of ['perfect', 'great', 'good', 'bad'] as const)
      skin.slots[`click:clear:${grade}`] = { animation: 'pulse' }
    skin.slots['click:exit'] = { animation: 'pulse' }
    const feedback = diagnoseSkin(skin, { fallback: false })
    // click's own slots are complete; its three feedback groups and the other
    // nine kinds still inherit
    expect(codes(feedback.errors).filter(code => code === 'missing-feedback-slots')).toHaveLength(3)
    expect(codes(feedback.errors).filter(code => code === 'missing-required-slots')).toHaveLength(9)
    expect(feedback.slots.find(s => s.slot === 'click:clear:perfect')!.status).toBe('bound')
    expect(feedback.slots.find(s => s.slot === 'click:enter')!.status).toBe('bound')
  })
})
