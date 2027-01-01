import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
/** Deterministic authoring source for the three-layer flat skin. */
import type { SkinColorBinding as Color, SkinEase as Ease, SkinGate as Gate, SkinInput as Input, Skin, SkinTime as Time, SkinTrack as Track, SkinValue as Value } from '@cytoid/notes'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { argv } from 'node:process'
import { SkinBuilder } from '@cytoid/design-tools/authoring'
import { compileSkin, rng, SHADES } from '@cytoid/notes'
import { tokens } from '../src/tokens'
import { chainLinkAnimation, holdBodyAnimation, longHoldBodyAnimation } from './body-animations'
import { bindFeedback } from './feedback-animations'

/* ------------------------------------------------------------------ */
/* authoring helpers                                                   */

const TAU = Math.PI * 2
const C45 = Math.cos(Math.PI / 4)

const n = (v: number): Value => v
const add = (...xs: Value[]): Value => xs.length === 1 ? xs[0]! : ({ add: xs })
const mul = (...xs: Value[]): Value => xs.length === 1 ? xs[0]! : ({ multiply: xs })
const lerp = (from: Value, to: Value, progress: Value): Value => ({ lerp: { from, to, progress } })
const clamp = (v: Value, max = 1, min = 0): Value => ({ clamp: { value: v, min, max } })
/** context input reference */
const A = (input: Input): Value => ({ input })
/** named track reference */
const T = (name: string): Value => ({ track: name })

/** Drive a native string-color ramp with the design's existing numeric envelopes. */
function colorRamp(tracks: Record<string, Track>, type: 'theme' | 'ring', step: Value): Color {
  const ramp: Track = {
    keys: SHADES.map(shade => ({ at: (shade - 50) / 900, value: `${type}:${shade}` as const })),
    driver: mul(add(step, -50), 1 / 900),
  }
  const serialized = JSON.stringify(ramp)
  for (const [id, track] of Object.entries(tracks)) {
    if ('driver' in track && JSON.stringify(track) === serialized)
      return { track: id }
  }
  const id = `color${Object.keys(tracks).length}`
  tracks[id] = ramp
  return { track: id }
}

interface Key { at: Time, value: number, ease?: Ease, window?: { from: Time, to: Time } }
function key(at: Time, value: number, ease?: Ease, window?: { from: Time, to: Time }): Key {
  return { at, value, ...(ease ? { ease } : {}), ...(window ? { window } : {}) }
}
const keys = (defs: Key[], extra: { offset?: Time, rate?: number } = {}): Track => ({ keys: defs, ...extra })
const bump = (windows: { from: Time, to: Time }[]): Track => ({ curve: 'bump', windows })
const damped = (o: { from: Time, to: Time, damping: number, low: number, high: number }): Track => ({ curve: 'damped', ...o })

const gate = (g: Gate): Gate => g
const R = A('R')
const W = A('W')
const INNER = A('inner')
const RING_C = A('ringC')
const INNER_HALF = A('innerHalf')
const HAIR = A('hair')
const UNIT = A('unit')
const SIZE = A('size')
const HEADING = A('heading')

/**
 * The design's stepped edge falloff (`tokens.stroke.edge`), embedded per skin.
 * Overridable per build (`buildFlatSkin(edge)`) so dev sheets can compare
 * falloff variants; the manual band stacks (drag child, drop capsules, flick
 * outline) derive their geometry from the same spec.
 */
let EDGE: { color: `#${string}`, placement: 'inside' | 'outside', bands: { fraction: number, opacity: number }[] } = {
  color: tokens.edge,
  placement: 'outside',
  bands: [
    { fraction: 0.10, opacity: 0.9 },
    { fraction: 0.10, opacity: 0.5 },
    { fraction: 0.10, opacity: 0.2 },
  ],
}

/**
 * Resolve an edge spec against a unit band width into fractions — the same
 * math as `parts.edgeBands` at width = 1 (inside bands clamp to the band,
 * abutting, never overlapping).
 */
function resolvedBands(): { frac: number, off: number, opacity: number }[] {
  const out: { frac: number, off: number, opacity: number }[] = []
  const inside = (EDGE.placement ?? 'inside') === 'inside'
  let cursor = 0
  for (const b of EDGE.bands) {
    let w = Math.max(0, b.fraction)
    if (inside)
      w = Math.min(w, 1 - cursor)
    if (!(w > 0) || !(b.opacity > 0)) {
      cursor += Math.max(0, w)
      continue
    }
    const c = cursor + w / 2
    out.push({ frac: w, off: inside ? -c : c, opacity: Math.min(1, b.opacity) })
    cursor += w
  }
  return out
}

/* timing tables, transcribed from the imperative designs */
const CLICK_TIMING = { splitFrom: 0.4, splitTo: 0.85, coreFrom: 0.42, coreFull: 0.94, approachFrom: 0.7, frameFrom: 0.7, readyBlinkFrom: 0.86, blinkFrom: 0.92 }
const WAKE = { from: 0.45, to: 0.7 }
const HOLD_WAKE = { from: 0.3, to: 0.85 }
const SIZE_S: Ease = { type: 'bezier', x1: tokens.sizeCurve.s[0], y1: 0, x2: tokens.sizeCurve.s[1], y2: 1 }
const EXIT = tokens.time.exit

/** enter-size rise/settle as keyframes (`riseSettleCurve` is exactly two bezier segments). */
function riseSettle(curve: { spawn: number, peak: number, peakP: number, settleP: number }): Track {
  return keys([
    key(0, curve.spawn),
    key(curve.peakP, curve.peak, SIZE_S),
    key(curve.settleP, 1, SIZE_S),
  ])
}

/** diamond (square rotated 45°) as a polygon template — diamond. */
function diamond(r: Value, style: { fill?: Color, stroke?: Color, strokeWidth?: Value, opacity?: Value }): Shape {
  return {
    type: 'poly',
    points: [{ x: n(0), y: mul(r, -1) }, { x: r, y: n(0) }, { x: n(0), y: r }, { x: mul(r, -1), y: n(0) }],
    closed: true,
    join: 'miter',
    ...style,
  }
}

/** horizontal capsule as a rect slice — `parts.capsule`. */
function capsule(w: Value, h: Value, style: { fill?: Color, stroke?: Color, strokeWidth?: Value, opacity?: Value }): Shape {
  return { type: 'rect', x: mul(w, -0.5), y: mul(h, -0.5), w, h, rx: mul(h, 0.5), ...style }
}

/** flick chevron ">" with its tip at (tip, 0), 90° opening — `parts.flickChevron`. */
function flickChevron(tip: Value, half: Value, width: Value, stroke: Color, opacity: Value): Shape {
  return {
    type: 'poly',
    points: [{ x: add(tip, mul(half, -1)), y: mul(half, -1) }, { x: tip, y: n(0) }, { x: add(tip, mul(half, -1)), y: half }],
    stroke,
    strokeWidth: width,
    join: 'miter',
    opacity,
  }
}

/* ------------------------------------------------------------------ */
/* shard expansion — fixed values in place of the RNG                  */

interface ShardParams { a: number, reach: number, delay: number, life: number, sizeMul: number, dir: number }

/**
 * Per-item shard params, sampled exactly like the (fixed) `parts.shards`:
 * six mulberry32 draws per item, in order — angle, reach, delay, life,
 * size multiplier, spin direction. Runs once at generation; the JSON carries
 * the numbers.
 */
function shardParams(count: number, seed: number, sectors?: [number, number][]): ShardParams[] {
  const rand = rng(seed)
  const items: ShardParams[] = []
  for (let i = 0; i < count; i++) {
    let a: number
    if (sectors) {
      const s = sectors[i % sectors.length]!
      a = s[0] + (s[1] - s[0]) * rand()
    }
    else {
      a = ((i + rand() * 0.8) / count) * TAU
    }
    items.push({
      a,
      reach: 0.55 + (1 - 0.55) * rand(),
      delay: rand() * 0.12,
      life: 0.55 + (0.86 - 0.55) * rand(),
      sizeMul: 0.6 + (1.2 - 0.6) * rand(),
      dir: rand() > 0.5 ? 1 : -1,
    })
  }
  return items
}

/* ------------------------------------------------------------------ */
/* clear effect transcription (`effects.clearEffect`)                  */

type EffectShape = 'circle' | 'diamond' | 'capsule'
interface ClearFlavor {
  shape: EffectShape
  capsule?: { w: number, h: number }
  reach: number
  sectors: number
  extra?: 'streaks' | 'beam' | 'double'
  flash?: 'note' | 'tail'
  seed: number
}

const GRADE_SCALE = {
  perfect: { reach: 1, shards: 6, sector: true },
  great: { reach: 0.9, shards: 4, sector: true },
  good: { reach: 0.75, shards: 3, sector: false },
  bad: { reach: 0.6, shards: 0, sector: false },
} as const
const FLICK_ARROWS = { perfect: 3, great: 2, good: 1, bad: 1 } as const

type ClearGrade = 'perfect' | 'great' | 'good' | 'bad'

function clearClip(flavor: ClearFlavor, grade: ClearGrade): AnimationDraft {
  const g = GRADE_SCALE[grade]
  const gc: Color = 'theme:400'
  const reach = 1 + (flavor.reach - 1) * g.reach
  const cap = flavor.capsule

  /* shared tracks (u = t / duration) */
  const tracks: Record<string, Track> = {
    // 1. core flash: grow = lerp(1, 1.08, outCubic(u/0..0.32)) · (1 − outQuad(u 0.12–0.32))
    g1: keys([key(0, 0), key(0.32, 1, { type: 'outCubic' })]),
    g2: keys([key(0.12, 0), key(0.32, 1, { type: 'outQuad' })]),
    f3: keys([key(0.2, 0), key(0.32, 1)]),
    // 2. shock ring
    sk: keys([key(0, 0), key(0.85, 1, { type: 'outExpo' })]),
    oq: { ease: { type: 'outQuint' } },
    // 3. second ring
    s1: keys([key(0.08, 0), key(0.9, 1, { type: 'outQuart' })]),
    s2: keys([key(0.08, 0), key(0.9, 1)]),
    s3: keys([key(0.4, 0), key(0.95, 1)]),
    // 4. sector ring
    secK: keys([key(0.05, 0), key(1, 1, { type: 'outQuart' })]),
    secF: keys([key(0.5, 0), key(0.725, 1)]),
  }
  const grow = mul(add(1, mul(0.08, T('g1'))), lerp(1, 0, T('g2')))

  /* shape helpers — `effects.outline` / `effects.solid`, which divide the
     radius by R before sizing a capsule, so these take the *ratio* (radius/R). */
  const solid = (ratio: Value, opacity: Value): Shape => {
    if (flavor.shape === 'diamond')
      return diamond(mul(R, ratio), { fill: gc, opacity })
    if (flavor.shape === 'capsule')
      return capsule(mul(SIZE, cap!.w, ratio), mul(SIZE, cap!.h, ratio), { fill: gc, opacity })
    return { type: 'circle', r: mul(R, ratio), fill: gc, opacity }
  }
  const outline = (ratio: Value, width: Value, opacity: Value): Shape => {
    if (flavor.shape === 'diamond')
      return diamond(mul(R, ratio), { stroke: gc, strokeWidth: width, opacity })
    if (flavor.shape === 'capsule') {
      const w = add(mul(SIZE, cap!.w, ratio), width)
      const h = add(mul(SIZE, cap!.h, ratio), width)
      return capsule(w, h, { stroke: gc, strokeWidth: width, opacity })
    }
    return { type: 'circle', r: mul(R, ratio), stroke: gc, strokeWidth: width, opacity }
  }
  // Parallel-capsule band for the clear rings (see golden reference
  // `capsuleRing`): the band sits (ratio − 1)·R off the note silhouette and w
  // and h grow equally, so every ring keeps the capsule's end-cap arcs and
  // all rings share one arc centre — ratio-scaling fattened only the long
  // axis. The miss ring shrinks past the parallel-safe radius and keeps the
  // plain ratio `outline`.
  const capsuleRing = (ratio: Value, width: Value, opacity: Value): Shape =>
    capsule(mul(SIZE, add(cap!.w - 1, ratio)), mul(SIZE, add(cap!.h - 1, ratio)), { stroke: gc, strokeWidth: width, opacity })

  /* 1. core flash */
  const flash: Shape = flavor.flash === 'tail'
    ? { type: 'circle', r: mul(UNIT, tokens.stroke.holdBody, grow), fill: gc, opacity: mul(0.25, lerp(1, 0, T('f3'))) }
    : solid(grow, mul(0.25, lerp(1, 0, T('f3'))))

  /* 2. shock ring: 1.6 → 0.35 widths (capsules start at 1 — their tight end
     curvature squares off under a fat stroke), radius 0.95 → reach (capsules
     erupt from their own silhouette), fade 1 − quintic */
  const isCapsule = flavor.shape === 'capsule'
  const ringShape = isCapsule ? capsuleRing : outline
  const shock = ringShape(
    lerp(isCapsule ? 1 : 0.95, reach, T('sk')),
    mul(A('ringW'), lerp(isCapsule ? 1 : 1.6, 0.35, T('sk'))),
    mul(0.5, lerp(1, 0, T('oq'))),
  )

  /* 3. second ring (click / hold / drop family); capsules nest at half the
     shock's travel — the gap between the two rings reads along the long axis */
  const second: Shape | null = flavor.extra === 'double'
    ? ringShape(
        isCapsule ? lerp(1, 1 + (reach - 1) / 2, T('s1')) : lerp(0.7, reach * 0.78, T('s1')),
        mul(A('ringW'), lerp(isCapsule ? 0.7 : 0.9, 0.2, T('s2'))),
        lerp(1, 0, T('s3')),
      )
    : null

  /* 4. crisp sector ring (perfect / great, never on capsules) */
  let sectors: Shape | null = null
  if (g.sector && flavor.shape !== 'capsule') {
    const duty = lerp(0.62, 0.12, T('secK'))
    const r = mul(R, lerp(reach * 0.8, reach * 1.02, T('secK')))
    if (flavor.sectors <= 4) {
      sectors = {
        type: 'group',
        opacity: lerp(1, 0, T('secF')),
        children: Array.from({ length: 4 }, (_, i) => {
          const c = i * (TAU / 4) + TAU / 8
          return {
            type: 'arc',
            r,
            start: add(c, mul(-0.672, duty)),
            end: add(c, mul(0.672, duty)),
            strokeWidth: mul(A('ringW'), 0.45),
            stroke: gc,
            cap: 'butt',
          } satisfies Shape
        }),
      }
    }
    else {
      sectors = {
        type: 'ring',
        r,
        width: mul(A('ringW'), lerp(0.55, 0.25, T('secK'))),
        segments: flavor.sectors,
        assemble: duty,
        spin: mul(0.35, T('secK')),
        stroke: gc,
        opacity: lerp(1, 0, T('secF')),
      }
    }
  }

  /* 5. shards — fixed per-item values expanded from mulberry32 at authoring time */
  const shardCount = g.shards + (flavor.extra === 'double' || flavor.extra === 'beam' ? 4 : 0)
  let shards: Shape | null = null
  if (g.shards > 0) {
    // (count still includes the +4 for double/beam, but the imperative gates on the grade's own shard count)
    const sectorsForShards = flavor.extra === 'streaks'
      ? [[TAU / 4 - 0.5, TAU / 4 + 0.5], [TAU * 0.75 - 0.5, TAU * 0.75 + 0.5]] as [number, number][]
      : undefined
    const params = shardParams(shardCount, flavor.seed * 31 + g.shards, sectorsForShards)
    const shardColor: Color = grade === 'perfect' ? '#FFFFFF' : gc
    shards = {
      type: 'group',
      children: params.map((p, i) => {
        // the shards clock is u rescaled by seg(u, 0.02, 1) — fold that into every window
        const w0 = 0.02 + 0.98 * p.delay
        const w1 = 0.02 + 0.98 * (p.delay + p.life)
        const px = Math.sin(p.a)
        const py = -Math.cos(p.a)
        const sx = keys([
          key(w0, 0.8 * px),
          key(w1, (0.8 + (1.12 * reach - 0.8) * p.reach) * px, { type: 'outQuart' }),
        ])
        const sy = keys([
          key(w0, 0.8 * py),
          key(w1, (0.8 + (1.12 * reach - 0.8) * p.reach) * py, { type: 'outQuart' }),
        ])
        const sr = keys([key(w0, p.a), key(w1, p.a + 2.2 * p.dir)])
        const ss = keys([
          key(w0, p.sizeMul),
          key(w0 + 0.35 * (w1 - w0), p.sizeMul),
          key(w1, 0, { type: 'outCubic' }),
        ])
        tracks[`sh${i}x`] = sx
        tracks[`sh${i}y`] = sy
        tracks[`sh${i}r`] = sr
        tracks[`sh${i}s`] = ss
        const s = mul(UNIT, 0.06, T(`sh${i}s`))
        return {
          type: 'group',
          when: gate({ from: w0, until: w1 }),
          transform: { x: mul(R, T(`sh${i}x`)), y: mul(R, T(`sh${i}y`)), rotate: T(`sh${i}r`) },
          children: [{ type: 'rect', x: mul(s, -0.5), y: mul(s, -0.5), w: s, h: s, fill: shardColor }],
        } satisfies Shape
      }),
    }
  }

  /* 6. extras */
  let extra: Shape | null = null
  if (flavor.extra === 'streaks') {
    tracks.kS = keys([key(0, 0), key(0.7, 1, { type: 'outQuart' })])
    tracks.f4 = keys([key(0.35, 0), key(0.8, 1)])
    const len = mul(R, lerp(0.3, 1.2, T('kS')))
    const off = mul(R, lerp(0.9, 1.25, T('kS')))
    const th = mul(A('ringW'), lerp(0.8, 0.15, T('kS')))
    const streaks: Shape = {
      type: 'group',
      opacity: lerp(1, 0, T('f4')),
      children: [
        { type: 'rect', x: off, y: mul(th, -0.5), w: len, h: th, fill: gc },
        { type: 'rect', x: add(mul(off, -1), mul(len, -1)), y: mul(th, -0.5), w: len, h: th, fill: gc },
      ],
    }
    const arrows: Shape[] = []
    for (let i = 0; i < FLICK_ARROWS[grade]; i++) {
      const kaFrom = i * 0.08
      const kaTo = 0.7 + i * 0.08
      tracks[`ka${i}`] = keys([
        key(kaFrom, 0.2),
        key(kaTo, 1.5 - i * 0.42, { type: 'outQuart' }),
      ])
      tracks[`kaIn${i}`] = keys([key(kaFrom, 0), key(kaFrom + 0.105, 1)])
      tracks[`kaOut${i}`] = keys([key(kaFrom + 0.315, 0), key(kaTo, 1)])
      const tip = mul(R, T(`ka${i}`))
      const half = mul(R, 0.38)
      arrows.push({
        ...flickChevron(tip, half, mul(A('ringW'), 1.1), gc, mul(0.42, T(`kaIn${i}`), lerp(1, 0, T(`kaOut${i}`)), 1 - i * 0.18)),
        when: gate({ from: kaFrom, until: kaTo }),
      })
    }
    extra = { type: 'group', children: [streaks, ...arrows] }
  }
  else if (flavor.extra === 'beam') {
    tracks.kB = keys([key(0, 0), key(0.6, 1, { type: 'outCubic' })])
    tracks.f5 = keys([key(0.25, 0), key(0.75, 1)])
    const w = mul(A('ringW'), lerp(1.4, 0.2, T('kB')))
    const h = mul(R, lerp(1, 3, T('kB')))
    extra = { type: 'rect', x: mul(w, -0.5), y: mul(h, -1), w, h: mul(h, 2), fill: gc, opacity: mul(0.85, lerp(1, 0, T('f5'))) }
  }

  /* flick arrows sit on top (they carry the swipe direction); the beam sits underneath */
  const ordered = flavor.extra === 'streaks'
    ? [shock, second, sectors, flash, shards, extra]
    : [extra, shock, second, sectors, flash, shards]

  return {
    tracks,
    properties: { opacity: 1 },
    layers: ordered.filter((s): s is Shape => s !== null),
  }
}

/** Exit reuses the enter asset under an independent fade track. */
function exitClip(curve: { drop: number, fall: number, power: number }, enter: string, rewind = true): AnimationDraft {
  return {
    tracks: { fade: { curve: 'fade', drop: curve.drop, fall: curve.fall, power: curve.power } },
    properties: { opacity: T('fade') },
    isolate: true,
    layers: [{ source: { animation: enter, sample: { from: 1, to: rewind ? { input: 'exitRewindEnd' } : 1 } } }],
  }
}

/** `active` — a triggered head following its chain: the enter animation pinned to its hit pose. */
function activeClip(enter: string, note: string): AnimationDraft {
  return {
    layers: [{ source: { animation: enter, sample: { from: 1, to: 1 } } }],
    note,
  }
}

/* ------------------------------------------------------------------ */
/* enter transcriptions                                                */

/** `click.clickEnter` — ball + shade split + double blink + assembling ring + approach ring. */
function clickEnterClip(note: string): AnimationDraft {
  const tracks: Record<string, Track> = {
    fade: keys([key(0, 0), key(0.1, 1, { type: 'outCubic' })]),
    // the ring band: enters dark (800 → 400 inCubic over 0–0.4), then wakes
    // 400 → 50 on the shared 0.3–0.85 window (exact: the wake ease reads the
    // raw window, keeping the handoff discontinuity at 0.4 the code has)
    ringStep: keys([
      key(0, 800),
      key(0.4, 400, { type: 'inCubic' }),
      key(0.85, 50, { type: 'inOutSine' }, { from: 0.3, to: 0.85 }),
      key(1, 50),
    ]),
    split: keys([key(CLICK_TIMING.splitFrom, 0), key(CLICK_TIMING.splitTo, 1, { type: 'outQuad' })]),
    size: riseSettle(tokens.sizeCurve.click),
    thick: keys([key(CLICK_TIMING.frameFrom, 1), key(1, 1.5, { type: 'inQuad' })]),
    coreG: keys([key(CLICK_TIMING.coreFrom, 0.36), key(CLICK_TIMING.coreFull, 1, { type: 'inQuad' })]),
    blink: bump([{ from: CLICK_TIMING.readyBlinkFrom, to: CLICK_TIMING.blinkFrom }, { from: CLICK_TIMING.blinkFrom, to: 1 }]),
    ap: keys([key(CLICK_TIMING.approachFrom, 0), key(1, 1)]),
    apOp: keys([key(CLICK_TIMING.approachFrom, 0), key(0.745, 1)]),
  }
  const frameW = mul(W, T('thick'))
  const coreR = mul(INNER_HALF, T('coreG'))
  const body: Shape = {
    type: 'group',
    transform: { scale: T('size') },
    children: [
      { type: 'circle', r: add(INNER, 0.5), fill: colorRamp(tracks, 'theme', lerp(700, 800, T('split'))), opacity: 1 },
      { type: 'circle', r: coreR, fill: colorRamp(tracks, 'theme', lerp(700, 400, T('split'))), opacity: T('split'), when: gate({ track: 'split', from: 0 }) },
      { type: 'circle', r: coreR, fill: 'ring:50', opacity: mul(0.3, T('blink')), when: gate({ track: 'blink', from: 0 }) },
      { type: 'ring', r: add(R, mul(-0.5, frameW)), width: frameW, stroke: colorRamp(tracks, 'ring', T('ringStep')), segments: 1, assemble: 1, edge: EDGE, opacity: 1 },
    ],
  }
  const approach: Shape = {
    type: 'circle',
    r: lerp(mul(R, 1.83), RING_C, T('ap')),
    stroke: 'ring:50',
    strokeWidth: mul(HAIR, lerp(0.375, 0.525, T('ap'))),
    opacity: mul(0.5, T('apOp')),
    when: gate({ from: CLICK_TIMING.approachFrom, until: 1 }),
  }
  return { note, tracks, properties: { opacity: T('fade') }, layers: [approach, body] }
}

/** `drag.headDraw` — full fill + chain arrow + neutral ring. */
function dragHeadClip(note: string): AnimationDraft {
  const tracks: Record<string, Track> = {
    fade: keys([key(0, 0), key(0.06, 1)]),
    ringStep: keys([
      key(0, 800),
      key(0.4, 400, { type: 'inCubic' }),
      key(0.85, 50, { type: 'inOutSine' }, { from: 0.3, to: 0.85 }),
      key(1, 50),
    ]),
    arrowShow: keys([key(0.06, 0), key(0.2, 1, { type: 'outCubic' })]),
    wake: keys([key(WAKE.from, 0), key(WAKE.to, 1, { type: 'inOutQuad' })]),
    size: riseSettle(tokens.sizeCurve.dragHead),
  }
  // dragArrow passes inner·0.95 and arrowHead grows it ×1.05: s = size/2 = inner · 0.49875
  const s = 0.49875
  const arrow: Shape = {
    type: 'group',
    opacity: T('arrowShow'),
    transform: { rotate: HEADING, scale: lerp(0.6, 1, T('arrowShow')) },
    when: gate({ track: 'arrowShow', from: 0 }),
    children: [{
      type: 'poly',
      points: [{ x: n(0), y: mul(INNER, -s) }, { x: mul(INNER, s * 0.82), y: mul(INNER, s * 0.78) }, { x: n(0), y: mul(INNER, s * 0.3) }, { x: mul(INNER, -s * 0.82), y: mul(INNER, s * 0.78) }],
      closed: true,
      join: 'round',
      fill: colorRamp(tracks, 'ring', T('ringStep')),
      opacity: 1,
    }],
  }
  return {
    note,
    tracks,
    properties: { opacity: T('fade'), transform: { scale: T('size') } },
    layers: [
      { type: 'circle', r: add(INNER, 0.5), fill: colorRamp(tracks, 'theme', lerp(600, 400, T('wake'))), opacity: 1 },
      arrow,
      { type: 'ring', r: RING_C, width: W, stroke: colorRamp(tracks, 'ring', T('ringStep')), segments: 1, assemble: 1, edge: EDGE, opacity: 1 },
    ],
  }
}

/**
 * Travelling drag-head indicator for `click-drag-head:active`: the settled
 * `dragHeadClip` pose (full fill + heading arrow + neutral ring) at the
 * drag-head visual scale (`tokens.size['drag-head']` = 0.675) with the bound
 * kind's `theme` palette (Click for click-drag-head). The geometry derives
 * from `unit` rather than `R`/`W`/`inner`, because the slot draws in the
 * click-drag-head 1.0× context while the indicator keeps the drag head's
 * 0.675 diameter and √scale ring weight.
 */
function dragHeadIndicatorClip(note: string): AnimationDraft {
  const dragScale = tokens.size['drag-head']
  const headR = mul(UNIT, dragScale / 2)
  const headW = mul(UNIT, tokens.stroke.ring * Math.sqrt(dragScale))
  const inner = add(headR, mul(headW, -1))
  const ringC = add(headR, mul(headW, -0.5))
  // dragArrow passes inner·0.95 and arrowHead grows it ×1.05: s = size/2 = inner · 0.49875
  const s = 0.49875
  const arrow: Shape = {
    type: 'group',
    opacity: 1,
    transform: { rotate: HEADING, scale: 1 },
    children: [{
      type: 'poly',
      points: [{ x: n(0), y: mul(inner, -s) }, { x: mul(inner, s * 0.82), y: mul(inner, s * 0.78) }, { x: n(0), y: mul(inner, s * 0.3) }, { x: mul(inner, -s * 0.82), y: mul(inner, s * 0.78) }],
      closed: true,
      join: 'round',
      fill: 'ring:50',
      opacity: 1,
    }],
  }
  return {
    note,
    layers: [
      { type: 'circle', r: add(inner, 0.5), fill: 'theme:400', opacity: 1 },
      arrow,
      { type: 'ring', r: ringC, width: headW, stroke: 'ring:50', segments: 1, assemble: 1, edge: EDGE, opacity: 1 },
    ],
  }
}

/** `drag.childDraw` — solid bead + stepped silhouette edge + faint hairline. */
function dragChildClip(note: string): AnimationDraft {
  const tracks: Record<string, Track> = {
    fade: keys([key(0, 0), key(0.06, 1)]),
    k: keys([key(0, 0), key(0.2, 1, { type: 'outCubic' })]),
    wake: keys([key(WAKE.from, 0), key(WAKE.to, 1, { type: 'inOutQuad' })]),
    size: riseSettle(tokens.sizeCurve.dragChild),
  }
  return {
    note,
    tracks,
    properties: { opacity: T('fade'), transform: { scale: T('size') } },
    layers: [
      { type: 'circle', r: R, fill: colorRamp(tracks, 'theme', lerp(600, 400, T('wake'))), opacity: 1 },
      ...resolvedBands().map((b): Shape => ({
        type: 'circle',
        r: add(R, mul(W, b.off)),
        stroke: EDGE.color,
        strokeWidth: mul(W, b.frac),
        opacity: b.opacity,
      })),
      { type: 'circle', r: mul(R, 0.62), stroke: colorRamp(tracks, 'theme', lerp(800, 600, T('wake'))), strokeWidth: HAIR, opacity: mul(0.7, T('k')) },
    ],
  }
}

/** `hold.holdEnter` — ring + dark socket head + damped lock brackets. */
function holdEnterClip(long: boolean, note: string): AnimationDraft {
  const tracks: Record<string, Track> = {
    headFade: keys([key(0, 0), key(0.08, 1)]),
    // the ring band rides the shared ringStep: dark entrance then 400 → 50
    ringStep: keys([
      key(0, 800),
      key(0.4, 400, { type: 'inCubic' }),
      key(0.85, 50, { type: 'inOutSine' }, { from: 0.3, to: 0.85 }),
      key(1, 50),
    ]),
    glyph: keys([key(0.2, 0), key(0.42, 1)]),
    glyphOB: keys([key(0.2, 0), key(0.42, 1, { type: 'outBack', amount: 2 })]),
    split: keys([key(0.08, 0), key(0.35, 1, { type: 'inOutQuad' })]),
    wake: keys([key(HOLD_WAKE.from, 0), key(HOLD_WAKE.to, 1, { type: 'inOutSine' })]),
    size: keys([key(0, tokens.sizeCurve.hold.spawn), key({ input: 'holdLanding' }, 1, { type: 'bezier', x1: tokens.sizeCurve.hold.ease[0], y1: 0, x2: tokens.sizeCurve.hold.ease[1], y2: 1 })]),
    spinE: damped({ from: 0.1, to: { input: 'holdLanding' }, damping: 5, low: -TAU * 1.05, high: 0 }),
    bracketFade: keys([key(0.1, 0), key(0.25, 1)]),
  }
  const glyphInner: Shape = long
    ? { type: 'rect', x: mul(R, -0.164), y: mul(R, -0.164), w: mul(R, 0.328), h: mul(R, 0.328), stroke: colorRamp(tracks, 'ring', T('ringStep')), strokeWidth: A('glyphW'), join: 'miter', opacity: 1 }
    : { type: 'circle', r: mul(R, 0.2), stroke: colorRamp(tracks, 'ring', T('ringStep')), strokeWidth: A('glyphW'), opacity: 1 }
  const head: Shape = {
    type: 'group',
    children: [
      { type: 'circle', r: add(INNER, 0.5), fill: colorRamp(tracks, 'theme', lerp(600, lerp(600, 400, T('wake')), T('split'))), opacity: 1 },
      { type: 'circle', r: lerp(add(INNER, 0.5), A('coreR'), T('split')), fill: colorRamp(tracks, 'theme', lerp(600, lerp(1100, 900, T('wake')), T('split'))), opacity: 1 },
      {
        type: 'group',
        opacity: clamp(mul(2, T('glyph'))),
        transform: { scale: lerp(0.4, 1, T('glyphOB')) },
        when: gate({ track: 'glyph', from: 0 }),
        children: [glyphInner],
      },
      { type: 'ring', r: RING_C, width: W, stroke: colorRamp(tracks, 'ring', T('ringStep')), segments: 1, assemble: 1, edge: EDGE, opacity: 1 },
    ],
  }
  const halfSpan = TAU * 0.16
  const lock: Shape = {
    type: 'group',
    opacity: T('bracketFade'),
    when: gate({ track: 'bracketFade', from: 0 }),
    children: [TAU / 4, TAU * 3 / 4].map(mid => ({
      type: 'arc',
      r: A('bracketR'),
      start: add(mid, T('spinE'), -halfSpan),
      end: add(mid, T('spinE'), halfSpan),
      strokeWidth: A('bracketW'),
      stroke: colorRamp(tracks, 'ring', T('ringStep')),
      cap: 'butt',
    } satisfies Shape)),
  }
  return {
    note,
    tracks,
    properties: { opacity: T('headFade'), transform: { scale: T('size') } },
    layers: [lock, head],
  }
}

/** `hold.holdPress` — the head sinks and the brackets clamp onto the ring. */
function holdPressClip(long: boolean): AnimationDraft {
  // keys live on the normalized clock (φ = t / holdPress); the imperative writes them in seconds
  const tracks: Record<string, Track> = {
    k: keys([key(0, 0), key(1, 1, { type: 'outCubic' })]),
    lockOp: keys([key(0, 1), key(0.5, 1), key(1, 0)]),
  }
  const halfSpan = TAU * 0.16
  const glyphInner: Shape = long
    ? { type: 'rect', x: mul(R, -0.164), y: mul(R, -0.164), w: mul(R, 0.328), h: mul(R, 0.328), stroke: 'ring:50', strokeWidth: A('glyphW'), join: 'miter', opacity: 1 }
    : { type: 'circle', r: mul(R, 0.2), stroke: 'ring:50', strokeWidth: A('glyphW'), opacity: 1 }
  return {
    tracks,
    properties: { transform: { scale: lerp(1, 0.86, T('k')) } },
    layers: [
      {
        type: 'group',
        opacity: T('lockOp'),
        when: gate({ track: 'lockOp', from: 0 }),
        children: [TAU / 4, TAU * 3 / 4].map(mid => ({
          type: 'arc',
          r: lerp(A('bracketR'), RING_C, T('k')),
          start: add(mid, -halfSpan),
          end: add(mid, halfSpan),
          strokeWidth: lerp(A('bracketW'), W, T('k')),
          stroke: 'ring:50',
          cap: 'butt',
        } satisfies Shape)),
      },
      {
        type: 'group',
        children: [
          { type: 'circle', r: add(INNER, 0.5), fill: 'theme:400', opacity: 1 },
          { type: 'circle', r: A('coreR'), fill: 'theme:900', opacity: 1 },
          { type: 'group', opacity: 1, transform: { scale: 1 }, children: [glyphInner] },
          { type: 'ring', r: RING_C, width: W, stroke: 'ring:50', segments: 1, assemble: 1, spin: 0, edge: EDGE, opacity: 1 },
        ],
      },
    ],
  }
}

/**
 * `hold.loopUnder` — retained capture-calibrated band contract, NOT an exact
 * orthographic projection of the current Unity HoldFx. Full audit, formulas,
 * uncertainty and Unity references: packages/notes/hold-fx-sync.md.
 * Game paths below are relative to Assets/; R = unpressed design head radius.
 *
 * Skin constant | Unity source | Mapping status
 * 4 filled circles, offsets i/4 | StaticResources/Prefabs/Game/HoldFx.prefab:
 *   InitialModule.startLifetime=0.5, EmissionModule.rateOverTime=8 |
 *   8 × 0.5 = 4 live PARTICLES; rendering them as stacked translucent discs
 *   matches the gameplay reference (several discs layered, per design review).
 * disc radius keys 0→1.7 R | InitialModule.startSpeed=5, lifetime=0.5 |
 *   2.5 is nominal unscaled 3D travel, NOT projected radial travel;
 *   1.7 is a historical screenshot calibration, not code-derived.
 * fill shade 400, no stroke | InitialModule.startSize=1;
 *   NoteFillMat/NoteFill.png | screenshot calibration; the discs are solid
 *   fill-colour circles stacked under the head (the SizeModule shrink and
 *   Local scaling prevent a fixed-width band mapping). Fading to 0 by the
 *   end of the sweep makes the phase wrap invisible — a ripple, not a twitch.
 * opacity 0.55→0.4@0.5→0 | ColorModule.maxGradient is 0.39→0.196@1/3→0
 *   (rounded from 0.39215687/0.19607843@21781/65535), but that is the
 *   single-particle alpha: the gameplay capture measures the stacked on-screen
 *   layers at ≈0.7 near the head and ≈0.12-0.33 at the sweep's end, so the
 *   keys fit those anchors instead (capture-recalibrated revision); the
 *   final segment decays to 0 so each disc dies where it wraps.
 *   minMaxState=1 means Gradient, so minGradient is unused (not randomized).
 * colour via fill | Scripts/Game/Notes/Flat/FlatHoldNoteRenderer.cs:
 *   OnNoteLoaded.startColor=BaseFillColor, sortingOrder=SortingOrder-2 |
 *   palette translation and under-head placement, not identical material blending.
 * loop, duration tokens.time.holdLoop=1 (design experiment; C# capture value
 *   was 0.6) | prefab lifetime=0.5;
 *   Scripts/Game/Notes/Flat/Palette/FlatTokens.cs:Time.HoldLoop=0.6 |
 *   was a deliberate ×1.2 time stretch; skin emission equivalent is 4/1, not 8/s.
 *
 * Semantic corrections: ShapeModule is DISABLED (stored Cone/type=4, radius=1,
 * angle=25 are inactive); default point emission travels along local +Z, not
 * radially in XY. Orthographic depth travel cannot create expanding rings.
 * scalingMode=1 is Local (Hierarchy=0); own transform scale affects particle
 * size/movement, parent scale is ignored. Both Flat and Classic set own scale
 * to 5 × (1 + ClearEffectsSize) × fxScale in UpdateTransformScale.
 * SizeModule is enabled; ClampVelocityModule is enabled with separate axes,
 * z limit 0 and dampen 0.75, so speed × lifetime is not even actual Z travel.
 *
 * Camera source is Scenes/Game.unity:12421 (ortho=5), wired at :2490.
 * GameConfig.cs:67-74 + FlatNoteRendererBase.cs:63,89-95 give default unpressed
 * head diameter ≈2.234555 world units, not 3; see the audit for settings/overrides.
 * Revision note (design review): the while-held layers are stacked growing
 * translucent discs — not ring bands. Opacity keys were capture-recalibrated
 * (0.39→0.196→0 is the per-particle gradient; the stacked layers measure
 * brighter). Sweep 1.7 R and quarter-period offsets are unchanged. A faithful
 * particle translation (centre spawn, +Z travel clamped, shrink curve 1→0.6)
 * remains a separately reviewed visual revision.
 */
function holdPulseClip(_long: boolean): AnimationDraft {
  const tracks: Record<string, Track> = {}
  const layers: Shape[] = [0, 1, 2, 3].map((i) => {
    const p = i === 0 ? {} : { offset: i / 4 }
    tracks[`pulse${i}`] = keys([key(0, 0), key(1, 1.7)], p)
    tracks[`pulseO${i}`] = keys([key(0, 0.55), key(0.5, 0.4), key(1, 0)], p)
    return {
      type: 'circle',
      r: mul(R, T(`pulse${i}`)),
      fill: 'theme:400',
      opacity: T(`pulseO${i}`),
    } satisfies Shape
  })
  return {
    note: 'Capture-calibrated holdFx ripple: four shade-400 translucent discs, quarter-period offsets, each growing 0→1.7 R under the head while fading to 0 — stacking into the layered while-held glow, and the phase wrap stays invisible. Seamless.',
    tracks,
    layers,
  }
}

/** `hold.holdProgress` — 800 track, 50 lead at 4/3·p, 500 fill at p. */
function holdProgressClip(): AnimationDraft {
  return {
    tracks: {
      lead: keys([key(0, 0), key(0.75, 1)]),
      done: keys([key(0, 0), key(1, 1)]),
    },
    layers: [
      { type: 'circle', r: A('progressR'), stroke: 'theme:800', strokeWidth: A('progressW'), opacity: 0.9 },
      { type: 'arc', r: A('progressR'), start: 0, end: mul(TAU, T('lead')), stroke: 'theme:50', strokeWidth: A('progressW'), cap: 'butt', when: gate({ from: 0 }) },
      { type: 'arc', r: A('progressR'), start: 0, end: mul(TAU, T('done')), stroke: 'theme:500', strokeWidth: A('progressW'), cap: 'butt', when: gate({ from: 0 }) },
    ],
  }
}

/**
 * `flick.flickEnter` — diamond + chevrons. The outline grows edge-by-edge
 * from the midpoints until the assembly closes at build 0.999, then reads as
 * one closed diamond (the imperative branch, kept verbatim).
 */
function flickEnterClip(note: string): AnimationDraft {
  const pts: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]]
  const tracks: Record<string, Track> = {
    fade: keys([key(0, 0), key(0.12, 1, { type: 'outCubic' })]),
    // the ring band: enters dark (800 → 400 inCubic over 0–0.4), then wakes
    // 400 → 50 on the shared 0.3–0.85 window (exact windowed ease)
    ringStep: keys([
      key(0, 800),
      key(0.4, 400, { type: 'inCubic' }),
      key(0.85, 50, { type: 'inOutSine' }, { from: 0.3, to: 0.85 }),
      key(1, 50),
    ]),
    split: keys([key(CLICK_TIMING.splitFrom, 0), key(CLICK_TIMING.splitTo, 1, { type: 'outQuad' })]),
    size: riseSettle(tokens.sizeCurve.click),
    thick: keys([key(CLICK_TIMING.frameFrom, 1), key(1, 1.5, { type: 'inQuad' })]),
    coreG: keys([key(CLICK_TIMING.coreFrom, 0.36), key(CLICK_TIMING.coreFull, 1, { type: 'inQuad' })]),
    blink: bump([{ from: CLICK_TIMING.readyBlinkFrom, to: CLICK_TIMING.blinkFrom }, { from: CLICK_TIMING.blinkFrom, to: 1 }]),
    ap: keys([key(CLICK_TIMING.approachFrom, 0), key(1, 1)]),
    apOp: keys([key(CLICK_TIMING.approachFrom, 0), key(0.745, 1)]),
    travel: keys([key(0.25, 0), key(0.5, 1.42, SIZE_S), key(0.875, 1, SIZE_S)]),
    arrowOp: keys([key(0.32, 0), key(0.45, 1, { type: 'outCubic' })]),
    slitOp: keys([key(CLICK_TIMING.splitFrom, 0), key(0.75, 1, { type: 'outCubic' })]),
  }
  // edge-growth coordinate tracks: each edge's endpoints lerp midpoint → vertex (fractions of the band radius)
  for (let i = 0; i < 4; i++) {
    const p1 = pts[i]!
    const p2 = pts[(i + 1) % 4]!
    const mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2] as const
    for (const [comp, name] of [[0, 'x1'], [1, 'y1'], [0, 'x2'], [1, 'y2']] as const) {
      const which = name.endsWith('1') ? p1 : p2
      tracks[`g${i}${name}`] = keys([key(0, mid[comp]), key(0.45, which[comp], { type: 'outQuart' })])
    }
  }

  const fw = mul(A('flickW'), T('thick'))
  // the outline centreline shifts inward by (thick − 1)·W / 2cos45° as it thickens
  const fr = add(A('rv'), mul(A('flickW'), add(T('thick'), -1), -1 / (2 * C45)))
  // the outline draws closed from the first frame: the diamond plus its
  // stepped dark edge bands, all riding the frame thickening
  const outline: Shape = {
    type: 'group',
    children: [
      diamond(fr, { stroke: colorRamp(tracks, 'ring', T('ringStep')), strokeWidth: fw }),
      ...resolvedBands().map((b): Shape => {
        const rr = add(fr, mul(fw, (0.5 + b.off) / C45))
        return diamond(rr, { stroke: EDGE.color, strokeWidth: mul(fw, b.frac), opacity: b.opacity })
      }),
    ],
  }

  const chevrons = (px: Value, width: Value, stroke: Color): Shape[] => [
    { type: 'group', transform: { x: px }, children: [flickChevron(A('arrowTip'), A('arrowHalf'), width, stroke, 1)] },
    { type: 'group', transform: { x: mul(px, -1), rotate: Math.PI }, children: [flickChevron(A('arrowTip'), A('arrowHalf'), width, stroke, 1)] },
  ]

  const body: Shape = {
    type: 'group',
    transform: { scale: T('size') },
    children: [
      diamond(add(A('flickInner'), mul(A('flickW'), 0.15)), { fill: colorRamp(tracks, 'theme', lerp(700, 800, T('split'))) }),
      { ...diamond(mul(A('coreMax'), T('coreG')), { fill: colorRamp(tracks, 'theme', lerp(700, 400, T('split'))), opacity: T('split') }), when: gate({ track: 'split', from: 0 }) },
      { ...diamond(mul(A('coreMax'), T('coreG')), { fill: 'ring:50', opacity: mul(0.3, T('blink')) }), when: gate({ track: 'blink', from: 0 }) },
      { type: 'line', x1: 0, y1: mul(A('flickInner'), mul(-0.5, T('coreG'))), x2: 0, y2: mul(A('flickInner'), mul(0.5, T('coreG'))), stroke: 'theme:600', strokeWidth: mul(A('flickW'), 0.5), opacity: T('slitOp') },
      outline,
    ],
  }
  const arrows: Shape = {
    type: 'group',
    opacity: T('arrowOp'),
    children: chevrons(lerp(A('nearFar'), A('near'), T('travel')), mul(A('flickW'), 0.85), colorRamp(tracks, 'ring', T('ringStep'))),
  }
  const approach: Shape = {
    type: 'group',
    opacity: mul(0.5, T('apOp')),
    when: gate({ from: CLICK_TIMING.approachFrom, until: 1 }),
    children: chevrons(lerp(A('approachNear'), A('near'), T('ap')), mul(A('flickW'), 0.6), 'ring:50'),
  }
  return { note, tracks, properties: { opacity: T('fade') }, layers: [approach, arrows, body] }
}

/** `drop.dropStatic` — the classic capsule: a still pose played as a frozen loop (period 0). */
function dropEnterClip(spec: { cap: { w: number, h: number }, fill: { w: number, h: number }, core?: { w: number, h: number } }, note: string): AnimationDraft {
  const w = mul(SIZE, spec.cap.w)
  const h = mul(SIZE, spec.cap.h)
  const layers: Shape[] = [
    capsule(w, h, { fill: 'ring:50' }),
    capsule(mul(SIZE, spec.cap.w, spec.fill.w), mul(SIZE, spec.cap.h, spec.fill.h), { fill: 'theme:400' }),
    ...resolvedBands().map((b): Shape => {
      const w2 = add(w, mul(W, 2 * b.off))
      const h2 = add(h, mul(W, 2 * b.off))
      return capsule(w2, h2, { stroke: EDGE.color, strokeWidth: mul(W, b.frac), opacity: b.opacity })
    }),
  ]
  if (spec.core)
    layers.push(capsule(mul(SIZE, spec.cap.w, spec.core.w), mul(SIZE, spec.cap.h, spec.core.h), { fill: '#FFFFFF' }))
  return { note, layers }
}

/* ------------------------------------------------------------------ */
/* assembly                                                            */

const CLICK_CLEAR: ClearFlavor = { shape: 'circle', reach: 1.45, sectors: 24, extra: 'double', seed: 1 }
const HOLD_CLEAR: ClearFlavor = { shape: 'circle', reach: 1.5, sectors: 24, extra: 'double', flash: 'tail', seed: 3 }
const LONG_HOLD_CLEAR: ClearFlavor = { shape: 'circle', reach: 1.6, sectors: 24, extra: 'beam', flash: 'tail', seed: 4 }
const FLICK_CLEAR: ClearFlavor = { shape: 'diamond', reach: 1.4, sectors: 4, extra: 'streaks', seed: 2 }
const DRAG_CLEAR: ClearFlavor = { shape: 'circle', reach: 1.4, sectors: 24, seed: 5 }
const DRAG_CHILD_CLEAR: ClearFlavor = { shape: 'circle', reach: 1.4, sectors: 24, seed: 6 }
const CLICK_DRAG_CHILD_CLEAR: ClearFlavor = { shape: 'circle', reach: 1.4, sectors: 24, seed: 7 }
const DROP_CLICK_CLEAR: ClearFlavor = { shape: 'capsule', capsule: { w: 1, h: 76.8 / 536 }, reach: 1.5, sectors: 24, extra: 'double', seed: 8 }
const DROP_DRAG_CLEAR: ClearFlavor = { shape: 'capsule', capsule: { w: 1, h: 76.8 / 404 }, reach: 1.5, sectors: 24, extra: 'double', seed: 9 }

const DROP_CLICK_SPEC = {
  cap: { w: 1, h: 76.8 / 536 },
  fill: { w: 360.8 / 536, h: 68.8 / 76.8 },
  core: { w: 144.8 / 536, h: 32.8 / 76.8 },
}
const DROP_DRAG_SPEC = {
  cap: { w: 1, h: 76.8 / 404 },
  fill: { w: 244.8 / 404, h: 60.8 / 76.8 },
}

function clearAll(flavor: ClearFlavor): Record<'perfect' | 'great' | 'good' | 'bad', AnimationDraft> {
  return {
    perfect: clearClip(flavor, 'perfect'),
    great: clearClip(flavor, 'great'),
    good: clearClip(flavor, 'good'),
    bad: clearClip(flavor, 'bad'),
  }
}

/**
 * Build the flat skin document. `edge` overrides the embedded edge falloff
 * (default: `tokens.stroke.edge`) — used by `scripts/overlap.ts` to compare
 * falloff variants. Deterministic; shard randomness is expanded inline.
 */
export function buildFlatSkin(edge?: typeof EDGE): Skin {
  const previousEdge = EDGE
  if (edge)
    EDGE = edge
  try {
    const skin = new SkinBuilder('flat', 'Flat', {
      palette: { chroma: tokens.chroma, hue: Object.fromEntries(Object.entries(tokens.hue).map(([family, hue]) => [family, { ...hue }])), grade: { ...tokens.grade } },
      grades: { ...tokens.grade },
    })
    const clickEnter = skin.bind('click:enter', clickEnterClip('Size follows the fitted S-curve: dim small spawn, one slow-fast-slow growth into the +6 % peak with the double blink, settled on the exact hit pose from p 0.976; approach ring converges linearly over the last 30 %; the ring thickens inward by half a stroke width while the core rises onto its final inner edge — core and frame coincide exactly at the hit. Ring wakes neutral 400 → 50 with the shade split.'))
    for (const [grade, animation] of Object.entries(clearAll(CLICK_CLEAR))) skin.bind(`click:clear:${grade}`, animation)
    skin.bind('click:exit', exitClip(EXIT.tap, clickEnter))
    const clickDragHeadEnter = skin.bind('click-drag-head:enter', clickEnterClip('Experiment: identical to click, no arrow — the chain alone marks the drag start.'))
    for (const [grade, animation] of Object.entries(clearAll(CLICK_CLEAR))) skin.bind(`click-drag-head:clear:${grade}`, animation)
    skin.bind('click-drag-head:exit', exitClip(EXIT.tap, clickDragHeadEnter))
    skin.bind('click-drag-head:active', dragHeadIndicatorClip('Triggered head sliding along its chain: the Flat drag-head travelling indicator at the 0.675 drag-head scale (fill, neutral ring, heading arrow) in the Click palette, frozen at period 0.'), { period: 0 })
    skin.bind('click-drag-head:chainLink', chainLinkAnimation(), { period: 0 })
    const dragHeadEnter = skin.bind('drag-head:enter', dragHeadClip('Fitted S-curve: small spawn, smooth growth into the +5 % peak at p 0.77, settled from p 0.87. Ring closes from 2 halves by p 0.2, arrow along the chain (rotate by heading); ring + arrow wake neutral 400 → 50 over the WAKE window. Path matters, not timing.'))
    for (const [grade, animation] of Object.entries(clearAll(DRAG_CLEAR))) skin.bind(`drag-head:clear:${grade}`, animation)
    skin.bind('drag-head:exit', exitClip(EXIT.tap, dragHeadEnter))
    skin.bind('drag-head:active', activeClip(dragHeadEnter, 'Triggered head sliding along its chain: the enter animation held at its hit pose (sampled at p 1, period 0).'), { period: 0 })
    skin.bind('drag-head:chainLink', chainLinkAnimation(), { period: 0 })
    const dragChildEnter = skin.bind('drag-child:enter', dragChildClip('Solid bead (Cytoid), faint 600 hairline ring, fitted S-curve.'))
    for (const [grade, animation] of Object.entries(clearAll(DRAG_CHILD_CLEAR))) skin.bind(`drag-child:clear:${grade}`, animation)
    skin.bind('drag-child:exit', exitClip(EXIT.dragChild, dragChildEnter))
    const clickDragChildEnter = skin.bind('click-drag-child:enter', dragChildClip('Same as drag child, click colours.'))
    for (const [grade, animation] of Object.entries(clearAll(CLICK_DRAG_CHILD_CLEAR))) skin.bind(`click-drag-child:clear:${grade}`, animation)
    skin.bind('click-drag-child:exit', exitClip(EXIT.dragChild, clickDragChildEnter))
    const flickEnter = skin.bind('flick:enter', flickEnterClip('Diamond outline grows from edge midpoints; dim pre-roll and late core with a double blink (as Click) on Click\'s fitted size curve; chevrons dash in late (fade 0.32–0.45) on a short 0.30u flight over 0.25–0.5, overshooting ~16 px past rest (deepest ~p 0.5) and relaxing back across the diamond\'s growth so the body–arrow gap only closes; locked from p 0.875; from p 0.7 the outline thickens inward by half a stroke width (Click\'s frame thickening) onto the core risen to its inner edge — the two coincide exactly at the hit. Outline and chevrons wake neutral 400 → 50 with the split.'))
    for (const [grade, animation] of Object.entries(clearAll(FLICK_CLEAR))) skin.bind(`flick:clear:${grade}`, animation)
    skin.bind('flick:exit', exitClip(EXIT.tap, flickEnter))
    const holdEnter = skin.bind('hold:enter', holdEnterClip(false, 'Reads apart from a click: one smooth size ease, no overshoot, two lock brackets spin in on a heavy, viscous damping, landing on their rest pose ≈ 4 frames before the hit; size eases in on one long tail and lands with them. 600 ball splits: band rises to 400, a 900 socket opens (click\'s luminance inverted); circle glyph. Colours wake gently over p 0.3–0.85 (page cue).'))
    for (const [grade, animation] of Object.entries(clearAll(HOLD_CLEAR))) skin.bind(`hold:clear:${grade}`, animation)
    skin.bind('hold:exit', exitClip(EXIT.holdHead, holdEnter))
    skin.bind('hold:press', holdPressClip(false))
    skin.bind('hold:loopUnder', holdPulseClip(false))
    skin.bind('hold:progress', holdProgressClip())
    skin.bind('hold:body', holdBodyAnimation())
    const longHoldEnter = skin.bind('long-hold:enter', holdEnterClip(true, 'Reads apart from a click: one smooth size ease, no overshoot, two lock brackets spin in on a heavy, viscous damping, landing on their rest pose ≈ 4 frames before the hit; size eases in on one long tail and lands with them. 600 ball splits: band rises to 400, a 900 socket opens (click\'s luminance inverted); square glyph. Colours wake gently over p 0.3–0.85 (page cue).'))
    for (const [grade, animation] of Object.entries(clearAll(LONG_HOLD_CLEAR))) skin.bind(`long-hold:clear:${grade}`, animation)
    skin.bind('long-hold:exit', exitClip(EXIT.holdHead, longHoldEnter))
    skin.bind('long-hold:press', holdPressClip(true))
    skin.bind('long-hold:loopUnder', holdPulseClip(true))
    skin.bind('long-hold:progress', holdProgressClip())
    skin.bind('long-hold:body', longHoldBodyAnimation())
    const dropClickEnter = skin.bind('drop-click:enter', dropEnterClip(DROP_CLICK_SPEC, 'Classic capsule as a frozen loop (period 0) — ring body, fill, white core. Only its position moves (fall).'), { period: 0 })
    for (const [grade, animation] of Object.entries(clearAll(DROP_CLICK_CLEAR))) skin.bind(`drop-click:clear:${grade}`, animation)
    skin.bind('drop-click:exit', exitClip(EXIT.drop, dropClickEnter, false))
    const dropDragEnter = skin.bind('drop-drag:enter', dropEnterClip(DROP_DRAG_SPEC, 'Shorter classic capsule as a frozen loop (period 0) — ring body + fill, no core.'), { period: 0 })
    for (const [grade, animation] of Object.entries(clearAll(DROP_DRAG_CLEAR))) skin.bind(`drop-drag:clear:${grade}`, animation)
    skin.bind('drop-drag:exit', exitClip(EXIT.drop, dropDragEnter, false))
    bindFeedback(skin)
    return skin.build()
  }
  finally { EDGE = previousEdge }
}

// CLI: regenerate src/flat.skin.json
if (import.meta.url === `file://${argv[1]}`) {
  const skin = buildFlatSkin()
  compileSkin(skin)
  const out = resolve(import.meta.dirname, '../src/flat.skin.json')
  writeFileSync(out, `${JSON.stringify(skin)}\n`)
  console.log(`wrote ${out} (${(JSON.stringify(skin).length / 1024).toFixed(0)} kB)`)
}
