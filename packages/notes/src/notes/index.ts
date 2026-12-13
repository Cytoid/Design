import type { SceneNode } from '../core/scene'
import type { Grade, NoteKind } from '../tokens'
import type { Timing } from './timing'
import type { Clip, DrawContext, NoteDesign, NoteSkin, NoteState, RenderOptions } from './types'
import { group } from '../core/scene'
import { NOTE_KINDS } from '../tokens'
import { showsTiming } from './timing'

/** Empty skin where every slot is unbound and renders transparent. */
export function emptySkin(): NoteSkin {
  return Object.fromEntries(NOTE_KINDS.map(kind => [
    kind,
    { kind, clear: {}, feedback: { judgement: {}, timing: {}, combined: {} } },
  ])) as NoteSkin
}

/** All bound frame clips of a design, flattened (enter, hold layers, clears, miss). */
export function clipsOf(design: NoteDesign): Clip[] {
  return [
    design.enter,
    design.active,
    design.hold?.press,
    design.hold?.loopUnder,
    design.hold?.loopOver,
    design.hold?.progress,
    design.clear.perfect,
    design.clear.great,
    design.clear.good,
    design.clear.bad,
    design.exit,
    design.miss,
  ].filter((clip): clip is Clip => clip != null)
}

export function missExitTime(d: NoteDesign, state: Extract<NoteState, { phase: 'miss' }>): number | null {
  // Skins with an explicit `:miss` clip (Classic) play it immediately on
  // judgement; skins without one (Flat, Classic Drop) keep riding `:exit`.
  if (!d.exit || d.miss)
    return null
  return state.since ?? state.t
}

export * from './timing'
export type * from './types'

/** Select at most one feedback animation from the user's display settings; unbound slots render nothing. */
export function renderFeedback(grade: Grade, timing: Timing | undefined, t: number, ctx: DrawContext, skin: NoteSkin, options: Pick<RenderOptions, 'judgement' | 'timing'> = {}): SceneNode | null {
  const feedback = skin[ctx.kind].feedback
  const text = options.judgement ?? true
  if ((options.timing ?? true) && timing !== undefined && showsTiming(grade))
    return (text ? feedback.combined : feedback.timing)[grade]?.[timing]?.draw(t, ctx) ?? null
  return text ? feedback.judgement[grade]?.draw(t, ctx) ?? null : null
}

export function composeNote(kind: NoteKind, state: NoteState, ctx: DrawContext, skin: NoteSkin, options: Pick<RenderOptions, 'judgement' | 'timing'> = {}): SceneNode {
  const d = skin[kind]
  switch (state.phase) {
    case 'active':
      return d.active?.draw(state.t, ctx) ?? group([])
    case 'enter':
      if (!d.enter)
        return group([])
      // loop enters (drop notes) run on real elapsed seconds — the clamped
      // approach progress would freeze them once the intro window ends
      return d.enter.mode === 'loop'
        ? d.enter.draw(state.t ?? state.p * ctx.approach, ctx)
        : d.enter.draw(state.p, ctx)
    case 'holding': {
      if (!d.hold)
        return group([])
      // layer order: looping layer under the body → head (press) → looping
      // layer over it → progress ring — a skin sandwiches the body freely
      return group([
        d.hold.loopUnder?.draw(state.t, ctx),
        d.hold.press?.draw(state.t, ctx),
        d.hold.loopOver?.draw(state.t, ctx),
        d.hold.progress?.draw(state.progress, ctx),
      ].filter(Boolean) as SceneNode[])
    }
    case 'clear': {
      const fx = d.clear[state.grade]?.draw(state.t, ctx)
      const feedback = renderFeedback(state.grade, state.timing, state.t, ctx, skin, options)
      const result = [fx, feedback].filter(Boolean) as SceneNode[]
      return result.length === 1 ? result[0]! : group(result)
    }
    case 'exit':
      return d.exit?.draw(state.t, ctx) ?? group([])
    case 'miss': {
      const fx = missBody(d, state, ctx)
      const result = [fx, renderFeedback('miss', undefined, state.t, ctx, skin, options)].filter(Boolean) as SceneNode[]
      return result.length === 1 ? result[0]! : group(result)
    }
  }
}

function missBody(d: NoteDesign, state: Extract<NoteState, { phase: 'miss' }>, ctx: DrawContext): SceneNode | null {
  const since = missExitTime(d, state)
  if (since == null)
    return d.miss?.draw(state.t, ctx) ?? null
  return since < d.exit!.duration ? d.exit!.draw(since, ctx) : null
}
