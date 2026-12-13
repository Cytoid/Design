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
const ink = '#162D4D'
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

const glaze = '#FFF9EB'
const gold = '#EDB959'

function petals(n: number, length: number, width: number): Shape[] {
  return around(n, () => ({
    type: 'group',
    transform: { y: -length / 2, scaleX: width, scaleY: length / 2 },
    children: [
      { type: 'circle', r: 1, fill: 'theme:500' },
      { type: 'circle', r: 0.7, cy: 0.2, fill: 'theme:300' },
      { type: 'circle', r: 0.26, cy: -0.58, fill: ink },
    ],
  }))
}

function sustain(): Shape[] {
  return around(6, () => ({ type: 'group', transform: { y: -1.05 }, children: [
    polygon([[-0.26, 0], [0, -0.15], [0.26, 0], [0, 0.06]], gold, ink),
  ] }))
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    return [
      polygon([[-1, -0.17], [-0.68, -0.09], [0.68, -0.09], [1, -0.17], [0.77, 0.15], [-0.77, 0.15]], glaze, ink, 0.06),
      polygon([[-0.82, 0], [0.82, 0], [0.72, 0.11], [-0.72, 0.11]], 'theme:500'),
      { type: 'circle', r: 0.145, fill: kind === 'drop-click' ? gold : ink, stroke: glaze, strokeWidth: 0.048 },
    ]
  }
  if (kind.endsWith('child')) {
    return [
      { type: 'circle', r: 0.93, fill: glaze, stroke: ink, strokeWidth: 0.14 },
      ...petals(kind === 'drag-child' ? 4 : 6, 0.82, 0.24),
      { type: 'circle', r: 0.24, fill: gold },
    ]
  }
  const long = kind === 'long-hold'
  const held = long || kind === 'hold'
  const flick = kind === 'flick'
  const head = kind.endsWith('head')
  const diamond = [[0, -1], [1, 0], [0, 1], [-1, 0]]
  const layers: Shape[] = flick
    ? [
        polygon(diamond, glaze, ink, 0.13),
        polygon(diamond, glaze, gold, 0.06),
        ...around(2, () => polygon([[0.8, -0.4], [1.34, 0], [0.8, 0.4], [1.04, 0]], glaze, ink, 0.055)),
      ]
    : [
        { type: 'circle', r: 1, fill: glaze, stroke: ink, strokeWidth: 0.085 },
        { type: 'circle', r: 0.92, stroke: gold, strokeWidth: 0.046 },
        { type: 'circle', r: 0.84, stroke: 'theme:600', strokeWidth: 0.05 },
      ]
  if (head) {
    layers.push({ type: 'circle', r: 0.72, fill: 'theme:500' }, { type: 'group', transform: { rotate: { input: 'heading' } }, children: [
      polygon([[0, -0.68], [0.51, 0.46], [0, 0.24], [-0.51, 0.46]], glaze, ink, 0.05),
      { type: 'circle', cy: 0.42, r: 0.1, fill: gold },
    ] })
    if (kind === 'click-drag-head')
      layers.push({ type: 'circle', r: 0.64, stroke: gold, strokeWidth: 0.05 })
    return layers
  }
  layers.push({ type: 'group', transform: { rotate: track('turn') }, children: petals(flick ? 4 : held ? 12 : 6, flick ? 0.74 : 0.79, held ? 0.094 : 0.185) })
  if (held) {
    layers.push({ type: 'circle', r: 0.5, fill: 'theme:600', stroke: glaze, strokeWidth: 0.054 }, long ? polygon([[0, -0.4], [0.4, 0], [0, 0.4], [-0.4, 0]], glaze, gold, 0.065) : { type: 'circle', r: 0.27, fill: glaze, stroke: gold, strokeWidth: 0.07 })
  }
  else {
    layers.push({ type: 'circle', r: 0.19, fill: gold, stroke: ink, strokeWidth: 0.045 })
  }
  // A single asymmetric seam across the rim leaves the central symbol intact.
  if (!flick)
    layers.push({ type: 'poly', points: [{ x: -0.84, y: 0.53 }, { x: -0.55, y: 0.41 }, { x: -0.53, y: 0.28 }, { x: -0.33, y: 0.22 }], stroke: gold, strokeWidth: 0.05 })
  return layers
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.8), drift: ramp(-0.43, -1.63, 0.72), turn: ramp(0, 2.4), shrink: ramp(1, 0.2) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.21 : 1 } },
    layers: around(perfect ? 10 : 6, i => ({ type: 'group', transform: { y: track('drift'), rotate: track('turn'), scale: track('shrink') }, children: [
      polygon([[-0.12, -0.06], [0.03, -0.27], [0.16, 0.04], [-0.04, 0.21]], i % 2 ? 'theme:300' : glaze, gold, 0.045),
    ] })),
  }
}

export function buildSkin() {
  const skin = new SkinBuilder('porcelain', 'Porcelain', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), turn: ramp(-0.41, 0, 0.92) },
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
        { type: 'line', x1: 0, y1: 0, x2: 0, y2: { input: 'length' }, stroke: gold, strokeWidth: { input: 'hair' } },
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
  writeFileSync(new URL('../src/porcelain.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
