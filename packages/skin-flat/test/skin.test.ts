/**
 * Golden tests: the compiled skin must produce exactly the trees the
 * imperative designs produce — same node shapes, same field presence, same
 * gated-out absences — across every kind × slot × sampled driver × context.
 * This is the acceptance contract the C# interpreter will be held to as well
 * (it loads this same JSON and must match the same trees).
 */
import type { Clip, DrawContext, NoteDesign, NoteKind, SceneNode, Skin } from '@cytoid/notes'

import { compileSkin, hexToOklch, NOTE_KINDS, parseSkin } from '@cytoid/notes'
import { createContext, createPalette, tokens } from '@cytoid/skin-flat'
import { describe, expect, it } from 'vitest'
import flatSkinDocument from '../src/flat.skin.json'
import { designs as imperative } from './golden/reference'

const flatSkinJson = parseSkin(flatSkinDocument)
const compiled = compileSkin(flatSkinJson)

/* ------------------------------------------------------------------ */
/* tree comparison — strict shape, numeric tolerance, color normalization */

function colorEq(a: string, b: string): boolean {
  if (a === b)
    return true
  if (!a.startsWith('#') || !b.startsWith('#'))
    return false
  // spellings may differ (`ctx.palette.ring` vs `ringTone(…, 1)`) but the color must agree
  const ca = hexToOklch(a)
  const cb = hexToOklch(b)
  const dh = ((ca.h - cb.h + 540) % 360) - 180
  return Math.abs(ca.l - cb.l) <= 1e-9 && Math.abs(ca.c - cb.c) <= 1e-9 && Math.abs(dh) <= 1e-9
}

function numEq(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
}

export function compareTrees(a: unknown, b: unknown, path: string): string | null {
  if (typeof a === 'number' && typeof b === 'number')
    return numEq(a, b) ? null : `${path}: ${a} ≠ ${b}`
  if (typeof a === 'string' && typeof b === 'string')
    return colorEq(a, b) ? null : `${path}: "${a}" ≠ "${b}"`
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object')
    return a === b ? null : `${path}: ${String(a)} ≠ ${String(b)}`
  // imperative nodes carry explicitly-undefined optional keys — treat as absent
  const oa = a as Record<string, unknown>
  const ob = b as Record<string, unknown>
  const ka = Object.keys(oa).filter(k => oa[k] !== undefined).sort()
  const kb = Object.keys(ob).filter(k => ob[k] !== undefined).sort()
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i]))
    return `${path}: keys [${ka}] ≠ [${kb}]`
  for (const k of ka) {
    const err = compareTrees(oa[k], ob[k], `${path}.${k}`)
    if (err)
      return err
  }
  return null
}

function assertSameSlot(design: Omit<NoteDesign, 'feedback'>, skin: Omit<NoteDesign, 'feedback'>, kind: string, slot: (d: Omit<NoteDesign, 'feedback'>) => Clip | undefined, label: string): void {
  const a = slot(design)
  const b = slot(skin)
  expect(a, `${kind}.${label} existence`).toBeDefined()
  expect(b, `${kind}.${label} existence`).toBeDefined()
  expect(b!.id, `${kind}.${label} id`).toBe(a!.id)
  expect(b!.mode, `${kind}.${label} mode`).toBe(a!.mode)
  expect(b!.duration, `${kind}.${label} duration`).toBe(a!.duration)
}

/* ------------------------------------------------------------------ */
/* sampling                                                            */

function slotsOf(d: Omit<NoteDesign, 'feedback'>): [string, Clip][] {
  const out: [string, Clip][] = []
  if (d.enter)
    out.push(['enter', d.enter])
  if (d.hold) {
    if (d.hold.press)
      out.push(['press', d.hold.press])
    if (d.hold.loopUnder)
      out.push(['loopUnder', d.hold.loopUnder])
    if (d.hold.loopOver)
      out.push(['loopOver', d.hold.loopOver])
    if (d.hold.progress)
      out.push(['progress', d.hold.progress])
  }
  for (const g of ['perfect', 'great', 'good', 'bad'] as const) {
    const clip = d.clear[g]
    if (clip)
      out.push([`clear-${g}`, clip])
  }
  if (d.exit)
    out.push(['exit', d.exit])
  if (d.miss)
    out.push(['miss', d.miss])
  if (d.active)
    out.push(['active', d.active])
  return out
}

const NORMALIZED_GRID = [
  0,
  1e-6,
  0.06,
  0.0799,
  0.08,
  0.081,
  0.1,
  0.12,
  0.2,
  0.25,
  0.3,
  0.32,
  0.35,
  0.3999,
  0.4,
  0.4001,
  0.42,
  0.4499,
  0.45,
  0.4501,
  0.5,
  0.6,
  0.6999,
  0.7,
  0.7001,
  0.745,
  0.75,
  0.8,
  0.8499,
  0.85,
  0.851,
  0.875,
  0.878,
  0.89,
  0.9,
  0.92,
  0.94,
  0.95,
  0.976,
  0.9989,
  0.999,
  0.9991,
  1,
]

function samplesFor(clip: Clip): number[] {
  switch (clip.mode) {
    case 'normalized':
      return NORMALIZED_GRID
    case 'progress':
      return [0, 1e-6, 0.05, 0.2, 0.4, 0.6, 0.74, 0.75, 0.76, 0.9, 0.999, 1]
    case 'once': {
      const d = clip.duration
      const out = [-0.01, 0, 1e-6]
      for (let i = 1; i < 40; i++) out.push((d * i) / 40)
      out.push(d * 0.999, d, d + 0.01)
      return out
    }
    case 'loop': {
      const d = clip.duration
      if (d <= 0)
        return [0]
      const out: number[] = [0, 1e-6]
      for (let i = 1; i <= 60; i++) out.push((d * i) / 20)
      return out
    }
  }
}

/** contexts worth comparing: directions, approach windows (bracket landing + exit rewind), heading, palettes */
const VARIANT_PALETTE = createPalette({
  families: {
    'click': { up: 30, down: 200 },
    'hold': { up: 310, down: 40 },
    'long-hold': { up: 260, down: 10 },
    'flick': { up: 150, down: 150 },
    'drag': { up: 90, down: 90 },
    'click-drag': { up: 30, down: 200 },
    'drop-click': { up: 30, down: 200 },
    'drop-drag': { up: 90, down: 90 },
  },
  saturation: 0.8,
})

function contextsOf(kind: NoteKind): [string, DrawContext][] {
  const out: [string, DrawContext][] = [
    ['up', createContext(kind)],
    ['down', createContext(kind, { direction: 'down' })],
    ['fast', createContext(kind, { approach: 0.6 })],
    ['slow', createContext(kind, { approach: 2.4 })],
    ['tiny-window', createContext(kind, { approach: 0.01 })],
    ['small', createContext(kind, { scale: 0.5 })],
    ['large', createContext(kind, { scale: 2 })],
    ['pal-up', createContext(kind, { palette: VARIANT_PALETTE })],
    ['pal-down', createContext(kind, { palette: VARIANT_PALETTE, direction: 'down' })],
  ]
  if (kind === 'drag-head')
    out.push(['heading', createContext(kind, { heading: 0.7 })])
  return out
}

/* ------------------------------------------------------------------ */
/* the golden sweep                                                    */

// Frozen design values, not recomputed from Unity: see ../hold-fx-sync.md
// and scripts/gen-skin.ts:holdPulseClip. Golden equality alone permits both
// implementations to drift together; these literal assertions prevent that.
describe('holdFx sync contract', () => {
  for (const kind of ['hold', 'long-hold'] as const) {
    it(`${kind}: preserves the calibrated loopUnder bands`, () => {
      const clip = flatSkinJson.animations[flatSkinJson.slots[`${kind}:loopUnder`]!.animation]!
      expect(compiled[kind].hold!.loopUnder!.mode).toBe('loop')
      expect(compiled[kind].hold!.loopUnder!.duration).toBe(tokens.time.holdLoop)
      expect(tokens.time.holdLoop).toBe(1)
      if (clip.type !== 'layers')
        throw new Error('expected layers animation')
      expect(clip.layers).toHaveLength(4)
      expect(Object.keys(clip.tracks!)).toHaveLength(8)
      clip.layers.forEach((layer, i) => {
        expect(layer.properties).toEqual({
          r: { multiply: [{ input: 'R' }, { track: `pulse${i}` }] },
          opacity: { track: `pulseO${i}` },
        })
        expect(flatSkinJson.frames[('frame' in layer.source ? layer.source.frame : '')]).toMatchObject({ type: 'circle', fill: 'theme:400' })
        const offset = i === 0 ? {} : { offset: i / 4 }
        expect(clip.tracks![`pulse${i}` as keyof typeof clip.tracks]).toEqual({
          keys: [{ at: 0, value: 0 }, { at: 1, value: 1.7 }],
          ...offset,
        })
        expect(clip.tracks![`pulseO${i}` as keyof typeof clip.tracks]).toEqual({
          keys: [{ at: 0, value: 0.55 }, { at: 0.5, value: 0.4 }, { at: 1, value: 0 }],
          ...offset,
        })
      })
    })
  }
})

describe('skin golden: compiled skin matches the drawing reference', () => {
  for (const kind of NOTE_KINDS) {
    it(`${kind}: slots agree on metadata`, () => {
      const a = slotsOf(imperative[kind])
      const b = slotsOf(compiled[kind])
      expect(b.map(([n]) => n), `${kind} slot set`).toEqual(a.map(([n]) => n))
      for (const [name] of a) {
        assertSameSlot(imperative[kind], compiled[kind], kind, d => slotsOf(d).find(([n]) => n === name)?.[1], name)
      }
    })

    for (const [ctxName, ctx] of contextsOf(kind)) {
      it(`${kind} @ ${ctxName}: every slot matches across the driver grid`, () => {
        for (const [slotName, clip] of slotsOf(imperative[kind])) {
          const skinClip = slotsOf(compiled[kind]).find(([n]) => n === slotName)![1]
          for (const x of samplesFor(clip)) {
            const a = clip.draw(x, ctx) as SceneNode
            const b = skinClip.draw(x, ctx) as SceneNode
            const err = compareTrees(a, b, `${kind}@${ctxName}.${slotName}(x=${x.toFixed(6)})`)
            expect(err, `${kind}@${ctxName}.${slotName}(x=${x.toFixed(6)})`).toBeNull()
          }
        }
      })
    }
  }
})

/* ------------------------------------------------------------------ */
/* slot period overrides                                               */

describe('slot period', () => {
  const withSlot = (key: string, period: number) => {
    const document = structuredClone(flatSkinDocument) as Skin
    document.slots[key] = { ...document.slots[key]!, period }
    return compileSkin(parseSkin(document))
  }

  it('overrides the loop wrap period', () => {
    const skin = withSlot('hold:loopUnder', 0.5)
    const clip = skin.hold.hold!.loopUnder!
    expect(clip.duration).toBe(0.5)
    const ctx = createContext('hold')
    // different phases within the 0.5 s period must draw differently
    expect(compareTrees(clip.draw(0.2, ctx), clip.draw(0.3, ctx), 'loop phase')).not.toBeNull()
    // and 0.5 s apart wraps back onto the same pose
    expect(compareTrees(clip.draw(0.2, ctx), clip.draw(0.7, ctx), 'loop wrap')).toBeNull()
  })

  it('period 0 freezes on the first frame', () => {
    const skin = withSlot('hold:loopUnder', 0)
    const clip = skin.hold.hold!.loopUnder!
    expect(clip.duration).toBe(0)
    const ctx = createContext('hold')
    expect(compareTrees(clip.draw(0.3, ctx), clip.draw(0.9, ctx), 'frozen')).toBeNull()
  })

  it('is rejected on non-loop slots', () => {
    const document = structuredClone(flatSkinDocument) as Skin
    document.slots['click:clear:perfect'] = { ...document.slots['click:clear:perfect']!, period: 0.5 }
    expect(() => compileSkin(parseSkin(document))).toThrow(/period is only valid on loop slots/)
  })
})
