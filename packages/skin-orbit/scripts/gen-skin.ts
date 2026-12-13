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

function star(r: number, fill: SkinColorBinding): Shape {
  const d = r * 0.26
  return polygon([[0, -r], [d, -d], [r, 0], [d, d], [0, r], [-d, d], [-r, 0], [-d, -d]], fill)
}

function sustain(): Shape[] {
  return around(6, () => ({ type: 'group', transform: { y: -1.09 }, children: [star(0.145, white)] }))
}

// Draw the far arc behind the planet and the near arc across its face.
function orbit(front: boolean, tilt: number): Shape {
  const start = front ? Math.PI / 2 : 1.5 * Math.PI
  return { type: 'group', transform: { rotate: tilt, scaleY: 0.34 }, children: [
    { type: 'arc', r: 1.21, start, end: start + Math.PI, stroke: ink, strokeWidth: 0.28 },
    { type: 'arc', r: 1.21, start, end: start + Math.PI, stroke: 'theme:100', strokeWidth: 0.14 },
  ] }
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    return [
      polygon([[-1, 0], [0, -0.15], [1, 0], [0, 0.15]], 'theme:300', ink, 0.05),
      { type: 'circle', r: 0.21, fill: 'theme:600', stroke: white, strokeWidth: 0.05 },
      kind === 'drop-click' ? star(0.2, white) : { type: 'circle', r: 0.09, fill: ink },
    ]
  }
  if (kind.endsWith('child'))
    return [{ type: 'circle', r: 0.93, fill: 'theme:500', stroke: ink, strokeWidth: 0.14 }, kind === 'drag-child' ? star(0.87, white) : { type: 'circle', r: 0.49, fill: white }]
  if (kind === 'flick') {
    return [
      polygon([[-1, 0], [0, -0.92], [1, 0], [0, 0.92]], 'theme:600', white, 0.1),
      { type: 'group', transform: { scaleX: 1.5 }, children: [star(0.77, white)] },
      ...around(2, () => polygon([[0.83, -0.37], [1.36, 0], [0.83, 0.37], [1.08, 0]], 'theme:200', ink, 0.04)),
    ]
  }
  const long = kind === 'long-hold'
  const held = long || kind === 'hold'
  const head = kind.endsWith('head')
  const tilt = -0.4
  const layers: Shape[] = [
    { type: 'circle', r: 1.03, fill: ink },
    { type: 'circle', r: 0.94, stroke: white, strokeWidth: 0.09 },
    { type: 'group', transform: { rotate: track('turn') }, children: [
      { type: 'circle', cx: 0.71, cy: -0.62, r: 0.155, fill: 'theme:200', stroke: ink, strokeWidth: 0.05 },
    ] },
    { type: 'circle', r: 0.75, fill: 'theme:600' },
    { type: 'circle', cx: -0.11, cy: -0.1, r: 0.61, fill: 'theme:400' },
  ]
  if (held) {
    layers.unshift(orbit(false, tilt))
    layers.push(orbit(true, tilt))
    if (long) {
      layers.unshift(orbit(false, -tilt))
      layers.push(orbit(true, -tilt))
    }
    layers.push({ type: 'circle', r: 0.19, fill: white })
  }
  else if (head) {
    layers.push({ type: 'group', transform: { rotate: { input: 'heading' } }, children: [
      polygon([[0, -0.68], [0.52, 0.5], [0, 0.23], [-0.52, 0.5]], white, ink, 0.05),
    ] })
    if (kind === 'click-drag-head')
      layers.push({ type: 'circle', r: 0.77, stroke: 'theme:100', strokeWidth: 0.07 })
  }
  else {
    layers.push({ type: 'group', transform: { rotate: track('turn') }, children: [star(0.63, white)] })
  }
  return layers
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.85), distance: ramp(-0.5, -1.8, 0.72), spin: ramp(0, 0.8), wave: ramp(0.42, 1.55) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.18 : 1 } },
    layers: [
      { type: 'circle', r: track('wave'), stroke: 'theme:300', strokeWidth: 0.065 },
      { type: 'group', transform: { rotate: track('spin') }, children: around(perfect ? 7 : 4, i => ({
        type: 'group',
        transform: { y: track('distance') },
        children: [star(i % 2 ? 0.13 : 0.23, white)],
      })) },
    ],
  }
}

export function buildSkin() {
  const skin = new SkinBuilder('orbit', 'Orbit', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), turn: ramp(-1.2, 0, 0.94) },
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
      skin.bind(`${kind}:clear:${grade}`, burst(drop, grade === 'perfect'))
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
        layers: sustain(),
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
  writeFileSync(new URL('../src/orbit.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
