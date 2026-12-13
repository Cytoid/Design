import type { NoteKind, Skin } from '../src'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { animationDrawDepths, diagnoseSkin, MAX_DRAW_DEPTH, NOTE_KINDS, parseSkin, validateSkin } from '../src'

let flatCache: unknown
let classicCache: unknown

/** The shipped Flat document, read once per run. */
async function flatDocument(): Promise<unknown> {
  flatCache ??= JSON.parse(await readFile(new URL('../../skin-flat/src/flat.skin.json', import.meta.url), 'utf8'))
  return flatCache
}

/** The shipped Classic document, read once per run. */
async function classicDocument(): Promise<unknown> {
  classicCache ??= JSON.parse(await readFile(new URL('../../skin-classic/src/classic.skin.json', import.meta.url), 'utf8'))
  return classicCache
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

const CORE_PATHS = ['enter', 'clear:perfect', 'clear:great', 'clear:good', 'clear:bad']

/** Bind the given paths of one kind to the fixture `pulse` animation. */
function bindKind(skin: Skin, kind: NoteKind, paths: readonly string[]): void {
  for (const path of paths)
    skin.slots[`${kind}:${path}`] = { animation: 'pulse' }
}

/** A circle wrapped in `levels` nested group frames, so `frameDrawDepth === levels`. */
function nestedGroups(levels: number): Skin['frames'][string] {
  let frame: Skin['frames'][string] = { type: 'circle', r: 4, fill: '#ffffff' }
  for (let i = 0; i < levels; i++)
    frame = { type: 'group', children: [frame] }
  return frame
}

/** One layer binding an `levels`-deep group frame, i.e. draw depth `1 + levels`. */
function depthSkin(levels: number): Skin {
  const skin = baseSkin()
  skin.frames.nested = nestedGroups(levels)
  skin.animations.nested = { type: 'layers', layers: [{ source: { frame: 'nested' } }] }
  skin.slots['click:enter'] = { animation: 'nested' }
  return skin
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

  it('rejects group nesting past the standard draw depth limit', () => {
    const skin = baseSkin()
    skin.frames.deep = nestedGroups(28)
    skin.animations.deep = { type: 'layers', layers: [{ source: { frame: 'deep' } }] }
    let previous = 'deep'
    for (let i = 0; i < 5; i++) {
      const id = `deep-${i}`
      skin.animations[id] = { type: 'layers', layers: [{ source: { animation: previous }, properties: { opacity: 0.98 } }] }
      previous = id
    }
    skin.slots['click:enter'] = { animation: previous }
    const diagnosis = diagnoseSkin(skin)
    // PR #110 SkinValidator.cs:340-342 treats the painter ceiling as fatal.
    expect(diagnosis.valid).toBe(false)
    const errors = diagnosis.errors.filter(e => e.code === 'draw-depth')
    expect(errors).toHaveLength(1)
    expect(errors[0]!.severity).toBe('error')
    expect(errors[0]!.slot).toBe('click:enter')
    expect(errors[0]!.message).toContain(String(MAX_DRAW_DEPTH))
    expect(codes(diagnosis.warnings)).not.toContain('draw-depth')
    expect(diagnosis.stats.maxDrawDepth).toBeGreaterThan(MAX_DRAW_DEPTH)
  })

  it('enforces the painter ceiling at exactly MAX_DRAW_DEPTH', () => {
    const atLimit = depthSkin(MAX_DRAW_DEPTH - 1)
    expect(animationDrawDepths(atLimit).get('nested')).toBe(MAX_DRAW_DEPTH)
    expect(() => validateSkin(atLimit)).not.toThrow()

    const overLimit = depthSkin(MAX_DRAW_DEPTH)
    expect(animationDrawDepths(overLimit).get('nested')).toBe(MAX_DRAW_DEPTH + 1)
    expect(() => validateSkin(overLimit)).toThrow(new RegExp(`needs up to ${MAX_DRAW_DEPTH + 1} nested groups`))
  })

  it('counts only additive layers as extra painter groups', () => {
    const skin = baseSkin()
    skin.frames.nested = nestedGroups(20)
    skin.animations.plain = { type: 'layers', layers: [{ source: { frame: 'nested' } }] }
    skin.animations.normal = { type: 'layers', layers: [{ source: { frame: 'nested' }, blend: 'normal' }] }
    skin.animations.additive = { type: 'layers', layers: [{ source: { frame: 'nested' }, blend: 'add' }] }
    skin.slots['click:enter'] = { animation: 'additive' }
    const depths = animationDrawDepths(skin)
    // 1 animation root + 20 frame groups
    expect(depths.get('plain')).toBe(21)
    expect(depths.get('normal')).toBe(21)
    // `blend: 'add'` opens one extra offscreen group in PR #110
    expect(depths.get('additive')).toBe(22)
  })

  it('nests child layers one level below their parent frame instead of stacking its subtree', () => {
    const skin = baseSkin()
    skin.frames.static = nestedGroups(20)
    skin.animations.stack = { type: 'layers', layers: [{ source: { frame: 'static' } }] }
    skin.animations.nested = {
      type: 'layers',
      layers: [{ source: { frame: 'static' }, layers: [{ source: { frame: 'static' } }] }],
    }
    skin.animations.mixed = {
      type: 'layers',
      layers: [{ source: { frame: 'static' }, layers: [{ source: { frame: 'dot' }, layers: [{ source: { frame: 'dot' } }] }] }],
    }
    const depths = animationDrawDepths(skin)
    expect(depths.get('stack')).toBe(21)
    // 1 root + (1 child level + 20 frame levels); the frame's own static subtree
    // is replaced by the child nesting, never added on top (1 + 21 + 2 = 24).
    expect(depths.get('nested')).toBe(22)
    // a 2-deep child chain under a 20-level group stays at 1 + 20
    expect(depths.get('mixed')).toBe(21)
  })

  it('treats meta as opaque, including non-standard values', () => {
    const skin = baseSkin()
    const meta = { author: 123, palette: 'custom-string', tags: { foo: true } }
    skin.meta = meta as unknown as Skin['meta']
    expect(parseSkin(skin).meta).toEqual(meta)
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.skin?.meta).toEqual(meta)
    // a string palette is not a palette object, so no preview notice
    expect(codes(diagnosis.warnings)).not.toContain('meta-palette-info')

    for (const bad of [['author'], 'author', 42] as unknown[]) {
      expect(() => parseSkin({ ...baseSkin(), meta: bad })).toThrow(/invalid skin: meta/)
      expect(codes(diagnoseSkin({ ...baseSkin(), meta: bad }).errors)).toEqual(['schema'])
    }
  })

  it('warns about slots the PR #110 runtime never renders', () => {
    const skin = baseSkin()
    skin.slots['hold:loopOver'] = { animation: 'pulse' }
    skin.slots['long-hold:loopOver'] = { animation: 'pulse' }
    skin.slots['click-drag-head:active'] = { animation: 'pulse' }
    skin.slots['drag-head:active'] = { animation: 'pulse' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    const unrendered = diagnosis.warnings.filter(w => w.code === 'unrendered-slot')
    expect(unrendered.map(w => w.slot).sort()).toEqual(['click-drag-head:active', 'hold:loopOver', 'long-hold:loopOver'])
    expect(unrendered.every(w => w.severity === 'warning')).toBe(true)
    // drag-head:active is still drawn by PR #110
    expect(unrendered.map(w => w.slot)).not.toContain('drag-head:active')
  })

  it('warns about a missing exit only on complete kinds', () => {
    const skin = baseSkin()
    bindKind(skin, 'click', CORE_PATHS)
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    const unbound = diagnosis.warnings.filter(w => w.code === 'unbound-exit')
    expect(unbound.map(w => w.slot)).toEqual(['click:exit'])
    expect(unbound[0]!.severity).toBe('warning')
    // an inherited kind draws the fallback's exit, so nothing is reported
    expect(codes(diagnoseSkin(baseSkin()).warnings)).not.toContain('unbound-exit')
  })

  it('warns when a complete hold kind binds neither press nor progress', () => {
    const skin = baseSkin()
    bindKind(skin, 'hold', [...CORE_PATHS, 'body'])
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    const unbound = diagnosis.warnings.filter(w => w.code === 'unbound-hold-layers')
    expect(unbound.map(w => w.slot)).toEqual(['hold:press'])
    expect(unbound[0]!.severity).toBe('warning')

    skin.slots['hold:press'] = { animation: 'pulse' }
    skin.slots['hold:progress'] = { animation: 'pulse' }
    expect(codes(diagnoseSkin(skin).warnings)).not.toContain('unbound-hold-layers')
  })

  it('warns when hold:body reads duration or remaining, but not for long-hold:body', () => {
    for (const input of ['duration', 'remaining'] as const) {
      const skin = baseSkin()
      bindKind(skin, 'hold', CORE_PATHS)
      skin.animations.body = { type: 'layers', layers: [{ source: { frame: 'dot' }, properties: { r: { input } } }] }
      skin.slots['hold:body'] = { animation: 'body' }
      const diagnosis = diagnoseSkin(skin)
      expect(diagnosis.errors).toEqual([])
      const warning = diagnosis.warnings.find(w => w.code === 'hold-body-duration')!
      expect(warning.severity).toBe('warning')
      expect(warning.slot).toBe('hold:body')
    }

    const longHold = baseSkin()
    bindKind(longHold, 'long-hold', CORE_PATHS)
    longHold.animations.body = { type: 'layers', layers: [{ source: { frame: 'dot' }, properties: { r: { input: 'duration' } } }] }
    longHold.slots['long-hold:body'] = { animation: 'body' }
    const longHoldDiagnosis = diagnoseSkin(longHold)
    expect(longHoldDiagnosis.errors).toEqual([])
    expect(codes(longHoldDiagnosis.warnings)).not.toContain('hold-body-duration')
  })

  it('separates additive sinks from degraded additive blending', () => {
    const skin = baseSkin()
    skin.animations.add = { type: 'layers', layers: [{ source: { frame: 'dot' }, blend: 'add' }] }
    skin.slots['click:enter'] = { animation: 'add' }
    skin.slots['hold:body'] = { animation: 'add' }
    skin.slots['click:clear:perfect'] = { animation: 'add' }
    skin.slots['hold:press'] = { animation: 'add' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.warnings.filter(w => w.code === 'blend-add-degraded').map(w => w.slot).sort()).toEqual(['click:enter', 'hold:body'])
    expect(diagnosis.warnings.filter(w => w.code === 'blend-add-degraded').every(w => w.severity === 'warning')).toBe(true)
    // additive-sink notice is reported once, as info, on the first such slot
    expect(diagnosis.warnings.filter(w => w.code === 'blend-add').map(w => [w.slot, w.severity])).toEqual([['click:clear:perfect', 'info']])

    const press = baseSkin()
    press.animations.add = { type: 'layers', layers: [{ source: { frame: 'dot' }, blend: 'add' }] }
    press.slots['hold:press'] = { animation: 'add' }
    const pressDiagnosis = diagnoseSkin(press)
    expect(pressDiagnosis.errors).toEqual([])
    expect(pressDiagnosis.warnings.filter(w => w.code.startsWith('blend-add')).map(w => [w.code, w.slot, w.severity])).toEqual([['blend-add', 'hold:press', 'info']])
  })

  it('keeps Classic-only <kind>:miss as info and the drop exit contract as a warning', () => {
    const skin = baseSkin()
    skin.slots['click:miss'] = { animation: 'pulse' }
    skin.slots['hold:miss'] = { animation: 'pulse' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    const notices = diagnosis.warnings.filter(w => w.code === 'miss-classic-only')
    expect(notices.map(w => w.slot).sort()).toEqual(['click:miss', 'hold:miss'])
    expect(notices.every(w => w.severity === 'info')).toBe(true)

    const drop = baseSkin()
    drop.slots['drop-click:miss'] = { animation: 'pulse' }
    const dropDiagnosis = diagnoseSkin(drop)
    expect(dropDiagnosis.errors).toEqual([])
    expect(codes(dropDiagnosis.warnings)).toContain('drop-exit-contract')
    expect(codes(dropDiagnosis.warnings)).not.toContain('miss-classic-only')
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

describe('diagnoseSkin: Classic skin document', () => {
  it('accepts the shipped Classic skin with zero errors and zero warnings', async () => {
    const diagnosis = diagnoseSkin(await classicDocument(), { fallback: false })
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.valid).toBe(true)
    expect(diagnosis.warnings.filter(w => w.severity === 'warning')).toEqual([])
    expect(diagnosis.skin?.id).toBe('classic')
    expect(diagnosis.stats.missingSlotCount).toBe(0)
    expect(diagnosis.stats.fallbackSlotCount).toBe(0)
    expect(diagnosis.stats.maxDrawDepth).toBeLessThanOrEqual(MAX_DRAW_DEPTH)
    expect(diagnosis.stats.usesImages).toBe(false)
    expect(diagnosis.stats.usesCurvedDash).toBe(false)
  })

  it('binds the Classic-only miss effect on every non-drop kind', async () => {
    const diagnosis = diagnoseSkin(await classicDocument(), { fallback: false })
    const notices = diagnosis.warnings.filter(w => w.code === 'miss-classic-only')
    const nonDrop = NOTE_KINDS.filter(kind => !kind.startsWith('drop-'))
    expect(notices.map(w => w.slot).sort()).toEqual(nonDrop.map(kind => `${kind}:miss`).sort())
    expect(notices.every(w => w.severity === 'info')).toBe(true)

    // drops ride their own exit fade instead of a Classic-only miss clip
    const slots = diagnosis.skin!.slots
    for (const kind of ['drop-click', 'drop-drag'] as const) {
      expect(slots[`${kind}:miss`], `${kind}:miss`).toBeUndefined()
      expect(slots[`${kind}:exit`], `${kind}:exit`).toBeDefined()
    }
    expect(codes(diagnosis.warnings)).not.toContain('drop-exit-contract')
  })

  it('leaves the runtime-unrendered slots unbound and the hold body duration-free', async () => {
    const diagnosis = diagnoseSkin(await classicDocument(), { fallback: false })
    const slots = diagnosis.skin!.slots
    for (const slot of ['click-drag-head:active', 'hold:loopOver', 'long-hold:loopOver'])
      expect(slots[slot], slot).toBeUndefined()
    // both ripple bands run on the HoldFx.prefab 0.5 s particle period
    expect(slots['hold:loopUnder']!.period).toBe(0.5)
    expect(slots['long-hold:loopUnder']!.period).toBe(0.5)

    const reported = codes(diagnosis.warnings)
    expect(reported).not.toContain('unrendered-slot')
    expect(reported).not.toContain('hold-body-duration')
  })
})
