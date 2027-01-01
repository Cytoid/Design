/**
 * Acceptance tests for the Official Classic skin family (`@cytoid/skin-classic`):
 * schema & diagnostic compliance, the Classic-specific slot bindings, generator
 * determinism, the 2×2 matrix of Cytoid's `use_experimental_note_ar` ×
 * `use_experimental_note_animations` variants, an exhaustive draw sweep over every
 * bound clip, and the visual contract measured from Cytoid's Unity prefabs
 * (`NoteRing.png`, `HoldNoteRing.png`, `ProgressRing.shader`, `DragHead.prefab`,
 * `FlickNote.prefab`, `DropNoteOffset.cs`).
 */
import type { Clip, DrawContext, GroupNode, NoteKind, NoteSkin, SceneNode, Skin } from '@cytoid/notes'
import type { ClassicSkinOptions, ClassicSkinVariantId } from '@cytoid/skin-classic'

import { readFileSync } from 'node:fs'
import { bounds, compileSkin, diagnoseSkin, GRADES, hexToOklch, MAX_DRAW_DEPTH, NOTE_KINDS, noteTiming, parseSkin, TIMED_GRADES, TIMINGS, validateSkin } from '@cytoid/notes'
import { CLASSIC_SKIN_VARIANTS, classicSkin, classicSkins, classicSkinVariantId, createContext, createPalette, getClassicSkinVariantSpec, holdBody, holdBodyAlpha, loadClassicSkin, longHoldBody, renderNote, resolveClassicSkinOptions, selectClassicSkin, tokens } from '@cytoid/skin-classic'
import { describe, expect, it } from 'vitest'
import { buildClassicSkin } from '../scripts/gen-skin'

const TAU = Math.PI * 2
const C = tokens.classic
const compiled = compileSkin(classicSkin)

/* ------------------------------------------------------------------ */
/* variant table                                                       */

/** Every shipped variant, in `CLASSIC_SKIN_VARIANTS` order, with its compiled design. */
const variants = CLASSIC_SKIN_VARIANTS.map(spec => ({ spec, document: classicSkins[spec.id], compiled: compileSkin(classicSkins[spec.id]) }))
const EXP_AR_IDS: ClassicSkinVariantId[] = ['classic-exp-ar', 'classic-exp-ar-legacy-anim']
const optionsOf = (spec: (typeof CLASSIC_SKIN_VARIANTS)[number]): ClassicSkinOptions => ({ experimentalAr: spec.experimentalAr, experimentalAnimations: spec.experimentalAnimations })

const TAP_KINDS = ['click', 'hold', 'long-hold', 'flick', 'click-drag-head'] as const
const DRAG_KINDS = ['drag-head', 'drag-child', 'click-drag-child'] as const
const DROP_KINDS = ['drop-click', 'drop-drag'] as const
const HOLD_KINDS = ['hold', 'long-hold'] as const

/* ------------------------------------------------------------------ */
/* scene-graph helpers                                                 */

function root(node: SceneNode): GroupNode {
  if (node.type !== 'group')
    throw new Error(`expected a group root, got "${node.type}"`)
  return node
}

/** Every node of the tree, root included. */
function nodesOf(node: SceneNode): SceneNode[] {
  const out: SceneNode[] = [node]
  if (node.type === 'group') {
    for (const child of node.children)
      out.push(...nodesOf(child))
  }
  return out
}

/** Every leaf of the given primitive type. */
function leavesOf<T extends SceneNode['type']>(node: SceneNode, type: T): Extract<SceneNode, { type: T }>[] {
  return nodesOf(node).filter((n): n is Extract<SceneNode, { type: T }> => n.type === type)
}

type Line = Extract<SceneNode, { type: 'line' }>

/** `R` of a kind at scale 1: half the kind's design diameter. */
function radius(kind: NoteKind): number {
  return createContext(kind).size / 2
}

/**
 * Paths of every non-finite number in the tree. Renderers multiply these
 * straight into their transforms, so a single `NaN` erases the whole note.
 */
function nonFinitePaths(node: SceneNode): string[] {
  const out: string[] = []
  const num = (value: number | undefined, at: string): void => {
    if (value !== undefined && !Number.isFinite(value))
      out.push(at)
  }
  const visit = (n: SceneNode, at: string): void => {
    num(n.opacity, `${at}.opacity`)
    if ('dash' in n && n.dash)
      n.dash.forEach((value, i) => num(value, `${at}.dash[${i}]`))
    if ('dashOffset' in n)
      num(n.dashOffset, `${at}.dashOffset`)
    if ('strokeWidth' in n)
      num(n.strokeWidth, `${at}.strokeWidth`)
    switch (n.type) {
      case 'circle':
        num(n.r, `${at}.r`)
        num(n.cx, `${at}.cx`)
        num(n.cy, `${at}.cy`)
        break
      case 'arc':
        num(n.r, `${at}.r`)
        num(n.start, `${at}.start`)
        num(n.end, `${at}.end`)
        num(n.cx, `${at}.cx`)
        num(n.cy, `${at}.cy`)
        break
      case 'rect':
      case 'image':
        for (const key of ['x', 'y', 'w', 'h'] as const)
          num(n[key], `${at}.${key}`)
        if (n.type === 'rect')
          num(n.rx, `${at}.rx`)
        break
      case 'poly':
        n.points.forEach(([x, y], i) => {
          num(x, `${at}.points[${i}].x`)
          num(y, `${at}.points[${i}].y`)
        })
        break
      case 'line':
        for (const key of ['x1', 'y1', 'x2', 'y2'] as const)
          num(n[key], `${at}.${key}`)
        break
      case 'group': {
        const transform = n.transform
        for (const key of ['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY'] as const)
          num(transform?.[key], `${at}.transform.${key}`)
        n.children.forEach((child, i) => visit(child, `${at}.children[${i}]`))
        break
      }
    }
  }
  visit(node, 'root')
  return out
}

/** A palette far from the shipped hues, to prove nothing reads the defaults directly. */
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

/** Directions, the custom palette, and a chain heading for the two drag heads. */
function contextsOf(kind: NoteKind): [string, DrawContext][] {
  const out: [string, DrawContext][] = [
    ['up', createContext(kind)],
    ['down', createContext(kind, { direction: 'down' })],
    ['variant-up', createContext(kind, { palette: VARIANT_PALETTE })],
    ['variant-down', createContext(kind, { palette: VARIANT_PALETTE, direction: 'down' })],
  ]
  if (kind === 'drag-head' || kind === 'click-drag-head')
    out.push(['heading', createContext(kind, { heading: 0.7 })])
  return out
}

interface SampledClip { name: string, clip: Clip }

/** Every clip the compiled Classic design binds for one kind. */
function boundClips(skin: NoteSkin, kind: NoteKind): SampledClip[] {
  const design = skin[kind]
  const out: SampledClip[] = [{ name: 'enter', clip: design.enter! }]
  for (const grade of ['perfect', 'great', 'good', 'bad'] as const)
    out.push({ name: `clear:${grade}`, clip: design.clear[grade]! })
  if (design.miss)
    out.push({ name: 'miss', clip: design.miss })
  if (design.exit)
    out.push({ name: 'exit', clip: design.exit })
  if (design.active)
    out.push({ name: 'active', clip: design.active })
  if (design.hold) {
    if (design.hold.press)
      out.push({ name: 'hold.press', clip: design.hold.press })
    if (design.hold.loopUnder)
      out.push({ name: 'hold.loopUnder', clip: design.hold.loopUnder })
    if (design.hold.loopOver)
      out.push({ name: 'hold.loopOver', clip: design.hold.loopOver })
    if (design.hold.progress)
      out.push({ name: 'hold.progress', clip: design.hold.progress })
  }
  for (const grade of GRADES)
    out.push({ name: `feedback:judgement:${grade}`, clip: design.feedback.judgement[grade]! })
  for (const grade of TIMED_GRADES) {
    for (const timing of TIMINGS) {
      out.push({ name: `feedback:timing:${grade}:${timing}`, clip: design.feedback.timing[grade]![timing]! })
      out.push({ name: `feedback:combined:${grade}:${timing}`, clip: design.feedback.combined[grade]![timing]! })
    }
  }
  return out
}

const NORMALIZED_GRID = [0, 0.05, 0.1, 0.2, 0.25, 0.4, 0.5, 0.6, 0.7, 0.75, 0.85, 0.95, 1]
const PROGRESS_GRID = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]

/** Sample points for a clip's driver, in the clip's own unit. */
function samplesFor(clip: Clip): number[] {
  switch (clip.mode) {
    case 'normalized':
      return NORMALIZED_GRID
    case 'progress':
      return PROGRESS_GRID
    case 'once': {
      const d = clip.duration
      return [-0.01, 0, 1e-6, d * 0.25, d * 0.5, d * 0.75, d * 0.999, d, d + 0.01]
    }
    case 'loop': {
      const d = clip.duration
      // period 0 freezes on the first frame, so any driver value is the same pose
      return d <= 0 ? [0, 0.1, 1] : [0, 1e-6, d * 0.25, d * 0.5, d * 0.75, d, d * 1.5]
    }
  }
}

/** Body and chain-link draws (not `Clip`s — they take geometry options). */
function drawParametric(skin: NoteSkin, kind: NoteKind, ctx: DrawContext): [string, SceneNode][] {
  const design = skin[kind]
  const out: [string, SceneNode][] = []
  if (design.body) {
    for (const progress of PROGRESS_GRID) {
      for (const t of [0, 0.1, 0.2, 1]) {
        const options = kind === 'hold'
          ? { length: 180, progress, t, appear: 0.5 }
          : { top: 120, bottom: 140, progress, t, appear: 0.5 }
        out.push([`body(${progress},${t})`, design.body.draw(options, ctx)])
      }
    }
  }
  if (design.chainLink) {
    for (const length of [0, 64, 180])
      out.push([`chainLink(${length})`, design.chainLink.draw({ length, t: 0.3 }, ctx)])
  }
  return out
}

/* ------------------------------------------------------------------ */
/* schema & diagnostics                                                */

describe('skin documents', () => {
  for (const { spec, document, compiled: skin } of variants) {
    describe(spec.id, () => {
      it('parses and validates as a standalone document', () => {
        const roundTripped = parseSkin(JSON.parse(JSON.stringify(document)))
        expect(roundTripped.id).toBe(spec.id)
        expect(document.schemaVersion).toBe(2)
        expect(() => validateSkin(document)).not.toThrow()
        expect(JSON.stringify(roundTripped)).toBe(JSON.stringify(document))
      })

      it('compiles cleanly', () => {
        expect(() => compileSkin(document)).not.toThrow()
        for (const kind of NOTE_KINDS)
          expect(skin[kind].kind).toBe(kind)
      })

      it('passes the full diagnostic pass with zero errors and zero warnings', () => {
        const diagnosis = diagnoseSkin(document)
        expect(diagnosis.errors).toEqual([])
        expect(diagnosis.valid).toBe(true)
        expect(diagnosis.warnings.filter(w => w.severity === 'warning')).toEqual([])
        expect(diagnosis.stats.boundSlotCount).toBe(Object.keys(document.slots).length)
        expect(diagnosis.stats.boundSlotCount + diagnosis.stats.unboundSlotCount).toBe(diagnosis.stats.slotCount)
        expect(diagnosis.stats.maxDrawDepth).toBeLessThanOrEqual(MAX_DRAW_DEPTH)
        expect(diagnosis.stats.usesImages).toBe(false)
        expect(diagnosis.stats.usesSequences).toBe(false)
        expect(diagnosis.stats.usesCurvedDash).toBe(false)
      })

      it('keeps hold:body free of the inputs the Cytoid Skin Runtime nulls out for short holds', () => {
        const diagnosis = diagnoseSkin(document)
        expect(diagnosis.warnings.filter(w => w.code === 'hold-body-duration')).toEqual([])
        for (const kind of HOLD_KINDS) {
          const body = document.animations[document.slots[`${kind}:body`]!.animation]!
          const json = JSON.stringify(body)
          expect(json, `${kind}:body duration`).not.toContain('"input":"duration"')
          expect(json, `${kind}:body remaining`).not.toContain('"input":"remaining"')
        }
      })
    })
  }

  it('binds every Classic slot itself', () => {
    const diagnosis = diagnoseSkin(classicSkin)
    expect(diagnosis.stats.boundSlotCount).toBe(Object.keys(classicSkin.slots).length)
    for (const kind of NOTE_KINDS) {
      const design = compiled[kind]
      const isHold = kind === 'hold' || kind === 'long-hold'
      const isHead = kind === 'drag-head' || kind === 'click-drag-head'
      expect(design.enter, `${kind}:enter`).toBeDefined()
      expect(design.exit, `${kind}:exit`).toBeDefined()
      expect(!!design.miss, `${kind}:miss`).toBe(!kind.startsWith('drop-'))
      expect(!!design.active, `${kind}:active`).toBe(isHead)
      expect(!!design.body, `${kind}:body`).toBe(isHold)
      expect(!!design.chainLink, `${kind}:chainLink`).toBe(isHead)
      expect(!!design.hold, `${kind}:hold layers`).toBe(isHold)
      if (design.hold) {
        expect(design.hold.loopUnder, `${kind}:loopUnder`).toBeDefined()
        expect(design.hold.loopOver, `${kind}:loopOver`).toBeUndefined()
      }
      for (const grade of GRADES)
        expect(design.feedback.judgement[grade], `${kind}:judgement:${grade}`).toBeDefined()
    }
  })

  it('binds the miss effect on all eight non-drop kinds without a notice', () => {
    const diagnosis = diagnoseSkin(classicSkin)
    const nonDrop = NOTE_KINDS.filter(kind => !kind.startsWith('drop-'))
    for (const kind of nonDrop)
      expect(classicSkin.slots[`${kind}:miss`], `${kind}:miss`).toBeDefined()
    expect(diagnosis.warnings.filter(w => w.slot?.endsWith(':miss'))).toEqual([])
  })

  it('lets the drop kinds ride their exit fade instead of a miss effect', () => {
    const diagnosis = diagnoseSkin(classicSkin)
    for (const kind of DROP_KINDS) {
      expect(classicSkin.slots[`${kind}:miss`], `${kind}:miss`).toBeUndefined()
      expect(classicSkin.slots[`${kind}:exit`], `${kind}:exit`).toBeDefined()
    }
    expect(diagnosis.warnings.filter(w => w.code === 'drop-exit-contract')).toEqual([])
  })

  it('runs both hold ripples on the Classic 0.5 s particle period', () => {
    for (const { spec, document, compiled: skin } of variants) {
      for (const kind of HOLD_KINDS) {
        expect(document.slots[`${kind}:loopUnder`]!.period, spec.id).toBe(0.5)
        expect(skin[kind].hold!.loopUnder!.duration, spec.id).toBe(0.5)
      }
    }
  })
})

describe('generator determinism', () => {
  for (const { spec, document } of variants) {
    it(`buildClassicSkin(${JSON.stringify(optionsOf(spec))}) regenerates ${spec.fileName} byte for byte`, () => {
      const shipped = readFileSync(new URL(`../src/${spec.fileName}`, import.meta.url), 'utf8')
      expect(shipped).toBe(`${JSON.stringify(buildClassicSkin(spec))}\n`)
      expect(shipped).toBe(`${JSON.stringify(buildClassicSkin(optionsOf(spec)))}\n`)
      // the document exported through src/skin.ts is the shipped file (parseSkin normalizes key order)
      expect(JSON.parse(shipped)).toEqual(document)
    })
  }

  it('buildClassicSkin() defaults to the default Classic settings', () => {
    expect(resolveClassicSkinOptions()).toEqual({ experimentalAr: false, experimentalAnimations: true })
    expect(buildClassicSkin()).toEqual(buildClassicSkin(CLASSIC_SKIN_VARIANTS[0]))
    expect(buildClassicSkin().id).toBe('classic')
    expect(buildClassicSkin({ experimentalAr: true, experimentalAnimations: true }).id).toBe('classic-exp-ar')
  })
})

/* ------------------------------------------------------------------ */
/* variant family                                                      */

describe('classic variant family', () => {
  const animationOf = (document: Skin, slot: string): string => JSON.stringify(document.animations[document.slots[slot]!.animation])
  const slotsDifferingFrom = (a: Skin, b: Skin): string[] => Object.keys(a.slots).filter(slot => animationOf(a, slot) !== animationOf(b, slot)).sort()
  const AR_SLOTS = ['click:enter', 'hold:enter', 'long-hold:enter', 'flick:enter', 'click-drag-head:enter', 'drag-head:enter', 'drag-child:enter', 'click-drag-child:enter', 'hold:body', 'long-hold:body'].sort()
  const ANIMATION_SLOTS = ['hold:press', 'long-hold:press', 'hold:body', 'long-hold:body'].sort()

  it('declares the full 2×2 matrix of settings with unique ids and file names', () => {
    expect(CLASSIC_SKIN_VARIANTS.map(v => [v.experimentalAr, v.experimentalAnimations])).toEqual([
      [false, true],
      [true, true],
      [false, false],
      [true, false],
    ])
    expect(new Set(CLASSIC_SKIN_VARIANTS.map(v => v.id)).size).toBe(4)
    for (const v of CLASSIC_SKIN_VARIANTS)
      expect(v.fileName, v.id).toBe(`${v.id}.skin.json`)
    expect(new Set(variants.map(v => JSON.stringify(v.document))).size).toBe(4)
  })

  it('ships every variant document under its variant id and name', () => {
    expect(Object.keys(classicSkins)).toEqual(CLASSIC_SKIN_VARIANTS.map(v => v.id))
    for (const { spec, document } of variants) {
      expect(document.id, spec.id).toBe(spec.id)
      expect(document.name, spec.id).toBe(spec.name)
      expect(document.meta?.description, spec.id).toBe(spec.description)
      expect(document.meta?.tags, spec.id).toEqual([...spec.tags])
      expect(document.meta?.author, spec.id).toBe('Cytoid Team')
    }
    // backward-compatible default export
    expect(classicSkin).toBe(classicSkins.classic)
  })

  it('selects the variant id for every (experimentalAr, experimentalAnimations) combination', () => {
    const cases: [ClassicSkinOptions, ClassicSkinVariantId][] = [
      [{}, 'classic'],
      [{ experimentalAr: false, experimentalAnimations: true }, 'classic'],
      [{ experimentalAr: true }, 'classic-exp-ar'],
      [{ experimentalAr: true, experimentalAnimations: true }, 'classic-exp-ar'],
      [{ experimentalAnimations: false }, 'classic-legacy-anim'],
      [{ experimentalAr: false, experimentalAnimations: false }, 'classic-legacy-anim'],
      [{ experimentalAr: true, experimentalAnimations: false }, 'classic-exp-ar-legacy-anim'],
    ]
    for (const [options, id] of cases) {
      const label = JSON.stringify(options)
      expect(classicSkinVariantId(options), label).toBe(id)
      expect(getClassicSkinVariantSpec(options).id, label).toBe(id)
      expect(selectClassicSkin(options).id, label).toBe(id)
      expect(selectClassicSkin(options), label).toBe(classicSkins[id])
    }
    for (const v of CLASSIC_SKIN_VARIANTS)
      expect(classicSkinVariantId({ experimentalAr: v.experimentalAr, experimentalAnimations: v.experimentalAnimations })).toBe(v.id)
  })

  it('loadClassicSkin() compiles the variant selected by the given settings', () => {
    const clickCtx = createContext('click')
    const holdCtx = createContext('hold')
    const scaleAt = (skin: NoteSkin, p: number): number | undefined => root(skin.click.enter!.draw(p, clickCtx)).transform?.scale
    expect(scaleAt(loadClassicSkin(), 0)).toBeCloseTo(C.tapInitialScale, 12)
    for (const { spec, compiled: skin } of variants) {
      const label = spec.id
      const loaded = loadClassicSkin(optionsOf(spec))
      expect(scaleAt(loaded, 0), label).toBeCloseTo(spec.experimentalAr ? C.experimentalTapInitialScale : C.tapInitialScale, 12)
      expect(scaleAt(loaded, 1), label).toBeCloseTo(1, 12)
      // identical drawn scenes to the variant compiled straight from its document
      expect(loaded.click.enter!.draw(0.37, clickCtx), label).toEqual(skin.click.enter!.draw(0.37, clickCtx))
      expect(loaded.hold.hold!.press!.draw(0.1, holdCtx), label).toEqual(skin.hold.hold!.press!.draw(0.1, holdCtx))
      expect(loaded.hold.body!.draw({ length: 160, progress: 0.4, t: 0.1, appear: 1 }, createContext('hold', { bodyDirection: 'down' })), label)
        .toEqual(skin.hold.body!.draw({ length: 160, progress: 0.4, t: 0.1, appear: 1 }, createContext('hold', { bodyDirection: 'down' })))
    }
    // explicit settings really switch the compiled design
    expect(scaleAt(loadClassicSkin({ experimentalAr: true }), 0)).toBeCloseTo(0.1, 12)
    expect(scaleAt(loadClassicSkin({ experimentalAr: true }), 0)).not.toBeCloseTo(C.tapInitialScale, 6)
  })

  it('experimental AR changes only the approach ramps: enter clips and the hold body masks', () => {
    expect(slotsDifferingFrom(classicSkins.classic, classicSkins['classic-exp-ar'])).toEqual(AR_SLOTS)
    expect(slotsDifferingFrom(classicSkins['classic-legacy-anim'], classicSkins['classic-exp-ar-legacy-anim'])).toEqual(AR_SLOTS)
  })

  it('legacy animations change only the hold press clip and the hold body', () => {
    expect(slotsDifferingFrom(classicSkins.classic, classicSkins['classic-legacy-anim'])).toEqual(ANIMATION_SLOTS)
    expect(slotsDifferingFrom(classicSkins['classic-exp-ar'], classicSkins['classic-exp-ar-legacy-anim'])).toEqual(ANIMATION_SLOTS)
  })

  it('the combined variant differs from the default in exactly the union of both settings', () => {
    const union = [...new Set([...AR_SLOTS, ...ANIMATION_SLOTS])].sort()
    expect(slotsDifferingFrom(classicSkins.classic, classicSkins['classic-exp-ar-legacy-anim'])).toEqual(union)
    expect(slotsDifferingFrom(classicSkins['classic-exp-ar'], classicSkins['classic-legacy-anim'])).toEqual(union)
  })

  it('binds the same slot set, feedback, clears, misses and exits on every variant', () => {
    const keysOf = Object.keys(classicSkin.slots).sort()
    const untouched = (document: Skin): string[] => Object.keys(document.slots)
      .filter(slot => !AR_SLOTS.includes(slot) && !ANIMATION_SLOTS.includes(slot))
      .map(slot => `${slot}:${animationOf(document, slot)}`)
    for (const { spec, document } of variants) {
      expect(Object.keys(document.slots).sort(), spec.id).toEqual(keysOf)
      expect(untouched(document), spec.id).toEqual(untouched(classicSkin))
    }
  })
})

/* ------------------------------------------------------------------ */
/* exhaustive draw sweep                                               */

for (const { spec, compiled: skin } of variants) {
  describe(`draw sweep [${spec.id}]`, () => {
    for (const kind of NOTE_KINDS) {
      for (const [ctxName, ctx] of contextsOf(kind)) {
        it(`${kind} @ ${ctxName}: every bound clip draws finite geometry`, () => {
          for (const { name, clip } of boundClips(skin, kind)) {
            for (const x of samplesFor(clip)) {
              const node = clip.draw(x, ctx)
              expect(nonFinitePaths(node), `${kind}@${ctxName}.${name}(x=${x})`).toEqual([])
            }
          }
          for (const [name, node] of drawParametric(skin, kind, ctx))
            expect(nonFinitePaths(node), `${kind}@${ctxName}.${name}`).toEqual([])
        })
      }
    }
  })
}

/* ------------------------------------------------------------------ */
/* visual contract                                                     */

describe('classic click enter', () => {
  const ctx = createContext('click')
  const R = radius('click')
  const clip = compiled.click.enter!
  const at = (p: number): GroupNode => root(clip.draw(p, ctx))

  it('ramps the transform scale linearly 0.4 → 1', () => {
    expect(at(0).transform?.scale).toBeCloseTo(0.4, 12)
    expect(at(0.5).transform?.scale).toBeCloseTo(0.7, 12)
    expect(at(1).transform?.scale).toBeCloseTo(1, 12)
  })

  it('fades in linearly over the first half of the approach', () => {
    expect(at(0).opacity).toBe(0)
    expect(at(0.25).opacity).toBeCloseTo(0.5, 12)
    expect(at(0.5).opacity).toBe(1)
    expect(at(1).opacity).toBe(1)
  })

  it('grows the NoteFill disc to the 216/256 band inside the white NoteRing', () => {
    expect(leavesOf(clip.draw(0, ctx), 'circle')).toHaveLength(1)
    const fillAt = (p: number) => leavesOf(clip.draw(p, ctx), 'circle').filter(c => c.fill !== undefined)
    expect(fillAt(0)).toHaveLength(0)
    expect(fillAt(0.5)).toHaveLength(1)
    const filled = fillAt(1)
    expect(filled).toHaveLength(1)
    expect(filled[0]!.r).toBeCloseTo(R * 216 / 256, 9)
    const ring = leavesOf(clip.draw(1, ctx), 'circle').filter(c => c.stroke !== undefined)
    expect(ring).toHaveLength(1)
    expect(ring[0]!.r).toBeGreaterThan(filled[0]!.r)
  })
})

describe('classic hold heads', () => {
  for (const kind of HOLD_KINDS) {
    const ctx = createContext(kind)
    const R = radius(kind)
    const clip = compiled[kind].enter!

    it(`${kind}: full-size fill from p = 0 under two concentric white rings`, () => {
      for (const p of [0, 0.5, 1]) {
        const circles = leavesOf(clip.draw(p, ctx), 'circle')
        const filled = circles.filter(c => c.fill !== undefined)
        expect(filled, `${kind} p=${p} fill`).toHaveLength(1)
        expect(filled[0]!.r).toBeCloseTo(R * 216 / 256, 9)
        const rings = circles
          .filter(c => c.stroke !== undefined)
          .sort((a, b) => a.r - b.r)
        expect(rings, `${kind} p=${p} rings`).toHaveLength(2)
        expect(rings.every(r => r.stroke === '#FFFFFF' && (r.strokeWidth ?? 0) > 0)).toBe(true)
        // HoldNoteRing.png: inner 130..149/256, outer 216..255/256
        expect(rings[0]!.r).toBeCloseTo(R * C.holdInnerRingCenterR, 9)
        expect(rings[1]!.r).toBeCloseTo(R * C.ringCenterR, 9)
      }
    })
  }

  it('hold progress draws two arcs and no background track', () => {
    const ctx = createContext('hold')
    const R = radius('hold')
    const clip = compiled.hold.hold!.progress!
    const arcsAt = (p: number) => leavesOf(clip.draw(p, ctx), 'arc')

    for (const p of [0.25, 0.5, 0.75, 1]) {
      const arcs = arcsAt(p)
      expect(arcs, `progress ${p}`).toHaveLength(2)
      expect(leavesOf(clip.draw(p, ctx), 'circle'), `progress ${p} track`).toHaveLength(0)
      for (const arc of arcs) {
        expect(arc.r).toBeCloseTo(R * C.progressCenterR, 9)
        expect(arc.strokeWidth).toBeCloseTo(R * C.progressWidthR, 9)
        expect(arc.start).toBe(0)
      }
    }

    // leading white ring: TAU · min(1, 4/3 · progress) → complete at 0.75
    const lead = (p: number) => arcsAt(p).find(a => a.stroke === '#FFFFFF')!
    expect(lead(0.5).end).toBeCloseTo(TAU * 2 / 3, 9)
    expect(lead(0.75).end).toBeCloseTo(TAU, 9)
    expect(lead(1).end).toBeCloseTo(TAU, 9)

    // trailing themed arc follows progress 1:1
    const trail = (p: number) => arcsAt(p).find(a => a.stroke !== '#FFFFFF')!
    expect(trail(0.5).end).toBeCloseTo(TAU / 2, 9)
    expect(trail(0.5).end).toBeLessThan(lead(0.5).end)
    expect(trail(1).end).toBeCloseTo(TAU, 9)
  })

  it('hold loopUnder contracts inward 1.89 R → 1.13 R with HoldFx.prefab alpha keys', () => {
    const ctx = createContext('hold')
    const R = radius('hold')
    const clip = compiled.hold.hold!.loopUnder!
    const disc0At = (t: number) => leavesOf(clip.draw(t, ctx), 'circle')[0]!

    const start = disc0At(0)
    const mid = disc0At(0.5 * (21781 / 65535))
    const nearEnd = disc0At(0.499)
    expect(start.r).toBeCloseTo(R * 1.89, 9)
    expect(start.opacity).toBeCloseTo(0.392, 6)
    expect(mid.r).toBeLessThan(start.r)
    expect(mid.r).toBeGreaterThan(R * 1.13)
    expect(mid.opacity).toBeCloseTo(0.196, 6)
    expect(nearEnd.r).toBeCloseTo(R * 1.13, 2)
    expect(nearEnd.opacity).toBeLessThan(0.01)
  })
})

describe('classic drag heads and children', () => {
  it('drag head is a solid white disc with a centered 0.4 R dot', () => {
    const ctx = createContext('drag-head')
    const R = radius('drag-head')
    const node = root(compiled['drag-head'].enter!.draw(0, ctx))
    expect(node.transform?.scale).toBeCloseTo(C.dragInitialScale, 12)
    expect(C.dragInitialScale).toBe(0.7)
    const circles = leavesOf(compiled['drag-head'].enter!.draw(0, ctx), 'circle')
    expect(circles).toHaveLength(2)
    expect(circles[0]!.r).toBeCloseTo(R, 9)
    expect(circles[0]!.fill).toBe('#FFFFFF')
    expect(circles[1]!.r).toBeCloseTo(R * 0.4, 9)
    expect(circles[1]!.fill).toBeDefined()
    expect(circles[1]!.fill).not.toBe('#FFFFFF')
    expect(circles.every(c => c.stroke === undefined)).toBe(true)
  })

  for (const kind of ['drag-child', 'click-drag-child'] as const) {
    it(`${kind} is a single solid bead without a ring`, () => {
      const ctx = createContext(kind)
      const R = radius(kind)
      const node = root(compiled[kind].enter!.draw(0, ctx))
      expect(node.transform?.scale).toBeCloseTo(C.dragInitialScale, 12)
      expect(node.children).toHaveLength(1)
      const circles = leavesOf(compiled[kind].enter!.draw(0, ctx), 'circle')
      expect(circles).toHaveLength(1)
      expect(circles[0]!.r).toBeCloseTo(R * C.dragChildFillR, 9)
      expect(circles[0]!.fill).toBeDefined()
      expect(circles[0]!.stroke).toBeUndefined()
    })
  }

  it('click drag head carries a heading-driven arrowhead', () => {
    const heading = 0.7
    const ctx = createContext('click-drag-head', { heading })
    const node = root(compiled['click-drag-head'].enter!.draw(1, ctx))
    const arrowGroups = node.children.filter((c): c is GroupNode => c.type === 'group')
    expect(arrowGroups).toHaveLength(1)
    expect(arrowGroups[0]!.transform?.rotate).toBeCloseTo(heading, 12)
    const arrows = leavesOf(arrowGroups[0]!, 'poly')
    expect(arrows).toHaveLength(1)
    expect(arrows[0]!.closed).toBe(true)
    expect(arrows[0]!.fill).toBe('#FFFFFF')
    expect(arrows[0]!.points).toHaveLength(4)

    // the arrow follows the heading, not the palette
    const rotated = root(compiled['click-drag-head'].enter!.draw(1, createContext('click-drag-head', { heading: -1.2 })))
    const other = rotated.children.filter((c): c is GroupNode => c.type === 'group')[0]!
    expect(other.transform?.rotate).toBeCloseTo(-1.2, 12)
  })

  it('click drag head active is the frozen white disc with a 0.4 R click dot', () => {
    const activeSlot = classicSkin.slots['click-drag-head:active']!
    expect(activeSlot.animation).not.toBe(classicSkin.slots['click-drag-head:enter']!.animation)
    expect(activeSlot.note ?? '').not.toContain('pinned')
    const active = compiled['click-drag-head'].active!
    expect(active.mode).toBe('loop')
    expect(active.duration).toBe(0)

    const ctx = createContext('click-drag-head')
    const dragCtx = createContext('drag-head')
    const scene = active.draw(0, ctx)
    expect(leavesOf(scene, 'poly')).toHaveLength(0)
    const circles = leavesOf(scene, 'circle')
    expect(circles).toHaveLength(2)
    expect(circles.every(c => c.stroke === undefined)).toBe(true)
    expect(circles[0]!.r).toBeCloseTo(tokens.unit * tokens.size['drag-head'] / 2, 9)
    expect(circles[0]!.r).toBeCloseTo(43.2, 9)
    expect(circles[0]!.fill).toBe('#FFFFFF')
    expect(circles[1]!.r).toBeCloseTo(43.2 * C.dragHeadDotR, 9)
    expect(circles[1]!.r).toBeCloseTo(17.28, 9)
    expect(circles[1]!.fill).toBe(ctx.palette[400])
    expect(circles[1]!.fill).not.toBe(dragCtx.palette[400])

    const dragBounds = bounds(compiled['drag-head'].active!.draw(0, dragCtx))!
    bounds(scene)!.forEach((v, i) => expect(v).toBeCloseTo(dragBounds[i]!, 9))
  })
})

describe('classic flick enter', () => {
  const ctx = createContext('flick')
  const R = radius('flick')
  const clip = compiled.flick.enter!
  const children = (p: number) => root(clip.draw(p, ctx)).children

  it('layers a diamond outline, two inner triangles and two sliding chevrons', () => {
    const outline = children(1).filter(n => n.type === 'poly' && n.closed && n.stroke !== undefined)
    expect(outline).toHaveLength(1)
    expect(outline[0]).toMatchObject({ type: 'poly', closed: true, join: 'round' })
    expect(outline[0]!.type === 'poly' && outline[0]!.points).toHaveLength(4)

    const filled = children(1).filter(n => n.type === 'poly' && n.closed && n.fill !== undefined)
    // the FlickFill diamond grows in behind the ring (gated out at p = 0)
    const diamonds = filled.filter(n => n.type === 'poly' && n.points.length === 4)
    expect(diamonds).toHaveLength(1)
    expect(children(0).filter(n => n.type === 'poly' && n.points.length === 4 && n.fill !== undefined)).toHaveLength(0)

    const triangles = filled.filter(n => n.type === 'poly' && n.points.length === 3)
    expect(triangles).toHaveLength(2)

    const sliding = children(1).filter((n): n is GroupNode => n.type === 'group')
    expect(sliding).toHaveLength(2)
    for (const group of sliding) {
      const chevrons = leavesOf(group, 'poly')
      expect(chevrons).toHaveLength(1)
      expect(chevrons[0]!.closed).toBeFalsy()
      expect(chevrons[0]!.stroke).toBe('#FFFFFF')
      expect(chevrons[0]!.points).toHaveLength(3)
    }
  })

  it('converges the chevrons by flickArrowCloseAt and locks them through p = 1', () => {
    const offsets = (p: number) => children(p)
      .filter((n): n is GroupNode => n.type === 'group')
      .map(n => n.transform?.x ?? 0)

    const [left, right] = offsets(0)
    expect(C.flickArrowTravelR).toBe(3)
    expect(left).toBeCloseTo(-R * 3, 9)
    expect(right).toBeCloseTo(R * 3, 9)

    for (const p of [C.flickArrowCloseAt, 0.9, 1]) {
      const [l, r] = offsets(p)
      expect(l, `left @ ${p}`).toBeCloseTo(0, 12)
      expect(r, `right @ ${p}`).toBeCloseTo(0, 12)
    }
  })
})

describe('classic drop capsules', () => {
  it('freezes both drop loops on the first frame', () => {
    for (const kind of DROP_KINDS) {
      expect(classicSkin.slots[`${kind}:enter`]!.period).toBe(0)
      expect(compiled[kind].enter!.mode).toBe('loop')
      expect(compiled[kind].enter!.duration).toBe(0)
    }
  })

  it('drop click stacks ring, fill and white core capsules', () => {
    const capsules = leavesOf(compiled['drop-click'].enter!.draw(0, createContext('drop-click')), 'rect')
    expect(capsules).toHaveLength(3)
    expect(capsules.every(c => c.rx !== undefined && c.rx * 2 === c.h)).toBe(true)
    expect(capsules.map(c => c.fill === '#FFFFFF')).toEqual([true, false, true])
  })

  it('drop drag stacks ring and fill capsules only', () => {
    const capsules = leavesOf(compiled['drop-drag'].enter!.draw(0, createContext('drop-drag')), 'rect')
    expect(capsules).toHaveLength(2)
    expect(capsules.every(c => c.rx !== undefined && c.rx * 2 === c.h)).toBe(true)
    expect(capsules.map(c => c.fill === '#FFFFFF')).toEqual([true, false])
  })

  it('exit rides a linear 1 → 0 fade over 0.15 s', () => {
    for (const kind of DROP_KINDS) {
      const ctx = createContext(kind)
      const clip = compiled[kind].exit!
      const capsules = leavesOf(compiled[kind].enter!.draw(0, ctx), 'rect').length
      expect(clip.duration).toBe(0.15)
      expect(noteTiming.exit.drop.duration).toBe(0.15)
      expect(root(clip.draw(0, ctx)).opacity).toBeCloseTo(1, 12)
      expect(root(clip.draw(0.075, ctx)).opacity).toBeCloseTo(0.5, 12)
      expect(root(clip.draw(0.15, ctx)).opacity).toBe(0)
      // the settled hit pose rides through: the exit never rewinds the enter clip
      expect(leavesOf(clip.draw(0.075, ctx), 'rect')).toHaveLength(capsules)
    }
  })
})

describe('classic drop-click palette', () => {
  const RISE_RED = '#FF5964'
  const FALL_BLUE = '#35A7FF'

  it('ships the default drop-click hues as rise red #FF5964 / fall blue #35A7FF on every variant', () => {
    expect(tokens.hue['drop-click']).toEqual({ up: 20, down: 247 })
    expect(hexToOklch(RISE_RED).h).toBeCloseTo(20, 0)
    expect(hexToOklch(FALL_BLUE).h).toBeCloseTo(247, 0)
    // the up/rise hue is the down-click red and the down/fall hue is the up-click blue
    expect(tokens.hue['drop-click'].up).toBe(tokens.hue.click.down)
    expect(tokens.hue['drop-click'].down).toBe(tokens.hue.click.up)
    expect(tokens.hue['drop-click']).not.toEqual(tokens.hue.click)
    for (const { spec, document } of variants)
      expect(document.meta?.palette?.hue?.['drop-click'], spec.id).toEqual({ up: 20, down: 247 })
  })

  it('renders a rising drop capsule in the down-click red and a falling one in the up-click blue', () => {
    const palette = createPalette()
    expect(palette.note('drop-click', 'up')).toEqual(palette.note('click', 'down'))
    expect(palette.note('drop-click', 'down')).toEqual(palette.note('click', 'up'))
    expect(palette.note('drop-click', 'up')).not.toEqual(palette.note('click', 'up'))
    expect(palette.note('drop-click', 'up').hue).toBe(20)
    expect(palette.note('drop-click', 'down').hue).toBe(247)
    expect(createContext('drop-click').palette).toEqual(palette.note('click', 'down'))
    expect(createContext('drop-click', { direction: 'down' }).palette).toEqual(palette.note('click', 'up'))
  })
})

describe('classic timing feedback', () => {
  for (const timing of TIMINGS) {
    it(`${timing}: opaque white Roboto polygons follow ClearFx 0.2 s enter/hold/exit across grades`, () => {
      const ctx = createContext('click')
      const expectedFullScale = ctx.unit * 0.166

      for (const grade of TIMED_GRADES) {
        const clip = compiled.click.feedback.timing[grade]![timing]!

        // At t = 0, scale is 0 so the word layer is gated off
        expect(leavesOf(clip.draw(0, ctx), 'poly')).toHaveLength(0)

        // Mid-enter (0.043 s = half of 0.086 s): Unity Hermite (m0 = 0.86, m1 = 0) ≈ 0.6075, opaque
        const midEnter = root(clip.draw(0.043, ctx)).children[0] as GroupNode
        expect(midEnter.transform?.scale).toBeCloseTo(expectedFullScale * 0.6075, 2)
        expect(midEnter.opacity).toBeCloseTo(1, 12)

        // Enter finishes at 0.086 s (0.43 * 0.2 s) and holds opaque at full scale through 0.16 s
        const fullWord = root(clip.draw(0.086, ctx)).children[0] as GroupNode
        expect(fullWord.transform?.scale).toBeCloseTo(expectedFullScale, 6)
        expect(fullWord.opacity).toBeCloseTo(1, 12)

        const holdWord = root(clip.draw(0.15, ctx)).children[0] as GroupNode
        expect(holdWord.transform?.scale).toBeCloseTo(expectedFullScale, 6)
        expect(holdWord.opacity).toBeCloseTo(1, 12)

        // Exit fades 1 → 0 over 0.16..0.20 s (midpoint 0.18 s → 0.5)
        const exitMid = root(clip.draw(0.18, ctx)).children[0] as GroupNode
        expect(exitMid.transform?.scale).toBeCloseTo(expectedFullScale, 6)
        expect(exitMid.opacity).toBeCloseTo(0.5, 2)

        // Expired at t >= 0.20 s (ClearFx.prefab startLifetime = 0.2 s)
        expect(leavesOf(clip.draw(0.2, ctx), 'poly')).toHaveLength(0)
        expect(leavesOf(clip.draw(clip.duration, ctx), 'poly')).toHaveLength(0)

        const glyphs = leavesOf(fullWord, 'poly')
        expect(glyphs.length).toBeGreaterThan(20)
        for (const glyph of glyphs) {
          expect(glyph.fill).toBe('#FFFFFF')
          expect(glyph.closed).toBe(true)
          expect(glyph.stroke).toBeUndefined()
          expect(glyph.opacity).toBeUndefined()
        }
      }
    })
  }

  it('renders distinct Roboto Early (fast) and Late (slow) shapes', () => {
    const ctx = createContext('click')
    const fast = leavesOf(compiled.click.feedback.timing.great!.fast!.draw(0.12, ctx), 'poly')
    const slow = leavesOf(compiled.click.feedback.timing.great!.slow!.draw(0.12, ctx), 'poly')
    expect(fast.length).toBeGreaterThan(20)
    expect(slow.length).toBeGreaterThan(20)
    expect(fast.map(g => g.points)).not.toEqual(slow.map(g => g.points))
  })

  it('renders no judgement text on any kind and matches combined to timing-only', () => {
    for (const kind of NOTE_KINDS) {
      const ctx = createContext(kind)
      for (const grade of GRADES) {
        const node = compiled[kind].feedback.judgement[grade]!.draw(0.15, ctx)
        expect(leavesOf(node, 'poly'), `${kind}:feedback:judgement:${grade}`).toHaveLength(0)
      }
      for (const grade of TIMED_GRADES) {
        for (const timing of TIMINGS) {
          const timingNode = compiled[kind].feedback.timing[grade]![timing]!.draw(0.15, ctx)
          const combinedNode = compiled[kind].feedback.combined[grade]![timing]!.draw(0.15, ctx)
          expect(combinedNode).toEqual(timingNode)
        }
      }
    }
    // Drag kinds (`EffectController.cs:252,293`) emit no Early/Late indicator.
    for (const dragKind of ['drag-head', 'drag-child', 'click-drag-child'] as const) {
      const ctx = createContext(dragKind)
      expect(leavesOf(compiled[dragKind].feedback.timing.great!.fast!.draw(0.15, ctx), 'poly')).toHaveLength(0)
    }
  })
})

describe('classic clear/miss single-ring FX and miss lifecycle', () => {
  it('draws ONLY a single translucent outer FlatFX ring (no inner fill disc) on all clears and misses', () => {
    const clickStart = compiled.click.clear.perfect!.draw(0, createContext('click'))
    const clickStartCircles = leavesOf(clickStart, 'circle')
    expect(clickStartCircles).toHaveLength(1)
    expect(clickStartCircles[0]!.stroke).toBeDefined()
    expect(clickStartCircles[0]!.fill).toBeUndefined()
    expect(clickStartCircles[0]!.opacity).toBeCloseTo(0.55, 12)

    const clickMid = compiled.click.clear.perfect!.draw(0.1, createContext('click'))
    const clickCircles = leavesOf(clickMid, 'circle')
    expect(clickCircles).toHaveLength(1)
    expect(clickCircles[0]!.stroke).toBeDefined()
    expect(clickCircles[0]!.fill).toBeUndefined()
    expect(clickCircles[0]!.opacity!).toBeLessThan(0.55)
    expect(clickCircles[0]!.opacity!).toBeGreaterThan(0)

    const flickClear = compiled.flick.clear.perfect!.draw(0.1, createContext('flick'))
    const flickPolys = leavesOf(flickClear, 'poly')
    expect(flickPolys).toHaveLength(1)
    expect(flickPolys[0]!.stroke).toBeDefined()
    expect(flickPolys[0]!.fill).toBeUndefined()
    expect(leavesOf(flickClear, 'circle')).toHaveLength(0)

    const dragClear = compiled['drag-head'].clear.perfect!.draw(0.1, createContext('drag-head'))
    expect(leavesOf(dragClear, 'circle')).toHaveLength(1)
    expect(leavesOf(dragClear, 'circle')[0]!.stroke).toBeDefined()
    expect(leavesOf(dragClear, 'circle')[0]!.fill).toBeUndefined()

    const clickMiss = compiled.click.miss!.draw(0.1, createContext('click'))
    expect(leavesOf(clickMiss, 'circle')).toHaveLength(1)
    expect(leavesOf(clickMiss, 'circle')[0]!.stroke).toBeDefined()
    expect(leavesOf(clickMiss, 'circle')[0]!.fill).toBeUndefined()
  })

  it('keeps non-drop notes frozen on enter(1) through exit until miss fires', () => {
    for (const kind of ['click', 'hold', 'long-hold', 'drag-head', 'drag-child', 'flick', 'click-drag-head', 'click-drag-child'] as const) {
      const ctx = createContext(kind)
      const enterEnd = compiled[kind].enter!.draw(1, ctx)
      const exitMid = compiled[kind].exit!.draw(0.15, ctx)
      // exit holds the exact settled hit pose with no opacity fade
      expect(root(exitMid).opacity).toBeUndefined()
      expect(root(exitMid).children).toEqual([enterEnd])

      // at both early/immediate misses (since < exit.duration) and deadline misses,
      // composeNote plays the Classic miss ripple immediately from t = 0
      for (const since of [0.1, compiled[kind].exit!.duration + 0.1]) {
        const missScene = renderNote(kind, { phase: 'miss', t: 0.1, since }, ctx, { skin: compiled })
        const expectedMiss = compiled[kind].miss!.draw(0.1, ctx)
        expect(nodesOf(missScene)).toEqual(expect.arrayContaining(nodesOf(expectedMiss)))
      }
    }
    // Hold body stays solid during exit and hides immediately on miss (even early release)
    expect(holdBodyAlpha('hold', { phase: 'exit', t: 0.25 }, compiled)).toBe(1)
    expect(holdBodyAlpha('hold', { phase: 'miss', t: 0.05, since: 0.1 }, compiled)).toBe(0)
    expect(holdBodyAlpha('hold', { phase: 'miss', t: 0.05, since: 0.35 }, compiled)).toBe(0)
  })

  it('clips hold and long-hold bodies strictly outside the live entering head mask radius', () => {
    const R = radius('hold')
    const hCtx = createContext('hold', { bodyDirection: 'down' })
    const hBody = root(holdBody({ length: 160, progress: 0, appear: 0.25, t: 0 }, hCtx, compiled))
    const hClipGroup = hBody.children[0] as GroupNode
    const expectedMaskR = R * 0.98 * (C.tapInitialScale + (1 - C.tapInitialScale) * 0.25)
    expect(hClipGroup.clip?.type).toBe('rect')
    if (hClipGroup.clip?.type === 'rect') {
      expect(hClipGroup.clip.y).toBeCloseTo(expectedMaskR, 9)
      expect(hClipGroup.clip.h).toBeCloseTo(160 - expectedMaskR, 9)
    }

    const lhCtx = createContext('long-hold')
    const lhBody = root(longHoldBody({ top: 180, bottom: 180, progress: 0, appear: 0.25, t: 0 }, lhCtx, compiled))
    expect(lhBody.children).toHaveLength(2)
    const [topGroup, bottomGroup] = lhBody.children as [GroupNode, GroupNode]
    if (topGroup.clip?.type === 'rect' && bottomGroup.clip?.type === 'rect') {
      expect(topGroup.clip.y + topGroup.clip.h).toBeCloseTo(-expectedMaskR, 9)
      expect(bottomGroup.clip.y).toBeCloseTo(expectedMaskR, 9)
    }
  })
})

/* ------------------------------------------------------------------ */
/* use_experimental_note_ar (`Chart.cs:185 / 191`, `ClassicFlickNoteRenderer`) */

describe('classic experimental note AR', () => {
  for (const { spec, compiled: skin } of variants) {
    const experimentalAr = spec.experimentalAr
    const tap = experimentalAr ? C.experimentalTapInitialScale : C.tapInitialScale
    const drag = experimentalAr ? C.experimentalDragInitialScale : C.dragInitialScale
    const closeAt = experimentalAr ? C.experimentalFlickArrowCloseAt : C.flickArrowCloseAt
    const otherCloseAt = experimentalAr ? C.flickArrowCloseAt : C.experimentalFlickArrowCloseAt

    it(`${spec.id}: tap kinds ramp ${tap} → 1 and drag kinds ${drag} → 1`, () => {
      expect(tap, 'tap initial scale').toBe(experimentalAr ? 0.1 : 0.4)
      expect(drag, 'drag initial scale').toBe(experimentalAr ? 0.4 : 0.7)
      for (const kind of TAP_KINDS) {
        const ctx = createContext(kind)
        const clip = skin[kind].enter!
        expect(root(clip.draw(0, ctx)).transform?.scale, `${kind} @ 0`).toBeCloseTo(tap, 12)
        expect(root(clip.draw(0.5, ctx)).transform?.scale, `${kind} @ 0.5`).toBeCloseTo((tap + 1) / 2, 12)
        expect(root(clip.draw(1, ctx)).transform?.scale, `${kind} @ 1`).toBeCloseTo(1, 12)
        // opacity is untouched by the setting
        expect(root(clip.draw(0, ctx)).opacity, `${kind} opacity @ 0`).toBe(0)
        expect(root(clip.draw(0.5, ctx)).opacity, `${kind} opacity @ 0.5`).toBe(1)
      }
      for (const kind of DRAG_KINDS) {
        const ctx = createContext(kind)
        const clip = skin[kind].enter!
        expect(root(clip.draw(0, ctx)).transform?.scale, `${kind} @ 0`).toBeCloseTo(drag, 12)
        expect(root(clip.draw(0.5, ctx)).transform?.scale, `${kind} @ 0.5`).toBeCloseTo((drag + 1) / 2, 12)
        expect(root(clip.draw(1, ctx)).transform?.scale, `${kind} @ 1`).toBeCloseTo(1, 12)
      }
      expect(EXP_AR_IDS.includes(spec.id)).toBe(experimentalAr)
    })

    it(`${spec.id}: drop capsules stay unscaled (no approach ramp)`, () => {
      for (const kind of DROP_KINDS) {
        const clip = skin[kind].enter!
        expect(clip.duration, kind).toBe(0)
        for (const p of [0, 0.5, 1]) {
          const node = root(clip.draw(p, createContext(kind)))
          expect(node.transform, `${kind} @ ${p}`).toBeUndefined()
          expect(leavesOf(node, 'rect'), `${kind} @ ${p}`).toHaveLength(kind === 'drop-click' ? 3 : 2)
        }
      }
    })

    it(`${spec.id}: hold body mask follows the ${tap} → 1 entering head`, () => {
      const R = radius('hold')
      const ctx = createContext('hold', { bodyDirection: 'down' })
      for (const appear of [0, 0.25, 0.5, 0.75, 1]) {
        const group = root(holdBody({ length: 160, progress: 0, appear, t: 0 }, ctx, skin)).children[0] as GroupNode
        const mask = R * 0.98 * (tap + (1 - tap) * appear)
        expect(group.clip?.type, `appear ${appear}`).toBe('rect')
        if (group.clip?.type === 'rect') {
          expect(group.clip.y, `appear ${appear}`).toBeCloseTo(mask, 9)
          expect(group.clip.h, `appear ${appear}`).toBeCloseTo(160 - mask, 9)
        }
      }
      // the mask radius never exceeds the full head while entering
      const full = root(holdBody({ length: 160, progress: 0, appear: 1, t: 0 }, ctx, skin)).children[0] as GroupNode
      expect(full.clip?.type === 'rect' ? full.clip.y : Number.NaN).toBeCloseTo(R * 0.98, 9)

      const lhCtx = createContext('long-hold')
      const lh = root(longHoldBody({ top: 180, bottom: 180, progress: 0, appear: 0.25, t: 0 }, lhCtx, skin))
      expect(lh.children).toHaveLength(2)
      const [top, bottom] = lh.children as [GroupNode, GroupNode]
      const mask = R * 0.98 * (tap + (1 - tap) * 0.25)
      if (top.clip?.type === 'rect' && bottom.clip?.type === 'rect') {
        expect(top.clip.y + top.clip.h).toBeCloseTo(-mask, 9)
        expect(bottom.clip.y).toBeCloseTo(mask, 9)
      }
      else {
        throw new Error('long-hold body groups must carry rect clips')
      }
    })

    it(`${spec.id}: flick chevrons close at ${experimentalAr ? '1.8' : '1.2'} s approach (${closeAt})`, () => {
      expect(closeAt).toBeCloseTo(((experimentalAr ? 1.8 : 1.2) - 0.25) / (experimentalAr ? 1.8 : 1.2), 12)
      const R = radius('flick')
      const ctx = createContext('flick')
      const clip = skin.flick.enter!
      const offsets = (p: number) => root(clip.draw(p, ctx)).children.filter((n): n is GroupNode => n.type === 'group').map(n => n.transform?.x ?? 0)

      // slide is linear from ±3 R to 0 over the close window
      expect(offsets(0)[1]).toBeCloseTo(R * C.flickArrowTravelR, 9)
      expect(offsets(0)[0]).toBeCloseTo(-R * C.flickArrowTravelR, 9)
      expect(offsets(closeAt / 2)[1]).toBeCloseTo(R * C.flickArrowTravelR / 2, 9)
      for (const p of [closeAt, (closeAt + 1) / 2, 1]) {
        const [l, r] = offsets(p)
        expect(l, `left @ ${p}`).toBeCloseTo(0, 12)
        expect(r, `right @ ${p}`).toBeCloseTo(0, 12)
      }
      // the other regime's close point is still sliding (experimental) / already closed (default)
      if (experimentalAr)
        expect(offsets(otherCloseAt)[1]).toBeGreaterThan(0)
      else
        expect(offsets(otherCloseAt)[1]).toBeCloseTo(0, 12)
    })
  }
})

/* ------------------------------------------------------------------ */
/* use_experimental_note_animations (`ClassicHoldNoteRenderer.cs:150-156, 214-228`, */
/* `ClassicLongHoldNoteRenderer.cs:113-128`)                             */

describe('classic experimental note animations', () => {
  const white = (node: SceneNode): Line[] => leavesOf(node, 'line').filter(l => l.stroke === '#FFFFFF')
  const themed = (node: SceneNode): Line[] => leavesOf(node, 'line').filter(l => l.stroke !== '#FFFFFF')
  const holdLines = (skin: NoteSkin, progress: number, appear = 1, t = 0): GroupNode =>
    root(holdBody({ length: 160, progress, appear, t }, createContext('hold', { bodyDirection: 'down' }), skin))
  const longHoldLines = (skin: NoteSkin, progress: number, appear = 1, t = 0): GroupNode =>
    root(longHoldBody({ top: 120, bottom: 140, progress, appear, t }, createContext('long-hold'), skin))

  for (const { spec, document, compiled: skin } of variants) {
    if (spec.experimentalAnimations) {
      it(`${spec.id}: dims the uncompleted HoldLine to 0.5 and ramps it to 1.0 with hold progress`, () => {
        expect(C.holdLineIdleOpacity).toBe(0.5)
        // the root opacity stands in for EasedOpacity (the body fades in over appear 0..0.5)
        expect(holdLines(skin, 0, 1).opacity).toBeCloseTo(1, 12)
        expect(holdLines(skin, 0, 0.25).opacity).toBeCloseTo(0.5, 12)
        // layer dim = 0.5 + 0.5 · progress, independent of the root alpha
        for (const [progress, expected] of [[0, 0.5], [0.25, 0.625], [0.5, 0.75], [0.75, 0.875], [1, 1]] as const) {
          const lines = white(holdLines(skin, progress))
          expect(lines, `progress ${progress}`).toHaveLength(1)
          expect(lines[0]!.opacity, `progress ${progress}`).toBeCloseTo(expected, 12)
        }
        expect(white(holdLines(skin, 0, 0.25))[0]!.opacity).toBeCloseTo(0.5, 12)
        // the completed HoldCompletedLine (theme:400) is never dimmed
        for (const progress of [0.5, 0.75, 1]) {
          const done = themed(holdLines(skin, progress))
          expect(done, `done ${progress}`).toHaveLength(1)
          expect(done[0]!.opacity, `done ${progress}`).toBeUndefined()
        }
        expect(themed(holdLines(skin, 0))).toHaveLength(0)
      })

      it(`${spec.id}: dims both LongHold lines to 0.5 and ramps them to 1.0 with hold progress`, () => {
        expect(longHoldLines(skin, 0, 0.25).opacity).toBeCloseTo(0.5, 12)
        expect(longHoldLines(skin, 0, 1).opacity).toBeCloseTo(1, 12)
        for (const [progress, expected] of [[0, 0.5], [0.5, 0.75], [1, 1]] as const) {
          const node = longHoldLines(skin, progress)
          const lines = white(node)
          expect(lines, `progress ${progress}`).toHaveLength(2)
          for (const line of lines)
            expect(line.opacity, `progress ${progress}`).toBeCloseTo(expected, 12)
        }
        for (const progress of [0.75, 1]) {
          const done = themed(longHoldLines(skin, progress))
          expect(done, `done ${progress}`).toHaveLength(2)
          for (const line of done)
            expect(line.opacity, `done ${progress}`).toBeUndefined()
        }
      })

      it(`${spec.id}: shrinks the pressed hold head 1 → 0.85 over 0.2 s and the body mask with it`, () => {
        for (const kind of HOLD_KINDS) {
          const ctx = createContext(kind)
          const clip = skin[kind].hold!.press!
          expect(clip.duration, kind).toBe(noteTiming.holdPress)
          expect(clip.duration, kind).toBe(0.2)
          expect(root(clip.draw(0, ctx)).transform?.scale, kind).toBeCloseTo(1, 12)
          const mid = root(clip.draw(0.1, ctx)).transform?.scale
          expect(mid, kind).toBeLessThan(1)
          expect(mid, kind).toBeGreaterThan(C.holdPressScale)
          // outQuad at half time: 1 − 0.15 · (1 − (1 − 0.5)²) = 0.8875
          expect(mid, kind).toBeCloseTo(1 - 0.15 * 0.75, 12)
          expect(root(clip.draw(0.2, ctx)).transform?.scale, kind).toBeCloseTo(C.holdPressScale, 12)
          expect(C.holdPressScale).toBe(0.85)
        }
        // the body mask tracks the same shrink so dashes never bleed into the pressed head
        const R = radius('hold')
        const ctx = createContext('hold', { bodyDirection: 'down' })
        for (const [t, scale] of [[0, 1], [0.1, 1 - 0.15 * 0.75], [0.2, 0.85], [1, 0.85]] as const) {
          const group = root(holdBody({ length: 160, progress: 0, appear: 1, t }, ctx, skin)).children[0] as GroupNode
          expect(group.clip?.type, `t ${t}`).toBe('rect')
          if (group.clip?.type === 'rect')
            expect(group.clip.y, `t ${t}`).toBeCloseTo(R * 0.98 * scale, 9)
        }
      })
    }
    else {
      it(`${spec.id}: keeps the uncompleted HoldLine / LongHold lines at full opacity at all times`, () => {
        for (const progress of PROGRESS_GRID) {
          for (const appear of [0.25, 0.5, 1]) {
            for (const t of [0, 0.1, 0.5]) {
              for (const node of [holdLines(skin, progress, appear, t), longHoldLines(skin, progress, appear, t)]) {
                const lines = leavesOf(node, 'line')
                expect(lines.length, `progress ${progress} appear ${appear} t ${t}`).toBeGreaterThan(0)
                for (const line of lines)
                  expect(line.opacity, `progress ${progress} appear ${appear} t ${t}`).toBeUndefined()
                // root alpha (EasedOpacity) still applies
                expect(node.opacity, `root alpha appear ${appear}`).toBeCloseTo(appear === 0.25 ? 0.5 : 1, 12)
              }
            }
          }
        }
        // no line layer carries an opacity binding — only the root EasedOpacity stand-in remains
        for (const kind of HOLD_KINDS) {
          const body = document.animations[document.slots[`${kind}:body`]!.animation]!
          expect(body.type, `${kind}:body`).toBe('layers')
          const lineLayers = body.type === 'layers' ? body.layers.flatMap(group => group.layers ?? []) : []
          expect(lineLayers.length, `${kind}:body line layers`).toBeGreaterThan(0)
          expect(body.properties?.opacity, `${kind}:body root opacity`).toEqual({ track: 'alpha' })
          for (const layer of lineLayers)
            expect(layer.properties?.opacity, `${kind}:body line layer`).toBeUndefined()
        }
      })

      it(`${spec.id}: keeps the hold head and the hold body mask at scale 1 while pressed`, () => {
        for (const kind of HOLD_KINDS) {
          const ctx = createContext(kind)
          const clip = skin[kind].hold!.press!
          expect(clip.duration, kind).toBe(noteTiming.holdPress)
          for (const t of [0, 0.05, 0.1, 0.15, 0.2]) {
            const node = root(clip.draw(t, ctx))
            expect(node.transform?.scale ?? 1, `${kind} t=${t}`).toBeCloseTo(1, 12)
            // still the full double-ring head
            expect(leavesOf(node, 'circle'), `${kind} t=${t}`).toHaveLength(3)
          }
        }
        // body mask: no press shrink at any elapsed time
        const R = radius('hold')
        const ctx = createContext('hold', { bodyDirection: 'down' })
        for (const t of [0, 0.1, 0.2, 1]) {
          const group = root(holdBody({ length: 160, progress: 0, appear: 1, t }, ctx, skin)).children[0] as GroupNode
          expect(group.clip?.type, `t ${t}`).toBe('rect')
          if (group.clip?.type === 'rect')
            expect(group.clip.y, `t ${t}`).toBeCloseTo(R * 0.98, 9)
        }
        const body = document.animations[document.slots['hold:body']!.animation]!
        expect(JSON.stringify(body)).not.toContain('pressScale')
        expect(JSON.stringify(body)).not.toContain('"input":"elapsed"')
        const lhBody = document.animations[document.slots['long-hold:body']!.animation]!
        expect(JSON.stringify(lhBody)).not.toContain('pressScale')
      })
    }
  }

  it('the press clip of both regimes still renders the identical hold head layers', () => {
    const shapes = (skin: NoteSkin, kind: NoteKind, t: number) => leavesOf(skin[kind].hold!.press!.draw(t, createContext(kind)), 'circle')
    for (const kind of HOLD_KINDS) {
      const expected = shapes(compiled, kind, 0.1).map(({ opacity, ...c }) => c)
      for (const { spec, compiled: skin } of variants)
        expect(shapes(skin, kind, 0.1).map(({ opacity, ...c }) => c), `${spec.id} ${kind}`).toEqual(expected)
    }
  })
})
