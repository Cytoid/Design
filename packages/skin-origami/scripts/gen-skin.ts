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
    return { layers: [line(0, 0.086, ink), line(0, 0.055, 'theme:300'), line(0, 0.02, white, [0.09, 0.035])] }
  const p = input('progress')
  return {
    properties: { opacity: input('appear'), ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}) },
    layers: [
      line(0, 0.28, ink),
      line(0, 0.24, 'theme:700'),
      line(-0.065, 0.11, 'theme:500'),
      line(0, 0.018, white, [0.08, 0.05]),
      { type: 'group', clip: { type: 'rect', x: mul(unit, -0.2), y: mul(top, p), w: mul(unit, 0.4), h: mul(span, p) }, children: [line(0, 0.24, 'theme:300'), line(0.065, 0.11, 'theme:500'), line(0, 0.022, white)] },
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
  return [polygon([[-w, -0.88], [w + 0.34, -0.88], [w, 0.88], [-w - 0.34, 0.88]], ink, color, 0.068), ...around(2, () => polygon([[w, -0.88], [w + 0.96, -0.55], [w, 0.79]], color))]
}

function halo(): Shape[] {
  return around(4, () => polygon([[-0.32, -0.91], [0.04, -1.22], [0.34, -0.94], [0, -1.04]], 'theme:200', ink))
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    return [polygon([[-1, -0.17], [1, -0.17], [0.67, 0.16], [-0.67, 0.16]], 'theme:400', ink, 0.06), polygon([[-1, -0.17], [-0.53, -0.17], [-0.67, 0.16]], white), polygon([[1, -0.17], [0.53, -0.17], [0.67, 0.16]], white), polygon([[-0.35, -0.17], [0.35, -0.17], [0, 0.16]], kind === 'drop-click' ? white : ink)]
  }
  const child = kind.endsWith('child')
  const flick = kind === 'flick'
  const held = kind.endsWith('hold')
  const head = kind.endsWith('head')
  const sides = child ? 4 : held ? 8 : 6
  const layers: Shape[] = []
  if (flick) {
    layers.push(...around(2, () => polygon([[0, -0.5], [1.39, 0], [0, 0.5], [0.76, 0]], white, ink, 0.055)))
  }
  const corners = Array.from({ length: sides }, (_, i) => [Math.sin(i * tau / sides), -Math.cos(i * tau / sides)])
  layers.push(polygon(corners, white, ink, 0.105))
  // A raised ridge runs from the hub to an off-centre point on each edge.
  const angle = tau / sides
  const a = [0, -0.91]
  const b = [Math.sin(angle) * 0.91, -Math.cos(angle) * 0.91]
  const crease = [0.27 * b[0], 0.73 * a[1] + 0.27 * b[1]]
  layers.push(...around(sides, i => ({ type: 'group', children: [
    polygon([[0, 0], a, crease], white),
    polygon([[0, 0], crease, b], i % 2 ? 'theme:500' : 'theme:300'),
    polygon([[0, 0], b, [b[0] * 0.86, b[1] * 0.86 - 0.12]], 'theme:700'),
  ] })))
  if (head)
    layers.push(arrow(kind))
  if (held) {
    layers.push(dot(0.51, ink))
    layers.push(kind === 'hold' ? dot(0.29, white) : polygon([[0, -0.4], [0.4, 0], [0, 0.4], [-0.4, 0]], white))
  }
  if (flick)
    layers.push(polygon([[-0.52, 0], [0, -0.26], [0.52, 0], [0, 0.26]], ink))
  if (child && kind === 'click-drag-child')
    layers.push(dot(0.31, ink))
  return [{ type: 'group', transform: { scaleX: track('unfold') }, children: layers }]
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.8), fly: ramp(-0.55, -1.78, 0.7), tilt: ramp(0, 2.5), fold: ramp(1, 0.02, 0.75) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.18 : 1 } },
    layers: around(perfect ? 8 : 4, () => ({ type: 'group', transform: { y: track('fly'), rotate: track('tilt'), scaleX: track('fold') }, children: [
      polygon([[-0.28, 0.2], [0, -0.39], [0, 0.09]], white),
      polygon([[0, 0.09], [0, -0.39], [0.24, 0.21]], 'theme:300'),
    ] })),
  }
}

const breath: SkinTrack = { keys: [{ at: 0, value: 1 }, { at: 0.5, value: 1.09 }, { at: 1, value: 1 }] }

export function buildSkin() {
  const skin = new SkinBuilder('origami', 'Origami', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), unfold: ramp(0.13, 1, 0.93) },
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
        layers: [...around(4, () => polygon([[-0.12, -0.85], [0, -0.7], [0.12, -0.85]], white))],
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
  writeFileSync(new URL('../src/origami.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
