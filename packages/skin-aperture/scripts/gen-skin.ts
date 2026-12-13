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
function polygon(points: number[][], fill: SkinColorBinding, stroke?: SkinColorBinding, strokeWidth = 0.04): Shape {
  return { type: 'poly', points: points.map(([x, y]) => ({ x, y })), closed: true, fill, ...(stroke ? { stroke, strokeWidth, join: 'round' } : {}) }
}

function iris(): Shape[] {
  // Adjacent vanes share a slanted edge from the pupil to the next outer vertex.
  return around(6, i => polygon([
    [0, -0.29],
    [0.251, -0.145],
    [0.658, 0.38],
    [0.658, -0.38],
  ], (['theme:300', 'theme:400', 'theme:500'] as const)[i % 3], ink, 0.026))
}

function optics(kind: NoteKind): Shape[] {
  const long = kind === 'long-hold'
  const hold = long || kind === 'hold'
  const head = kind.endsWith('head')
  const layers: Shape[] = [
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
      { type: 'circle', r: 0.47, stroke: white, strokeWidth: 0.06, fill: ink },
      long
        ? polygon([[0, -0.35], [0.35, 0], [0, 0.35], [-0.35, 0]], white)
        : { type: 'circle', r: 0.23, fill: white },
    )
    if (long)
      layers.push(...around(12, () => ({ type: 'rect', x: -0.026, y: -0.79, w: 0.052, h: 0.16, fill: ink })))
  }
  else {
    layers.push(...iris())
    if (head) {
      if (kind === 'click-drag-head')
        layers.push({ type: 'circle', r: 0.68, stroke: white, strokeWidth: 0.06 })
      layers.push({ type: 'group', transform: { rotate: { input: 'heading' } }, children: [
        polygon([[0, -0.6], [0.46, 0.43], [0, 0.24], [-0.46, 0.43]], white, ink, 0.065),
      ] })
    }
    else {
      layers.push({ type: 'circle', r: 0.085, fill: white })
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
    const diamond = [[0, -1], [1, 0], [0, 1], [-1, 0]]
    return [
      polygon(diamond, ink, ink, 0.17),
      polygon(diamond, 'theme:500', white, 0.11),
      polygon([[0, -0.88], [0.88, 0], [0, 0.88]], 'theme:300'),
      polygon([[0, -0.38], [0.38, 0], [0, 0.38], [-0.38, 0]], ink, white, 0.06),
      ...around(2, () => polygon([[0.81, -0.45], [1.32, 0], [0.81, 0.45], [1.04, 0]], white, ink, 0.035)),
    ]
  }
  return optics(kind)
}

function exposure(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.77), close: ramp(1, 0, 0.21), spread: ramp(0.86, 1.6, 0.63) },
    properties: { opacity: track('fade'), transform: { scale: radius } },
    layers: drop
      ? around(2, () => ({
          type: 'group',
          transform: { x: track('spread') },
          children: [
            polygon([[-0.88, 0], [0, -0.09], [0.47, 0], [0, 0.09]], 'theme:200'),
          ],
        }))
      : [
          { type: 'group', transform: { scale: track('close') }, children: iris() },
          { type: 'group', transform: { scale: track('spread') }, children: [
            { type: 'circle', r: 0.88, stroke: 'theme:300', strokeWidth: 0.075 },
            ...around(perfect ? 8 : 4, () => polygon([[-0.044, -0.94], [0, -1.21], [0.044, -0.94]], white)),
          ] },
        ],
  }
}

export function buildSkin() {
  const skin = new SkinBuilder('aperture', 'Aperture', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), turn: ramp(-0.61, 0, 0.86), focus: ramp(-1.43, -1.04) },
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
      skin.bind(`${kind}:clear:${grade}`, exposure(drop, grade === 'perfect'))
    if (kind.endsWith('head')) {
      skin.bind(`${kind}:active`, { layers: [pose] }, { period: 0 })
      skin.bind(`${kind}:chainLink`, { layers: [
        { type: 'line', x1: 0, y1: 0, x2: 0, y2: { input: 'length' }, stroke: 'theme:400', strokeWidth: { multiply: [3, { input: 'hair' }] } },
        { type: 'line', x1: 0, y1: 0, x2: 0, y2: { input: 'length' }, stroke: white, strokeWidth: { input: 'hair' } },
      ] }, { period: 0 })
    }
    if (kind === 'hold' || kind === 'long-hold') {
      skin.bind(`${kind}:body`, kind === 'hold' ? holdBodyAnimation() : longHoldBodyAnimation())
      skin.bind(`${kind}:press`, { tracks: { lock: ramp(1, 0.87) }, properties: { transform: { scale: track('lock') } }, layers: [pose] })
      skin.bind(`${kind}:loopUnder`, {
        tracks: { spin: ramp(0, tau / 6) },
        properties: { transform: { scale: radius, rotate: track('spin') } },
        layers: around(6, () => ({ type: 'arc', r: 1.07, start: 0, end: 0.79, stroke: 'theme:300', strokeWidth: 0.09 })),
      })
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
