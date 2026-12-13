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

// Overlapping discs form a meniscus. Keep specular highlights on the
// screen's upper left even as the direction marker turns.
function bubble(r: number): Shape[] {
  return [
    { type: 'circle', r, fill: 'theme:700', stroke: ink, strokeWidth: 0.08 * r },
    { type: 'circle', r: 0.94 * r, fill: 'theme:400', stroke: 'theme:100', strokeWidth: 0.065 * r },
    { type: 'circle', cy: -0.14 * r, r: 0.78 * r, fill: 'theme:500' },
    { type: 'arc', r: 0.72 * r, start: -1.33, end: -0.48, stroke: white, strokeWidth: 0.125 * r, cap: 'round' },
    { type: 'circle', cx: -0.1 * r, cy: -0.74 * r, r: 0.069 * r, fill: white },
    { type: 'arc', r: 0.81 * r, start: 1.96, end: 3.27, stroke: 'theme:200', strokeWidth: 0.084 * r, cap: 'round' },
  ]
}

function sustain(): Shape[] {
  return around(6, () => ({ type: 'group', transform: { y: -1.04 }, children: bubble(0.135) }))
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    const tap = kind === 'drop-click'
    return [
      { type: 'rect', x: -0.94, y: -0.12, w: 1.88, h: 0.24, rx: 0.12, fill: 'theme:400', stroke: ink, strokeWidth: 0.075 },
      { type: 'rect', x: -0.83, y: -0.08, w: 1.66, h: 0.055, rx: 0.027, fill: white },
      ...around(2, () => ({ type: 'group', transform: { x: tap ? 0.75 : 0.39 }, children: bubble(0.18) })),
      ...(tap ? bubble(0.23) : []),
    ]
  }
  if (kind.endsWith('child'))
    return [...bubble(0.98), { type: 'circle', r: 0.37, fill: kind === 'drag-child' ? 'theme:200' : white }]
  if (kind === 'flick') {
    return [
      ...around(2, () => polygon([[0, -0.66], [1.38, 0], [0, 0.66], [0.61, 0]], 'theme:300', ink, 0.065)),
      ...bubble(0.78),
      ...around(2, () => polygon([[0.08, -0.36], [0.55, 0], [0.08, 0.36], [0.26, 0]], white)),
    ]
  }
  const long = kind === 'long-hold'
  const held = long || kind === 'hold'
  const head = kind.endsWith('head')
  const field: Shape[] = bubble(1)
  if (held) {
    field.push({ type: 'circle', r: 0.51, fill: 'theme:800', stroke: white, strokeWidth: 0.075 })
    if (long)
      field.push(...around(4, () => ({ type: 'circle', cy: -0.27, r: 0.14, fill: 'theme:100' })))
    else
      field.push(...bubble(0.32))
  }
  else if (head) {
    field.push({ type: 'group', transform: { rotate: { input: 'heading' } }, children: [
      polygon([[0, -0.64], [0.52, 0.45], [0, 0.24], [-0.52, 0.45]], white, ink, 0.055),
      { type: 'circle', cy: 0.45, r: kind === 'click-drag-head' ? 0.14 : 0.065, fill: white },
    ] })
  }
  else {
    field.push({ type: 'circle', cy: 0.11, r: 0.35, fill: 'theme:300' }, { type: 'circle', cx: 0.31, cy: -0.26, r: 0.12, fill: 'theme:200' })
  }
  return [{ type: 'group', transform: { scaleY: track('squash') }, children: field }]
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.86), distance: ramp(-0.64, -1.78, 0.68), wave: ramp(0.7, 1.34, 0.62), shrink: ramp(1, 0, 0.75) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.2 : 1 } },
    layers: [
      { type: 'circle', r: track('wave'), stroke: 'theme:200', strokeWidth: 0.08 },
      ...around(perfect ? 9 : 5, i => ({ type: 'group', transform: { y: track('distance'), scale: track('shrink') }, children: [
        { type: 'circle', r: i % 2 ? 0.16 : 0.23, fill: 'theme:300' },
        { type: 'circle', cx: -0.05, cy: -0.06, r: 0.054, fill: white },
        { type: 'circle', cy: -0.35, r: 0.052, fill: 'theme:200' },
      ] })),
    ],
  }
}

export function buildSkin() {
  const skin = new SkinBuilder('liquid', 'Liquid', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.35, 1, 0.85), squash: { keys: [{ at: 0, value: 0.62 }, { at: 0.6, value: 1.14 }, { at: 0.83, value: 0.96 }, { at: 1, value: 1 }] } },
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
        tracks: { spin: ramp(0, -tau / 6) },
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
  writeFileSync(new URL('../src/liquid.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
