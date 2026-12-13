/** Classic Cytoid hold body & drag chain animations (`HoldLine.png`, `HoldCompletedLine.png`, `DragLine.png`). */
import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { SkinInput, SkinTrack, SkinValue as Value } from '@cytoid/notes'
import { tokens } from '../src/tokens'

const input = (name: SkinInput): Value => ({ input: name })
const track = (name: string): Value => ({ track: name })
const mul = (...multiply: Value[]): Value => ({ multiply })
const positive = (name: string) => ({ track: name, from: 0 })
const identity = (driver: Value): SkinTrack => ({ ease: { type: 'linear' }, driver })

const DASH_ON = tokens.classic.holdDashUnit
const DASH_OFF = tokens.classic.holdGapUnit

/**
 * Classic `HoldLine.png` + `HoldCompletedLine.png` (100×21 @ 100 PPU):
 * 56 px wide (`bodyWidth` = 0.284u) stacked horizontal bars (8 px solid / 13 px gap).
 * `ClassicHoldNoteRenderer`: width scales linearly 0 → 1 with `appear`, opacity
 * follows `EasedOpacity` (linear 0 → 1 over `appear` 0..0.5), and `CompletedLine`
 * overdraws in `theme:400` from the head along `length * progress`.
 * Never reads `duration` or `remaining` (PR #110 passes null for short holds).
 */
export function holdBodyAnimation(): AnimationDraft {
  const unit = input('unit')
  const width = mul(input('bodyWidth'), track('appear'))
  const dash = [mul(unit, DASH_ON), mul(unit, DASH_OFF)]
  const done = mul(input('length'), input('progress'))
  return {
    note: 'Classic HoldLine.png & HoldCompletedLine.png: 56×8 px white bars on a 21 px pitch (0.284u wide), width scaling linearly with appear and theme:400 progress overdrawing from the head.',
    tracks: {
      appear: identity(input('appear')),
      alpha: { driver: input('appear'), keys: [{ at: 0, value: 0 }, { at: 0.5, value: 1 }] },
      done: identity(done),
    },
    properties: { opacity: track('alpha') },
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
  }
}

/**
 * Classic `ClassicLongHoldNoteRenderer`: two opposed `HoldLine` sprites spanning
 * top and bottom from the note centre, with `CompletedLine` & `CompletedLine2`
 * growing outward symmetrically by `top * progress` and `bottom * progress`.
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
  return {
    note: 'Classic LongHoldLine: two opposed white HoldLine bars spanning top and bottom from the note centre, with theme:400 progress growing symmetrically outward.',
    tracks: {
      appear: identity(input('appear')),
      alpha: { driver: input('appear'), keys: [{ at: 0, value: 0 }, { at: 0.5, value: 1 }] },
      top: identity(top),
      bottom: identity(bottom),
      progress: identity(p),
    },
    properties: { opacity: track('alpha') },
    layers: [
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
        when: positive('top'),
      } satisfies Shape,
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
        when: positive('bottom'),
      } satisfies Shape,
      {
        type: 'group',
        when: positive('progress'),
        children: [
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
            when: positive('top'),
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
            when: positive('bottom'),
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
