import type { Direction, Family, Grade, NoteKind } from '@cytoid/notes'
import { noteTiming } from '@cytoid/notes'

/**
 * Classic Cytoid visual tokens, measured directly from Cytoid's Unity prefabs,
 * sprite sheets (`Assets/StaticResources/Sprites/Game/Classic/`), and C#
 * renderers (`Assets/Scripts/Game/Notes/Classic/` + `Drop/`).
 */
export const tokens = {
  /** Click note outer diameter in design px. Every size is relative to it. */
  unit: 128,

  /**
   * Relative outer size per kind (matches `GameConfig.NoteTransformSizes` and
   * the shared Skin Lab draw-context contract).
   */
  size: {
    'click': 1,
    'hold': 1,
    'long-hold': 1,
    'drag-head': 0.675,
    'drag-child': 0.375,
    'flick': 1.125,
    'click-drag-head': 1,
    'click-drag-child': 0.375,
    'drop-click': 1,
    'drop-drag': 0.8,
  } satisfies Record<NoteKind, number>,

  stroke: {
    /** Classic NoteRing.png: 40 / 512 of diameter = 0.078125 (0.15625 R). */
    ring: 40 / 512,
    /** Secondary hairline stroke. */
    hair: 0.022,
    /** Classic ProgressRing.png at scale 2.8 vs Click 1.9717: width 30/256 * 1.42 R. */
    progress: 0.0832,
    /** HoldLine.png: 56 px visible @ 100 PPU = 0.56 world / 1.9717 = 0.284 unit. */
    holdBody: 0.284,
    /** DragLine.png: 16×16 px @ 100 PPU = 0.16 world / 1.9717 = 0.0811 unit. */
    dragLine: 0.0811,
    /** DragLine.png 50% duty (8 px solid / 8 px gap). */
    dragDash: 0.04055,
  },

  /**
   * Measured sprite geometry ratios relative to note radius R (`size / 2`) or
   * global click `unit`. Every ratio is taken from Cytoid's Classic PNG alpha
   * contours and prefab transforms.
   */
  classic: {
    /** NoteRing.png (512×512): inner 216/256, outer 256/256. */
    ringInnerR: 216 / 256,
    ringCenterR: 236 / 256,
    ringWidthR: 40 / 256,
    /** HoldNoteRing.png (512×512): inner concentric ring 130..149 / 256. */
    holdInnerRingCenterR: 139.5 / 256,
    holdInnerRingWidthR: 20 / 256,
    /** ClassicHoldNoteRenderer.ExperimentalHoldingScale (DOTween 0.2s). */
    holdPressScale: 0.85,
    /** ClassicHoldNoteRenderer: uncompleted HoldLine base alpha under UseExperimentalNoteAnimations. */
    holdLineIdleOpacity: 0.5,
    /** HoldFx.prefab: startLifetime = 0.5 s, rateOverTime = 8 (4 discs). */
    holdLoopPeriod: 0.5,
    /** ProgressRing.prefab (scale 2.8 vs Click 1.9717) & ProgressRing.png (226..255/256). */
    progressCenterR: 1.337,
    progressWidthR: 0.1664,
    /** HoldLine.png (100×21 @ 100 PPU): 8 px solid dash, 13 px gap. */
    holdDashUnit: 0.08 / 1.9717,
    holdGapUnit: 0.13 / 1.9717,
    /** DragHead.prefab: NoteFill scale 0.4 on top of white NoteFill disc. */
    dragHeadDotR: 0.4,
    /** DragChild.prefab: 0.65 * 0.5 * (432/512) = 0.2742u vs size 0.375u. */
    dragChildFillR: 0.2742 / 0.375,
    /** Chart.cs:185 / 191 initial_scale (default AR vs UseExperimentalNoteAr). */
    tapInitialScale: 0.4,
    dragInitialScale: 0.7,
    experimentalTapInitialScale: 0.1,
    experimentalDragInitialScale: 0.4,
    /** FlickRing.png & FlickFill.png (512×512) diamond geometry (48 px corner band). */
    flickFillR: 209 / 256,
    flickRingCenterR: 232 / 256,
    flickRingWidthR: 48 * Math.SQRT1_2 / 256,
    /** FlickLeftArrow.png (1024×512 @ 512 PPU) chevron centerline & travel. */
    flickArrowTipR: 381 / 256,
    flickArrowArmX: 0.82,
    flickArrowArmY: 0.727,
    flickArrowWidthR: 0.077,
    /**
     * ClassicFlickNoteRenderer: `localPosition.x = ±orthoSize * 0.3 = ±1.5` in
     * note-local space where `FlickRing.png` (512 px @ 512 PPU) has local radius
     * `R_local = 0.5` → `1.5 / 0.5 = 3.0 R` (scales with the root approach ramp).
     */
    flickArrowTravelR: 3,
    /** Closes 0.25 s before hit on 1.2 s nominal approach (1.8 s under UseExperimentalNoteAr). */
    flickArrowCloseAt: (1.2 - 0.25) / 1.2,
    experimentalFlickArrowCloseAt: (1.8 - 0.25) / 1.8,
  },

  time: noteTiming,

  /** Classic Cytoid judgement colors (`GameConfig.NoteGradeEffectColors`). */
  grade: {
    perfect: '#5BC0EB',
    great: '#FDE74C',
    good: '#9BC53D',
    bad: '#E55934',
    miss: '#6B6F7A',
  } satisfies Record<Grade, string>,

  /** Classic pure white ring (`LocalPlayerSettings.NoteRingColors`). */
  ring: '#FFFFFF',

  /**
   * Default Classic family hues (OKLCH h°) matching `LocalPlayerSettings`:
   * Click/Hold/Flick: #35A7FF (up) / #FF5964 (down)
   * Drag/CDrag/DropDrag: #39E59E
   * LongHold: #F2C85A
   * DropClick: #FF5964 (up/rise) / #35A7FF (down/fall)
   */
  hue: {
    'click': { up: 247, down: 20 },
    'hold': { up: 247, down: 20 },
    'flick': { up: 247, down: 20 },
    'long-hold': { up: 88, down: 88 },
    'drag': { up: 160, down: 160 },
    'click-drag': { up: 160, down: 160 },
    'drop-click': { up: 20, down: 247 },
    'drop-drag': { up: 160, down: 160 },
  } satisfies Record<Family, Record<Direction, number>>,

  /** Base chroma for fills. */
  chroma: 0.165,
} as const

export type ClassicTokens = typeof tokens
