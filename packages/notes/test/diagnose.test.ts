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

/** The three Classic settings variants shipped next to the default document, read once per run. */
const CLASSIC_VARIANT_FILES = ['classic-exp-ar.skin.json', 'classic-legacy-anim.skin.json', 'classic-exp-ar-legacy-anim.skin.json'] as const
const classicVariantCache = new Map<string, unknown>()
async function classicVariantDocument(file: typeof CLASSIC_VARIANT_FILES[number]): Promise<unknown> {
  let document = classicVariantCache.get(file)
  if (document === undefined) {
    document = JSON.parse(await readFile(new URL(`../../skin-classic/src/${file}`, import.meta.url), 'utf8'))
    classicVariantCache.set(file, document)
  }
  return document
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
    expect(diagnosis.stats.boundSlotCount).toBeGreaterThan(0)
    expect(diagnosis.stats.boundSlotCount + diagnosis.stats.unboundSlotCount).toBe(diagnosis.stats.slotCount)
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
    // the Cytoid Skin Runtime SkinValidator.cs:340-342 treats the painter ceiling as fatal.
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
    // `blend: 'add'` opens one extra offscreen group in the Cytoid Skin Runtime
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

  it('warns about a missing exit only on kinds that bind enter', () => {
    const skin = baseSkin()
    bindKind(skin, 'click', CORE_PATHS)
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    const unbound = diagnosis.warnings.filter(w => w.code === 'unbound-exit')
    expect(unbound.map(w => w.slot)).toEqual(['click:exit'])
    expect(unbound[0]!.severity).toBe('warning')
    // a kind without enter bound does not emit unbound-exit
    const noEnter = baseSkin()
    delete noEnter.slots['click:enter']
    expect(codes(diagnoseSkin(noEnter).warnings)).not.toContain('unbound-exit')
  })

  it('warns when a hold kind with enter binds neither press nor progress', () => {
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

    const loopOver = baseSkin()
    loopOver.animations.add = { type: 'layers', layers: [{ source: { frame: 'dot' }, blend: 'add' }] }
    loopOver.slots['hold:loopOver'] = { animation: 'add' }
    const loopOverDiagnosis = diagnoseSkin(loopOver)
    expect(loopOverDiagnosis.errors).toEqual([])
    expect(loopOverDiagnosis.warnings.filter(w => w.code.startsWith('blend-add')).map(w => [w.code, w.slot, w.severity])).toEqual([['blend-add', 'hold:loopOver', 'info']])
  })

  it('leaves a bound <kind>:miss quiet and keeps the drop exit contract as a warning', () => {
    const skin = baseSkin()
    skin.slots['click:exit'] = { animation: 'pulse' }
    skin.slots['click:miss'] = { animation: 'pulse' }
    skin.slots['hold:miss'] = { animation: 'pulse' }
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.warnings).toEqual([])

    const drop = baseSkin()
    drop.slots['drop-click:miss'] = { animation: 'pulse' }
    const dropDiagnosis = diagnoseSkin(drop)
    expect(dropDiagnosis.errors).toEqual([])
    expect(codes(dropDiagnosis.warnings)).toContain('drop-exit-contract')
    expect(dropDiagnosis.warnings.filter(w => w.slot?.endsWith(':miss')).map(w => w.code)).toEqual(['drop-exit-contract'])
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

  it('reports bound vs unbound slot coverage without failing on partial skins', () => {
    const skin = baseSkin()
    const diagnosis = diagnoseSkin(skin)
    expect(diagnosis.valid).toBe(true)
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.slots.find(s => s.slot === 'click:enter')!.status).toBe('bound')
    expect(diagnosis.slots.find(s => s.slot === 'click:clear:perfect')!.status).toBe('unbound')
    expect(diagnosis.slots.find(s => s.slot === 'hold:enter')!.status).toBe('unbound')
    expect(diagnosis.stats.boundSlotCount).toBe(1)
    expect(diagnosis.stats.unboundSlotCount).toBe(diagnosis.stats.slotCount - 1)
  })
})

describe('diagnoseSkin: Classic skin document', () => {
  it('accepts the shipped Classic skin with zero errors and zero warnings', async () => {
    const diagnosis = diagnoseSkin(await classicDocument())
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.valid).toBe(true)
    expect(diagnosis.warnings.filter(w => w.severity === 'warning')).toEqual([])
    expect(diagnosis.skin?.id).toBe('classic')
    expect(diagnosis.stats.boundSlotCount + diagnosis.stats.unboundSlotCount).toBe(diagnosis.stats.slotCount)
    expect(diagnosis.stats.maxDrawDepth).toBeLessThanOrEqual(MAX_DRAW_DEPTH)
    expect(diagnosis.stats.usesImages).toBe(false)
    expect(diagnosis.stats.usesCurvedDash).toBe(false)
  })

  it('binds the miss effect on every non-drop kind without a notice', async () => {
    const diagnosis = diagnoseSkin(await classicDocument())
    const slots = diagnosis.skin!.slots
    const nonDrop = NOTE_KINDS.filter(kind => !kind.startsWith('drop-'))
    for (const kind of nonDrop)
      expect(slots[`${kind}:miss`], `${kind}:miss`).toBeDefined()

    // drops ride their own exit fade instead of a miss clip
    for (const kind of ['drop-click', 'drop-drag'] as const) {
      expect(slots[`${kind}:miss`], `${kind}:miss`).toBeUndefined()
      expect(slots[`${kind}:exit`], `${kind}:exit`).toBeDefined()
    }
    expect(codes(diagnosis.warnings)).not.toContain('drop-exit-contract')
    expect(diagnosis.warnings.filter(w => w.slot?.endsWith(':miss'))).toEqual([])
  })

  it('leaves the hold loopOver layers unbound and the hold body duration-free', async () => {
    const diagnosis = diagnoseSkin(await classicDocument())
    const slots = diagnosis.skin!.slots
    for (const slot of ['hold:loopOver', 'long-hold:loopOver'])
      expect(slots[slot], slot).toBeUndefined()
    // both ripple bands run on the HoldFx.prefab 0.5 s particle period
    expect(slots['hold:loopUnder']!.period).toBe(0.5)
    expect(slots['long-hold:loopUnder']!.period).toBe(0.5)

    const reported = codes(diagnosis.warnings)
    expect(reported).not.toContain('hold-body-duration')
  })

  it.each(CLASSIC_VARIANT_FILES)('accepts the shipped %s settings variant with zero errors and zero warnings', async (file) => {
    const diagnosis = diagnoseSkin(await classicVariantDocument(file))
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.valid).toBe(true)
    expect(diagnosis.warnings.filter(w => w.severity === 'warning')).toEqual([])
    expect(diagnosis.skin?.id).toBe(file.replace(/\.skin\.json$/, ''))
    expect(diagnosis.stats.boundSlotCount + diagnosis.stats.unboundSlotCount).toBe(diagnosis.stats.slotCount)
    expect(diagnosis.stats.maxDrawDepth).toBeLessThanOrEqual(MAX_DRAW_DEPTH)
    expect(diagnosis.stats.usesImages).toBe(false)
    expect(diagnosis.stats.usesCurvedDash).toBe(false)
    expect(codes(diagnosis.warnings)).not.toContain('hold-body-duration')
    expect(codes(diagnosis.warnings)).not.toContain('drop-exit-contract')
  })
})
