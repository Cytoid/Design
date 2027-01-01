/** Classic Cytoid hold body & drag chain animations (`HoldLine.png`, `HoldCompletedLine.png`, `DragLine.png`). */
import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { SkinInput, SkinTrack, SkinValue as Value } from '@cytoid/notes'
import type { ClassicSkinOptions } from '../src/variants'
import { tokens } from '../src/tokens'
import { resolveClassicSkinOptions } from '../src/variants'

const input = (name: SkinInput): Value => ({ input: name })
const track = (name: string): Value => ({ track: name })
const mul = (...multiply: Value[]): Value => ({ multiply })
const add = (...add: Value[]): Value => ({ add })
const sub = (a: Value, b: Value): Value => add(a, mul(b, -1))
const lerp = (from: Value, to: Value, progress: Value): Value => ({ lerp: { from, to, progress } })
const positive = (name: string) => ({ track: name, from: 0 })
const identity = (driver: Value): SkinTrack => ({ ease: { type: 'linear' }, driver })

const C = tokens.classic
const DASH_ON = C.holdDashUnit
const DASH_OFF = C.holdGapUnit

/** The two Classic settings the hold body depends on. */
interface HoldBodyStyle {
  /** `Note.Model.initial_scale` (`Chart.cs:185`): the entering head radius the mask follows. */
  tapInitialScale: number
  /** Cytoid `use_experimental_note_animations` (default on). */
  experimentalAnimations: boolean
}

function holdBodyStyle(options?: ClassicSkinOptions): HoldBodyStyle {
  const { experimentalAr, experimentalAnimations } = resolveClassicSkinOptions(options)
  return {
    tapInitialScale: experimentalAr ? C.experimentalTapInitialScale : C.tapInitialScale,
    experimentalAnimations,
  }
}

/**
 * Tracks matching Classic's `HoldNoteMask.png` (`SpriteMask` with
 * `SpriteMaskInteraction.VisibleOutsideMask` on `HoldLine` / `HoldCompletedLine`):
 * masks out the bar inside the live head radius across both approach
 * (`initial_scale → 1.0` via `appear`) and press (`1.0 → 0.85` over `0.2 s` via
 * `elapsed`) so dashes never bleed through a semi-transparent entering hold head.
 * Without `use_experimental_note_animations` the head never shrinks under press
 * (`ClassicHoldNoteRenderer.cs:150-156` is gated off), so the press track is omitted.
 */
function holdMaskTracks(style: HoldBodyStyle): { tracks: Record<string, SkinTrack>, maskR: Value } {
  const tracks: Record<string, SkinTrack> = {
    appear: identity(input('appear')),
    alpha: { driver: input('appear'), keys: [{ at: 0, value: 0 }, { at: 0.5, value: 1 }] },
    enterScale: { driver: input('appear'), keys: [{ at: 0, value: style.tapInitialScale }, { at: 1, value: 1 }] },
  }
  // 0.98 R stops at the outer white ring rim without leaving corner gaps or
  // bleeding into the inner ring/fill during the 0..0.5 opacity ramp.
  if (!style.experimentalAnimations)
    return { tracks, maskR: mul(input('R'), 0.98, track('enterScale')) }
  tracks.pressScale = {
    driver: { clamp: { value: mul(input('elapsed'), 1 / tokens.time.holdPress), min: 0, max: 1 } },
    keys: [{ at: 0, value: 1 }, { at: 1, value: C.holdPressScale, ease: { type: 'outQuad' } }],
  }
  return { tracks, maskR: mul(input('R'), 0.98, track('enterScale'), track('pressScale')) }
}

/**
 * `ClassicHoldNoteRenderer.cs:214-228` / `ClassicLongHoldNoteRenderer.cs:113-128`
 * (`UpdateComponentOpacity`): under `UseExperimentalNoteAnimations` the uncompleted
 * white `HoldLine` sits at `EasedOpacity * 0.5` and brightens linearly to full alpha
 * as the hold completes (`0.5 + HoldProgress * 0.5`); otherwise it keeps `EasedOpacity`.
 * The root animation opacity stands in for `EasedOpacity`, so the layer carries
 * only the dim factor. The completed `HoldCompletedLine` is never dimmed.
 */
function idleLineOpacity(style: HoldBodyStyle): { opacity?: Value } {
  return style.experimentalAnimations ? { opacity: lerp(C.holdLineIdleOpacity, 1, input('progress')) } : {}
}

function idleLineNote(style: HoldBodyStyle): string {
  return style.experimentalAnimations
    ? ' Uncompleted line sits at 0.5 alpha and brightens to 1.0 with hold progress (UseExperimentalNoteAnimations).'
    : ' Uncompleted line keeps full alpha (UseExperimentalNoteAnimations off).'
}

/**
 * Classic `HoldLine.png` + `HoldCompletedLine.png` (100×21 @ 100 PPU):
 * 56 px wide (`bodyWidth` = 0.284u) stacked horizontal bars (8 px solid / 13 px gap).
 * Clipped strictly outside the live head radius (`maskR`), replicating Classic's
 * `HoldNoteMask` `SpriteMask`. Never reads `duration` or `remaining`.
 */
export function holdBodyAnimation(options?: ClassicSkinOptions): AnimationDraft {
  const style = holdBodyStyle(options)
  const unit = input('unit')
  const width = mul(input('bodyWidth'), track('appear'))
  const dash = [mul(unit, DASH_ON), mul(unit, DASH_OFF)]
  const length = input('length')
  const done = mul(length, input('progress'))
  const { tracks, maskR } = holdMaskTracks(style)
  const visibleLen = sub(length, maskR)
  const clipHalf = input('bodyWidth')
  return {
    note: `Classic HoldLine.png & HoldCompletedLine.png: 56×8 px white bars on a 21 px pitch (0.284u wide), clipped outside the live head mask radius (HoldNoteMask parity), with theme:400 progress overdrawing from the head.${idleLineNote(style)}`,
    tracks: {
      ...tracks,
      visibleLen: identity(visibleLen),
      done: identity(sub(done, maskR)),
    },
    properties: { opacity: track('alpha') },
    layers: [
      {
        type: 'group',
        when: positive('visibleLen'),
        clip: { type: 'rect', x: mul(clipHalf, -1), y: maskR, w: mul(clipHalf, 2), h: visibleLen },
        children: [
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: length,
            stroke: 'ring:50',
            strokeWidth: width,
            cap: 'butt',
            dash,
            ...idleLineOpacity(style),
            when: positive('appear'),
          } satisfies Shape,
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: done,
            stroke: 'theme:400',
            strokeWidth: width,
            cap: 'butt',
            dash,
            when: positive('done'),
          } satisfies Shape,
        ],
      },
    ],
  }
}

/**
 * Classic `ClassicLongHoldNoteRenderer`: two opposed `HoldLine` sprites spanning
 * top and bottom from the note centre, clipped strictly outside the live head
 * mask radius (`HoldNoteMask` parity) so dashes never show through the head.
 */
export function longHoldBodyAnimation(options?: ClassicSkinOptions): AnimationDraft {
  const style = holdBodyStyle(options)
  const unit = input('unit')
  const width = mul(input('bodyWidth'), track('appear'))
  const dash = [mul(unit, DASH_ON), mul(unit, DASH_OFF)]
  const top = input('top')
  const bottom = input('bottom')
  const p = input('progress')
  const doneTop = mul(top, p, -1)
  const doneBottom = mul(bottom, p)
  const { tracks, maskR } = holdMaskTracks(style)
  const visibleTop = sub(top, maskR)
  const visibleBottom = sub(bottom, maskR)
  const clipHalf = input('bodyWidth')
  return {
    note: `Classic LongHoldLine: two opposed white HoldLine bars clipped outside the live head mask radius (HoldNoteMask parity), with theme:400 progress growing symmetrically outward.${idleLineNote(style)}`,
    tracks: {
      ...tracks,
      visibleTop: identity(visibleTop),
      visibleBottom: identity(visibleBottom),
      doneTop: identity(sub(mul(top, p), maskR)),
      doneBottom: identity(sub(mul(bottom, p), maskR)),
    },
    properties: { opacity: track('alpha') },
    layers: [
      {
        type: 'group',
        when: positive('visibleTop'),
        clip: { type: 'rect', x: mul(clipHalf, -1), y: mul(top, -1), w: mul(clipHalf, 2), h: visibleTop },
        children: [
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: mul(top, -1),
            stroke: 'ring:50',
            strokeWidth: width,
            cap: 'butt',
            dash,
            ...idleLineOpacity(style),
            when: positive('appear'),
          } satisfies Shape,
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: doneTop,
            stroke: 'theme:400',
            strokeWidth: width,
            cap: 'butt',
            dash,
            when: positive('doneTop'),
          } satisfies Shape,
        ],
      },
      {
        type: 'group',
        when: positive('visibleBottom'),
        clip: { type: 'rect', x: mul(clipHalf, -1), y: maskR, w: mul(clipHalf, 2), h: visibleBottom },
        children: [
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: bottom,
            stroke: 'ring:50',
            strokeWidth: width,
            cap: 'butt',
            dash,
            ...idleLineOpacity(style),
            when: positive('appear'),
          } satisfies Shape,
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 0,
            y2: doneBottom,
            stroke: 'theme:400',
            strokeWidth: width,
            cap: 'butt',
            dash,
            when: positive('doneBottom'),
          } satisfies Shape,
        ],
      },
    ],
  }
}

/**
 * Classic `DragLine.png` (16×16 @ 100 PPU): pure white 50% duty dashes
 * (`0.0811u` wide, `0.04055u` dash & gap, gap-first at source pivot).
 */
export function chainLinkAnimation(): AnimationDraft {
  const width = mul(input('unit'), tokens.stroke.dragLine)
  const dash = mul(width, 0.5)
  return {
    note: 'Classic DragLine.png: white 50% duty dashes (0.0811u wide, gap-first at the source), frozen pose (period 0).',
    layers: [
      {
        type: 'line',
        x1: 0,
        y1: 0,
        x2: 0,
        y2: input('length'),
        stroke: 'ring:50',
        strokeWidth: width,
        cap: 'butt',
        dash: [dash, dash],
        dashOffset: dash,
      },
    ],
  }
}
