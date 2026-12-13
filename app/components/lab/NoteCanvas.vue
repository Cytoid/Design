<script setup lang="ts">
import type { Clip, Direction, Grade, NoteKind, NoteSkin, NoteState, SceneNode, Timing } from '@cytoid/notes'
import type { CanvasFrame } from './StageCanvas.vue'
import { bounds, drawScene, group, renderFeedback } from '@cytoid/notes'
import { createContext, renderNote } from '@cytoid/skin-flat'
import { clipMax } from '../../composables/clips'
import { palette } from '../../composables/usePalette'
import { activeSkin } from '../../composables/useSkin'
import StageCanvas from './StageCanvas.vue'

const props = withDefaults(defineProps<{
  kind: NoteKind
  direction: Direction
  skin?: NoteSkin
  clip?: Clip
  /** Optional custom scene evaluator (used for parametric body, chainLink, or raw animation previews). */
  customDraw?: (x: number, ctx: ReturnType<typeof createContext>) => SceneNode | null
  x?: number
  state?: NoteState | null
  scale?: number
  onion?: boolean
  fps?: number
  showBounds?: boolean
  /** Overlay standard note radius (R), unit circle, and origin crosshair for authoring alignment. */
  showReference?: boolean
  /** overlay the judgement text on clear / miss clips */
  judgement?: boolean
  /** overlay a FAST / SLOW label on GREAT / GOOD / BAD clear clips (independent of `judgement`) */
  timing?: Timing | null
}>(), { x: 1, scale: 1, fps: 30 })

function paint({ ctx, width, height }: CanvasFrame) {
  const skin = props.skin ?? activeSkin.value
  // Evaluate at design pixels (scale = 1, unit = 128) per the Cytoid skin
  // standard; scale once on the 2D canvas context so static-coordinate PNG
  // frames match vector skins at every zoom level.
  const dc = createContext(props.kind, { palette: palette.value, direction: props.direction, scale: 1 })
  const safeScale = Math.max(1e-4, props.scale)
  ctx.translate(width / 2, height / 2)
  ctx.scale(safeScale, safeScale)

  try {
    // Frozen loops (`period: 0`) have no frame step to sample — never divide by zero.
    if (props.clip && props.onion && props.clip.duration > 0 && props.fps > 0) {
      const clip = props.clip
      const step = clipMax(clip) / (clip.duration * props.fps)
      for (const offset of [-2, -1, 1, 2]) {
        let x = props.x + offset * step
        x = clip.mode === 'loop' ? ((x % clip.duration) + clip.duration) % clip.duration : Math.max(0, Math.min(clipMax(clip), x))
        drawScene(ctx, group([clip.draw(x, dc)], { opacity: Math.abs(offset) === 1 ? 0.2 : 0.1 }))
      }
    }
    let node = props.customDraw
      ? props.customDraw(props.x, dc)
      : props.clip
        ? props.clip.draw(props.x, dc)
        : props.state
          ? renderNote(props.kind, props.state, dc, { judgement: props.judgement ?? true, timing: !!props.timing, skin })
          : null

    // clear / miss clips: optionally overlay the matching judgement text
    const grade = !props.customDraw && props.clip?.id.startsWith('clear-')
      ? props.clip.id.slice(6) as Grade
      : !props.customDraw && props.clip?.id === 'miss'
          ? 'miss'
          : null
    if (node && grade) {
      const feedback = renderFeedback(grade, props.timing ?? undefined, props.x, dc, skin, { judgement: props.judgement ?? false, timing: !!props.timing })
      if (feedback)
        node = group([node, feedback])
    }
    if (node) {
      drawScene(ctx, node)
      if (props.showBounds) {
        const box = bounds(node)
        if (box) {
          ctx.globalAlpha = 1
          ctx.globalCompositeOperation = 'source-over'
          ctx.strokeStyle = '#bdc7ff'
          ctx.lineWidth = 1 / safeScale
          ctx.setLineDash([4 / safeScale, 4 / safeScale])
          ctx.strokeRect(box[0], box[1], box[2] - box[0], box[3] - box[1])
          ctx.setLineDash([])
        }
      }
    }
    if (props.showReference) {
      ctx.globalAlpha = 0.65
      ctx.globalCompositeOperation = 'source-over'
      ctx.lineWidth = 1 / safeScale
      // Crosshair at note origin
      ctx.strokeStyle = '#94a3b8'
      ctx.setLineDash([3 / safeScale, 3 / safeScale])
      ctx.beginPath()
      ctx.moveTo(-dc.unit, 0)
      ctx.lineTo(dc.unit, 0)
      ctx.moveTo(0, -dc.unit)
      ctx.lineTo(0, dc.unit)
      ctx.stroke()
      // Standard note outer radius (R = size / 2)
      ctx.strokeStyle = '#38bdf8'
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(0, 0, dc.size / 2, 0, Math.PI * 2)
      ctx.stroke()
      // Global click unit diameter circle when kind size differs
      if (Math.abs(dc.size - dc.unit) > 0.5) {
        ctx.strokeStyle = '#a78bfa'
        ctx.setLineDash([4 / safeScale, 4 / safeScale])
        ctx.beginPath()
        ctx.arc(0, 0, dc.unit / 2, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])
      }
    }
  }
  catch (err) {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#f87171'
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.textAlign = 'center'
    const msg = err instanceof Error ? err.message : String(err)
    ctx.fillText(`Draw error: ${msg.slice(0, 64)}`, ctx.canvas.width / 2, ctx.canvas.height / 2)
  }
}
</script>

<template>
  <StageCanvas :paint="paint" :label="`${kind}, ${direction}, ${clip?.id || state?.phase || 'empty'}`" />
</template>
