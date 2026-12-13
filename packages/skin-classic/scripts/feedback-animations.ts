/**
 * Classic Cytoid feedback animations:
 * - Timing (`feedback:timing`): Classic white `EARLY` / `LATE` centered on the
 *   note, matching `ClearFx.prefab`'s `EarlyText` / `LateText` particle curves
 *   (scale 0 → 1 outQuad over 0..0.43, alpha 1 → 0.251 @ 0.8 → 0 @ 1).
 * - Judgement (`feedback:judgement`): clean Classic-styled geometric grade label
 *   (PERFECT / GREAT / GOOD / BAD / MISS) with matching pop + smooth fade.
 * - Combined (`feedback:combined`): grade label centered with smaller white
 *   EARLY / LATE tucked beneath it.
 */
import type { AnimationDraft, Shape, SkinBuilder } from '@cytoid/design-tools/authoring'
import type { SkinColorBinding as Color, Grade, Timing, SkinTrack as Track, SkinValue as Value } from '@cytoid/notes'
import { GRADES, NOTE_KINDS, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
import { GLYPHS } from '../src/glyphs'

const CLASSIC_TIMING_TEXT: Record<Timing, string> = {
  fast: 'EARLY',
  slow: 'LATE',
}

const unit: Value = { input: 'unit' }
const T = (track: string): Value => ({ track })
const mul = (...multiply: Value[]): Value => ({ multiply })

/** Lift feedback above the thin horizontal drop capsule so white text stays legible. */
export const DROP_LIFT = -0.25
export const DROP_STACK_SINK = 0.12

function wordShape(text: string, H: Value, gapRatio: number, strokeRatio: number, color: Color): Shape {
  const glyphs = [...text].map(ch => GLYPHS[ch]!)
  const total = glyphs.reduce((sum, glyph) => sum + glyph.w, 0) + gapRatio * Math.max(0, glyphs.length - 1)
  let cursor = -total / 2
  const strokeWidth = mul(H, strokeRatio)
  const children: Shape[] = []
  for (const glyph of glyphs) {
    const cx = cursor + glyph.w / 2
    for (let j = 0; j < glyph.strokes.length; j++) {
      const points = glyph.strokes[j]!
      children.push({
        type: 'poly',
        points: points.map(([px, py]) => ({
          x: mul(cx + px - glyph.w / 2, H),
          y: mul(py - 0.5, H),
        })),
        ...(glyph.closed?.[j] ? { closed: true } : {}),
        stroke: color,
        strokeWidth,
        join: 'miter',
        cap: 'square',
      })
    }
    cursor += glyph.w + gapRatio
  }
  return { type: 'group', children }
}

/**
 * Classic `ClearFx.prefab` `EarlyText` / `LateText` particle:
 * - white (`ring:50`), centered at note origin
 * - SizeModule: 0 → 1 over 0..0.43 with outQuad (`outSlope=2, inSlope=0`), then holds 1
 * - ColorModule alpha: 1.0 @ 0 → 0.251 @ 0.8 → 0 @ 1.0
 */
function classicTiming(timing: Timing, stacked: boolean, lift?: Value): AnimationDraft {
  const text = CLASSIC_TIMING_TEXT[timing]
  const H = mul(unit, stacked ? 0.068 : 0.105)
  const tracks: Record<string, Track> = {
    scale: {
      keys: [
        { at: 0, value: 0 },
        { at: 0.43, value: 1, ease: { type: 'outQuad' } },
        { at: 1, value: 1 },
      ],
    },
    alpha: {
      keys: [
        { at: 0, value: 1 },
        { at: 0.8, value: 0.251 },
        { at: 1, value: 0 },
      ],
    },
  }
  return {
    note: `Classic ClearFx ${text} indicator: white text scaling 0→1 (outQuad over 0..0.43) and fading 1→0.251→0.`,
    tracks,
    properties: {
      opacity: T('alpha'),
      transform: {
        scale: T('scale'),
        ...(lift ? { y: lift } : {}),
      },
    },
    layers: [wordShape(text, H, 0.34, stacked ? 0.22 : 0.19, 'ring:50')],
  }
}

/** Classic-styled judgement text for the Skin Lab / player judgement toggle. */
function classicJudgement(grade: Grade, lift?: Value): AnimationDraft {
  const text = grade.toUpperCase()
  const H = mul(unit, 0.095)
  const miss = grade === 'miss'
  const tracks: Record<string, Track> = {
    scale: {
      keys: [
        { at: 0, value: 0.35 },
        { at: 0.34, value: 1, ease: { type: 'outQuad' } },
        { at: 1, value: 1 },
      ],
    },
    alpha: {
      keys: [
        { at: 0, value: 1 },
        { at: 0.55, value: 1 },
        { at: 0.92, value: 0 },
      ],
    },
  }
  let color: Color = 'theme:400'
  if (miss) {
    tracks.ink = { keys: [{ at: 0, value: 'theme:400' }, { at: 1, value: '#FFFFFF' }], driver: 0.4 }
    color = { track: 'ink' }
  }
  return {
    note: `Classic-styled ${text} judgement label with crisp outQuad pop and clean fade.`,
    tracks,
    properties: {
      opacity: T('alpha'),
      transform: {
        scale: T('scale'),
        ...(lift ? { y: lift } : {}),
      },
    },
    layers: [wordShape(text, H, 0.42, 0.18, color)],
  }
}

export function bindFeedback(builder: SkinBuilder): void {
  const STACK_GAP = 0.135
  const stackedBodies = Object.fromEntries(TIMINGS.map(value => [value, builder.animation(`classic-timing-stacked-body-${value}`, classicTiming(value, true))]))
  const stackedAt = (id: string, value: Timing, yOffset: number) =>
    builder.animation(id, {
      layers: [{ source: { animation: stackedBodies[value]! }, properties: { transform: { y: mul(unit, yOffset) } } }],
    })
  const stacked = Object.fromEntries(TIMINGS.map(value => [value, stackedAt(`classic-timing-stacked-${value}`, value, STACK_GAP)]))
  const stackedDrop = Object.fromEntries(TIMINGS.map(value => [value, stackedAt(`classic-timing-stacked-drop-${value}`, value, STACK_GAP + DROP_STACK_SINK)]))

  for (const kind of NOTE_KINDS) {
    const isDrop = kind.startsWith('drop-')
    const lift = isDrop ? mul(unit, DROP_LIFT) : undefined
    const judgements = Object.fromEntries(
      GRADES.map(grade => [grade, builder.bind(`${kind}:feedback:judgement:${grade}`, classicJudgement(grade, lift))]),
    )
    for (const grade of TIMED_GRADES) {
      for (const value of TIMINGS) {
        builder.bind(`${kind}:feedback:timing:${grade}:${value}`, classicTiming(value, false, lift))
        builder.bind(`${kind}:feedback:combined:${grade}:${value}`, {
          layers: [
            { source: { animation: judgements[grade]! } },
            { source: { animation: (isDrop ? stackedDrop : stacked)[value]! } },
          ],
        })
      }
    }
  }
}
