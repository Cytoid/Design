import type { ContextOptions, DrawContext, Grade, NoteKind, NoteSkin, NoteState, RenderOptions, SceneNode } from '@cytoid/notes'
import { composeNote, missExitTime } from '@cytoid/notes'
import { defaultPalette } from './palette'
import { loadClassicSkin } from './skin'
import { tokens } from './tokens'

export const designs: NoteSkin = loadClassicSkin()

function exitAlpha(t: number, curve: { duration: number, drop: number, fall: number, power: number }): number {
  if (t < 0)
    return 1
  if (t >= curve.duration)
    return 0
  return Math.max(0, curve.drop - curve.fall * (t / curve.duration) ** curve.power)
}

export function createContext(kind: NoteKind, o: ContextOptions = {}): DrawContext {
  const palette = o.palette ?? defaultPalette
  const direction = o.direction ?? 'up'
  const scale = o.scale ?? 1
  return {
    kind,
    ringStroke: tokens.unit * scale * tokens.stroke.ring,
    hairStroke: tokens.unit * scale * tokens.stroke.hair,
    palette: palette.note(kind, direction),
    grades: palette.grade,
    colors: palette,
    direction,
    bodyDirection: o.bodyDirection ?? direction,
    approach: o.approach ?? tokens.time.enter,
    heading: o.heading ?? 0,
    unit: tokens.unit * scale,
    size: tokens.unit * tokens.size[kind] * scale,
  }
}

export function renderJudgement(grade: Grade, t: number, ctx: DrawContext, skin: NoteSkin = designs): SceneNode {
  return skin[ctx.kind].feedback.judgement[grade]?.draw(t, ctx) ?? { type: 'group', children: [] }
}

export function renderNote(kind: NoteKind, state: NoteState, ctx: DrawContext = createContext(kind), options: RenderOptions = {}): SceneNode {
  return composeNote(kind, state, ctx, options.skin ?? designs, options)
}

export function holdBodyAlpha(kind: NoteKind, state: NoteState, skin: NoteSkin = designs): number {
  const d = skin[kind]
  if (!d.body)
    return 0
  switch (state.phase) {
    case 'enter':
    case 'holding':
      return 1
    case 'exit':
      return d.miss ? 1 : exitAlpha(state.t, tokens.time.exit.holdBody)
    case 'miss': {
      const since = missExitTime(d, state)
      return since == null ? 0 : exitAlpha(since, tokens.time.exit.holdBody)
    }
    default:
      return 0
  }
}
