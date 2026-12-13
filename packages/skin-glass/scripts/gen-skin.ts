import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { NoteKind, SkinColorBinding, SkinInput, SkinTrack, SkinValue } from '@cytoid/notes'
import { writeFileSync } from 'node:fs'
import { argv } from 'node:process'
import { SkinBuilder } from '@cytoid/design-tools/authoring'
import { compileSkin, GRADES, NOTE_KINDS, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
import { GLYPHS } from '../../skin-flat/src/glyphs'

// Poster inks stay constant across charts. All face geometry uses the note radius.
const ink = '#0B0A12'
const white = '#F0EFEB'
const red = '#D83B32'
const blue = '#15569D'
const yellow = '#F5BC00'
const green = '#087856'
const violet = '#503377'
const orange = '#F16A1D'
type Color = SkinColorBinding
const box = (x: SkinValue, y: SkinValue, w: SkinValue, h: SkinValue, fill: Color): Shape => ({ type: 'rect', x, y, w, h, fill })
const add = (...add: SkinValue[]): SkinValue => ({ add })
const radius: SkinValue = { input: 'R' }
const track = (track: string): SkinValue => ({ track })
function ramp(from: number, to: number, end = 1): SkinTrack {
  return {
    keys: [{ at: 0, value: from }, { at: end, value: to }],
  }
}
function polygon(points: number[][], fill: Color): Shape {
  return { type: 'poly', points: points.map(([x, y]) => ({ x, y })), closed: true, fill }
}

const input = (input: SkinInput): SkinValue => ({ input })
const mul = (...multiply: SkinValue[]): SkinValue => ({ multiply })
const unit = input('unit')
const dot = (r: number, fill: Color): Shape => ({ type: 'circle', r, fill })

function arrow(kind: NoteKind): Shape {
  return { type: 'group', transform: { rotate: input('heading') }, children: [
    polygon([[0, -0.58], [0.55, 0.21], [-0.55, 0.21]], white),
    ...(kind === 'click-drag-head' ? [box(-0.42, 0.31, 0.84, 0.14, white)] : []),
  ] }
}

// Both hold types paint outward from the head. Clip the completed strip
// to the exact live front so that its pattern stays fixed during the fill.
function rail(long: boolean, chain = false): AnimationDraft {
  const top = long ? mul(-1, input('top')) : 0
  const end = input(long ? 'bottom' : 'length')
  const span: SkinValue = { add: [end, mul(-1, top)] }
  const line = (x: number, width: number, color: Color): Shape => ({
    type: 'line',
    x1: mul(unit, x),
    x2: mul(unit, x),
    y1: top,
    y2: end,
    stroke: color,
    strokeWidth: mul(unit, width),
    cap: 'butt',

  })
  if (chain)
    return { layers: [line(-0.023, 0.074, blue), line(0.023, 0.074, yellow), line(0, 0.028, green)] }
  const p = input('progress')
  return {
    properties: { opacity: input('appear'), ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}) },
    layers: [
      line(-0.057, 0.18, red),
      line(0.057, 0.18, blue),
      line(0, 0.066, violet),
      { type: 'group', clip: { type: 'rect', x: mul(unit, -0.2), y: mul(top, p), w: mul(unit, 0.4), h: mul(span, p) }, children: [line(-0.057, 0.18, yellow), line(0.057, 0.18, blue), line(0, 0.066, green)] },
    ],
  }
}

// Author the label in cap-height units. Reuse glyph outlines, with a
// dedicated backdrop and motion shared by judgement and timing slots.
function label(word: string, y: number, size: number, color: SkinColorBinding): AnimationDraft {
  const letters = [...word].map(c => GLYPHS[c]!)
  const advance = 0.42
  const half = (letters.reduce((n, g) => n + g.w + advance, 0) - advance) / 2
  let x = -half
  const strokes: Shape[] = []
  for (const glyph of letters) {
    glyph.strokes.forEach((path, i) => strokes.push({
      type: 'poly',
      points: path.map(([a, b]) => ({ x: x + a, y: b - 0.5 })),
      closed: glyph.closed?.[i] ?? false,
      stroke: ink,
      strokeWidth: 0.21,
      cap: 'square',
      join: 'miter',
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
    const stacked = Object.fromEntries(TIMINGS.map(t => [t, skin.animation(`stack-${t}${drop ? '-drop' : ''}`, label(t.toUpperCase(), drop ? 0.28 : 0.21, 0.071, t === 'fast' ? red : blue))]))
    for (const kind of NOTE_KINDS) {
      if (kind.startsWith('drop') !== drop)
        continue
      const y = drop ? -0.28 : 0
      const judgement = Object.fromEntries(GRADES.map(grade => [grade, skin.bind(`${kind}:feedback:judgement:${grade}`, label(grade.toUpperCase(), y, 0.104, grade === 'perfect' ? yellow : grade === 'great' ? blue : grade === 'good' ? red : ink))]))
      for (const grade of TIMED_GRADES) {
        for (const timing of TIMINGS) {
          const text = timing.toUpperCase()
          const color = timing === 'fast' ? red : blue
          skin.bind(`${kind}:feedback:timing:${grade}:${timing}`, label(text, y, 0.097, color))
          skin.bind(`${kind}:feedback:combined:${grade}:${timing}`, { layers: [{ source: { animation: judgement[grade]! } }, { source: { animation: stacked[timing]! } }] })
        }
      }
    }
  }
}

function banner(w: number, color: Color): Shape[] {
  return [box(-w - 0.47, -0.86, w * 2 + 0.94, 1.72, white), box(-w - 0.78, -0.63, 0.65, 1.26, color), box(-w - 0.47, -0.63, 0.34, 1.26, ink), box(w + 0.16, -0.86, 0.31, 1.72, blue)]
}

// Use an explicit overlap ink so that the same intersection survives
// even on a dark or highly saturated stage. Only the outer panes transmit.
function pane(shape: Shape): Shape {
  return { type: 'group', opacity: 0.91, children: [shape] }
}

function lens(r: number, d: SkinValue, left: Color, right: Color, mix: Color): Shape[] {
  const a: Shape = { type: 'circle', cx: mul(-1, d), r, fill: left }
  const b: Shape = { type: 'circle', cx: d, r, fill: right }
  return [pane(a), pane(b), { type: 'group', clip: { type: 'circle', cx: d, r }, children: [{ ...a, fill: mix }] }]
}

// A square pair on the diagonal has a square intersection of side 2(r-d).
function panes(d: SkinValue, long: boolean): Shape[] {
  const low = add(-0.71, d)
  const high = add(-0.71, mul(-1, d))
  const width = add(1.42, mul(-2, d))
  const layers: Shape[] = [
    pane(box(high, high, 1.42, 1.42, long ? yellow : red)),
    pane(box(low, low, 1.42, 1.42, blue)),
    { ...box(low, low, width, width, long ? green : violet), when: { track: 'offset', until: 0.71 } },
  ]
  if (long) {
    layers.push(box(-0.71, 0, 1.42, 0.25, ink), box(-0.71, 0, 0.36, 0.25, red), box(0.35, 0, 0.36, 0.25, white))
  }
  else {
    layers.push(dot(0.27, white))
  }
  return layers
}

function face(kind: NoteKind, d: SkinValue): Shape[] {
  if (kind.startsWith('drop')) {
    const tap = kind === 'drop-click'
    return [pane(box(-1, -0.19, 1.34, 0.28, tap ? red : blue)), pane(box(-0.34, -0.09, 1.34, 0.28, yellow)), box(-0.34, -0.09, 0.68, 0.18, tap ? orange : green)]
  }
  if (kind.endsWith('hold'))
    return panes(d, kind === 'long-hold')
  if (kind === 'flick') {
    // Translate equal chevrons horizontally. Their shared area is
    // itself a triangle with its tip anchored to the first pane.
    const shift = mul(-1.8, d)
    const tip = add(0.75, shift)
    const base = add(-0.75, mul(1.8, d))
    const h = add(0.75, shift)
    const wedge = polygon([[-0.75, -0.75], [0.75, 0], [-0.75, 0.75]], yellow)
    return [
      { type: 'group', transform: { x: shift }, children: [pane(wedge)] },
      { type: 'group', transform: { x: mul(-1, shift) }, children: [pane(polygon([[-0.75, -0.75], [0.75, 0], [-0.75, 0.75]], red))] },
      { type: 'poly', closed: true, fill: orange, points: [{ x: base, y: mul(-1, h) }, { x: tip, y: 0 }, { x: base, y: h }], when: { track: 'offset', until: 0.75 / 1.8 } },
    ]
  }
  if (kind.endsWith('child'))
    return kind === 'drag-child' ? lens(0.75, d, blue, yellow, green) : lens(0.75, d, red, blue, violet)
  if (kind.endsWith('head'))
    return [...lens(0.77, d, blue, yellow, green), arrow(kind)]
  return lens(0.81, d, red, yellow, orange)
}

function clear(drop: boolean, perfect: boolean): AnimationDraft {
  // Slide intact color planes along the horizontal and vertical grid lines.
  return {
    tracks: { split: ramp(0, 0.97, 0.69), fade: { keys: [{ at: 0, value: 1 }, { at: 0.23, value: 1 }, { at: 0.77, value: 0 }] } },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.15 : 1 } },
    layers: [
      { type: 'group', transform: { x: mul(-1, track('split')) }, children: [
        { type: 'group', clip: { type: 'rect', x: -0.79, y: -0.79, w: 0.79, h: 1.58 }, children: [dot(0.79, red)] },
      ] },
      { type: 'group', transform: { y: mul(-1, track('split')) }, children: [box(0, -0.79, 0.79, 0.79, yellow)] },
      { type: 'group', transform: { x: track('split') }, children: [polygon([[0, 0.79], [0.79, 0], [0.79, 0.79]], blue)] },
      ...(perfect ? [box(-0.17, -0.17, 0.34, 0.34, green)] : []),
    ],
  }
}

const pulse: SkinTrack = { keys: [{ at: 0, value: 0 }, { at: 0.5, value: 1 }, { at: 1, value: 0 }] }

export function buildSkin() {
  const skin = new SkinBuilder('glass', 'Glass')
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.21), grow: ramp(0.55, 1, 0.8), offset: ramp(0.66, 0.28) },
      properties: drop ? { transform: { scale: radius } } : { opacity: track('fade'), transform: { scale: mul(radius, track('grow')) } },
      layers: face(kind, drop ? 0 : track('offset')),
    }, drop ? { period: 0 } : {})
    const pose = { source: { animation: enter, sample: { from: 1, to: 1 } } }
    skin.bind(`${kind}:exit`, {
      tracks: { fade: ramp(1, 0), offset: ramp(0.28, 1.12) },
      properties: { opacity: track('fade'), transform: { scale: radius } },
      layers: face(kind, drop ? 0 : track('offset')),
    })
    for (const grade of ['perfect', 'great', 'good', 'bad'])
      skin.bind(`${kind}:clear:${grade}`, clear(drop, grade === 'perfect'))
    if (kind.endsWith('head')) {
      skin.bind(`${kind}:active`, {
        tracks: { pulse },
        layers: [pose, { type: 'group', transform: { scale: radius }, children: [box(add(-0.38, mul(0.38, track('pulse'))), 0.56, 0.38, 0.1, yellow)] }],
      })
      skin.bind(`${kind}:chainLink`, rail(false, true), { period: 0 })
    }
    if (kind === 'hold' || kind === 'long-hold') {
      skin.bind(`${kind}:body`, rail(kind === 'long-hold'))
      skin.bind(`${kind}:press`, {
        tracks: { offset: ramp(0.28, 0.18, 0.8) },
        properties: { transform: { scale: radius } },
        layers: face(kind, track('offset')),
      })
      skin.bind(`${kind}:loopUnder`, {
        tracks: { pulse },
        properties: { transform: { scale: radius } },
        layers: [box(add(-1.04, mul(0.23, track('pulse'))), -0.19, 1.85, 0.38, blue)],
      })
      skin.bind(`${kind}:loopOver`, {
        tracks: { pulse },
        properties: { transform: { scale: radius } },
        layers: [box(add(-0.45, mul(0.47, track('pulse'))), 0.38, 0.43, 0.13, white)],
      })
      // A straight registration bar leaves the corners of the hold visible.
      skin.bind(`${kind}:progress`, {
        tracks: { width: ramp(0, 1.8) },
        properties: { transform: { scale: radius } },
        layers: [box(-0.9, -1.18, 1.8, 0.16, ink), box(-0.9, -1.18, track('width'), 0.16, yellow)],
      })
    }
  }
  feedback(skin)
  return skin.build()
}

if (import.meta.url === `file://${argv[1]}`) {
  const skin = buildSkin()
  compileSkin(skin)
  writeFileSync(new URL('../src/glass.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
