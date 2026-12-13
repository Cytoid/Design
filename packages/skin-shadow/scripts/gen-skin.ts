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
const dot = (r: number, fill: SkinColorBinding, cx = 0, cy = 0): Shape => ({ type: 'circle', r, fill, cx, cy })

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
    return { layers: [line(0.028, 0.094, ink), line(-0.022, 0.06, yellow)] }
  const p = input('progress')
  return {
    properties: { opacity: input('appear'), ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}) },
    layers: [
      line(0.05, 0.26, ink),
      line(-0.06, 0.15, blue),
      line(-0.107, 0.055, white),
      { type: 'group', clip: { type: 'rect', x: mul(unit, -0.2), y: mul(top, p), w: mul(unit, 0.4), h: mul(span, p) }, children: [line(0.02, 0.32, red), line(0.12, 0.12, yellow)] },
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
  return [box(-w + 0.19, -0.65, w * 2, 1.68, ink), box(-w, -0.84, w * 2, 1.68, white), box(-w - 0.56, -0.84, 0.56, 1.68, color)]
}

// The silhouette is cast toward the lower right. Connect the tangents
// of circular faces so a raised disc reads as one extruded object.
function cast(r: number, d: SkinValue): Shape[] {
  const t = r / Math.SQRT2
  return [{ type: 'group', transform: { x: d, y: d }, children: [dot(r, ink)] }, { type: 'poly', closed: true, fill: ink, points: [
    { x: -t, y: t },
    { x: add(-t, d), y: add(t, d) },
    { x: add(t, d), y: add(-t, d) },
    { x: t, y: -t },
  ] }]
}

function face(kind: NoteKind, d: SkinValue): Shape[] {
  if (kind.startsWith('drop')) {
    return [polygon([[-1, 0.09], [0.9, -0.2], [1, -0.1], [1, 0.2], [-0.89, 0.2]], ink), box(-1, -0.2, 1.9, 0.3, kind === 'drop-click' ? red : blue), box(-1, -0.2, 0.5, 0.3, yellow), polygon([[0.6, 0.1], [0.9, -0.2], [0.9, 0.1]], white)]
  }
  if (kind.endsWith('child'))
    return [...cast(0.87, d), dot(0.87, kind === 'drag-child' ? yellow : red)]
  if (kind.endsWith('head'))
    return [...cast(0.94, d), dot(0.94, blue), arrow(kind)]
  if (kind === 'flick') {
    const pair = (fill: Color): Shape[] => [-1.2, 0].map(x => polygon([[x, -0.68], [x + 1.2, 0], [x, 0.68]], fill))
    return [{ type: 'group', transform: { x: d, y: d }, children: pair(ink) }, ...pair(yellow), polygon([[-1.2, -0.68], [0, 0], [-1.2, 0]], red), polygon([[0, 0], [1.2, 0], [0, 0.68]], blue)]
  }
  if (kind === 'click') {
    return [...cast(0.93, d), dot(0.93, red), { type: 'group', clip: { type: 'circle', r: 0.93 }, children: [
      box(-1, 0, 1, 1, blue),
      box(0, 0, 1, 1, yellow),
    ] }, dot(0.31, white, 0, -0.4)]
  }
  const long = kind === 'long-hold'
  return [
    { type: 'poly', fill: ink, closed: true, points: [
      { x: -0.9, y: -0.9 },
      { x: 0.9, y: -0.9 },
      { x: add(0.9, d), y: add(-0.9, d) },
      { x: add(0.9, d), y: add(0.9, d) },
      { x: add(-0.9, d), y: add(0.9, d) },
      { x: -0.9, y: 0.9 },
    ] },
    box(-0.9, -0.9, 1.8, 1.8, long ? yellow : blue),
    ...(long
      ? [box(-0.9, -0.9, 0.6, 1.8, red), box(-0.3, 0.3, 0.6, 0.6, red), box(-0.3, -0.9, 1.2, 0.6, blue), box(-0.3, -0.3, 0.6, 0.6, ink)]
      : [box(-0.9, 0, 1.8, 0.9, white), dot(0.49, ink)]),
  ]
}

function clear(drop: boolean, perfect: boolean): AnimationDraft {
  // A black square lifts away from a four-block poster along the light axis.
  return {
    tracks: { shift: ramp(0, 0.83, 0.61), fade: { keys: [{ at: 0, value: 1 }, { at: 0.28, value: 1 }, { at: 0.69, value: 0 }] } },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: drop ? 0.16 : 1 } },
    layers: [
      { type: 'group', transform: { x: track('shift'), y: track('shift') }, children: [box(-0.75, -0.75, 1.5, 1.5, ink)] },
      { type: 'group', transform: { x: mul(-1, track('shift')), y: mul(-1, track('shift')) }, children: [
        box(-0.75, -0.75, 0.75, 1.5, red),
        box(0, -0.75, 0.75, 0.75, blue),
        polygon([[0, 0.75], [0.75, 0], [0.75, 0.75]], yellow),
        ...(perfect ? [dot(0.26, white, -0.375, -0.375)] : []),
      ] },
    ],
  }
}

const pulse: SkinTrack = { keys: [{ at: 0, value: 0 }, { at: 0.5, value: 1 }, { at: 1, value: 0 }] }

export function buildSkin() {
  const skin = new SkinBuilder('shadow', 'Shadow')
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(`${kind}:enter`, {
      tracks: { fade: ramp(0, 1, 0.21), grow: ramp(0.55, 1, 0.8), offset: ramp(0.62, 0.18) },
      properties: drop ? { transform: { scale: radius } } : { opacity: track('fade'), transform: { scale: mul(radius, track('grow')) } },
      layers: face(kind, drop ? 0 : track('offset')),
    }, drop ? { period: 0 } : {})
    const pose = { source: { animation: enter, sample: { from: 1, to: 1 } } }
    skin.bind(`${kind}:exit`, {
      tracks: { fade: ramp(1, 0), offset: ramp(0.18, 0.87) },
      properties: { opacity: track('fade'), transform: { scale: radius } },
      layers: face(kind, drop ? 0 : track('offset')),
    })
    for (const grade of ['perfect', 'great', 'good', 'bad'])
      skin.bind(`${kind}:clear:${grade}`, clear(drop, grade === 'perfect'))
    if (kind.endsWith('head')) {
      skin.bind(`${kind}:active`, {
        tracks: { pulse },
        layers: [pose, { type: 'group', transform: { scale: radius }, children: [box(-0.34, 0.68, add(0.32, mul(0.36, track('pulse'))), 0.12, yellow)] }],
      })
      skin.bind(`${kind}:chainLink`, rail(false, true), { period: 0 })
    }
    if (kind === 'hold' || kind === 'long-hold') {
      skin.bind(`${kind}:body`, rail(kind === 'long-hold'))
      skin.bind(`${kind}:press`, {
        tracks: { offset: ramp(0.18, 0, 0.68) },
        properties: { transform: { scale: radius } },
        layers: face(kind, track('offset')),
      })
      skin.bind(`${kind}:loopUnder`, {
        tracks: { pulse },
        properties: { transform: { scale: radius } },
        layers: [box(-0.9, 0.9, 1.8, mul(0.15, track('pulse')), ink)],
      })
      skin.bind(`${kind}:loopOver`, {
        tracks: { pulse },
        properties: { transform: { scale: radius } },
        layers: [box(-0.9, 0.7, mul(1.8, track('pulse')), 0.2, yellow)],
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
  writeFileSync(new URL('../src/shadow.skin.json', import.meta.url), `${JSON.stringify(skin)}\n`)
}
