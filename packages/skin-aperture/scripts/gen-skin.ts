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

const openRadius = 0.65
const hingeRadius = 0.79

// For a hinge H=(0,-h), the contact T must satisfy T·(H-T)=0
// and |T|=r. Only the square root needs a sampled track.
function bladeTracks(): Record<string, SkinTrack> {
  return {
    tangentX: {
      driver: track('pupil'),
      keys: Array.from({ length: 65 }, (_, i) => {
        const r = openRadius * i / 64
        return { at: r, value: Number((r * Math.sqrt(1 - (r / hingeRadius) ** 2)).toFixed(8)) }
      }),
    },
  }
}

function iris(release = false): Shape[] {
  const x = track('tangentX')
  const y = mul(-1 / hingeRadius, track('pupil'), track('pupil'))
  const sin60 = 0.8660254037844386
  // Rotate the contact and its hinge together to share the next blade's seam.
  return around(6, i => polygon([
    [x, y],
    [{ add: [mul(0.5, x), mul(-sin60, y)] }, { add: [mul(sin60, x), mul(0.5, y)] }],
    [hingeRadius * sin60, -hingeRadius / 2],
    [0, -hingeRadius],
  ], (['theme:300', 'theme:400', 'theme:500'] as const)[i % 3], release ? ink : undefined, 0.026))
}

function wings(fill: SkinColorBinding, outline?: SkinColorBinding): Shape[] {
  return around(2, () => ({
    type: 'group',
    transform: { x: track('slide') },
    children: [polygon([[-0.19, -0.41], [0.22, 0], [-0.19, 0.41], [-0.06, 0]], fill, outline, 0.055)],
  }))
}

// Leave space along the horizontal axis for the moving chevrons.
function corners(r: SkinValue, stroke: SkinColorBinding, strokeWidth: number): Shape[] {
  return around(4, i => ({
    type: 'poly',
    points: [
      { x: mul(i % 2 ? 0.49 : 0.105, r), y: mul(-1, r) },
      { x: mul(0.74, r), y: mul(-1, r) },
      { x: r, y: mul(-0.74, r) },
      { x: r, y: mul(i % 2 ? -0.105 : -0.49, r) },
    ],
    stroke,
    strokeWidth,
    cap: 'butt',
  }))
}

function bezel(flick: boolean): Shape[] {
  if (flick) {
    return [
      polygon([[-0.77, -1.04], [0.77, -1.04], [1.04, -0.77], [1.04, 0.77], [0.77, 1.04], [-0.77, 1.04], [-1.04, 0.77], [-1.04, -0.77]], ink),
      ...corners(0.931, white, 0.115),
    ]
  }
  return [
    { type: 'circle', r: 1.04, fill: ink, opacity: 0.92 },
    { type: 'group', transform: { rotate: track('turn') }, children: around(4, () => ({
      type: 'arc',
      r: 0.931,
      start: 0.095,
      end: Math.PI / 2 - 0.095,
      stroke: white,
      strokeWidth: 0.115,
      cap: 'butt',
    })) },
  ]
}

function approachFrame(kind: NoteKind): Shape {
  const r = track('approach')
  return {
    type: 'group',
    opacity: track('visibility'),
    when: { from: 0.64, until: 1 },
    children: kind === 'flick'
      ? corners(r, 'theme:200', 0.019)
      : [
          { type: 'circle', r, stroke: 'theme:200', strokeWidth: 0.019 },
        ],
  }
}

function diamond(r: SkinValue, fill: SkinColorBinding): Shape {
  const neg = mul(-1, r)
  return polygon([[0, neg], [r, 0], [0, r], [neg, 0]], fill)
}

function flickFace(): Shape[] {
  const r = track('pupil')
  const neg = mul(-1, r)
  const contact: SkinValue = { add: [0.8, neg] }
  return [
    polygon([[-0.6, -0.8], [0.6, -0.8], [0.8, -0.6], [0.8, 0.6], [0.6, 0.8], [-0.6, 0.8], [-0.8, 0.6], [-0.8, -0.6]], 'theme:400'),
    // Extend each side of the growing diamond to the next edge of the housing.
    { type: 'group', opacity: 0.49, children: around(4, i => polygon([
      [0, neg],
      [r, 0],
      [0.8, contact],
      [0.8, -0.6],
      [0.6, -0.8],
      [contact, -0.8],
    ], i % 2 ? 'theme:300' : 'theme:500')) },
    { type: 'group', opacity: track('light'), children: [
      diamond(r, 'theme:200'),
      diamond(mul(r, 0.56), white),
    ] },
  ]
}

function optics(kind: NoteKind): Shape[] {
  const long = kind === 'long-hold'
  const hold = long || kind === 'hold'
  const head = kind.endsWith('head')
  const flick = kind === 'flick'
  const layers: Shape[] = [
    ...bezel(flick),
    ...around(flick ? 2 : 4, () => ({
      type: 'rect',
      x: -0.045,
      y: track('focus'),
      w: 0.09,
      h: 0.2,
      fill: 'theme:200',
    })),
  ]
  if (flick) {
    return [...layers, ...flickFace(), ...wings(white, ink)]
  }
  layers.push({ type: 'circle', r: 0.8, fill: hold ? 'theme:800' : 'theme:400' })
  if (hold) {
    layers.push(
      { type: 'circle', r: 0.65, stroke: 'theme:400', strokeWidth: 0.29 },
      { type: 'circle', r: 0.49, fill: ink },
      { type: 'group', transform: { scale: track('charge') }, children: [long
        ? polygon([[0, -0.35], [0.35, 0], [0, 0.35], [-0.35, 0]], white)
        : { type: 'circle', r: 0.285, fill: white }] },
    )
    if (long)
      layers.push(...around(4, () => ({ type: 'rect', x: -0.028, y: -0.79, w: 0.056, h: 0.1, fill: ink, opacity: 0.55 })))
  }
  else if (head) {
    if (kind === 'click-drag-head')
      layers.push({ type: 'circle', r: 0.68, stroke: white, strokeWidth: 0.06 })
    layers.push({ type: 'group', transform: { rotate: { input: 'heading' } }, children: [
      polygon([[0, -0.6], [0.46, 0.43], [0, 0.24], [-0.46, 0.43]], white, ink, 0.055),
    ] })
  }
  else {
    // Keep the disk continuous underneath the translucent blades.
    layers.push(
      { type: 'group', opacity: 0.49, children: iris() },
      // Hide the chord joining adjacent contacts even before the core lights up.
      { type: 'circle', r: track('pupil'), fill: 'theme:400' },
      { type: 'group', opacity: track('light'), children: [
        { type: 'circle', r: track('pupil'), fill: 'theme:200' },
        { type: 'circle', r: mul(track('pupil'), 0.56), fill: white },
      ] },
    )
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
  return optics(kind)
}

function exposure(kind: NoteKind, perfect: boolean): AnimationDraft {
  const drop = kind.startsWith('drop')
  const compact = kind.endsWith('child')
  const flick = kind === 'flick'
  const hold = kind === 'hold' || kind === 'long-hold'
  const rim: Shape = { type: 'circle', r: 0.88, stroke: 'theme:300', strokeWidth: 0.075 }
  // A single broken rim leaves the next note and its judgement readable.
  const segments = hold ? 2 : perfect ? 4 : 6
  const release = around(segments, () => ({
    type: 'arc',
    r: 0.88,
    start: 0.14,
    end: tau / segments - 0.14,
    stroke: 'theme:300',
    strokeWidth: hold ? 0.072 : 0.052,
  }))
  return {
    tracks: {
      fade: motion([0, 0.84], [0.16, 0.5], [0.46, 0]),
      pupil: motion([0, kind === 'click' || flick ? openRadius : 0.26], [0.1, 0.015]),
      ...(!compact && !drop && !flick && bladeTracks()),
      ...(flick && { slide: motion([0, 1.14], [0.34, 1.39]) }),
      close: motion([0, 1], [0.18, 0]),
      spread: motion([0, 0.85], [0.19, 1.11], [0.46, 1.23]),
      flash: motion([0, 0.15], [0.05, 0.23], [0.15, 0]),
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
            { type: 'group', transform: { scale: track('close') }, children: flick ? [diamond(track('pupil'), 'theme:300')] : iris(true) },
            flick ? diamond(track('flash'), white) : { type: 'circle', r: track('flash'), fill: white },
            { type: 'group', transform: { scale: track('spread') }, children: flick ? corners(0.88, 'theme:300', 0.052) : release },
            ...(flick ? wings('theme:200') : []),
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
    return { type: 'line', x1: x, x2: x, y1: start, y2: end, stroke: white, strokeWidth: mul(width, 0.075), cap: 'butt', opacity: 0.38, dash: [mul({ input: 'dashPeriod' }, 0.1), mul({ input: 'dashPeriod' }, 0.9)] }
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
    const lens = kind === 'click' || kind === 'flick'
    const timedRing = lens || kind.endsWith('head') || kind === 'hold' || kind === 'long-hold'
    const enter = skin.bind(`${kind}:enter`, {
      tracks: {
        fade: motion([0, 0], [0.29, 1]),
        grow: lens ? motion([0, 0.46], [0.85, 1]) : motion([0, 0.46], [0.58, 0.9], [0.85, 1]),
        turn: motion([0, -0.52], [0.78, 0]),
        focus: motion([0, -1.22], [0.78, -1.04]),
        ...(kind === 'flick' && { slide: motion([0, 1.02], [0.77, 1.14]) }),
        ...(lens && {
          // Flat Click's coreG and split windows. The final 6% holds the
          // fully open pose while the independent timing ring lands.
          pupil: { keys: [{ at: 0.42, value: openRadius * 0.36 }, { at: 0.94, value: openRadius, ease: { type: 'inQuad' } }] },
          light: { keys: [{ at: 0.4, value: 0 }, { at: 0.85, value: 1, ease: { type: 'outQuad' } }] },
          ...(kind === 'click' && bladeTracks()),
        }),
        ...(timedRing && {
          // Independent of the growing body so the distance closes at a constant rate.
          approach: { keys: [{ at: 0.64, value: 1.52 }, { at: 1, value: 1.04 }] },
          visibility: motion([0.64, 0], [0.75, 0.44], [0.96, 0.44], [1, 0]),
        }),
        charge: motion([0.12, 0.25], [0.84, 1.13], [1, 1]),
      },
      properties: drop ? { transform: { scale: radius } } : { opacity: track('fade'), transform: { scale: timedRing ? radius : mul(radius, track('grow')) } },
      layers: timedRing
        ? [
            approachFrame(kind),
            { type: 'group', transform: { scale: track('grow') }, children: silhouette(kind) },
          ]
        : silhouette(kind),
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
        layers: around(6, () => ({ type: 'arc', r: 1.07, start: 0, end: 0.79, stroke: 'theme:300', strokeWidth: 0.058, opacity: 0.65 })),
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
