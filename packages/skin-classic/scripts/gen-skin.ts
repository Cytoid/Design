/**
 * Deterministic schema v2 authoring generator for the Official Classic Cytoid skin.
 *
 * Every proportion, timing curve, and color slot is transcribed from Cytoid's
 * Classic C# renderers (`Assets/Scripts/Game/Notes/Classic/` & `Drop/`),
 * `EffectController.cs`, `FlatFXParticle.cs`, `ProgressRing.shader`, Unity
 * prefabs (`Assets/StaticResources/Prefabs/Game/`), and measured sprite alpha
 * contours (`Assets/StaticResources/Sprites/Game/Classic/`).
 */
import type { AnimationDraft, Shape } from '@cytoid/design-tools/authoring'
import type { SkinColorBinding as Color, SkinEase as Ease, SkinGate as Gate, SkinInput as Input, Skin, SkinTime as Time, SkinTrack as Track, SkinValue as Value } from '@cytoid/notes'
import type { ClassicSkinOptions } from '../src/variants'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { argv } from 'node:process'
import { SkinBuilder } from '@cytoid/design-tools/authoring'
import { compileSkin, diagnoseSkin } from '@cytoid/notes'
import { tokens } from '../src/tokens'
import { CLASSIC_SKIN_VARIANTS, getClassicSkinVariantSpec, resolveClassicSkinOptions } from '../src/variants'
import { chainLinkAnimation, holdBodyAnimation, longHoldBodyAnimation } from './body-animations'
import { bindFeedback } from './feedback-animations'

const TAU = Math.PI * 2
const C45 = Math.cos(Math.PI / 4)
const C = tokens.classic

const n = (v: number): Value => v
const add = (...xs: Value[]): Value => xs.length === 1 ? xs[0]! : ({ add: xs })
const mul = (...xs: Value[]): Value => xs.length === 1 ? xs[0]! : ({ multiply: xs })
const lerp = (from: Value, to: Value, progress: Value): Value => ({ lerp: { from, to, progress } })
const A = (input: Input): Value => ({ input })
const T = (name: string): Value => ({ track: name })
const gate = (g: Gate): Gate => g

interface Key { at: Time, value: number, ease?: Ease }
function key(at: Time, value: number, ease?: Ease): Key {
  return { at, value, ...(ease ? { ease } : {}) }
}
const keys = (defs: Key[], extra: { offset?: Time, rate?: number } = {}): Track => ({ keys: defs, ...extra })

const R = A('R')
const UNIT = A('unit')
const SIZE = A('size')
const HEADING = A('heading')

/** Classic EasedOpacity (`ClassicNoteRenderer.cs:188-192`): clamp(p * 2, 0, 1). */
function classicFade(): Track {
  return keys([key(0, 0), key(0.5, 1)])
}

/** Classic linear scale ramp (`ClassicNoteRenderer.cs:157-159`): initial_scale → 1. */
function classicScale(initialScale: number): Track {
  return keys([key(0, initialScale), key(1, 1)])
}

/**
 * Approach-ramp geometry set by Cytoid's `use_experimental_note_ar`:
 * `Chart.cs:185 / 191` initial_scale and the `ClassicFlickNoteRenderer.UpdateArrows`
 * early-close point on the 1.2 s (default) vs 1.8 s (experimental) approach.
 */
interface ClassicApproach {
  /** `Note.Model.initial_scale` of tap kinds (Click / Hold / LongHold / Flick / CDragHead). */
  tapInitialScale: number
  /** `Note.Model.initial_scale` of drag kinds (DragHead / DragChild / CDragChild). */
  dragInitialScale: number
  /** Normalized approach time at which the flick chevrons lock closed (0.25 s before the hit). */
  flickArrowCloseAt: number
}

/** Diamond (45° rotated square) of vertex radius `r`. */
function diamond(r: Value, style: { fill?: Color, stroke?: Color, strokeWidth?: Value, opacity?: Value, join?: 'miter' | 'round' | 'bevel' }): Shape {
  return {
    type: 'poly',
    points: [
      { x: n(0), y: mul(r, -1) },
      { x: r, y: n(0) },
      { x: n(0), y: r },
      { x: mul(r, -1), y: n(0) },
    ],
    closed: true,
    join: style.join ?? 'miter',
    ...style,
  }
}

/** Horizontal capsule (`DropClickNote` / `DropDragNote`). */
function capsule(w: Value, h: Value, style: { fill?: Color, stroke?: Color, strokeWidth?: Value, opacity?: Value }): Shape {
  return { type: 'rect', x: mul(w, -0.5), y: mul(h, -0.5), w, h, rx: mul(h, 0.5), ...style }
}

/** Classic `NoteRing.png` outer white ring (inner 216/256, outer 256/256). */
function classicOuterRing(): Shape {
  return {
    type: 'circle',
    r: mul(R, C.ringCenterR),
    stroke: 'ring:50',
    strokeWidth: mul(R, C.ringWidthR),
  }
}

/* ------------------------------------------------------------------ */
/* enter clips                                                         */

/**
 * `ClassicClickNoteRenderer` (`ClickNote.prefab`):
 * Linear opacity 0→1 over 0..0.5, linear transform scale initial_scale→1, and colored
 * `NoteFill` growing linearly 0→1 inside the white `NoteRing`.
 */
function clickEnterClip(a: ClassicApproach): AnimationDraft {
  return {
    note: `Classic Click: linear ${a.tapInitialScale}→1 transform scale, 0→1 fill growth inside NoteRing (40/512 white band), linear opacity ramp over p 0..0.5.`,
    tracks: {
      fade: classicFade(),
      scale: classicScale(a.tapInitialScale),
      fill: keys([key(0, 0), key(1, 1)]),
    },
    properties: {
      opacity: T('fade'),
      transform: { scale: T('scale') },
    },
    layers: [
      {
        type: 'circle',
        r: mul(R, C.ringInnerR, T('fill')),
        fill: 'theme:400',
        when: gate({ track: 'fill', from: 0 }),
      },
      classicOuterRing(),
    ],
  }
}

/**
 * `ClassicHoldNoteRenderer` / `ClassicLongHoldNoteRenderer`:
 * Full-size `NoteFill` from p=0 (`UpdateFillScale` is a no-op) topped by the
 * iconic double concentric white `HoldNoteRing.png` (outer 216..255 + inner
 * 130..149 / 256). Linear scale initial_scale→1, linear opacity 0..0.5.
 */
function holdHeadLayers(): Shape[] {
  return [
    { type: 'circle', r: mul(R, C.ringInnerR), fill: 'theme:400' },
    { type: 'circle', r: mul(R, C.holdInnerRingCenterR), stroke: 'ring:50', strokeWidth: mul(R, C.holdInnerRingWidthR) },
    classicOuterRing(),
  ]
}

function holdEnterClip(long: boolean, a: ClassicApproach): AnimationDraft {
  return {
    note: long
      ? `Classic Long Hold: full theme:400 fill with double concentric white HoldNoteRing, linear ${a.tapInitialScale}→1 scale and 0..0.5 opacity.`
      : `Classic Hold: full theme:400 fill with double concentric white HoldNoteRing, linear ${a.tapInitialScale}→1 scale and 0..0.5 opacity.`,
    tracks: {
      fade: classicFade(),
      scale: classicScale(a.tapInitialScale),
    },
    properties: {
      opacity: T('fade'),
      transform: { scale: T('scale') },
    },
    layers: holdHeadLayers(),
  }
}

/**
 * `ClassicHoldNoteRenderer.cs:6, 150-156`: under `UseExperimentalNoteAnimations`
 * pressing the hold eases the head scale 1.0 → 0.85 over 0.2 s (outQuad)
 * (`ExperimentalHoldingScale`); without it the head simply keeps its full scale.
 */
function holdPressClip(experimentalAnimations: boolean): AnimationDraft {
  if (!experimentalAnimations) {
    return {
      note: 'Classic Hold press (UseExperimentalNoteAnimations off): head keeps its full 1.0 scale while held (no ExperimentalHoldingScale shrink).',
      properties: {
        transform: { scale: 1 },
      },
      layers: holdHeadLayers(),
    }
  }
  return {
    note: 'Classic Hold press: head eases from 1.0 → 0.85 over 0.2 s while held (`ExperimentalHoldingScale`).',
    tracks: {
      k: keys([key(0, 0), key(1, 1, { type: 'outQuad' })]),
    },
    properties: {
      transform: { scale: lerp(1, C.holdPressScale, T('k')) },
    },
    layers: holdHeadLayers(),
  }
}

/**
 * `HoldFx.prefab` (`ClassicHoldNoteRenderer.cs:54, 73-77, 267`):
 * `startLifetime = 0.5`, `rateOverTime = 8` → 4 staggered translucent
 * `NoteFill` discs in `theme:400`. `SizeModule` contracts smoothly inward from
 * `1.0 → 0.5988693` (zero-slope S-curve; at `localScale = 5` vs Click diameter
 * `2.2346` world units, visible radius contracts `1.89 R → 1.13 R` around the
 * `0.85 R` pressed head), and `ColorModule` fades `0.392 → 0.196 @ 0.332 → 0`.
 */
function holdLoopUnderClip(): AnimationDraft {
  const tracks: Record<string, Track> = {}
  const layers: Shape[] = [0, 1, 2, 3].map((i) => {
    const offset = i === 0 ? {} : { offset: i / 4 }
    tracks[`r${i}`] = keys([key(0, 1.89), key(1, 1.13, { type: 'inOutSine' })], offset)
    tracks[`a${i}`] = keys([key(0, 0.392), key(21781 / 65535, 0.196), key(1, 0)], offset)
    return {
      type: 'circle',
      r: mul(R, T(`r${i}`)),
      fill: 'theme:400',
      opacity: T(`a${i}`),
    } satisfies Shape
  })
  return {
    note: 'Classic HoldFx.prefab: 4 staggered translucent theme:400 discs (period 0.5 s) contracting inward 1.89 R→1.13 R while fading 0.392→0.196 (@0.332)→0 beneath the hold head.',
    tracks,
    layers,
  }
}

/**
 * `ProgressRing.shader` + `ProgressRing.prefab` (`ClassicHoldNoteRenderer.cs:146-148`):
 * Leading white arc (`maxCutoff = min(1, 1.333 * progress)`) and trailing
 * `theme:400` arc (`fillCutoff = progress`) at radius 1.337 R, width 0.1664 R.
 * No dark background track (beyond `_MaxCutoff` the shader outputs alpha 0).
 */
function holdProgressClip(): AnimationDraft {
  return {
    note: 'Classic ProgressRing.shader: leading white ring at 4/3 progress and trailing theme:400 fill at 1× progress (no background track).',
    tracks: {
      lead: keys([key(0, 0), key(0.75, 1)]),
      done: keys([key(0, 0), key(1, 1)]),
    },
    layers: [
      {
        type: 'arc',
        r: mul(R, C.progressCenterR),
        start: 0,
        end: mul(TAU, T('lead')),
        stroke: 'ring:50',
        strokeWidth: mul(R, C.progressWidthR),
        cap: 'butt',
        when: gate({ from: 0 }),
      },
      {
        type: 'arc',
        r: mul(R, C.progressCenterR),
        start: 0,
        end: mul(TAU, T('done')),
        stroke: 'theme:400',
        strokeWidth: mul(R, C.progressWidthR),
        cap: 'butt',
        when: gate({ from: 0 }),
      },
    ],
  }
}

/**
 * `ClassicDragHeadNoteRenderer` (`DragHead.prefab`):
 * Solid white disc (`NoteRing` uses `NoteFill.png`) with a fixed `0.4×` colored
 * dot (`NoteFill`) on top (`Fill.sortingOrder = Ring.sortingOrder + 1`), linear
 * scale initial_scale → 1 (`Chart.cs:191`) and opacity 0 → 1 over 0..0.5.
 */
function dragHeadEnterClip(a: ClassicApproach): AnimationDraft {
  return {
    note: `Classic Drag Head (DragHead.prefab): solid white disc with 0.4× centered theme:400 dot on top, linear ${a.dragInitialScale}→1 scale.`,
    tracks: {
      fade: classicFade(),
      scale: classicScale(a.dragInitialScale),
    },
    properties: {
      opacity: T('fade'),
      transform: { scale: T('scale') },
    },
    layers: [
      { type: 'circle', r: R, fill: 'ring:50' },
      { type: 'circle', r: mul(R, C.dragHeadDotR), fill: 'theme:400' },
    ],
  }
}

/**
 * Travelling chain indicator for `click-drag-head:active`: the settled
 * `DragHead.prefab` silhouette (solid white disc + 0.4× centered theme dot)
 * at the drag-head visual scale (0.675 unit). Geometry derives from `unit`
 * because the slot draws in the click-drag-head 1.0× context; `theme:400`
 * resolves to the Click family in that context.
 */
function dragHeadIndicatorClip(note: string): AnimationDraft {
  const headR = mul(UNIT, tokens.size['drag-head'] / 2)
  return {
    note,
    layers: [
      { type: 'circle', r: headR, fill: 'ring:50' },
      { type: 'circle', r: mul(headR, C.dragHeadDotR), fill: 'theme:400' },
    ],
  }
}

/**
 * `ClassicDragChildNoteRenderer` (`DragChild.prefab`):
 * `Ring.enabled = false` — pure solid `theme:400` bead at Classic's exact
 * `0.274u` visible diameter, linear scale initial_scale → 1 and opacity 0 → 1 over 0..0.5.
 */
function dragChildEnterClip(note: string, a: ClassicApproach): AnimationDraft {
  return {
    note,
    tracks: {
      fade: classicFade(),
      scale: classicScale(a.dragInitialScale),
    },
    properties: {
      opacity: T('fade'),
      transform: { scale: T('scale') },
    },
    layers: [
      { type: 'circle', r: mul(R, C.dragChildFillR), fill: 'theme:400' },
    ],
  }
}

/**
 * `ClassicDragHeadNoteRenderer` (`CDragHead.prefab`, `CDragFill.png`):
 * Click-style ring + growing `theme:400` fill, topped by the centered white
 * arrowhead chevron (`CDragFill.png`) pointing along `heading`.
 */
function clickDragHeadEnterClip(a: ClassicApproach): AnimationDraft {
  const arrow: Shape = {
    type: 'group',
    transform: { rotate: HEADING },
    children: [{
      type: 'poly',
      points: [
        { x: n(0), y: mul(R, -0.39) },
        { x: mul(R, 0.305), y: mul(R, 0.308) },
        { x: n(0), y: mul(R, 0.108) },
        { x: mul(R, -0.305), y: mul(R, 0.308) },
      ],
      closed: true,
      join: 'miter',
      fill: 'ring:50',
    }],
  }
  return {
    note: 'Classic Click Drag Head (CDragHead.prefab): Click ring + growing theme:400 fill + centered white CDragFill arrowhead aligned to chain heading.',
    tracks: {
      fade: classicFade(),
      scale: classicScale(a.tapInitialScale),
      fill: keys([key(0, 0), key(1, 1)]),
    },
    properties: {
      opacity: T('fade'),
      transform: { scale: T('scale') },
    },
    layers: [
      {
        type: 'circle',
        r: mul(R, C.ringInnerR, T('fill')),
        fill: 'theme:400',
        when: gate({ track: 'fill', from: 0 }),
      },
      classicOuterRing(),
      arrow,
    ],
  }
}

/**
 * `ClassicFlickNoteRenderer` (`FlickNote.prefab`, `FlickRing.png`, `FlickFill.png`,
 * `FlickLeftArrow.png`, `FlickRightArrow.png`):
 * Diamond outline + growing diamond fill + two opposed inner white triangles +
 * left/right chevrons sliding linearly inward and closing 0.25 s before hit.
 */
function flickEnterClip(a: ClassicApproach): AnimationDraft {
  const arrowStroke = mul(R, C.flickArrowWidthR)
  const leftChevron: Shape = {
    type: 'poly',
    points: [
      { x: mul(R, -C.flickArrowArmX), y: mul(R, -C.flickArrowArmY) },
      { x: mul(R, -C.flickArrowTipR), y: n(0) },
      { x: mul(R, -C.flickArrowArmX), y: mul(R, C.flickArrowArmY) },
    ],
    stroke: 'ring:50',
    strokeWidth: arrowStroke,
    join: 'miter',
    cap: 'butt',
  }
  const rightChevron: Shape = {
    type: 'poly',
    points: [
      { x: mul(R, C.flickArrowArmX), y: mul(R, -C.flickArrowArmY) },
      { x: mul(R, C.flickArrowTipR), y: n(0) },
      { x: mul(R, C.flickArrowArmX), y: mul(R, C.flickArrowArmY) },
    ],
    stroke: 'ring:50',
    strokeWidth: arrowStroke,
    join: 'miter',
    cap: 'butt',
  }
  const leftTri: Shape = {
    type: 'poly',
    points: [
      { x: mul(R, -0.414), y: n(0) },
      { x: mul(R, -0.043), y: mul(R, -0.375) },
      { x: mul(R, -0.043), y: mul(R, 0.375) },
    ],
    closed: true,
    fill: 'ring:50',
  }
  const rightTri: Shape = {
    type: 'poly',
    points: [
      { x: mul(R, 0.414), y: n(0) },
      { x: mul(R, 0.043), y: mul(R, -0.375) },
      { x: mul(R, 0.043), y: mul(R, 0.375) },
    ],
    closed: true,
    fill: 'ring:50',
  }
  return {
    note: 'Classic Flick (FlickNote.prefab): diamond FlickRing with two opposed inner white triangles, linearly growing FlickFill, and left/right chevrons sliding inward to close 0.25 s before hit.',
    tracks: {
      fade: classicFade(),
      scale: classicScale(a.tapInitialScale),
      fill: keys([key(0, 0), key(1, 1)]),
      arrowSlide: keys([key(0, C.flickArrowTravelR), key(a.flickArrowCloseAt, 0), key(1, 0)]),
    },
    properties: {
      opacity: T('fade'),
      transform: { scale: T('scale') },
    },
    layers: [
      {
        ...diamond(mul(R, C.flickFillR, T('fill')), { fill: 'theme:400' }),
        when: gate({ track: 'fill', from: 0 }),
      },
      diamond(mul(R, C.flickRingCenterR), { stroke: 'ring:50', strokeWidth: mul(R, C.flickRingWidthR), join: 'round' }),
      leftTri,
      rightTri,
      { type: 'group', transform: { x: mul(R, T('arrowSlide'), -1) }, children: [leftChevron] },
      { type: 'group', transform: { x: mul(R, T('arrowSlide')) }, children: [rightChevron] },
    ],
  }
}

/**
 * `DropClickNoteRenderer` & `DropDragNoteRenderer` (`DropClickNote.prefab` / `DropDragNote.prefab`):
 * Solid white capsule ring, colored fill capsule on top, and pure white core
 * (DropClick only) — no dark Flat edge bands. Frozen loop (period 0).
 */
const DROP_CLICK_SPEC = {
  cap: { w: 1, h: 76.8 / 536 },
  fill: { w: 360.8 / 536, h: 68.8 / 76.8 },
  core: { w: 144.8 / 536, h: 32.8 / 76.8 },
}
const DROP_DRAG_SPEC = {
  cap: { w: 1, h: 76.8 / 404 },
  fill: { w: 244.8 / 404, h: 60.8 / 76.8 },
}

function dropEnterClip(spec: { cap: { w: number, h: number }, fill: { w: number, h: number }, core?: { w: number, h: number } }, note: string): AnimationDraft {
  const layers: Shape[] = [
    capsule(mul(SIZE, spec.cap.w), mul(SIZE, spec.cap.h), { fill: 'ring:50' }),
    capsule(mul(SIZE, spec.cap.w, spec.fill.w), mul(SIZE, spec.cap.h, spec.fill.h), { fill: 'theme:400' }),
  ]
  if (spec.core)
    layers.push(capsule(mul(SIZE, spec.cap.w, spec.core.w), mul(SIZE, spec.cap.h, spec.core.h), { fill: '#FFFFFF' }))
  return { note, layers }
}

/* ------------------------------------------------------------------ */
/* active & exit clips                                                 */

/** Active drag head: freezes on the hit pose (p = 1, period 0). */
function activeClip(enter: string, note: string): AnimationDraft {
  return {
    note,
    layers: [{ source: { animation: enter, sample: { from: 1, to: 1 } } }],
  }
}

/**
 * Classic non-drop exit (`ClassicNoteRenderer.cs:113,159,172,188-192`):
 * Classic has NO late fade or rewind — an unjudged note stays solidly frozen
 * on its enter final frame (`p = 1`, full opacity) until the miss threshold.
 */
function classicHoldExitClip(enter: string, note: string): AnimationDraft {
  return {
    note,
    layers: [{ source: { animation: enter, sample: { from: 1, to: 1 } } }],
  }
}

/**
 * Classic drop exit (`DropNoteOffset.cs:83-90`, commit `309091e7`):
 * Drop capsules ride past the scanline while fading linearly 1 → 0 over 0.15 s.
 */
function dropExitClip(enter: string, curve: { drop: number, fall: number, power: number }, note: string): AnimationDraft {
  return {
    note,
    tracks: {
      fade: { curve: 'fade', drop: curve.drop, fall: curve.fall, power: curve.power },
    },
    properties: { opacity: T('fade') },
    isolate: true,
    layers: [{ source: { animation: enter, sample: { from: 1, to: 1 } } }],
  }
}

/* ------------------------------------------------------------------ */
/* clear & miss effects (`EffectController.cs`, `FlatFXParticle.cs`,   */
/* `ClearFx.prefab`, `ClearDragFx.prefab`, `MissFx.prefab`)            */

interface ClassicFxOptions {
  diamond?: boolean
  drag?: boolean
  miss?: boolean
}

function classicFxClip(opts: ClassicFxOptions): AnimationDraft {
  const isDrag = !!opts.drag
  const isMiss = !!opts.miss
  const isDiamond = !!opts.diamond

  // Classic clear & miss FX renders ONLY ONE outer expanding ring (no inner fill disc):
  // `FlatFX` Ripple (`type = 1`, `easing = 11` = QuinticEaseOut / `outQuint`;
  // `end.size` 5.0 normal, 4.0 drag; `thickness` 1.333 → 0.333; `sectorCount` 4
  // diamond for Flick, 24 circle otherwise), with a translucent 0.55 → 0 peak alpha
  // so the ring reads airy over notes rather than opaque.
  const sizeScale = isDrag ? 0.8 : 1

  const tracks: Record<string, Track> = {
    rippleK: { ease: { type: 'outQuint' } },
  }

  const rippleOuter = mul(UNIT, lerp(0.32 * sizeScale, 1.05 * sizeScale, T('rippleK')))
  const rippleThickness = mul(UNIT, lerp(0.30 * sizeScale, 0.065 * sizeScale, T('rippleK')))
  const rippleOpacity = lerp(0.55, 0, T('rippleK'))

  const ripple: Shape = isDiamond
    ? diamond(add(rippleOuter, mul(rippleThickness, -0.5 / C45)), {
        stroke: 'theme:400',
        strokeWidth: rippleThickness,
        opacity: rippleOpacity,
        join: 'miter',
      })
    : {
        type: 'circle',
        r: add(rippleOuter, mul(rippleThickness, -0.5)),
        stroke: 'theme:400',
        strokeWidth: rippleThickness,
        opacity: rippleOpacity,
      }

  return {
    note: isMiss
      ? 'Classic MissFx: single translucent FlatFX outQuint thinning outer ring in miss grade color.'
      : isDiamond
        ? 'Classic Flick ClearFx: single translucent 4-sector diamond FlatFX outQuint outer ring.'
        : isDrag
          ? 'Classic ClearDragFx: single translucent FlatFX outQuint outer ring (0.8× radius).'
          : 'Classic ClearFx: single translucent FlatFX outQuint outer ring.',
    tracks,
    layers: [ripple],
  }
}

/* ------------------------------------------------------------------ */
/* assembly                                                            */

export function buildClassicSkin(options: ClassicSkinOptions = {}): Skin {
  const { experimentalAr, experimentalAnimations } = resolveClassicSkinOptions(options)
  const spec = getClassicSkinVariantSpec(options)
  const approach: ClassicApproach = {
    tapInitialScale: experimentalAr ? C.experimentalTapInitialScale : C.tapInitialScale,
    dragInitialScale: experimentalAr ? C.experimentalDragInitialScale : C.dragInitialScale,
    flickArrowCloseAt: experimentalAr ? C.experimentalFlickArrowCloseAt : C.flickArrowCloseAt,
  }
  const holdOptions = { experimentalAr, experimentalAnimations }
  const EXIT = tokens.time.exit
  const skin = new SkinBuilder(spec.id, spec.name, {
    author: 'Cytoid Team',
    version: '2.0.0',
    description: spec.description,
    tags: [...spec.tags],
    palette: {
      chroma: tokens.chroma,
      ring: tokens.ring,
      hue: Object.fromEntries(Object.entries(tokens.hue).map(([family, hue]) => [family, { ...hue }])),
      grade: { ...tokens.grade },
    },
    grades: { ...tokens.grade },
  })

  const tapClear = classicFxClip({})
  const dragClear = classicFxClip({ drag: true })
  const flickClear = classicFxClip({ diamond: true })
  const tapMiss = classicFxClip({ miss: true })
  const dragMiss = classicFxClip({ drag: true, miss: true })
  const flickMiss = classicFxClip({ diamond: true, miss: true })

  const bindClears = (kind: string, fx: AnimationDraft) => {
    for (const grade of ['perfect', 'great', 'good', 'bad'] as const)
      skin.bind(`${kind}:clear:${grade}`, fx)
  }

  // Click
  const clickEnter = skin.bind('click:enter', clickEnterClip(approach))
  bindClears('click', tapClear)
  skin.bind('click:exit', classicHoldExitClip(clickEnter, 'Classic Click exit: stays fixed on enter(1) until miss (no late fade).'))
  skin.bind('click:miss', tapMiss)

  // Click Drag Head
  const clickDragHeadEnter = skin.bind('click-drag-head:enter', clickDragHeadEnterClip(approach))
  bindClears('click-drag-head', tapClear)
  skin.bind('click-drag-head:exit', classicHoldExitClip(clickDragHeadEnter, 'Classic Click Drag Head exit: stays fixed on enter(1) until miss.'))
  skin.bind('click-drag-head:miss', tapMiss)
  skin.bind('click-drag-head:active', dragHeadIndicatorClip('Classic Click Drag Head travelling chain indicator: DragHead.prefab white disc + 0.4 R theme dot at the 0.675 drag-head scale (period 0).'), { period: 0 })
  skin.bind('click-drag-head:chainLink', chainLinkAnimation(), { period: 0 })

  // Drag Head
  const dragHeadEnter = skin.bind('drag-head:enter', dragHeadEnterClip(approach))
  bindClears('drag-head', dragClear)
  skin.bind('drag-head:exit', classicHoldExitClip(dragHeadEnter, 'Classic Drag Head exit: stays fixed on enter(1) until miss.'))
  skin.bind('drag-head:miss', dragMiss)
  skin.bind('drag-head:active', activeClip(dragHeadEnter, 'Classic Drag Head sliding along chain at its hit pose (period 0).'), { period: 0 })
  skin.bind('drag-head:chainLink', chainLinkAnimation(), { period: 0 })

  // Drag Child & Click Drag Child
  const dragChildEnter = skin.bind('drag-child:enter', dragChildEnterClip(`Classic Drag Child (DragChild.prefab): ringless solid theme:400 bead, linear ${approach.dragInitialScale}→1 scale.`, approach))
  bindClears('drag-child', dragClear)
  skin.bind('drag-child:exit', classicHoldExitClip(dragChildEnter, 'Classic Drag Child exit: stays fixed on enter(1) until miss.'))
  skin.bind('drag-child:miss', dragMiss)

  const clickDragChildEnter = skin.bind('click-drag-child:enter', dragChildEnterClip('Classic Click Drag Child: same ringless bead as Drag Child.', approach))
  bindClears('click-drag-child', dragClear)
  skin.bind('click-drag-child:exit', classicHoldExitClip(clickDragChildEnter, 'Classic Click Drag Child exit: stays fixed on enter(1) until miss.'))
  skin.bind('click-drag-child:miss', dragMiss)

  // Flick
  const flickEnter = skin.bind('flick:enter', flickEnterClip(approach))
  bindClears('flick', flickClear)
  skin.bind('flick:exit', classicHoldExitClip(flickEnter, 'Classic Flick exit: stays fixed on settled diamond & closed arrows until miss.'))
  skin.bind('flick:miss', flickMiss)

  // Hold
  const holdEnter = skin.bind('hold:enter', holdEnterClip(false, approach))
  bindClears('hold', tapClear)
  skin.bind('hold:exit', classicHoldExitClip(holdEnter, 'Classic Hold head exit: stays fixed on enter(1) until miss.'))
  skin.bind('hold:miss', tapMiss)
  skin.bind('hold:press', holdPressClip(experimentalAnimations))
  skin.bind('hold:loopUnder', holdLoopUnderClip(), { period: C.holdLoopPeriod })
  skin.bind('hold:progress', holdProgressClip())
  skin.bind('hold:body', holdBodyAnimation(holdOptions))

  // Long Hold
  const longHoldEnter = skin.bind('long-hold:enter', holdEnterClip(true, approach))
  bindClears('long-hold', tapClear)
  skin.bind('long-hold:exit', classicHoldExitClip(longHoldEnter, 'Classic Long Hold head exit: stays fixed on enter(1) until miss.'))
  skin.bind('long-hold:miss', tapMiss)
  skin.bind('long-hold:press', holdPressClip(experimentalAnimations))
  skin.bind('long-hold:loopUnder', holdLoopUnderClip(), { period: C.holdLoopPeriod })
  skin.bind('long-hold:progress', holdProgressClip())
  skin.bind('long-hold:body', longHoldBodyAnimation(holdOptions))

  // Drop Click & Drop Drag (exit IS the miss ride per `DropNoteOffset.cs`; no `:miss` slot)
  const dropClickEnter = skin.bind('drop-click:enter', dropEnterClip(DROP_CLICK_SPEC, 'Classic Drop Click capsule (DropClickNote.prefab): white ring capsule, theme:400 fill, white inner core (period 0).'), { period: 0 })
  bindClears('drop-click', tapClear)
  skin.bind('drop-click:exit', dropExitClip(dropClickEnter, EXIT.drop, 'Classic Drop Click exit ride: linear 1→0 fade over 0.15 s past the scanline.'))

  const dropDragEnter = skin.bind('drop-drag:enter', dropEnterClip(DROP_DRAG_SPEC, 'Classic Drop Drag capsule (DropDragNote.prefab): shorter white ring capsule with theme:400 fill (period 0).'), { period: 0 })
  bindClears('drop-drag', dragClear)
  skin.bind('drop-drag:exit', dropExitClip(dropDragEnter, EXIT.drop, 'Classic Drop Drag exit ride: linear 1→0 fade over 0.15 s past the scanline.'))

  // Feedback (EARLY / LATE + Classic judgement + combined)
  bindFeedback(skin)

  return skin.build()
}

// CLI: regenerate every src/classic*.skin.json variant (`pnpm run gen-skin`)
if (import.meta.url === `file://${argv[1]}`) {
  // Compile and diagnose every variant before touching the disk so a broken
  // generator never leaves a half-updated set of skins behind.
  const generated = CLASSIC_SKIN_VARIANTS.map((spec) => {
    const skin = buildClassicSkin(spec)
    compileSkin(skin)
    const diag = diagnoseSkin(skin)
    const hardWarnings = diag.warnings.filter(w => w.severity === 'warning')
    if (!diag.valid || diag.errors.length > 0 || hardWarnings.length > 0) {
      console.error(`Classic skin "${spec.id}" diagnostics failed:`, { errors: diag.errors, warnings: hardWarnings })
      throw new Error(`Classic skin "${spec.id}" must compile with zero errors and zero warnings`)
    }
    return { spec, skin, diag }
  })
  for (const { spec, skin, diag } of generated) {
    const json = `${JSON.stringify(skin)}\n`
    const out = resolve(import.meta.dirname, '../src', spec.fileName)
    writeFileSync(out, json)
    console.log(`wrote ${out} (${(json.length / 1024).toFixed(0)} kB, ${diag.stats.boundSlotCount} bound slots, maxDrawDepth=${diag.stats.maxDrawDepth})`)
  }
}
