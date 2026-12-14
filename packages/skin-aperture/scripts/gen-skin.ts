import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { NoteKind, SkinColorBinding, SkinTrack, SkinValue } from '@cytoid/notes'
import { writeFileSync } from 'node:fs'
import { argv } from 'node:process'
import { SkinBuilder } from '@cytoid/design-tools/authoring'
import { compileSkin, NOTE_KINDS } from '@cytoid/notes'
import { holdBodyAnimation, longHoldBodyAnimation } from '../../skin-flat/scripts/body-animations'
import { bindFeedback } from '../../skin-flat/scripts/feedback-animations'
import { tokens } from '../../skin-flat/src/tokens'

const tau = 2 * Math.PI
const ink = '#081425'
const white = 'ring:50'
const radius: SkinValue = { input: 'R' }
const track = (track: string): SkinValue => ({ track })
function ramp(from: number, to: number, end = 1): SkinTrack {
  return {
    keys: [{ at: 0, value: from }, { at: end, value: to }],
  }
}
function around(count: number, shape: (index: number) => Shape): Shape[] {
  return Array.from({ length: count }, (_, i) => ({
    type: 'group',
    transform: { rotate: i * tau / count },
    children: [shape(i)],
  }))
}

// Local coordinates are fractions of the visible note radius.
function polygon(points: [SkinValue, SkinValue][], fill: SkinColorBinding, stroke?: SkinColorBinding, strokeWidth = 0.04): Shape {
  return { type: 'poly', points: points.map(([x, y]) => ({ x, y })), closed: true, fill, ...(stroke ? { stroke, strokeWidth, join: 'round' } : {}) }
}

function motion(...stops: [number, number][]): SkinTrack {
  return { keys: stops.map(([at, value], i) => i ? { at, value, ease: { type: 'inOutSine' as const } } : { at, value }) }
}

const mul = (...multiply: SkinValue[]): SkinValue => ({ multiply })

function ticks(count: number, y: number, fill: SkinColorBinding): Shape[] {
  return around(count, i => ({ type: 'rect', x: -0.013, y, w: 0.026, h: i % 3 === 0 ? 0.108 : 0.059, fill }))
}

function iris(): Shape[] {
  // Adjacent vanes share a slanted edge from the pupil to the next outer vertex.
  return around(6, i => polygon([
    [0, mul(-1, track('pupil'))],
    [mul(0.866, track('pupil')), mul(-0.5, track('pupil'))],
    [0.658, 0.38],
    [0.658, -0.38],
  ], (['theme:300', 'theme:400', 'theme:500'] as const)[i % 3], ink, 0.026))
}

function optics(kind: NoteKind): Shape[] {
  const long = kind === 'long-hold'
  const hold = long || kind === 'hold'
  const head = kind.endsWith('head')
  const layers: Shape[] = [
    // The hairline sight travels outside the fixed hit silhouette only during approach.
    { type: 'group', opacity: track('sight'), transform: { scale: track('range') }, children: [
      { type: 'circle', r: 1, stroke: 'theme:200', strokeWidth: 0.018 },
      ...around(4, () => ({ type: 'arc', r: 0.935, start: -0.24, end: 0.24, stroke: white, strokeWidth: 0.026 })),
    ] },
    { type: 'circle', r: 1.04, fill: ink, opacity: 0.92 },
    { type: 'circle', r: 0.81, fill: 'theme:800' },
    { type: 'group', transform: { rotate: track('turn') }, children: around(4, () => ({
      type: 'arc',
      r: 0.931,
      start: 0.095,
      end: Math.PI / 2 - 0.095,
      stroke: white,
      strokeWidth: 0.138,
      cap: 'butt',
    })) },
    ...around(4, () => ({
      type: 'rect',
      x: -0.045,
      y: track('focus'),
      w: 0.09,
      h: 0.2,
      fill: 'theme:200',
    })),
  ]
  if (hold) {
    layers.push(
      { type: 'circle', r: 0.65, stroke: 'theme:400', strokeWidth: 0.29 },
      { type: 'group', transform: { rotate: track('dial') }, children: ticks(24, -0.786, 'theme:200') },
      { type: 'circle', r: 0.47, stroke: white, strokeWidth: 0.06, fill: ink },
      { type: 'group', transform: { scale: track('charge') }, children: [long
        ? polygon([[0, -0.35], [0.35, 0], [0, 0.35], [-0.35, 0]], white)
        : { type: 'circle', r: 0.285, fill: white }] },
    )
    if (long)
      layers.push(...around(12, () => ({ type: 'rect', x: -0.026, y: -0.79, w: 0.052, h: 0.16, fill: ink })))
  }
  else {
    layers.push({ type: 'group', transform: { rotate: track('dial') }, children: iris() })
    if (head) {
      if (kind === 'click-drag-head')
        layers.push({ type: 'circle', r: 0.68, stroke: white, strokeWidth: 0.06 })
      layers.push({ type: 'group', transform: { rotate: { input: 'heading' } }, children: [
        polygon([[0, -0.6], [0.46, 0.43], [0, 0.24], [-0.46, 0.43]], white, ink, 0.065),
      ] })
    }
    else {
      layers.push(
        { type: 'circle', r: mul(track('pupil'), 0.81), fill: 'theme:200' },
        { type: 'circle', r: mul(track('pupil'), 0.62), fill: white },
        { type: 'group', transform: { rotate: track('turn') }, children: ticks(24, -0.80, ink) },
      )
    }
  }
  return layers
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    const tap = kind === 'drop-click'
    const h = tap ? 0.14 : 0.185
    return [
      polygon([[-1, 0], [-0.85, -h], [0.85, -h], [1, 0], [0.85, h], [-0.85, h]], 'theme:400', ink, 0.08),
      ...around(2, () => polygon([[0.61, -h], [0.85, -h], [1, 0], [0.85, h], [0.61, h], [0.74, 0]], white)),
      { type: 'rect', x: -0.46, y: -0.048, w: 0.92, h: 0.096, fill: tap ? white : ink },
    ]
  }
  if (kind.endsWith('child'))
    return [{ type: 'circle', r: 0.92, fill: 'theme:400', stroke: ink, strokeWidth: 0.16 }, { type: 'circle', r: 0.51, fill: kind === 'click-drag-child' ? white : ink, stroke: white, strokeWidth: 0.22 }]
  if (kind === 'flick') {
    const diamond: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]]
    return [
      { type: 'group', opacity: track('sight'), transform: { scale: track('range') }, children: [{ type: 'poly', closed: true, points: diamond.map(([x, y]) => ({ x, y })), stroke: 'theme:200', strokeWidth: 0.026 }] },
      polygon(diamond, ink, ink, 0.17),
      polygon(diamond, 'theme:500', white, 0.11),
      polygon([[0, -0.88], [0.88, 0], [0, 0.88]], 'theme:300'),
      polygon([[0, -0.38], [0.38, 0], [0, 0.38], [-0.38, 0]], ink, white, 0.06),
      { type: 'group', transform: { scale: track('charge') }, children: [polygon([[0, -0.24], [0.24, 0], [0, 0.24], [-0.24, 0]], white)] },
      ...around(2, () => polygon([[0.81, -0.45], [1.32, 0], [0.81, 0.45], [1.04, 0]], white, ink, 0.035)),
    ]
  }
  return optics(kind)
}

function exposure(kind: NoteKind, perfect: boolean): AnimationDraft {
  const drop = kind.startsWith('drop')
  const compact = kind.endsWith('child')
  const flick = kind === 'flick'
  const hold = kind === 'hold' || kind === 'long-hold'
  const rim: Shape = flick
    ? { type: 'poly', closed: true, points: [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }], stroke: 'theme:300', strokeWidth: 0.075 }
    : { type: 'circle', r: 0.88, stroke: 'theme:300', strokeWidth: 0.075 }
  const release: Shape[] = hold
    ? ticks(kind === 'hold' ? 12 : 24, -0.81, white)
    : around(6, () => ({ type: 'arc', r: 0.72, start: 0.09, end: 0.65, stroke: 'theme:200', strokeWidth: 0.047 }))
  return {
    tracks: {
      fade: motion([0, 1], [0.19, 0.92], [0.87, 0]),
      pupil: motion([0, 0.34], [0.13, 0.015]),
      close: motion([0, 1], [0.1, 0.94], [0.32, 0]),
      spread: motion([0, 0.85], [0.22, 1.39], [0.78, 1.63]),
      flash: motion([0, 0.32], [0.08, 0.72], [0.24, 0]),
      drift: ramp(0, 0.47),
    },
    properties: { opacity: track('fade'), transform: { scale: radius } },
    layers: compact
      ? [
          { type: 'circle', r: track('flash'), fill: white },
          { type: 'group', transform: { scale: track('spread') }, children: [rim] },
        ]
      : drop
        ? around(2, () => ({
            type: 'group',
            transform: { x: track('spread') },
            children: [
              polygon([[-0.88, 0], [0, -0.09], [0.47, 0], [0, 0.09]], 'theme:200'),
            ],
          }))
        : [
            { type: 'group', transform: { scale: track('close') }, children: iris() },
            { type: 'circle', r: track('flash'), fill: white },
            { type: 'group', transform: { scale: track('spread'), rotate: track('drift') }, children: release },
            { type: 'group', transform: { scale: track('spread') }, children: [
              rim,
              ...around(perfect ? 8 : 4, () => polygon([[-0.044, -0.94], [0, -1.21], [0.044, -0.94]], white)),
            ] },
          ],
  }
}

// Keep Flat's adaptive rail lengths and collapse timing. Expose matching
// pairs of engraved marks on both edges, including the reverse scan.
function focusRail(long: boolean): AnimationDraft {
  const body = long ? longHoldBodyAnimation() : holdBodyAnimation()
  const width: SkinValue = long
    ? mul({ input: 'bodyWidth' }, { lerp: { from: 1, to: 0.15, progress: track('shrink') } })
    : { input: 'bodyWidth' }
  const start = long ? mul({ input: 'top' }, -1, track('reveal')) : 0
  const end = mul({ input: long ? 'bottom' : 'length' }, track('reveal'))
  const marks = [-1, 1].map((side): Shape => {
    const x = mul(width, side * 0.38)
    return { type: 'line', x1: x, x2: x, y1: start, y2: end, stroke: white, strokeWidth: mul(width, 0.075), cap: 'butt', opacity: 0.74, dash: [mul({ input: 'dashPeriod' }, 0.1), mul({ input: 'dashPeriod' }, 0.9)] }
  })
  return { ...body, layers: [...body.layers, ...marks] }
}

export function buildSkin() {
  const skin = new SkinBuilder('aperture', 'Aperture', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: {
        fade: motion([0, 0], [0.29, 1]),
        grow: motion([0, 0.46], [0.58, 0.9], [0.85, 1]),
        turn: motion([0, -0.83], [0.84, 0]),
        dial: motion([0, 0.52], [0.92, 0]),
        focus: motion([0, -1.31], [0.54, -1.53], [1, -1.04]),
        range: motion([0.28, 1.04], [0.66, 1.64], [1, 1.01]),
        sight: motion([0.28, 0], [0.63, 0.89], [0.92, 0.68], [1, 0]),
        pupil: motion([0, 0.045], [0.47, 0.14], [0.82, 0.42], [1, 0.34]),
        charge: motion([0.12, 0.25], [0.84, 1.13], [1, 1]),
      },
      properties: drop ? { transform: { scale: radius } } : { opacity: track('fade'), transform: { scale: { multiply: [radius, track('grow')] } } },
      layers: silhouette(kind),
    }, drop ? { period: 0 } : {})
    const pose = { source: { animation: enter, sample: { from: 1, to: 1 } } }
    skin.bind(`${kind}:exit`, {
      tracks: { fade: ramp(1, 0), release: ramp(1, drop ? 1 : 1.16) },
      isolate: true,
      properties: { opacity: track('fade'), transform: { scale: track('release') } },
      layers: [pose],
    })
    for (const grade of ['perfect', 'great', 'good', 'bad'])
      skin.bind(`${kind}:clear:${grade}`, exposure(kind, grade === 'perfect'))
    if (kind.endsWith('head')) {
      skin.bind(`${kind}:active`, {
        tracks: { spin: ramp(0, tau / 4) },
        layers: [pose, { type: 'group', transform: { scale: radius, rotate: track('spin') }, children: around(4, () => ({
          type: 'arc',
          r: 1.105,
          start: -0.23,
          end: 0.23,
          stroke: 'theme:200',
          strokeWidth: 0.059,
        })) }],
      }, { period: 0.64 })
      skin.bind(`${kind}:chainLink`, { layers: [
        { type: 'line', x1: 0, y1: 0, x2: 0, y2: { input: 'length' }, stroke: 'theme:400', strokeWidth: { multiply: [3, { input: 'hair' }] } },
        { type: 'line', x1: 0, y1: 0, x2: 0, y2: { input: 'length' }, stroke: white, strokeWidth: { input: 'hair' } },
      ] }, { period: 0 })
    }
    if (kind === 'hold' || kind === 'long-hold') {
      skin.bind(`${kind}:body`, focusRail(kind === 'long-hold'))
      skin.bind(`${kind}:press`, { tracks: { lock: motion([0, 1], [0.56, 0.81], [1, 0.88]) }, properties: { transform: { scale: track('lock') } }, layers: [pose] })
      skin.bind(`${kind}:loopUnder`, {
        tracks: { spin: ramp(0, tau / 6), pulse: motion([0, 1], [0.5, 1.09], [1, 1]) },
        properties: { transform: { scale: mul(radius, track('pulse')), rotate: track('spin') } },
        layers: around(6, () => ({ type: 'arc', r: 1.07, start: 0, end: 0.79, stroke: 'theme:300', strokeWidth: 0.09 })),
      }, { period: 0.86 })
      skin.bind(`${kind}:loopOver`, {
        tracks: { breathe: motion([0, 0.29], [0.5, 0.395], [1, 0.29]), dial: ramp(0, -tau / 4) },
        properties: { transform: { scale: radius, rotate: track('dial') } },
        layers: around(4, () => ({ type: 'arc', r: track('breathe'), start: -0.44, end: 0.44, stroke: 'theme:200', strokeWidth: 0.036 })),
      }, { period: 0.52 })
      skin.bind(`${kind}:progress`, {
        tracks: { sweep: ramp(0, tau) },
        layers: [
          { type: 'circle', r: { input: 'progressR' }, stroke: ink, strokeWidth: { input: 'progressW' } },
          { type: 'arc', r: { input: 'progressR' }, start: 0, end: track('sweep'), stroke: 'theme:200', strokeWidth: { input: 'progressW' }, when: { from: 0 } },
        ],
      })
    }
  }
  bindFeedback(skin)
  return skin.build()
}

if (import.meta.url === `file://${argv[1]}`) {
  const skin = buildSkin()
  compileSkin(skin)
  writeFileSync(new URL('../src/aperture.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
