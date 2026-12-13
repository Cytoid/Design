import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { NoteKind, SkinColorBinding, SkinInput, SkinTrack, SkinValue } from '@cytoid/notes'
import { writeFileSync } from 'node:fs'
import { argv } from 'node:process'
import { SkinBuilder } from '@cytoid/design-tools/authoring'
import { compileSkin, GRADES, NOTE_KINDS, TIMED_GRADES, TIMINGS } from '@cytoid/notes'
import { GLYPHS } from '../../skin-flat/src/glyphs'

import { tokens } from '../../skin-flat/src/tokens'

const tau = 2 * Math.PI
const ink = '#100F19'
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
    return { layers: [line(0, 0.085, ink), line(-0.012, 0.034, white), line(0.027, 0.014, 'theme:300', [0.11, 0.03, 0.045, 0.016])] }
  const p = input('progress')
  return {
    properties: { opacity: input('appear'), ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}) },
    layers: [
      line(0, 0.25, ink),
      line(-0.07, 0.067, 'theme:600'),
      line(0.072, 0.019, 'theme:300', [0.26, 0.04]),
      line(-0.13, 0.012, white, [0.09, 0.02]),
      { type: 'group', clip: { type: 'rect', x: mul(unit, -0.2), y: mul(top, p), w: mul(unit, 0.4), h: mul(span, p) }, children: [line(0, 0.21, 'theme:300'), line(-0.058, 0.026, white), line(0.078, 0.014, ink, [0.14, 0.021])] },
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

const paper = '#FFF4DC'
const seal = '#EC4334'

function banner(w: number, color: SkinColorBinding): Shape[] {
  return [polygon([[-w - 0.4, -0.77], [w + 0.3, -0.91], [w, 0.82], [-w - 0.16, 0.91]], ink), polygon([[-w - 0.41, 1], [w + 0.33, 0.78], [w - 0.2, 0.97]], color), { type: 'rect', x: w + 0.1, y: -0.61, w: 0.77, h: 0.77, fill: seal }, { type: 'rect', x: w + 0.27, y: -0.44, w: 0.41, h: 0.41, stroke: paper, strokeWidth: 0.08 }]
}

// Quantize computed coordinates to avoid platform-specific last digits in JSON.
function coordinate(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

// Two uneven contours taper together near the dry end of the brush.
function brush(r: number, width: number, fill: SkinColorBinding, sweep: number): Shape {
  const edge = (sign: number) => Array.from({ length: 38 }, (_, i) => {
    const p = i / 37
    const a = -1.1 + p * sweep
    const distance = r + sign * width * (1 - p * 0.88) * (1 + 0.11 * Math.sin(17 * i)) + 0.014 * Math.cos(4 * i)
    return [coordinate(Math.sin(a) * distance), coordinate(-Math.cos(a) * distance)]
  })
  return polygon([...edge(1), ...edge(-1).reverse()], fill)
}

function halo(): Shape[] {
  return around(3, () => ({ type: 'group', children: [brush(1.06, 0.076, 'theme:100', 1.72), dot(0.064, white, 0.81, -0.68)] }))
}

function silhouette(kind: NoteKind): Shape[] {
  if (kind.startsWith('drop')) {
    return [polygon([[-1, 0.12], [-0.78, -0.13], [0.91, -0.15], [0.74, -0.07], [1, -0.05], [0.75, 0.12], [-0.7, 0.18]], paper, ink, 0.068), polygon([[-0.92, 0.1], [-0.65, -0.06], [0.81, -0.11], [0.46, 0.09]], 'theme:500'), { type: 'rect', x: 0.43, y: -0.17, w: 0.3, h: 0.3, fill: kind === 'drop-click' ? seal : ink }]
  }
  if (kind.endsWith('child'))
    return [dot(0.98, ink), dot(0.78, 'theme:400'), brush(0.74, 0.2, paper, 5.6), dot(0.31, kind === 'drag-child' ? ink : paper)]
  const held = kind.endsWith('hold')
  const flick = kind === 'flick'
  const head = kind.endsWith('head')
  const layers: Shape[] = [dot(1.03, ink), dot(0.77, 'theme:500'), { type: 'group', transform: { rotate: track('angle') }, children: [
    brush(0.83, 0.205, paper, 6.05),
    brush(0.98, 0.047, white, 5.12),
    brush(0.66, 0.055, ink, 4.8),
    dot(0.09, paper, -0.89, -0.63),
    dot(0.05, paper, -0.68, -0.84),
  ] }]
  if (head) {
    layers.push(arrow(kind))
  }
  else if (flick) {
    layers.push(...around(2, () => polygon([[0.48, -0.44], [1.42, -0.05], [0.5, 0.48], [0.83, 0], [0.33, -0.3]], paper, ink, 0.055)))
    layers.push(polygon([[-0.49, 0.13], [-0.3, -0.05], [0.54, -0.14], [0.31, 0.1]], ink))
  }
  else if (held) {
    layers.push(dot(0.52, ink), brush(0.42, 0.087, paper, 6.17))
    if (kind === 'hold')
      layers.push(dot(0.2, paper))
    else layers.push({ type: 'rect', x: -0.21, y: -0.21, w: 0.42, h: 0.42, fill: seal, stroke: paper, strokeWidth: 0.05 })
  }
  else {
    layers.push(brush(0.28, 0.2, ink, 5.2), dot(0.105, ink, 0.38, -0.29), { type: 'rect', x: 0.43, y: 0.42, w: 0.36, h: 0.36, fill: seal, stroke: paper, strokeWidth: 0.035 })
  }
  return layers
}

function burst(drop: boolean, perfect: boolean): AnimationDraft {
  return {
    tracks: { fade: ramp(1, 0, 0.77), fly: ramp(-0.64, -1.72, 0.6), shrink: ramp(1, 0.04, 0.72) },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.16 : 1 } },
    layers: around(perfect ? 9 : 5, i => ({ type: 'group', transform: { y: track('fly'), scale: track('shrink') }, children: [
      dot(coordinate(0.15 + 0.054 * Math.sin(i * 7)), 'theme:300', 0, coordinate(0.18 * Math.sin(i * 9))),
      dot(0.058, paper, 0.11, -0.3),
      dot(0.035, 'theme:400', -0.12, -0.42),
      polygon([[-0.11, 0], [0.11, 0], [0, 0.48]], 'theme:300'),
    ] })),
  }
}

const breath: SkinTrack = { keys: [{ at: 0, value: 1 }, { at: 0.5, value: 1.09 }, { at: 1, value: 1 }] }

export function buildSkin() {
  const skin = new SkinBuilder('ink', 'Ink', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.29), grow: ramp(0.52, 1, 0.88), angle: ramp(-1.25, 0, 0.89) },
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
        tracks: { spin: ramp(0, tau / 3) },
        properties: { transform: { scale: radius, rotate: track('spin') } },
        layers: halo(),
      })
      skin.bind(`${kind}:loopOver`, {
        tracks: { pulse: breath },
        properties: { transform: { scale: mul(radius, track('pulse')) } },
        layers: [...around(3, () => dot(0.067, white, 0, -0.78))],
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
  writeFileSync(new URL('../src/ink.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
