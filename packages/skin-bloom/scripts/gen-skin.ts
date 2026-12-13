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
const stem = '#388873'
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
    return { layers: [line(0, 0.084, ink), line(0, 0.052, stem), line(-0.01, 0.016, 'theme:100', [0.14, 0.04])] }
  const p = input('progress')
  return {
    properties: { opacity: input('appear'), ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}) },
    layers: [
      line(0, 0.22, ink),
      line(0, 0.17, stem),
      line(-0.054, 0.025, 'theme:200', [0.14, 0.15]),
      line(0.054, 0.025, 'theme:200', [0.045, 0.078]),
      { type: 'group', clip: { type: 'rect', x: mul(unit, -0.2), y: mul(top, p), w: mul(unit, 0.4), h: mul(span, p) }, children: [line(0, 0.17, 'theme:400'), line(0, 0.064, white, [0.063, 0.063])] },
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

const pollen = '#FFCE56'

function banner(w: number, color: SkinColorBinding): Shape[] {
  return [{ type: 'rect', x: -w - 0.3, y: -0.83, w: 2 * w + 0.6, h: 1.66, rx: 0.81, fill: ink, stroke: color, strokeWidth: 0.044 }, ...around(2, () => ({ type: 'group', transform: { x: w + 0.22 }, children: [
    polygon([[0, 0], [0.18, -0.51], [0.83, -0.71], [0.58, -0.18]], stem),
    dot(0.21, pollen),
  ] }))]
}

function petal(fill: SkinColorBinding): Shape {
  return polygon([[0, -0.06], [-0.24, -0.36], [-0.34, -0.67], [-0.29, -0.88], [-0.14, -1], [0, -0.92], [0.14, -1], [0.29, -0.88], [0.34, -0.67], [0.24, -0.36]], fill, white, 0.055)
}

function halo(): Shape[] {
  return around(6, () => polygon([[-0.24, -0.83], [-0.15, -1.07], [0.15, -1.21], [0.13, -0.98], [0, -0.85]], stem, 'theme:100', 0.036))
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    return [
      ...around(2, () => polygon([[0, 0], [0.4, -0.18], [1, -0.1], [0.64, 0.14], [0.26, 0.13]], 'theme:400', white, 0.042)),
      dot(0.21, ink),
      dot(0.155, kind === 'drop-click' ? pollen : white),
    ]
  }
  const child = kind.endsWith('child')
  const flick = kind === 'flick'
  const held = kind.endsWith('hold')
  const count = child ? 4 : held ? 8 : flick ? 4 : 5
  const layers: Shape[] = [dot(0.84, ink)]
  if (flick)
    layers.push(...around(2, () => polygon([[0.5, -0.48], [1.39, 0], [0.5, 0.48], [0.87, 0]], white, ink, 0.06)))
  layers.push(...around(count, i => ({ type: 'group', transform: { scaleX: track('open') }, children: [
    petal(i % 2 ? 'theme:400' : 'theme:500'),
    polygon([[-0.11, -0.41], [0, -0.84], [0.11, -0.41], [0, -0.2]], 'theme:200'),
  ] })))
  if (kind.endsWith('head')) {
    layers.push(dot(0.53, 'theme:700'), arrow(kind))
  }
  else if (held) {
    layers.push(dot(0.56, white), dot(0.49, 'theme:800'))
    if (kind === 'hold')
      layers.push(dot(0.28, pollen))
    else layers.push(...around(4, () => dot(0.148, pollen, 0, -0.25)))
  }
  else if (flick) {
    layers.push(polygon([[-0.59, 0], [0, -0.29], [0.59, 0], [0, 0.29]], pollen, ink, 0.066))
  }
  else {
    layers.push(dot(0.36, ink), dot(0.28, kind === 'click-drag-child' ? white : pollen))
  }
  return layers
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.9), fly: ramp(-0.42, -1.58, 0.73), turn: ramp(0, 2.8), wilt: ramp(0.51, 0.06, 0.82) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.16 : 1 } },
    layers: around(perfect ? 8 : 5, i => ({ type: 'group', transform: { y: track('fly'), rotate: track('turn'), scale: track('wilt') }, children: [
      petal(i % 2 ? 'theme:300' : 'theme:500'),
      dot(0.123, pollen, 0.55, -0.53),
    ] })),
  }
}

const breath: SkinTrack = { keys: [{ at: 0, value: 1 }, { at: 0.5, value: 1.09 }, { at: 1, value: 1 }] }

export function buildSkin() {
  const skin = new SkinBuilder('bloom', 'Bloom', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), open: { keys: [{ at: 0, value: 0.15 }, { at: 0.7, value: 0.88 }, { at: 0.94, value: 1 }] } },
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
        tracks: { spin: ramp(0, tau / 6) },
        properties: { transform: { scale: radius, rotate: track('spin') } },
        layers: halo(),
      })
      skin.bind(`${kind}:loopOver`, {
        tracks: { pulse: breath },
        properties: { transform: { scale: mul(radius, track('pulse')) } },
        layers: [...around(6, () => dot(0.052, pollen, 0, -0.69))],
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
  writeFileSync(new URL('../src/bloom.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
