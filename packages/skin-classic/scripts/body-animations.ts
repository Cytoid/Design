/** Classic Cytoid hold body & drag chain animations (`HoldLine.png`, `HoldCompletedLine.png`, `DragLine.png`). */
import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { SkinInput, SkinTrack, SkinValue as Value } from '@cytoid/notes'
import { tokens } from '../src/tokens'

const input = (name: SkinInput): Value => ({ input: name })
const track = (name: string): Value => ({ track: name })
const mul = (...multiply: Value[]): Value => ({ multiply })
const add = (...add: Value[]): Value => ({ add })
const sub = (a: Value, b: Value): Value => add(a, mul(b, -1))
const positive = (name: string) => ({ track: name, from: 0 })
const identity = (driver: Value): SkinTrack => ({ ease: { type: 'linear' }, driver })

const DASH_ON = tokens.classic.holdDashUnit
const DASH_OFF = tokens.classic.holdGapUnit

/**
 * Tracks matching Classic's `HoldNoteMask.png` (`SpriteMask` with
 * `SpriteMaskInteraction.VisibleOutsideMask` on `HoldLine` / `HoldCompletedLine`):
 * masks out the bar inside the live head radius across both approach
 * (`0.4 → 1.0` via `appear`) and press (`1.0 → 0.85` over `0.2 s` via `elapsed`)
 * so dashes never bleed through a semi-transparent entering hold head.
 */
function holdMaskTracks(): { tracks: Record<string, SkinTrack>, maskR: Value } {
  const tracks: Record<string, SkinTrack> = {
    appear: identity(input('appear')),
    alpha: { driver: input('appear'), keys: [{ at: 0, value: 0 }, { at: 0.5, value: 1 }] },
    enterScale: { driver: input('appear'), keys: [{ at: 0, value: tokens.classic.tapInitialScale }, { at: 1, value: 1 }] },
    pressScale: {
      driver: { clamp: { value: mul(input('elapsed'), 1 / tokens.time.holdPress), min: 0, max: 1 } },
      keys: [{ at: 0, value: 1 }, { at: 1, value: tokens.classic.holdPressScale, ease: { type: 'outQuad' } }],
    },
  }
  // 0.98 R stops at the outer white ring rim without leaving corner gaps or
  // bleeding into the inner ring/fill during the 0..0.5 opacity ramp.
  const maskR = mul(input('R'), 0.98, track('enterScale'), track('pressScale'))
  return { tracks, maskR }
}

/**
 * Classic `HoldLine.png` + `HoldCompletedLine.png` (100×21 @ 100 PPU):
 * 56 px wide (`bodyWidth` = 0.284u) stacked horizontal bars (8 px solid / 13 px gap).
 * Clipped strictly outside the live head radius (`maskR`), replicating Classic's
 * `HoldNoteMask` `SpriteMask`. Never reads `duration` or `remaining`.
 */
export function holdBodyAnimation(): AnimationDraft {
  const unit = input('unit')
  const width = mul(input('bodyWidth'), track('appear'))
  const dash = [mul(unit, DASH_ON), mul(unit, DASH_OFF)]
  const length = input('length')
  const done = mul(length, input('progress'))
  const { tracks, maskR } = holdMaskTracks()
  const visibleLen = sub(length, maskR)
  const clipHalf = input('bodyWidth')
  return {
    note: 'Classic HoldLine.png & HoldCompletedLine.png: 56×8 px white bars on a 21 px pitch (0.284u wide), clipped outside the live head mask radius (HoldNoteMask parity), with theme:400 progress overdrawing from the head.',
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
export function longHoldBodyAnimation(): AnimationDraft {
  const unit = input('unit')
  const width = mul(input('bodyWidth'), track('appear'))
  const dash = [mul(unit, DASH_ON), mul(unit, DASH_OFF)]
  const top = input('top')
  const bottom = input('bottom')
  const p = input('progress')
  const doneTop = mul(top, p, -1)
  const doneBottom = mul(bottom, p)
  const { tracks, maskR } = holdMaskTracks()
  const visibleTop = sub(top, maskR)
  const visibleBottom = sub(bottom, maskR)
  const clipHalf = input('bodyWidth')
  return {
    note: 'Classic LongHoldLine: two opposed white HoldLine bars clipped outside the live head mask radius (HoldNoteMask parity), with theme:400 progress growing symmetrically outward.',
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
