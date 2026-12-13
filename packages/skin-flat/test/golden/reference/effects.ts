/**
 * Judgement effects. Flat language: one shock ring + a crisp sector ring +
 * square shards, all in the grade colour. Better grades = faster, bigger,
 * more pieces (Cytoid FlatFX speeds 1 / .9 / .7 / .5).
 */
import type { ClearGrade, Clip, DrawContext, SceneNode } from '@cytoid/notes'

import type { ExitCurve } from '../../../src/shared'
import { gradePalette, group, lerp, outCubic, outExpo, outQuad, outQuart, outQuint, seg, TAU } from '@cytoid/notes'
import { tokens } from '@cytoid/skin-flat'
import { exitAlpha } from '../../../src/shared'
import { arc, capsule, dashedRing, diamond, disk, flickChevron, ring, shards } from './parts'

export type EffectShape = 'circle' | 'diamond' | 'capsule'

export interface ClearFlavor {
  shape: EffectShape
  /** capsule notes only: outer silhouette, relative to `ctx.size` */
  capsule?: { w: number, h: number }
  /** shock ring end radius, relative to note radius */
  reach: number
  /** number of sectors in the crisp outer ring (Cytoid: 24, flick 4) */
  sectors: number
  /** extra: horizontal streaks (flick), vertical beam (long hold), double ring (click, hold, drop) */
  extra?: 'streaks' | 'beam' | 'double'
  /**
   * What the opening colour flash shows. 'note' (default): the note's own
   * steady shape — the thing that was hit. 'tail': a body-width disc — the
   * hold family plays its clear at the hold end, where there is no note to
   * flash; the disc is the body's flat end detonating. Deliberately
   * rotation-free so baked frames work for either body direction.
   */
  flash?: 'note' | 'tail'
  seed: number
}

// Kept compact on purpose: dense charts stack many effects, large ones get noisy.
/**
 * Overall opacity multiplier for the clear/miss effects (the judgement text is unaffected).
 * Currently 1 — classic's burst starts at full alpha, and 0.5 read as too faint (player
 * feedback). Kept as a knob for tuning back down.
 */
export const EFFECT_ALPHA = 1
/** Flick swipe arrows per grade. */
const FLICK_ARROWS: Record<ClearGrade, number> = { perfect: 3, great: 2, good: 1, bad: 1 }

const GRADE_SCALE: Record<ClearGrade, { reach: number, shards: number, sector: boolean }> = {
  perfect: { reach: 1, shards: 6, sector: true },
  great: { reach: 0.9, shards: 4, sector: true },
  good: { reach: 0.75, shards: 3, sector: false },
  bad: { reach: 0.6, shards: 0, sector: false },
}

function outline(shape: EffectShape, r: number, width: number, color: string, ctx: DrawContext, cap: { w: number, h: number } | undefined, opacity = 1): SceneNode {
  if (shape === 'diamond')
    return diamond(r, { stroke: color, strokeWidth: width, opacity })
  if (shape === 'capsule') {
    const ratio = r / (ctx.size / 2)
    const w = ctx.size * cap!.w * ratio
    const h = ctx.size * cap!.h * ratio
    return capsule(w + width, h + width, { stroke: color, strokeWidth: width, opacity })
  }
  return ring(r, width, color, opacity)
}

/**
 * Parallel-capsule band (clear rings only): `r` is the band centreline's
 * radius-equivalent, so the band sits `r − R` off the note's own silhouette
 * and w and h grow by that offset *equally*. Every ring keeps the note
 * capsule's end-cap arcs — all rings share one arc centre — where
 * ratio-scaling fattened the long axis ~7× faster than the short one and
 * squared the corners off. (The miss ring shrinks past the parallel-safe
 * radius, so it keeps the plain ratio `outline`.)
 */
function capsuleRing(r: number, width: number, color: string, ctx: DrawContext, cap: { w: number, h: number }, opacity = 1): SceneNode {
  const grow = r / (ctx.size / 2) - 1
  return capsule(ctx.size * (cap.w + grow), ctx.size * (cap.h + grow), { stroke: color, strokeWidth: width, opacity })
}

function solid(shape: EffectShape, r: number, color: string, ctx: DrawContext, cap: { w: number, h: number } | undefined, opacity = 1): SceneNode {
  if (shape === 'diamond')
    return diamond(r, { fill: color, opacity })
  if (shape === 'capsule') {
    const ratio = r / (ctx.size / 2)
    return capsule(ctx.size * cap!.w * ratio, ctx.size * cap!.h * ratio, { fill: color, opacity })
  }
  return disk(r, color, opacity)
}

export function clearEffect(flavor: ClearFlavor, grade: ClearGrade, u: number, ctx: DrawContext): SceneNode {
  const R = ctx.size / 2
  const W = ctx.unit * tokens.stroke.ring
  const g = GRADE_SCALE[grade]
  const color = ctx.grades[grade]
  const shape = flavor.shape
  const reach = 1 + (flavor.reach - 1) * g.reach

  // 1. core flash: a faint grade-colour pop that collapses (no white, and peak
  // opacity only 0.25 — it marks the hit without pulling the eye). The hold
  // family flashes a body-width disc at the hold end instead of a phantom note.
  const flashK = seg(u, 0, 0.32)
  const grow = lerp(1, 1.08, outCubic(flashK)) * (1 - outQuad(seg(u, 0.12, 0.32)))
  const flash = flavor.flash === 'tail'
    ? disk(ctx.unit * tokens.stroke.holdBody * grow, color, 0.25 * (1 - seg(u, 0.2, 0.32)))
    : solid(shape, R * grow, color, ctx, flavor.capsule, 0.25 * (1 - seg(u, 0.2, 0.32)))

  // 2. shock ring, thickness 1.333 → 0.333 (Cytoid FlatFX); the fade rides
  // classic's curve — 1 − quintic-out over the whole effect, no delay or early
  // cutoff — at the design's 0.5 peak (a full-strength ring pulled the eye away
  // from the notes around it). Capsules start from a narrower band and erupt
  // from their own silhouette (not 0.95 R inside it): their ends curve far
  // tighter than a circle's, and a fat stroke squares them off.
  const sk = outExpo(seg(u, 0, 0.85))
  const isCapsule = shape === 'capsule'
  const shockOpacity = 0.5 * (1 - outQuint(u))
  const shock = isCapsule
    ? capsuleRing(R * lerp(1, reach, sk), W * lerp(1, 0.35, sk), color, ctx, flavor.capsule!, shockOpacity)
    : outline(shape, R * lerp(0.95, reach, sk), W * lerp(1.6, 0.35, sk), color, ctx, flavor.capsule, shockOpacity)

  // 3. double ring (click / hold / drop family). Capsule rings nest at half
  // the shock's travel — the size gap between the two rings reads almost
  // entirely along the long axis.
  const secondSeg = seg(u, 0.08, 0.9)
  const second = flavor.extra === 'double'
    ? isCapsule
      ? capsuleRing(R * lerp(1, 1 + (reach - 1) / 2, outQuart(secondSeg)), W * lerp(0.7, 0.2, secondSeg), color, ctx, flavor.capsule!, 1 - seg(u, 0.4, 0.95))
      : outline(shape, R * lerp(0.7, reach * 0.78, outQuart(secondSeg)), W * lerp(0.9, 0.2, secondSeg), color, ctx, flavor.capsule, 1 - seg(u, 0.4, 0.95))
    : null

  // 4. crisp sector ring (perfect / great)
  let sectors: SceneNode | null = null
  if (g.sector && shape !== 'capsule') {
    const k = outQuart(seg(u, 0.05, 1))
    const duty = lerp(0.62, 0.12, k)
    const r = R * lerp(reach * 0.8, reach * 1.02, k)
    sectors = flavor.sectors <= 4
      ? group(Array.from({ length: 4 }, (_, i) => {
          const c = i * (TAU / 4) + TAU / 8 + (shape === 'diamond' ? 0 : 0)
          return arc(r, c - 0.42 * duty * 1.6, c + 0.42 * duty * 1.6, W * 0.45, color)
        }), { opacity: 1 - seg(u, 0.5, 0.725) })
      : dashedRing(r, W * lerp(0.55, 0.25, k), color, flavor.sectors, duty, k * 0.35, 1 - seg(u, 0.5, 0.725))
  }

  // 5. shards
  const pieces = g.shards > 0
    ? shards({
        count: g.shards + (flavor.extra === 'double' || flavor.extra === 'beam' ? 4 : 0),
        seed: flavor.seed * 31 + g.shards,
        r0: R * 0.8,
        r1: R * reach * 1.12,
        size: ctx.unit * 0.06,
        color: grade === 'perfect' ? '#FFFFFF' : color,
        u: seg(u, 0.02, 1),
        sectors: flavor.extra === 'streaks' ? [[TAU / 4 - 0.5, TAU / 4 + 0.5], [TAU * 0.75 - 0.5, TAU * 0.75 + 0.5]] : undefined,
      })
    : null

  // 6. extras
  let extra: SceneNode | null = null
  if (flavor.extra === 'streaks') {
    const k = outQuart(seg(u, 0, 0.7))
    const len = R * lerp(0.3, 1.2, k)
    const off = R * lerp(0.9, 1.25, k)
    const th = W * lerp(0.8, 0.15, k)
    const op = 1 - seg(u, 0.35, 0.8)
    const streaks = group([
      { type: 'rect', x: off, y: -th / 2, w: len, h: th, fill: color },
      { type: 'rect', x: -off - len, y: -th / 2, w: len, h: th, fill: color },
    ], { opacity: op })
    // swipe direction: 1–3 big, faint, wide chevrons sweep to the right
    // (baked pointing right — rotate the whole effect for other swipe directions)
    const n = FLICK_ARROWS[grade]
    const arrows: SceneNode[] = []
    for (let i = 0; i < n; i++) {
      const ka = seg(u, i * 0.08, 0.7 + i * 0.08)
      if (ka <= 0 || ka >= 1)
        continue
      const x = R * lerp(0.2, 1.5 - i * 0.42, outQuart(ka))
      // fixed size, stroke and 90° angle (same as the note's chevrons) for the whole animation
      // about as tall as the flick's centre slit
      arrows.push(flickChevron(x, R * 0.38, W * 1.1, color, 0.42 * seg(ka, 0, 0.15) * (1 - seg(ka, 0.45, 1)) * (1 - i * 0.18)))
    }
    extra = group([streaks, ...arrows])
  }
  else if (flavor.extra === 'beam') {
    const k = outCubic(seg(u, 0, 0.6))
    const h = R * lerp(1, 3, k)
    const w = W * lerp(1.4, 0.2, k)
    extra = { type: 'rect', x: -w / 2, y: -h, w, h: h * 2, fill: color, opacity: 0.85 * (1 - seg(u, 0.25, 0.75)) }
  }

  // flick arrows sit on top (they carry the swipe direction); the long-hold beam sits underneath
  return flavor.extra === 'streaks'
    ? group([shock, second, sectors, flash, pieces, extra], { opacity: EFFECT_ALPHA })
    : group([extra, shock, second, sectors, flash, pieces], { opacity: EFFECT_ALPHA })
}

export function missEffect(shape: EffectShape, u: number, ctx: DrawContext, cap?: { w: number, h: number }, ghost?: (ctx: DrawContext, R: number, W: number, k: number) => SceneNode[]): SceneNode {
  const R = ctx.size / 2
  const W = ctx.unit * tokens.stroke.ring
  const gray = ctx.grades.miss
  const k = outCubic(u)
  const op = 1 - seg(u, 0.25, 1)
  // the note "powers down": fill drains to a dim ghost, outline shrinks and sinks.
  // Notes whose steady pose differs structurally (drag child: no outer ring) pass
  // their own ghost so the sinking note is still *their* end pose.
  const parts = ghost
    ? ghost(ctx, R, W, k)
    : [
        solid(shape, R * lerp(0.92, 0.75, k), gradePalette(ctx.grades, 'miss')[800], ctx, cap, 0.9),
        outline(shape, R * lerp(1, 0.78, k) - W / 2, W * lerp(1, 0.6, k), gray, ctx, cap),
      ]
  // no cross: the MISS judgement text carries the meaning
  return group(parts, { opacity: EFFECT_ALPHA * op, transform: { y: lerp(0, ctx.unit * 0.08, k) } })
}

/**
 * Enter progress while exiting: the enter animation rewinds from the hit
 * pose at `rewind` × its real speed (`ctx.approach` seconds per p 0 → 1).
 * t = seconds since the chart hit time.
 */
export function exitRewind(t: number, ctx: DrawContext): number {
  const { rewind } = tokens.time.exit
  return Math.max(0, 1 - Math.max(0, t) * rewind / Math.max(1e-6, ctx.approach))
}

/**
 * Exit clip: the enter animation played backwards (`exitRewind`) under
 * `exitAlpha` (x = seconds since the hit time). Isolated: the note fades as
 * one flattened layer, so its stacked parts never show through each other.
 */
export function makeExitClip(enter: (p: number, ctx: DrawContext) => SceneNode, curve: ExitCurve = tokens.time.exit.tap, note?: string, rewind = true): Clip {
  return {
    id: 'exit',
    mode: 'once',
    duration: curve.duration,
    draw: (t, ctx) => group([enter(rewind ? exitRewind(t, ctx) : 1, ctx)], { opacity: exitAlpha(t, curve), isolate: true }),
    note: note ?? `Unjudged past the hit time: the enter animation rewinds at its real speed while the opacity follows ${curveText(curve)} — two independent clocks. Absolute seconds since the chart hit time; a miss keeps riding it (only the MISS text is added).`,
  }
}

function curveText(c: ExitCurve): string {
  const p = c.power === 1 ? 'p' : `p${c.power === 3 ? '³' : `^${c.power}`}`
  const fall = c.fall === 1 ? p : `${c.fall}·${p}`
  return `${c.drop} − ${fall} over ${c.duration} s`
}

export function makeClearClips(flavor: ClearFlavor): Record<ClearGrade, Clip> {
  const mk = (grade: ClearGrade): Clip => ({
    id: `clear-${grade}`,
    mode: 'once',
    duration: tokens.time.clear[grade],
    draw: (t, ctx) => clearEffect(flavor, grade, t / tokens.time.clear[grade], ctx),
  })
  return { perfect: mk('perfect'), great: mk('great'), good: mk('good'), bad: mk('bad') }
}

export function makeMissClip(shape: EffectShape, cap?: { w: number, h: number }, ghost?: (ctx: DrawContext, R: number, W: number, k: number) => SceneNode[]): Clip {
  return {
    id: 'miss',
    mode: 'once',
    duration: tokens.time.clear.miss,
    draw: (t, ctx) => missEffect(shape, t / tokens.time.clear.miss, ctx, cap, ghost),
  }
}
