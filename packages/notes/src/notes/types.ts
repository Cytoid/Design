import type { SceneNode } from '../core/scene'
import type { NotePalette, Palette } from '../palette'
import type { Direction, Grade, NoteKind } from '../tokens'
import type { TimedGrade, Timing } from './timing'

/** Everything a clip needs to draw one frame. */
export interface DrawContext {
  kind: NoteKind
  /** Base ring and hair widths in context pixels, before kind-specific ring adjustment. */
  ringStroke: number
  hairStroke: number
  palette: NotePalette
  grades: Record<Grade, string>
  /** Full color source for explicit named family references. */
  colors: Palette
  /** Bound by judgement slots; absent for note animation previews. */
  grade?: Grade
  /** scan direction used for colour (Cytoid `UseAlternativeColor`) */
  direction: Direction
  /** direction the hold body extends toward (may differ: storyboards, reversed pages) */
  bodyDirection: Direction
  /** chain heading for drag-head arrows, radians (0 = up, clockwise). Frames are baked at 0 — rotate the sprite. */
  heading: number
  /** real approach window in seconds (intro → hit). Used where Cytoid timing is absolute (flick lock). */
  approach: number
  /** note outer diameter in px (unit × kind size × scale) */
  size: number
  /** click note diameter in px (the global unit, scaled) */
  unit: number
}

/**
 * How the clip's parameter `x` is interpreted:
 *  - `normalized`: x ∈ [0, 1] over a window whose real length varies
 *    (enter: from note intro to hit time). Stretch to fit.
 *  - `once`: x = seconds since the clip started, plays `duration` once.
 *  - `loop`: x = seconds, seamless with period `duration`; `0` freezes on
 *    the first frame.
 *  - `progress`: x ∈ [0, 1] driven by gameplay (hold progress), not time.
 */
export type ClipMode = 'normalized' | 'once' | 'loop' | 'progress'

export interface Clip {
  /** Include the exact zero-time pose when baking normalized clips containing sequences. */
  includeStart?: boolean
  id: string
  mode: ClipMode
  /**
   * Nominal duration in seconds (for `progress`: suggested seconds to sample at
   * bake fps). For `loop` this is the wrap period — the skin may override it per
   * slot binding; `0` freezes the loop on its first frame.
   */
  duration: number
  draw: (x: number, ctx: DrawContext) => SceneNode
  /** short human description, shown in the playground / docs */
  note?: string
}

export type ClearGrade = Exclude<Grade, 'miss'>

export interface NoteDesign {
  kind: NoteKind
  /** approach animation, ends at hit time. x = normalised approach progress */
  enter?: Clip
  /** hit effects per grade (x = seconds after judgement) */
  clear: Partial<Record<ClearGrade, Clip>>
  /**
   * Miss effect (x = seconds after the miss judgement). Absent on designs with
   * an `exit`: there the exit fade *is* the miss, the judgement only adds the
   * MISS text.
   */
  miss?: Clip
  /**
   * Triggered drag head while it slides along its chain (drag-head and
   * click-drag-head only; x = seconds since the trigger). Renders transparent
   * when unbound.
   */
  active?: Clip
  /**
   * Exit after the hit time while unjudged (x = seconds since the chart hit
   * time, absolute — not scaled with the approach). Keeps running through a
   * miss judgement, so a late miss never restarts the note at full opacity.
   */
  exit?: Clip
  /** Parametric stretched body, present on Hold and Long Hold designs. */
  body?: BodyClip
  /**
   * The chain connection template, present on Drag Head and Click Drag Head
   * designs (one compiled clip; the engine instantiates it per link). Authored
   * along +y from the source note toward the next node, spanning 0..length;
   * the engine rotates it into place and clips it to the gameplay lead/trail
   * window — the skin never sees growth or retraction, only `length` and the
   * `t` sustain clock.
   */
  chainLink?: ChainClip
  /**
   * Judgement text and FAST / SLOW for hits on this kind. Every kind carries
   * its own clips so a skin can lay out feedback per note; most kinds point
   * their slots at the same animations.
   */
  feedback: FeedbackSkin
  /** hold-only layers, composed under → press → over → progress while holding */
  hold?: {
    /** head press-in when the hold starts */
    press?: Clip
    /** looping layer drawn *under* the head (e.g. ripples) — sandwich the body */
    loopUnder?: Clip
    /** looping layer drawn *over* the head (e.g. socket ping, glyph) */
    loopOver?: Clip
    /** progress indicator, x = hold progress */
    progress?: Clip
  }
}

/** A compiled skin, suitable for renderers, players and baking. */
export interface FeedbackSkin {
  judgement: Partial<Record<Grade, Clip>>
  timing: Partial<Record<TimedGrade, Partial<Record<Timing, Clip>>>>
  combined: Partial<Record<TimedGrade, Partial<Record<Timing, Clip>>>>
}
export type FeedbackView = keyof FeedbackSkin
export type NoteSkin = Record<NoteKind, NoteDesign>

/** Live state of a note for the composed vector renderer. */
export type NoteState
  = | { phase: 'enter', p: number, /** seconds since the note appeared (loop enters run on it; fallback p × approach) */ t?: number }
    | { phase: 'active', /** seconds since the head triggered and started following its chain */ t: number }
    | { phase: 'holding', t: number, progress: number }
    /** `timing`: FAST / SLOW of the hit (shown for GREAT / GOOD / BAD only) */
    | { phase: 'clear', grade: ClearGrade, t: number, timing?: Timing }
    /** past the hit time, still unjudged; t = seconds since the chart hit time */
    | { phase: 'exit', t: number }
    /** t = seconds since the miss judgement; `since` = seconds since the chart hit time (defaults to t: judged on the beat) */
    | { phase: 'miss', t: number, since?: number }

export interface ContextOptions {
  palette?: Palette
  direction?: Direction
  /** px per design px (1 → click note = 128 px) */
  scale?: number
  /** hold body direction, defaults to `direction` */
  bodyDirection?: Direction
  /** real approach window in seconds, defaults to the nominal enter duration */
  approach?: number
  /** drag-head arrow heading in radians (0 = up, clockwise); point it at the next chain node */
  heading?: number
}

export interface RenderOptions {
  /** Override the selected appearance's note, body and feedback clips. */
  skin?: NoteSkin
  /** draw the judgement text (PERFECT / GREAT / …) with clear & miss effects. Default true. */
  judgement?: boolean
  /**
   * draw the FAST / SLOW timing label when the clear state carries a `timing`
   * (GREAT / GOOD / BAD only). Selects the combined or timing-only skin mode
   * according to `judgement`; each mode owns its layout. Default true.
   */
  timing?: boolean
}

export interface HoldBodyOptions {
  /** Total chart hold duration in seconds; omitted for offline strips. */
  holdDuration?: number
  /** body length in px (from note centre to hold end) */
  length: number
  /** hold progress 0–1 */
  progress: number
  /** seconds — scrolls the centre dashes while holding */
  t?: number
  /** fade-in of the body (follows the head entrance) */
  appear?: number
}

export interface LongHoldBodyOptions {
  /** distance from note centre to the top of the play area */
  top: number
  /** distance from note centre to the bottom of the play area */
  bottom: number
  /** hold progress 0–1 */
  progress: number
  /** seconds since the hit — scrolls the centre dashes, drives the live collapse */
  t?: number
  /** hit → finish seconds; enables the time-anchored collapse */
  holdDuration?: number
  /** fade-in of the body (follows the head entrance) */
  appear?: number
}

export type BodyOptions = HoldBodyOptions | LongHoldBodyOptions
export interface BodyClip {
  draw: (options: BodyOptions, context: DrawContext) => SceneNode
}

/** One chain link (source note → next node), authored along +y in template space. */
export interface ChainLinkOptions {
  /** current source→destination distance in px (tracks the notes; drops stretch it during fade-in) */
  length: number
  /** seconds since the link started growing — the sustain clock (loop slots wrap it around their period) */
  t?: number
}
export interface ChainClip {
  draw: (options: ChainLinkOptions, context: DrawContext) => SceneNode
}

/** Presentation supplied by the application; player and tools never select a default skin. */
export interface NoteAppearance {
  metrics: { unit: number }
  designs: NoteSkin
  createContext: (kind: NoteKind, options?: ContextOptions) => DrawContext
  renderNote: (kind: NoteKind, state: NoteState, context?: DrawContext, options?: RenderOptions) => SceneNode
  holdBodyAlpha: (kind: NoteKind, state: NoteState, skin?: NoteSkin) => number
  holdBody: (options: HoldBodyOptions, context: DrawContext, skin?: NoteSkin) => SceneNode
  longHoldBody: (options: LongHoldBodyOptions, context: DrawContext, skin?: NoteSkin) => SceneNode
  chainLink: (options: ChainLinkOptions, context: DrawContext, skin?: NoteSkin) => SceneNode | null
}
