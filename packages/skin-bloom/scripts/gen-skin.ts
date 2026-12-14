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
    keys: [
      { at: 0, value: from },
      { at: end, value: to },
    ],
  }
}
function around(count: number, shape: (index: number) => Shape): Shape[] {
  return Array.from({ length: count }, (_, i) => ({
    type: 'group',
    transform: { rotate: (i * tau) / count },
    children: [shape(i)],
  }))
}

// Local coordinates are fractions of the visible note radius.
function polygon(points: number[][], fill: SkinColorBinding, stroke?: SkinColorBinding, strokeWidth = 0.04): Shape {
  return {
    type: 'poly',
    points: points.map(([x, y]) => ({ x, y })),
    closed: true,
    fill,
    ...(stroke ? { stroke, strokeWidth, join: 'round' } : {}),
  }
}
const input = (input: SkinInput): SkinValue => ({ input })
const mul = (...multiply: SkinValue[]): SkinValue => ({ multiply })
const unit = input('unit')
const dot = (r: number, fill: SkinColorBinding, cx = 0, cy = 0): Shape => ({ type: 'circle', r, fill, cx, cy })

function arrow(kind: NoteKind): Shape {
  return {
    type: 'group',
    transform: { rotate: input('heading') },
    children: [
      polygon(
        [
          [0, -0.69],
          [0.52, 0.48],
          [0, 0.23],
          [-0.52, 0.48],
        ],
        white,
        ink,
        0.065,
      ),
      ...(kind === 'click-drag-head' ? [dot(0.112, white, 0, 0.47)] : []),
    ],
  }
}

// Flatten quadratic curves at build time so every renderer uses the same
// contour for the live note and for its falling petals.
function blade(...segments: [number, number, number, number][]) {
  let x = 0
  let y = 0
  const points = [[0, 0]]
  for (const [cx, cy, endX, endY] of segments) {
    for (let i = 1; i <= 6; i++) {
      const t = i / 6
      const u = 1 - t
      const sample = (a: number, b: number, c: number) => Number((u * u * a + 2 * u * t * b + t * t * c).toFixed(5))
      points.push([sample(x, cx, endX), sample(y, cy, endY)])
    }
    x = endX
    y = endY
  }
  return points
}

const leaf = blade([-0.54, -0.3, 0.06, -1.06], [0.57, -0.26, 0, 0])
const lotus = blade([-0.56, -0.48, 0, -1.05], [0.56, -0.48, 0, 0])
const outlines: Record<NoteKind, number[][]> = {
  'click': blade([-0.69, -0.8, -0.16, -1.01], [-0.08, -1.03, 0, -0.87], [0.08, -1.03, 0.16, -1.01], [0.69, -0.8, 0, 0]),
  'hold': blade([-0.32, -0.72, 0.075, -1.06], [0.24, -0.82, 0, 0]),
  'long-hold': lotus,
  'drag-head': leaf,
  'drag-child': leaf,
  'click-drag-head': blade(
    [-0.55, -0.3, -0.3, -0.78],
    [-0.24, -1.05, -0.04, -0.96],
    [0.18, -1.18, 0.29, -0.93],
    [0.63, -0.86, 0.41, -0.58],
    [0.3, -0.26, 0, 0],
  ),
  'click-drag-child': blade([-0.49, -1.04, 0, -1.04], [0.49, -1.04, 0, 0]),
  'flick': blade([-0.54, -0.28, -0.47, -0.86], [-0.41, -1.31, 0.14, -1.05], [0.65, -0.74, 0, 0]),
  'drop-click': blade([-0.38, -0.98, -0.1, -1.07], [0.17, -1.05, 0.14, -0.71], [0.06, -0.24, 0, 0]),
  'drop-drag': blade([-0.31, -0.64, 0.17, -1.11], [0.23, -0.31, 0, 0]),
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
  // Sprout from fixed points, so clipping reveals the leaves without
  // sliding them along the stem as progress changes.
  const sprouts = Array.from({ length: chain ? 2 : 4 }, (_, i): Shape => {
    const side = i % 2 ? 1 : -1
    const y: SkinValue = { add: [top, mul(span, (i + 0.5) / (chain ? 2 : 4))] }
    return {
      type: 'group',
      transform: { y, rotate: side * 1.13, scale: mul(unit, chain ? 0.098 : 0.21) },
      children: [polygon(long ? lotus : leaf, chain ? stem : 'theme:300', 'theme:100', 0.058)],
    }
  })
  if (chain) {
    return {
      layers: [line(0, 0.084, ink), line(0, 0.052, stem), line(-0.01, 0.016, 'theme:100', [0.14, 0.04]), ...sprouts],
    }
  }
  const p = input('progress')
  return {
    properties: {
      opacity: input('appear'),
      ...(long ? { transform: { scaleX: { lerp: { from: 1, to: 0.12, progress: input('collapse') } } } } : {}),
    },
    layers: [
      line(0, 0.22, ink),
      line(0, 0.17, stem),
      line(-0.054, 0.025, 'theme:200', [0.14, 0.15]),
      line(0.054, 0.025, 'theme:200', [0.045, 0.078]),
      {
        type: 'group',
        clip: { type: 'rect', x: mul(unit, -0.27), y: mul(top, p), w: mul(unit, 0.54), h: mul(span, p) },
        children: [line(0, 0.17, 'theme:400'), line(0, 0.064, white, [0.063, 0.063]), ...sprouts],
      },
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
    glyph.strokes.forEach((path, i) =>
      strokes.push({
        type: 'poly',
        points: path.map(([a, b]) => ({ x: x + a, y: b - 0.5 })),
        closed: glyph.closed?.[i] ?? false,
        stroke: color,
        strokeWidth: 0.165,
        cap: 'round',
        join: 'round',
      }),
    )
    x += glyph.w + advance
  }
  return {
    tracks: {
      ...(word === 'MISS' ? { fall: ramp(-0.32, 0.45) } : {}),
      show: {
        keys: [
          { at: 0, value: 0 },
          { at: 0.1, value: 1 },
          { at: 0.62, value: 1 },
          { at: 0.93, value: 0 },
        ],
      },
      open: ramp(0.64, 1, 0.15),
    },
    properties: {
      opacity: track('show'),
      transform: { scale: mul(unit, size), y: mul(unit, y), scaleX: track('open') },
    },
    layers: [...banner(half + 0.46, color, word), ...strokes],
  }
}

function feedback(skin: SkinBuilder) {
  for (const drop of [false, true]) {
    const stacked = Object.fromEntries(
      TIMINGS.map(t => [
        t,
        skin.animation(
          `stack-${t}${drop ? '-drop' : ''}`,
          label(t.toUpperCase(), drop ? 0.28 : 0.19, 0.071, t === 'fast' ? '#FFB682' : '#97E5FF'),
        ),
      ]),
    )
    for (const kind of NOTE_KINDS) {
      if (kind.startsWith('drop') !== drop)
        continue
      const y = drop ? -0.28 : 0
      const judgement = Object.fromEntries(
        GRADES.map(grade => [
          grade,
          skin.bind(`${kind}:feedback:judgement:${grade}`, label(grade.toUpperCase(), y, 0.104, 'theme:200')),
        ]),
      )
      for (const grade of TIMED_GRADES) {
        for (const timing of TIMINGS) {
          const text = timing.toUpperCase()
          const color = timing === 'fast' ? '#FFB682' : '#97E5FF'
          skin.bind(`${kind}:feedback:timing:${grade}:${timing}`, label(text, y, 0.097, color))
          skin.bind(`${kind}:feedback:combined:${grade}:${timing}`, {
            layers: [{ source: { animation: judgement[grade]! } }, { source: { animation: stacked[timing]! } }],
          })
        }
      }
    }
  }
}

const pollen = '#FFCE56'

function banner(w: number, color: SkinColorBinding, word: string): Shape[] {
  const badge: Shape[] = [
    {
      type: 'rect',
      x: -w - 0.3,
      y: -0.83,
      w: 2 * w + 0.6,
      h: 1.66,
      rx: 0.81,
      fill: ink,
      stroke: color,
      strokeWidth: 0.044,
    },
  ]
  const mark = (side: number, children: Shape[]): Shape => ({
    type: 'group',
    transform: { x: side * (w + 0.21), scaleX: side },
    children,
  })
  if (word === 'MISS') {
    return [
      ...badge,
      mark(1, [
        {
          type: 'group',
          transform: { rotate: 2.36, scale: 0.85, y: track('fall') },
          children: [polygon(leaf, '#C78B54')],
        },
      ]),
    ]
  }
  const ornament: Shape[] = []
  if (word === 'PERFECT') {
    ornament.push(
      ...around(5, () => ({ type: 'group', transform: { scale: 0.54 }, children: [polygon(outlines.click, color)] })),
      dot(0.18, pollen),
    )
  }
  else if (word === 'GOOD') {
    ornament.push({
      type: 'group',
      transform: { rotate: 0.85, scale: 0.74 },
      children: [polygon(lotus, color, stem, 0.1)],
    })
  }
  else {
    ornament.push(
      { type: 'group', transform: { rotate: 0.96, scale: 0.92 }, children: [polygon(leaf, stem)] },
      dot(0.17, pollen),
    )
  }
  return [...badge, mark(1, ornament), mark(-1, ornament)]
}

function halo(): Shape[] {
  return around(4, () => ({
    type: 'group',
    transform: { y: -0.86, rotate: 0.93, scale: 0.45 },
    children: [polygon(leaf, stem, 'theme:100', 0.07)],
  }))
}

function silhouette(kind: NoteKind): Shape[] {
  const shape = outlines[kind]
  const petals = (count: number, inner = false) =>
    around(count, (i) => {
      const late = inner || (kind === 'hold' && i % 2 === 1)
      const fill = inner ? 'theme:200' : kind === 'long-hold' ? 'theme:600' : i % 2 ? 'theme:400' : 'theme:500'
      const vein = polygon(
        [
          [-0.078, -0.26],
          [0, -0.77],
          [0.078, -0.26],
        ],
        inner ? 'theme:400' : 'theme:200',
      )
      return {
        type: 'group',
        transform: { scaleX: track(late ? 'innerWidth' : 'width'), scaleY: track(late ? 'innerReach' : 'reach') },
        children: [
          polygon(shape, fill, white, inner ? 0.052 : 0.043),
          ...(kind === 'hold' || kind.endsWith('child') ? [] : [vein]),
        ],
      }
    })
  const mirror = (draw: (side: number) => Shape) => [-1, 1].map(draw)
  switch (kind) {
    case 'click':
      return [...petals(5), dot(0.31, ink), dot(0.245, pollen), ...around(5, () => dot(0.043, white, 0, -0.36))]
    case 'hold':
      return [
        ...petals(14),
        dot(0.575, white),
        dot(0.525, 'theme:800'),
        ...around(12, () => dot(0.063, 'theme:400', 0, -0.405)),
        dot(0.245, pollen),
      ]
    case 'long-hold':
      return [
        ...petals(6),
        { type: 'group', transform: { rotate: tau / 12, scale: 0.73 }, children: petals(6, true) },
        dot(0.32, ink),
        ...around(4, () => dot(0.103, pollen, 0, -0.16)),
      ]
    case 'click-drag-head':
      return [
        { type: 'group', transform: { rotate: track('twist') }, children: petals(5) },
        dot(0.57, 'theme:700'),
        arrow(kind),
      ]
    case 'drag-head':
      return [
        {
          type: 'group',
          transform: { rotate: input('heading') },
          children: mirror(side => ({
            type: 'group',
            transform: { rotate: mul(side, track('spread')), scaleX: mul(side, 1.5) },
            children: [polygon(leaf, 'theme:400', white, 0.055)],
          })),
        },
        dot(0.56, 'theme:700'),
        arrow(kind),
      ]
    case 'drag-child':
      return [{ type: 'group', transform: { rotate: 1.04, scaleX: 1.6 }, children: petals(2) }, dot(0.41, ink), dot(0.29, pollen)]
    case 'click-drag-child':
      return [
        ...around(7, () => ({
          type: 'group',
          transform: { scaleY: track('reach') },
          children: [polygon(shape, white, 'theme:600', 0.048)],
        })),
        dot(0.44, ink),
        dot(0.33, 'theme:400'),
      ]
    case 'flick':
      return [
        ...mirror(side => ({
          type: 'group',
          transform: { scaleX: side },
          children: [
            { type: 'group', transform: { rotate: track('wing') }, children: [polygon(shape, 'theme:400', white)] },
            {
              type: 'group',
              transform: { rotate: 2.41, scale: mul(0.8, track('reach')) },
              children: [polygon(shape, 'theme:600', white, 0.05)],
            },
            polygon(
              [
                [0.72, -0.34],
                [1.42, 0],
                [0.72, 0.34],
                [0.91, 0],
              ],
              white,
              ink,
              0.052,
            ),
          ],
        })),
        polygon(
          [
            [-0.71, 0],
            [0, -0.34],
            [0.71, 0],
            [0, 0.34],
          ],
          pollen,
          ink,
          0.075,
        ),
      ]
    case 'drop-click':
    case 'drop-drag': {
      // Preserve the classic bar proportions. Keep the botanical detail
      // inside the caps so the entire edge stays level with the scanline.
      const click = kind === 'drop-click'
      const h = 76.8 / (click ? 536 : 404)
      const core: Shape = { type: 'rect', x: -0.28, y: -0.052, w: 0.56, h: 0.104, rx: 0.052, fill: white }
      return [
        { type: 'rect', x: -1, y: -h, w: 2, h: 2 * h, rx: h, fill: white, stroke: ink, strokeWidth: 0.035 },
        { type: 'rect', x: -0.94, y: 0.045 - h, w: 1.88, h: 2 * (h - 0.045), rx: h - 0.045, fill: 'theme:500' },
        ...mirror(side => ({
          type: 'group',
          transform: { x: side * 0.44, rotate: side * Math.PI / 2, scale: 0.39 },
          children: [polygon(shape, 'theme:100')],
        })),
        ...(click ? [core] : []),
      ]
    }
  }
}

function burst(kind: NoteKind, perfect: boolean): AnimationDraft {
  return {
    tracks: {
      water: ramp(0.65, 1.84),
      fade: ramp(1, 0, 0.9),
      fly: ramp(-0.42, -1.58, 0.73),
      turn: ramp(0, 2.8),
      wilt: ramp(0.51, 0.06, 0.82),
    },
    properties: { opacity: track('fade'), transform: { scale: radius, scaleY: kind.startsWith('drop') ? 0.24 : 1 } },
    layers: [
      ...(kind === 'long-hold'
        ? [{ type: 'circle' as const, r: track('water'), stroke: 'theme:200' as const, strokeWidth: 0.05 }]
        : []),
      ...around(perfect ? 8 : 5, i => ({
        type: 'group',
        transform: { y: track('fly'), rotate: track('turn'), scale: track('wilt') },
        children: [
          polygon(outlines[kind], i % 2 ? 'theme:300' : 'theme:500', white, 0.044),
          dot(kind === 'hold' ? 0.22 : 0.108, pollen, 0.55, -0.53),
        ],
      })),
    ],
  }
}

const breath: SkinTrack = {
  keys: [
    { at: 0, value: 1 },
    { at: 0.5, value: 1.09 },
    { at: 1, value: 1 },
  ],
}

// Use approach fractions so the final fifth is still at every scroll speed.
// Short, broad petals read as a bud. Extend them before unfurling the edges.
function opening(kind: NoteKind): Record<string, SkinTrack> {
  const unfold = (from: number, to: number, start: number, end: number): SkinTrack => ({
    keys: [
      { at: start, value: from },
      { at: end, value: to, ease: { type: 'inOutSine' } },
    ],
  })
  const tracks: Record<string, SkinTrack> = {
    fade: ramp(0, 1, 0.14),
    grow: unfold(0.86, 1, 0, 0.56),
  }
  if (kind === 'drag-head')
    return { ...tracks, spread: unfold(0.72, 1.13, 0.08, 0.68) }

  tracks.reach = unfold(kind === 'hold' ? 0.76 : 0.68, 1, 0.05, 0.61)
  if (kind === 'flick')
    return { ...tracks, wing: unfold(0.6, 1.04, 0.06, 0.7) }
  if (kind === 'click-drag-child')
    return tracks

  tracks.width = unfold(kind === 'drag-child' ? 0.88 : 0.64, 1, 0.22, 0.74)
  if (kind === 'click-drag-head')
    tracks.twist = unfold(-0.25, 0, 0.08, 0.68)
  if (kind === 'hold' || kind === 'long-hold') {
    // Alternate sunflower rays and let the lotus open from the outside in.
    tracks.innerReach = unfold(kind === 'hold' ? 0.68 : 0.65, 1, 0.23, 0.74)
    tracks.innerWidth = unfold(0.57, 1, 0.34, 0.8)
  }
  return tracks
}

export function buildSkin() {
  const skin = new SkinBuilder('bloom', 'Bloom', {
    palette: { hue: tokens.hue, chroma: tokens.chroma, grade: tokens.grade },
    grades: tokens.grade,
  })
  for (const kind of NOTE_KINDS) {
    const drop = kind.startsWith('drop')
    const enter = skin.bind(
      `${kind}:enter`,
      {
        tracks: drop ? {} : opening(kind),
        properties: drop
          ? { transform: { scale: radius } }
          : { opacity: track('fade'), transform: { scale: { multiply: [radius, track('grow')] } } },
        layers: silhouette(kind),
      },
      drop ? { period: 0 } : {},
    )
    const pose = { source: { animation: enter, sample: { from: 1, to: 1 } } }
    skin.bind(`${kind}:exit`, {
      tracks: { fade: ramp(1, 0), release: ramp(1, drop ? 1 : 0.69) },
      isolate: true,
      properties: { opacity: track('fade'), transform: { scale: track('release') } },
      layers: [drop ? pose : { source: { animation: enter, sample: { from: 1, to: 0.36 } } }],
    })
    for (const grade of ['perfect', 'great', 'good', 'bad'])
      skin.bind(`${kind}:clear:${grade}`, burst(kind, grade === 'perfect'))
    if (kind.endsWith('head')) {
      skin.bind(`${kind}:active`, {
        tracks: { pulse: breath },
        layers: [pose, { type: 'group', transform: { scale: mul(radius, track('pulse')) }, children: halo() }],
      })
      skin.bind(`${kind}:chainLink`, rail(false, true), { period: 0 })
    }
    if (kind === 'hold' || kind === 'long-hold') {
      skin.bind(`${kind}:body`, rail(kind === 'long-hold'))
      skin.bind(`${kind}:press`, {
        tracks: { lock: ramp(1, 0.87) },
        properties: { transform: { scale: track('lock') } },
        layers: [pose],
      })
      skin.bind(`${kind}:loopUnder`, {
        tracks: { spin: ramp(0, tau / 4) },
        properties: { transform: { scale: radius, rotate: track('spin') } },
        layers: halo(),
      })
      skin.bind(`${kind}:loopOver`, {
        tracks: { pulse: breath },
        properties: { transform: { scale: mul(radius, track('pulse')) } },
        layers:
          kind === 'hold'
            ? around(12, () => dot(0.045, pollen, 0, -0.4))
            : around(6, () => ({
                type: 'group',
                transform: { y: -0.33, scale: 0.24 },
                children: [polygon(lotus, 'theme:100')],
              })),
      })
      skin.bind(`${kind}:progress`, {
        tracks: { sweep: ramp(0, tau) },
        layers: [
          { type: 'circle', r: { input: 'progressR' }, stroke: ink, strokeWidth: { input: 'progressW' } },
          ...around(12, i => ({
            type: 'group',
            when: { from: (i + 1) / 12 },
            transform: {
              y: mul(-1, kind === 'hold' ? 0.352 : 1.38, radius),
              scale: mul(radius, kind === 'hold' ? 0.06 : 0.21),
            },
            children: kind === 'hold' ? [dot(1, white)] : [polygon(lotus, white)],
          })),
          {
            type: 'arc',
            r: { input: 'progressR' },
            start: 0,
            end: track('sweep'),
            stroke: 'theme:200',
            strokeWidth: { input: 'progressW' },
            cap: 'round',
            when: { from: 0 },
          },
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
