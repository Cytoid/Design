import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { NoteKind, SkinColorBinding, SkinInput, SkinTrack, SkinValue } from '@cytoid/notes'
import { writeFileSync } from 'node:fs'
import { argv } from 'node:process'
import { SkinBuilder } from '@cytoid/design-tools/authoring'
import { compileSkin, GRADES, NOTE_KINDS, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
import { GLYPHS } from '../../skin-flat/src/glyphs'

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
const input = (input: SkinInput): SkinValue => ({ input })
const mul = (...multiply: SkinValue[]): SkinValue => ({ multiply })
const unit = input('unit')
const dot = (r: number, fill: SkinColorBinding, cx = 0, cy = 0): Shape => ({ type: 'circle', r, fill, cx, cy })

function arrow(kind: NoteKind): Shape {
  return { type: 'group', transform: { rotate: input('heading') }, children: [
    polygon([[0, -0.69], [0.52, 0.48], [0, 0.23], [-0.52, 0.48]], white, ink, 0.065),
    ...(kind === 'click-drag-head' ? [dot(0.112, white, 0, 0.47)] : []),
  ] }
}

// Both hold types paint outward from the head. Clip the completed strip
// to the exact live front so that its pattern stays fixed during the fill.
function rail(long: boolean, chain = false): AnimationDraft {
  const top = long ? mul(-1, input('top')) : 0
  const end = input(long ? 'bottom' : 'length')
  const span: SkinValue = { add: [end, mul(-1, top)] }
  const line = (x: number, width: number, color: SkinColorBinding, dashes: number[] = []): Shape => ({
    type: 'line',
    x1: mul(unit, x),
    x2: mul(unit, x),
    y1: top,
    y2: end,
    stroke: color,
    strokeWidth: mul(unit, width),
    cap: 'butt',
    ...(dashes.length ? { dash: dashes.map(n => mul(unit, n)) } : {}),
  })
  if (chain)
    return { layers: [line(0, 0.107, ink), line(0, 0.076, 'theme:400'), line(0, 0.023, white, [0.092, 0.048])] }
  const p = input('progress')
  return {
    properties: { opacity: input('appear'), ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}) },
    layers: [
      line(0, 0.27, ink),
      line(0, 0.22, 'theme:600'),
      line(0, 0.15, ink),
      line(0, 0.102, 'theme:300', [0.021, 0.076]),
      { type: 'group', clip: { type: 'rect', x: mul(unit, -0.2), y: mul(top, p), w: mul(unit, 0.4), h: mul(span, p) }, children: [line(0, 0.22, 'theme:300'), line(0, 0.12, white), line(0, 0.075, 'theme:500')] },
    ],
  }
}

// Author the label in cap-height units. Reuse glyph outlines, with a
// dedicated backdrop and motion shared by judgement and timing slots.
function label(word: string, y: number, size: number, color: SkinColorBinding): AnimationDraft {
  const letters = [...word].map(c => GLYPHS[c]!)
  const advance = 0.36
  const half = (letters.reduce((n, g) => n + g.w + advance, 0) - advance) / 2
  let x = -half
  const strokes: Shape[] = []
  for (const glyph of letters) {
    glyph.strokes.forEach((path, i) => strokes.push({
      type: 'poly',
      points: path.map(([a, b]) => ({ x: x + a, y: b - 0.5 })),
      closed: glyph.closed?.[i] ?? false,
      stroke: color,
      strokeWidth: 0.165,
      cap: 'round',
      join: 'round',
    }))
    x += glyph.w + advance
  }
  return {
    tracks: { show: { keys: [{ at: 0, value: 0 }, { at: 0.1, value: 1 }, { at: 0.62, value: 1 }, { at: 0.93, value: 0 }] }, open: ramp(0.64, 1, 0.15) },
    properties: { opacity: track('show'), transform: { scale: mul(unit, size), y: mul(unit, y), scaleX: track('open') } },
    layers: [...banner(half + 0.46, color), ...strokes],
  }
}

function feedback(skin: SkinBuilder) {
  for (const drop of [false, true]) {
    const stacked = Object.fromEntries(TIMINGS.map(t => [t, skin.animation(`stack-${t}${drop ? '-drop' : ''}`, label(t.toUpperCase(), drop ? 0.28 : 0.19, 0.071, t === 'fast' ? '#FFB682' : '#97E5FF'))]))
    for (const kind of NOTE_KINDS) {
      if (kind.startsWith('drop') !== drop)
        continue
      const y = drop ? -0.28 : 0
      const judgement = Object.fromEntries(GRADES.map(grade => [grade, skin.bind(`${kind}:feedback:judgement:${grade}`, label(grade.toUpperCase(), y, 0.104, 'theme:200'))]))
      for (const grade of TIMED_GRADES) {
        for (const timing of TIMINGS) {
          const text = timing.toUpperCase()
          const color = timing === 'fast' ? '#FFB682' : '#97E5FF'
          skin.bind(`${kind}:feedback:timing:${grade}:${timing}`, label(text, y, 0.097, color))
          skin.bind(`${kind}:feedback:combined:${grade}:${timing}`, { layers: [{ source: { animation: judgement[grade]! } }, { source: { animation: stacked[timing]! } }] })
        }
      }
    }
  }
}

function banner(w: number, color: SkinColorBinding): Shape[] {
  return [
    { type: 'rect', x: -w - 0.4, y: -0.89, w: 2 * w + 0.8, h: 1.78, rx: 0.15, fill: ink, stroke: white, strokeWidth: 0.062 },
    { type: 'rect', x: -w - 0.31, y: -0.77, w: 0.25, h: 1.54, fill: color },
    { type: 'rect', x: w + 0.06, y: -0.77, w: 0.25, h: 1.54, fill: color },
  ]
}

function halo(): Shape[] {
  return around(4, () => ({ type: 'group', children: [dot(0.151, white, 0, -1.065), dot(0.087, 'theme:600', 0, -1.065)] }))
}

function station(r: number, fill: SkinColorBinding): Shape {
  return { type: 'rect', x: -r, y: -r, w: 2 * r, h: 2 * r, rx: 0.32 * r, fill }
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    return [
      { type: 'rect', x: -1, y: -0.18, w: 2, h: 0.36, rx: 0.14, fill: 'theme:500', stroke: white, strokeWidth: 0.044 },
      ...Array.from({ length: 5 }, (_, i): Shape => ({ type: 'rect', x: -0.81 + i * 0.35, y: -0.098, w: 0.22, h: 0.16, rx: 0.032, fill: kind === 'drop-click' ? white : ink })),
    ]
  }
  if (kind.endsWith('child'))
    return [dot(1, ink), dot(0.86, white), dot(0.63, 'theme:500'), dot(0.34, kind === 'drag-child' ? white : ink)]
  const layers: Shape[] = []
  if (kind === 'flick') {
    layers.push(...around(2, () => polygon([[0.61, -0.59], [1.4, 0], [0.61, 0.59], [0.95, 0]], white, ink, 0.08)))
    layers.push(station(0.72, ink), station(0.64, 'theme:500'), ...around(2, () => polygon([[0.06, -0.34], [0.47, 0], [0.06, 0.34], [0.21, 0]], white)))
  }
  else if (kind.endsWith('head')) {
    layers.push(dot(1, ink), dot(0.93, white), dot(0.82, 'theme:500'), arrow(kind))
  }
  else if (kind.endsWith('hold')) {
    layers.push(station(0.94, ink), station(0.87, white), station(0.77, 'theme:500'))
    // Interchange icons use connected pairs or a triangle of three stops.
    const n = kind === 'hold' ? 2 : 3
    layers.push(...around(n, () => ({ type: 'group', children: [
      { type: 'rect', x: -0.116, y: -0.4, w: 0.232, h: 0.45, fill: ink },
      dot(0.26, ink, 0, -0.395),
      dot(0.157, white, 0, -0.395),
    ] })))
  }
  else {
    layers.push(dot(1.03, ink), dot(0.96, white), dot(0.85, 'theme:500'), dot(0.58, ink), dot(0.48, white), { type: 'rect', x: -0.99, y: -0.18, w: 1.98, h: 0.36, fill: ink, rx: 0.052 }, { type: 'rect', x: -0.89, y: -0.065, w: 1.78, h: 0.13, fill: 'theme:300' })
  }
  return [{ type: 'group', transform: { y: track('arrive') }, children: layers }]
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.76), route: ramp(0, 0.78, 0.55) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.13 : 1 } },
    layers: around(perfect ? 8 : 4, () => ({ type: 'group', children: [
      { type: 'group', transform: { y: -0.64, scaleY: track('route') }, children: [
        { type: 'rect', x: -0.043, y: -1, w: 0.086, h: 1, fill: 'theme:300' },
      ] },
      { type: 'group', transform: { y: { add: [-0.64, mul(-1, track('route'))] } }, children: [dot(0.128, white), dot(0.07, 'theme:500')] },
    ] })),
  }
}

const breath: SkinTrack = { keys: [{ at: 0, value: 1 }, { at: 0.5, value: 1.09 }, { at: 1, value: 1 }] }

export function buildSkin() {
  const skin = new SkinBuilder('metro', 'Metro', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), arrive: ramp(-0.48, 0, 0.87) },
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
      skin.bind(`${kind}:active`, { tracks: { pulse: breath }, layers: [pose, { type: 'group', transform: { scale: mul(radius, track('pulse')) }, children: halo() }] })
      skin.bind(`${kind}:chainLink`, rail(false, true), { period: 0 })
    }
    if (kind === 'hold' || kind === 'long-hold') {
      skin.bind(`${kind}:body`, rail(kind === 'long-hold'))
      skin.bind(`${kind}:press`, { tracks: { lock: ramp(1, 0.87) }, properties: { transform: { scale: track('lock') } }, layers: [pose] })
      skin.bind(`${kind}:loopUnder`, {
        tracks: { spin: ramp(0, tau / 4) },
        properties: { transform: { scale: radius, rotate: track('spin') } },
        layers: halo(),
      })
      skin.bind(`${kind}:loopOver`, {
        tracks: { pulse: breath },
        properties: { transform: { scale: mul(radius, track('pulse')) } },
        layers: [...around(2, () => ({ type: 'rect', x: -0.16, y: -0.78, w: 0.32, h: 0.09, fill: white }))],
      })
      skin.bind(`${kind}:progress`, {
        tracks: { sweep: ramp(0, tau) },
        layers: [
          { type: 'circle', r: { input: 'progressR' }, stroke: ink, strokeWidth: { input: 'progressW' } },
          { type: 'arc', r: { input: 'progressR' }, start: 0, end: track('sweep'), stroke: 'theme:200', strokeWidth: { input: 'progressW' }, cap: 'round', when: { from: 0 } },
        ],
      })
    }
  }
  feedback(skin)
  return skin.build()
}

if (import.meta.url === `file://${argv[1]}`) {
  const skin = buildSkin()
  compileSkin(skin)
  writeFileSync(new URL('../src/metro.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
