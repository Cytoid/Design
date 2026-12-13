/**
 * Classic Cytoid feedback animations (`EffectController.cs` + `ClearFx.prefab`):
 * - Classic has NO floating judgement text (`PERFECT` / `GREAT` / `GOOD` / `BAD` / `MISS`),
 *   so every `feedback:judgement:*` slot is intentionally empty (`layers: []`).
 * - Timing (`feedback:timing` and `feedback:combined`) renders ONLY Classic's centered
 *   white `EARLY` / `LATE` indicator (`ClearFx.prefab` `EarlyText` / `LateText`:
 *   scale 0 → 1 outQuad over 0..0.43, alpha 1 → 0.251 @ 0.8 → 0 @ 1) on non-drag
 *   kinds (`EffectController.cs:252,293`: drag types never show Early/Late).
 */
import type { AnimationDraft, Shape, SkinBuilder } from '@cytoid/design-tools/authoring'
import type { SkinColorBinding as Color, NoteKind, Timing, SkinTrack as Track, SkinValue as Value } from '@cytoid/notes'
import { GRADES, NOTE_KINDS, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
import { GLYPHS } from '../src/glyphs'

const CLASSIC_TIMING_TEXT: Record<Timing, string> = {
  fast: 'EARLY',
  slow: 'LATE',
}

/** `EffectController.cs:252`: drag kinds use `ClearDragFx` and never show Early/Late. */
const DRAG_FX_KINDS = new Set<NoteKind>(['drag-head', 'drag-child', 'click-drag-child'])

const unit: Value = { input: 'unit' }
const T = (track: string): Value => ({ track })
const mul = (...multiply: Value[]): Value => ({ multiply })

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

/** Empty feedback animation (Classic has no on-note judgement words). */
function emptyFeedback(note: string): AnimationDraft {
  return { note, layers: [] }
}

/**
 * Classic `ClearFx.prefab` `EarlyText` / `LateText` particle:
 * - white (`ring:50`), centered at note origin
 * - SizeModule: 0 → 1 over 0..0.43 with outQuad (`outSlope=2, inSlope=0`), then holds 1
 * - ColorModule alpha: 1.0 @ 0 → 0.251 @ 0.8 → 0 @ 1.0
 */
function classicTiming(timing: Timing): AnimationDraft {
  const text = CLASSIC_TIMING_TEXT[timing]
  const H = mul(unit, 0.105)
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
    note: `Classic ClearFx ${text} indicator: centered white text scaling 0→1 (outQuad over 0..0.43) and fading 1→0.251→0.`,
    tracks,
    properties: {
      opacity: T('alpha'),
      transform: { scale: T('scale') },
    },
    layers: [wordShape(text, H, 0.34, 0.19, 'ring:50')],
  }
}

export function bindFeedback(builder: SkinBuilder): void {
  const noJudgement = emptyFeedback('Classic Cytoid renders no floating judgement text (grade is conveyed by clear ripple color and speed).')
  const noDragTiming = emptyFeedback('Classic ClearDragFx does not display Early/Late indicators on drag notes (`EffectController.cs:293`).')

  for (const kind of NOTE_KINDS) {
    const isDrag = DRAG_FX_KINDS.has(kind)
    for (const grade of GRADES)
      builder.bind(`${kind}:feedback:judgement:${grade}`, noJudgement)
    for (const grade of TIMED_GRADES) {
      for (const value of TIMINGS) {
        const timingAnim = isDrag ? noDragTiming : classicTiming(value)
        builder.bind(`${kind}:feedback:timing:${grade}:${value}`, timingAnim)
        // Classic has no judgement text, so combined renders the exact same Early/Late indicator alone.
        builder.bind(`${kind}:feedback:combined:${grade}:${value}`, timingAnim)
      }
    }
  }
}
