/**
 * Classic Cytoid feedback animations (`EffectController.cs` + `ClearFx.prefab`):
 * - Classic has NO floating judgement text (`PERFECT` / `GREAT` / `GOOD` / `BAD` / `MISS`),
 *   so every `feedback:judgement:*` slot is intentionally empty (`layers: []`).
 * - Timing (`feedback:timing` and `feedback:combined`) renders ONLY Classic's centered
 *   white Roboto `Early` / `Late` indicator (`Early.png` / `Late.png`, `ClearFx.prefab`
 *   `EarlyText` / `LateText`) on non-drag kinds (`EffectController.cs:252,293`):
 *   - Exact Unity lifetime: `startLifetime = 0.2 s` (`simulationSpeed = 1`), mapped
 *     per grade into the engine's `noteTiming.clear[grade]` clock.
 *   - Enter (`0 .. 0.42996 * 0.2 s = 0 .. 0.086 s`): scale `0 → 1` using Unity's
 *     exact `SizeModule` cubic Hermite (`outSlope = 2, inSlope = 0` →
 *     `bezier(1/3, 0.28664, 2/3, 1)`).
 *   - Hold (`0.086 .. 0.160 s`): full scale `1`, opaque (`opacity = 1`).
 *   - Exit (`0.160 .. 0.200 s`, aligned with `ColorModule` `atime1 = 0.8` → particle
 *     death at `1.0`): fades `1 → 0` and terminates at `0.200 s`.
 */
import type { AnimationDraft, SkinBuilder } from '@cytoid/design-tools/authoring'
import type { SkinEase as Ease, SkinFrame as Frame, NoteKind, TimedGrade, Timing, SkinTrack as Track, SkinValue as Value } from '@cytoid/notes'
import type { ConvexPoly } from './roboto-words'
import { GRADES, NOTE_KINDS, noteTiming, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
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

/** `ClearFx.prefab` `EarlyText`/`LateText`: `startLifetime = 0.2 s`, `simulationSpeed = 1`. */
const EARLY_LATE_LIFETIME_S = 0.2

/** `ClearFx.prefab` `SizeModule` peak time (`0.42996055` of `0.2 s` = `0.086 s`). */
const EARLY_LATE_ENTER_FRAC = 0.42996055

/** `ClearFx.prefab` `ColorModule` `atime1 = 52428 / 65535 = 0.8` (`0.160 s` of `0.2 s`). */
const EARLY_LATE_EXIT_START_FRAC = 52428 / 65535

/**
 * Exact cubic-bezier representation of Unity `ClearFx.prefab` `SizeModule` Hermite
 * curve `(t=0, v=0, outSlope=2) → (t=0.42996055, v=1, inSlope=0)`:
 * `m0 = 2 * 0.42996055`, `m1 = 0` → `x1 = 1/3, y1 = m0/3, x2 = 2/3, y2 = 1`.
 */
const UNITY_EARLY_LATE_ENTER_EASE: Ease = {
  type: 'bezier',
  x1: 1 / 3,
  y1: (2 * EARLY_LATE_ENTER_FRAC) / 3,
  x2: 2 / 3,
  y2: 1,
}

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
 * Classic `ClearFx.prefab` `EarlyText` / `LateText` indicator aligned to its
 * exact `0.2 s` Unity particle lifetime inside the grade's clear slot clock.
 */
function classicTiming(grade: TimedGrade, timing: Timing, frameId: string): AnimationDraft {
  const label = CLASSIC_TIMING_LABEL[timing]
  const slotDuration = noteTiming.clear[grade]
  const lifeEnd = Math.min(1, EARLY_LATE_LIFETIME_S / slotDuration)
  const enterEnd = lifeEnd * EARLY_LATE_ENTER_FRAC
  const exitStart = lifeEnd * EARLY_LATE_EXIT_START_FRAC

  const tracks: Record<string, Track> = {
    scale: {
      keys: [
        { at: 0, value: 0 },
        { at: enterEnd, value: 1, ease: UNITY_EARLY_LATE_ENTER_EASE },
        { at: lifeEnd, value: 1 },
      ],
    },
    alpha: {
      keys: [
        { at: 0, value: 1 },
        { at: exitStart, value: 1 },
        { at: lifeEnd, value: 0 },
      ],
    },
  }
  return {
    note: `Classic ClearFx ${label} (${grade}): opaque white Roboto text over Unity's 0.2 s lifetime (Hermite scale 0→1 over 0..0.086 s, opaque hold to 0.16 s, fade 1→0 over 0.16..0.20 s).`,
    tracks,
    layers: [
      {
        source: { frame: frameId },
        when: { from: 0, until: lifeEnd },
        properties: {
          opacity: T('alpha'),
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

  const timingDrafts = Object.fromEntries(
    TIMED_GRADES.map(grade => [
      grade,
      {
        fast: classicTiming(grade, 'fast', 'timing-early'),
        slow: classicTiming(grade, 'slow', 'timing-late'),
      },
    ]),
  ) as Record<TimedGrade, Record<Timing, AnimationDraft>>

  for (const kind of NOTE_KINDS) {
    const isDrag = DRAG_FX_KINDS.has(kind)
    for (const grade of GRADES)
      builder.bind(`${kind}:feedback:judgement:${grade}`, noJudgement)
    for (const grade of TIMED_GRADES) {
      for (const value of TIMINGS) {
        const timingAnim = isDrag ? noDragTiming : timingDrafts[grade][value]
        builder.bind(`${kind}:feedback:timing:${grade}:${value}`, timingAnim)
        // Classic has no judgement text, so combined renders the exact same Early/Late indicator alone.
        builder.bind(`${kind}:feedback:combined:${grade}:${value}`, timingAnim)
      }
    }
  }
}
