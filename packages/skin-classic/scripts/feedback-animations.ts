/**
 * Classic Cytoid feedback animations (`EffectController.cs` + `ClearFx.prefab`):
 * - Classic has NO floating judgement text (`PERFECT` / `GREAT` / `GOOD` / `BAD` / `MISS`),
 *   so every `feedback:judgement:*` slot is intentionally empty (`layers: []`).
 * - Timing (`feedback:timing` and `feedback:combined`) renders ONLY Classic's centered,
 *   opaque white Roboto `Early` / `Late` indicator (`Early.png` / `Late.png`,
 *   `ClearFx.prefab` `EarlyText` / `LateText`: scale 0 → 1 outQuad over 0..0.43,
 *   full opacity = 1) on non-drag kinds (`EffectController.cs:252,293`).
 */
import type { AnimationDraft, SkinBuilder } from '@cytoid/design-tools/authoring'
import type { SkinFrame as Frame, NoteKind, Timing, SkinTrack as Track, SkinValue as Value } from '@cytoid/notes'
import type { ConvexPoly } from './roboto-words'
import { GRADES, NOTE_KINDS, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
import { ROBOTO_EARLY, ROBOTO_LATE } from './roboto-words'

const CLASSIC_TIMING_LABEL: Record<Timing, string> = {
  fast: 'Early',
  slow: 'Late',
}

/**
 * Cap height relative to global Click `unit`, matching Unity `ClearFx.prefab`
 * (`EarlyText`/`LateText` `startSize = 1.33` on a 512×512 sprite where `E` cap
 * height is 143 px vs Click diameter 2.2346 world units: (143/512)*(1.33/2.2346) ≈ 0.166).
 */
const ROBOTO_CAP_HEIGHT_UNIT = 0.166

/** `EffectController.cs:252`: drag kinds use `ClearDragFx` and never show Early/Late. */
const DRAG_FX_KINDS = new Set<NoteKind>(['drag-head', 'drag-child', 'click-drag-child'])

const unit: Value = { input: 'unit' }
const T = (track: string): Value => ({ track })
const mul = (...multiply: Value[]): Value => ({ multiply })

function robotoWordFrame(polys: readonly ConvexPoly[]): Frame {
  return {
    type: 'group',
    children: polys.map(points => ({
      type: 'poly',
      points: points.map(([x, y]) => ({ x, y })),
      closed: true,
      fill: 'ring:50',
    })),
  }
}

/** Empty feedback animation (Classic has no on-note judgement words). */
function emptyFeedback(note: string): AnimationDraft {
  return { note, layers: [] }
}

/**
 * Classic `ClearFx.prefab` `EarlyText` / `LateText` indicator:
 * - opaque white (`ring:50`, opacity = 1), Roboto letterforms (`Early` / `Late`)
 * - centered at note origin
 * - SizeModule: 0 → 1 over 0..0.43 with outQuad, then holds 1
 */
function classicTiming(timing: Timing, frameId: string): AnimationDraft {
  const label = CLASSIC_TIMING_LABEL[timing]
  const tracks: Record<string, Track> = {
    scale: {
      keys: [
        { at: 0, value: 0 },
        { at: 0.43, value: 1, ease: { type: 'outQuad' } },
        { at: 1, value: 1 },
      ],
    },
  }
  return {
    note: `Classic ClearFx ${label} indicator: opaque white Roboto text scaling 0→1 (outQuad over 0..0.43).`,
    tracks,
    layers: [
      {
        source: { frame: frameId },
        when: { track: 'scale', from: 0 },
        properties: {
          transform: { scale: mul(unit, ROBOTO_CAP_HEIGHT_UNIT, T('scale')) },
        },
      },
    ],
  }
}

export function bindFeedback(builder: SkinBuilder): void {
  builder.frame('timing-early', robotoWordFrame(ROBOTO_EARLY))
  builder.frame('timing-late', robotoWordFrame(ROBOTO_LATE))

  const noJudgement = emptyFeedback('Classic Cytoid renders no floating judgement text (grade is conveyed by clear ripple color and speed).')
  const noDragTiming = emptyFeedback('Classic ClearDragFx does not display Early/Late indicators on drag notes (`EffectController.cs:293`).')
  const timingDrafts: Record<Timing, AnimationDraft> = {
    fast: classicTiming('fast', 'timing-early'),
    slow: classicTiming('slow', 'timing-late'),
  }

  for (const kind of NOTE_KINDS) {
    const isDrag = DRAG_FX_KINDS.has(kind)
    for (const grade of GRADES)
      builder.bind(`${kind}:feedback:judgement:${grade}`, noJudgement)
    for (const grade of TIMED_GRADES) {
      for (const value of TIMINGS) {
        const timingAnim = isDrag ? noDragTiming : timingDrafts[value]
        builder.bind(`${kind}:feedback:timing:${grade}:${value}`, timingAnim)
        // Classic has no judgement text, so combined renders the exact same Early/Late indicator alone.
        builder.bind(`${kind}:feedback:combined:${grade}:${value}`, timingAnim)
      }
    }
  }
}
