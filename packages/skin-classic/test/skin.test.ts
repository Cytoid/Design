/**
 * Acceptance tests for the Official Classic skin (`@cytoid/skin-classic`):
 * schema & diagnostic compliance, the Classic-specific slot bindings, generator
 * determinism, an exhaustive draw sweep over every bound clip, and the visual
 * contract measured from Cytoid's Unity prefabs (`NoteRing.png`, `HoldNoteRing.png`,
 * `ProgressRing.shader`, `DragHead.prefab`, `FlickNote.prefab`, `DropNoteOffset.cs`).
 */
import type { Clip, DrawContext, GroupNode, NoteKind, SceneNode } from '@cytoid/notes'

import { readFileSync } from 'node:fs'
import { compileSkin, diagnoseSkin, GRADES, MAX_DRAW_DEPTH, NOTE_KINDS, noteTiming, parseSkin, TIMED_GRADES, TIMINGS, validateSkin } from '@cytoid/notes'
import { classicSkin, createContext, createPalette, holdBody, holdBodyAlpha, longHoldBody, renderNote, tokens } from '@cytoid/skin-classic'
import { describe, expect, it } from 'vitest'
import { buildClassicSkin } from '../scripts/gen-skin'

const TAU = Math.PI * 2
const C = tokens.classic
const compiled = compileSkin(classicSkin)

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
function boundClips(kind: NoteKind): SampledClip[] {
  const design = compiled[kind]
  const out: SampledClip[] = [{ name: 'enter', clip: design.enter }]
  for (const grade of ['perfect', 'great', 'good', 'bad'] as const)
    out.push({ name: `clear:${grade}`, clip: design.clear[grade] })
  if (design.miss)
    out.push({ name: 'miss', clip: design.miss })
  if (design.exit)
    out.push({ name: 'exit', clip: design.exit })
  if (design.active)
    out.push({ name: 'active', clip: design.active })
  if (design.hold) {
    out.push({ name: 'hold.press', clip: design.hold.press })
    if (design.hold.loopUnder)
      out.push({ name: 'hold.loopUnder', clip: design.hold.loopUnder })
    if (design.hold.loopOver)
      out.push({ name: 'hold.loopOver', clip: design.hold.loopOver })
    out.push({ name: 'hold.progress', clip: design.hold.progress })
  }
  for (const grade of GRADES)
    out.push({ name: `feedback:judgement:${grade}`, clip: design.feedback.judgement[grade] })
  for (const grade of TIMED_GRADES) {
    for (const timing of TIMINGS) {
      out.push({ name: `feedback:timing:${grade}:${timing}`, clip: design.feedback.timing[grade][timing] })
      out.push({ name: `feedback:combined:${grade}:${timing}`, clip: design.feedback.combined[grade][timing] })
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
function drawParametric(kind: NoteKind, ctx: DrawContext): [string, SceneNode][] {
  const design = compiled[kind]
  const out: [string, SceneNode][] = []
  if (design.body) {
    for (const progress of PROGRESS_GRID) {
      const options = kind === 'hold'
        ? { length: 180, progress, t: progress * 2, appear: 0.5 }
        : { top: 120, bottom: 140, progress, t: progress * 2, appear: 0.5 }
      out.push([`body(${progress})`, design.body.draw(options, ctx)])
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

describe('skin document', () => {
  it('parses and validates as a standalone document', () => {
    expect(parseSkin(classicSkin).id).toBe('classic')
    expect(classicSkin.schemaVersion).toBe(2)
    expect(() => validateSkin(classicSkin)).not.toThrow()
  })

  it('compiles without a fallback', () => {
    expect(() => compileSkin(classicSkin)).not.toThrow()
    for (const kind of NOTE_KINDS)
      expect(compiled[kind].kind).toBe(kind)
  })

  it('binds every Classic slot itself, so no kind inherits the fallback', () => {
    const diagnosis = diagnoseSkin(classicSkin, { fallback: false })
    expect(diagnosis.stats.boundSlotCount).toBe(Object.keys(classicSkin.slots).length)
    for (const kind of NOTE_KINDS) {
      const design = compiled[kind]
      const isHold = kind === 'hold' || kind === 'long-hold'
      const isHead = kind === 'drag-head' || kind === 'click-drag-head'
      expect(design.enter, `${kind}:enter`).toBeDefined()
      expect(design.exit, `${kind}:exit`).toBeDefined()
      expect(!!design.miss, `${kind}:miss`).toBe(!kind.startsWith('drop-'))
      expect(!!design.active, `${kind}:active`).toBe(kind === 'drag-head')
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

  it('passes the full diagnostic pass with zero errors and zero warnings', () => {
    const diagnosis = diagnoseSkin(classicSkin, { fallback: false })
    expect(diagnosis.errors).toEqual([])
    expect(diagnosis.valid).toBe(true)
    expect(diagnosis.warnings.filter(w => w.severity === 'warning')).toEqual([])
    expect(diagnosis.stats.missingSlotCount).toBe(0)
    expect(diagnosis.stats.fallbackSlotCount).toBe(0)
    expect(diagnosis.stats.maxDrawDepth).toBeLessThanOrEqual(MAX_DRAW_DEPTH)
    expect(diagnosis.stats.usesImages).toBe(false)
    expect(diagnosis.stats.usesSequences).toBe(false)
    expect(diagnosis.stats.usesCurvedDash).toBe(false)
  })

  it('binds the Classic-only miss effect on all eight non-drop kinds', () => {
    const diagnosis = diagnoseSkin(classicSkin, { fallback: false })
    const notices = diagnosis.warnings.filter(w => w.code === 'miss-classic-only')
    const nonDrop = NOTE_KINDS.filter(kind => !kind.startsWith('drop-'))
    expect(notices.map(w => w.slot).sort()).toEqual(nonDrop.map(kind => `${kind}:miss`).sort())
    expect(notices.every(w => w.severity === 'info')).toBe(true)
  })

  it('lets the drop kinds ride their exit fade instead of a miss effect', () => {
    const diagnosis = diagnoseSkin(classicSkin, { fallback: false })
    for (const kind of ['drop-click', 'drop-drag'] as const) {
      expect(classicSkin.slots[`${kind}:miss`], `${kind}:miss`).toBeUndefined()
      expect(classicSkin.slots[`${kind}:exit`], `${kind}:exit`).toBeDefined()
    }
    expect(diagnosis.warnings.filter(w => w.code === 'drop-exit-contract')).toEqual([])
  })

  it('leaves the runtime-unrendered slots intentionally unbound', () => {
    const diagnosis = diagnoseSkin(classicSkin, { fallback: false })
    for (const slot of ['click-drag-head:active', 'hold:loopOver', 'long-hold:loopOver'])
      expect(classicSkin.slots[slot], slot).toBeUndefined()
    expect(diagnosis.warnings.filter(w => w.code === 'unrendered-slot')).toEqual([])
  })

  it('keeps hold:body free of the inputs PR #110 nulls out for short holds', () => {
    const diagnosis = diagnoseSkin(classicSkin, { fallback: false })
    expect(diagnosis.warnings.filter(w => w.code === 'hold-body-duration')).toEqual([])
    const body = classicSkin.animations[classicSkin.slots['hold:body']!.animation]!
    const json = JSON.stringify(body)
    expect(json).not.toContain('"input":"duration"')
    expect(json).not.toContain('"input":"remaining"')
  })

  it('runs both hold ripples on the Classic 0.5 s particle period', () => {
    for (const kind of ['hold', 'long-hold'] as const) {
      expect(classicSkin.slots[`${kind}:loopUnder`]!.period).toBe(0.5)
      expect(compiled[kind].hold!.loopUnder!.duration).toBe(0.5)
    }
  })
})

describe('generator determinism', () => {
  it('buildClassicSkin() regenerates src/classic.skin.json byte for byte', () => {
    const shipped = readFileSync(new URL('../src/classic.skin.json', import.meta.url), 'utf8')
    expect(`${JSON.stringify(buildClassicSkin())}\n`).toBe(shipped)
  })
})

/* ------------------------------------------------------------------ */
/* exhaustive draw sweep                                               */

describe('draw sweep', () => {
  for (const kind of NOTE_KINDS) {
    for (const [ctxName, ctx] of contextsOf(kind)) {
      it(`${kind} @ ${ctxName}: every bound clip draws finite geometry`, () => {
        for (const { name, clip } of boundClips(kind)) {
          for (const x of samplesFor(clip)) {
            const node = clip.draw(x, ctx)
            expect(nonFinitePaths(node), `${kind}@${ctxName}.${name}(x=${x})`).toEqual([])
          }
        }
        for (const [name, node] of drawParametric(kind, ctx))
          expect(nonFinitePaths(node), `${kind}@${ctxName}.${name}`).toEqual([])
      })
    }
  }
})

/* ------------------------------------------------------------------ */
/* visual contract                                                     */

describe('classic click enter', () => {
  const ctx = createContext('click')
  const R = radius('click')
  const clip = compiled.click.enter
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
  for (const kind of ['hold', 'long-hold'] as const) {
    const ctx = createContext(kind)
    const R = radius(kind)
    const clip = compiled[kind].enter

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

  it('hold press eases the head from 1 to 0.85 over 0.2 s', () => {
    const ctx = createContext('hold')
    const clip = compiled.hold.hold!.press
    expect(clip.duration).toBe(0.2)
    expect(root(clip.draw(0, ctx)).transform?.scale).toBeCloseTo(1, 12)
    const mid = root(clip.draw(0.1, ctx)).transform?.scale
    expect(mid).toBeLessThan(1)
    expect(mid).toBeGreaterThan(C.holdPressScale)
    expect(root(clip.draw(0.2, ctx)).transform?.scale).toBeCloseTo(C.holdPressScale, 12)
    expect(C.holdPressScale).toBe(0.85)
  })

  it('hold progress draws two arcs and no background track', () => {
    const ctx = createContext('hold')
    const R = radius('hold')
    const clip = compiled.hold.hold!.progress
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
    const node = root(compiled['drag-head'].enter.draw(0, ctx))
    expect(node.transform?.scale).toBeCloseTo(C.dragInitialScale, 12)
    expect(C.dragInitialScale).toBe(0.7)
    const circles = leavesOf(compiled['drag-head'].enter.draw(0, ctx), 'circle')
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
      const node = root(compiled[kind].enter.draw(0, ctx))
      expect(node.transform?.scale).toBeCloseTo(C.dragInitialScale, 12)
      expect(node.children).toHaveLength(1)
      const circles = leavesOf(compiled[kind].enter.draw(0, ctx), 'circle')
      expect(circles).toHaveLength(1)
      expect(circles[0]!.r).toBeCloseTo(R * C.dragChildFillR, 9)
      expect(circles[0]!.fill).toBeDefined()
      expect(circles[0]!.stroke).toBeUndefined()
    })
  }

  it('click drag head carries a heading-driven arrowhead', () => {
    const heading = 0.7
    const ctx = createContext('click-drag-head', { heading })
    const node = root(compiled['click-drag-head'].enter.draw(1, ctx))
    const arrowGroups = node.children.filter((c): c is GroupNode => c.type === 'group')
    expect(arrowGroups).toHaveLength(1)
    expect(arrowGroups[0]!.transform?.rotate).toBeCloseTo(heading, 12)
    const arrows = leavesOf(arrowGroups[0]!, 'poly')
    expect(arrows).toHaveLength(1)
    expect(arrows[0]!.closed).toBe(true)
    expect(arrows[0]!.fill).toBe('#FFFFFF')
    expect(arrows[0]!.points).toHaveLength(4)

    // the arrow follows the heading, not the palette
    const rotated = root(compiled['click-drag-head'].enter.draw(1, createContext('click-drag-head', { heading: -1.2 })))
    const other = rotated.children.filter((c): c is GroupNode => c.type === 'group')[0]!
    expect(other.transform?.rotate).toBeCloseTo(-1.2, 12)
  })
})

describe('classic flick enter', () => {
  const ctx = createContext('flick')
  const R = radius('flick')
  const clip = compiled.flick.enter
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
    for (const kind of ['drop-click', 'drop-drag'] as const) {
      expect(classicSkin.slots[`${kind}:enter`]!.period).toBe(0)
      expect(compiled[kind].enter.mode).toBe('loop')
      expect(compiled[kind].enter.duration).toBe(0)
    }
  })

  it('drop click stacks ring, fill and white core capsules', () => {
    const capsules = leavesOf(compiled['drop-click'].enter.draw(0, createContext('drop-click')), 'rect')
    expect(capsules).toHaveLength(3)
    expect(capsules.every(c => c.rx !== undefined && c.rx * 2 === c.h)).toBe(true)
    expect(capsules.map(c => c.fill === '#FFFFFF')).toEqual([true, false, true])
  })

  it('drop drag stacks ring and fill capsules only', () => {
    const capsules = leavesOf(compiled['drop-drag'].enter.draw(0, createContext('drop-drag')), 'rect')
    expect(capsules).toHaveLength(2)
    expect(capsules.every(c => c.rx !== undefined && c.rx * 2 === c.h)).toBe(true)
    expect(capsules.map(c => c.fill === '#FFFFFF')).toEqual([true, false])
  })

  it('exit rides a linear 1 → 0 fade over 0.15 s', () => {
    for (const kind of ['drop-click', 'drop-drag'] as const) {
      const ctx = createContext(kind)
      const clip = compiled[kind].exit!
      const capsules = leavesOf(compiled[kind].enter.draw(0, ctx), 'rect').length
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

describe('classic timing feedback', () => {
  for (const timing of TIMINGS) {
    it(`${timing}: opaque white Roboto polygons follow ClearFx 0.2 s enter/hold/exit across grades`, () => {
      const ctx = createContext('click')
      const expectedFullScale = ctx.unit * 0.166

      for (const grade of TIMED_GRADES) {
        const clip = compiled.click.feedback.timing[grade][timing]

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
    const fast = leavesOf(compiled.click.feedback.timing.great.fast.draw(0.12, ctx), 'poly')
    const slow = leavesOf(compiled.click.feedback.timing.great.slow.draw(0.12, ctx), 'poly')
    expect(fast.length).toBeGreaterThan(20)
    expect(slow.length).toBeGreaterThan(20)
    expect(fast.map(g => g.points)).not.toEqual(slow.map(g => g.points))
  })

  it('renders no judgement text on any kind and matches combined to timing-only', () => {
    for (const kind of NOTE_KINDS) {
      const ctx = createContext(kind)
      for (const grade of GRADES) {
        const node = compiled[kind].feedback.judgement[grade].draw(0.15, ctx)
        expect(leavesOf(node, 'poly'), `${kind}:feedback:judgement:${grade}`).toHaveLength(0)
      }
      for (const grade of TIMED_GRADES) {
        for (const timing of TIMINGS) {
          const timingNode = compiled[kind].feedback.timing[grade][timing].draw(0.15, ctx)
          const combinedNode = compiled[kind].feedback.combined[grade][timing].draw(0.15, ctx)
          expect(combinedNode).toEqual(timingNode)
        }
      }
    }
    // Drag kinds (`EffectController.cs:252,293`) emit no Early/Late indicator.
    for (const dragKind of ['drag-head', 'drag-child', 'click-drag-child'] as const) {
      const ctx = createContext(dragKind)
      expect(leavesOf(compiled[dragKind].feedback.timing.great.fast.draw(0.15, ctx), 'poly')).toHaveLength(0)
    }
  })
})

describe('classic clear/miss single-ring FX and miss lifecycle', () => {
  it('draws ONLY a single translucent outer FlatFX ring (no inner fill disc) on all clears and misses', () => {
    const clickStart = compiled.click.clear.perfect.draw(0, createContext('click'))
    const clickStartCircles = leavesOf(clickStart, 'circle')
    expect(clickStartCircles).toHaveLength(1)
    expect(clickStartCircles[0]!.stroke).toBeDefined()
    expect(clickStartCircles[0]!.fill).toBeUndefined()
    expect(clickStartCircles[0]!.opacity).toBeCloseTo(0.55, 12)

    const clickMid = compiled.click.clear.perfect.draw(0.1, createContext('click'))
    const clickCircles = leavesOf(clickMid, 'circle')
    expect(clickCircles).toHaveLength(1)
    expect(clickCircles[0]!.stroke).toBeDefined()
    expect(clickCircles[0]!.fill).toBeUndefined()
    expect(clickCircles[0]!.opacity!).toBeLessThan(0.55)
    expect(clickCircles[0]!.opacity!).toBeGreaterThan(0)

    const flickClear = compiled.flick.clear.perfect.draw(0.1, createContext('flick'))
    const flickPolys = leavesOf(flickClear, 'poly')
    expect(flickPolys).toHaveLength(1)
    expect(flickPolys[0]!.stroke).toBeDefined()
    expect(flickPolys[0]!.fill).toBeUndefined()
    expect(leavesOf(flickClear, 'circle')).toHaveLength(0)

    const dragClear = compiled['drag-head'].clear.perfect.draw(0.1, createContext('drag-head'))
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
      const enterEnd = compiled[kind].enter.draw(1, ctx)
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
