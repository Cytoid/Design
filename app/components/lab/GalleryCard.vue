<script setup lang="ts">
import type { NoteKind } from '@cytoid/notes'
import type { CanvasFrame } from './StageCanvas.vue'
import { drawScene, group, KIND_LABEL } from '@cytoid/notes'
import { createContext, holdBody, holdBodyAlpha, longHoldBody, renderNote, tokens } from '@cytoid/skin-flat'
import { computed } from 'vue'
import { drawScanline, paintDragChain } from '~/utils/drag-chain'
import { DEMO_HOLD_SECONDS, lifecycle } from '../../composables/clips'
import { palette } from '../../composables/usePalette'
import { review } from '../../composables/useReview'
import { activeSkin } from '../../composables/useSkin'
import NoteCanvas from './NoteCanvas.vue'
import StageCanvas from './StageCanvas.vue'

const props = defineProps<{
  kind: NoteKind
  index: number
}>()
let elapsed = 0

const surfaceClass = computed(() => ({
  dark: 'bg-[#16171d]',
  light: 'bg-gray-200',
  checker: 'bg-[#252733] bg-[image:conic-gradient(#3a3e4c_25%,transparent_0_50%,#3a3e4c_0_75%,transparent_0)] bg-[size:24px_24px]',
}[review.background] ?? 'bg-[#16171d]'))

function paint({ ctx, width, height, dt }: CanvasFrame) {
  if (review.playing)
    elapsed += dt * review.speed
  const skin = activeSkin.value
  if (props.kind === 'drag-head' || props.kind === 'click-drag-head' || props.kind === 'drag-child' || props.kind === 'click-drag-child') {
    paintDragChain(ctx, {
      width,
      height,
      elapsed,
      kind: props.kind,
      direction: review.direction,
      grade: review.grade,
      scale: review.scale,
      judgement: review.judgement,
      timing: review.timing ? review.timingSide : null,
      palette: palette.value,
      skin,
    })
    return
  }
  const { state, t } = lifecycle(props.kind, elapsed, review.grade, review.timingSide, skin)
  const safeScale = Math.max(1e-4, review.scale)
  // Design-pixel evaluation (scale = 1) so PNG/sequence skins scale cleanly.
  const dc = createContext(props.kind, { palette: palette.value, direction: review.direction, scale: 1 })
  const hold = props.kind === 'hold' || props.kind === 'long-hold'
  const up = review.direction === 'up'
  ctx.translate(width / 2, height / 2 + (hold ? (up ? 36 : -36) : 0))
  const drop = props.kind.startsWith('drop-')
  const anchor = hold ? (props.kind === 'hold' ? (up ? -100 : 100) : (up ? -1 : 1) * height * 0.325) : 0
  const near = (up ? 1 : -1) * (height / 2 - (hold ? 36 : 0))
  const scanY = drop ? 0 : near + ((anchor - near) / (hold ? 1.5 + DEMO_HOLD_SECONDS : 1.5)) * t
  const onCard = Math.abs(scanY) <= height / 2 + (hold ? 36 : 0)
  if (!state) {
    if (onCard)
      drawScanline(ctx, width, scanY)
    return
  }
  try {
    const bodyAlpha = hold ? holdBodyAlpha(props.kind, state, skin) : 0
    if (hold && bodyAlpha > 0.001) {
      const progress = state.phase === 'holding' ? state.progress : 0
      const appear = state.phase === 'enter' ? state.p : 1
      const body = props.kind === 'hold'
        ? holdBody({ length: 100 / safeScale, progress, appear, t: state.phase === 'holding' ? state.t : 0 }, dc, skin)
        : longHoldBody({ top: height / safeScale, bottom: height / safeScale, progress, appear, t: state.phase === 'holding' ? state.t : 0, holdDuration: DEMO_HOLD_SECONDS }, dc, skin)
      const scaledBody = group([body], { transform: { scale: safeScale } })
      drawScene(ctx, bodyAlpha < 0.999 ? group([scaledBody], { opacity: bodyAlpha, isolate: true }) : scaledBody)
    }

    // Drops fall from above onto the locked line and ride past it during exit/miss.
    let fall = 0
    if (drop) {
      if (state.phase === 'enter') {
        fall = -(1 - t / 1.5) * height * 0.35
      }
      else if (state.phase === 'exit' || state.phase === 'miss') {
        const since = state.phase === 'exit' ? state.t : (state.since ?? state.t)
        const speed = (height * 0.35) / 1.5
        fall = Math.min(height * tokens.time.exit.drop.travel, speed * since)
      }
    }
    const fx = renderNote(props.kind, state, dc, { judgement: review.judgement, timing: review.timing, skin })
    const fy = (hold && state.phase === 'clear' ? anchor : 0) + fall
    drawScene(ctx, group([fx], { transform: { y: fy, scale: safeScale } }))
  }
  catch {
    // Diagnostics page surfaces detailed errors; keep gallery responsive.
  }
  if (onCard)
    drawScanline(ctx, width, scanY)
}
</script>

<template>
  <article class="border border-default rounded-xl overflow-hidden bg-elevated">
    <header class="flex items-center gap-2.5 px-4.5 py-3.5">
      <span class="font-mono text-xs text-muted">{{ String(index + 1).padStart(2, '0') }}</span>
      <h3 class="text-sm flex-1 text-default">
        {{ KIND_LABEL[kind] }}
      </h3>
      <UButton
        :to="`/notes/inspector/${kind}`"
        size="xs"
        variant="ghost"
        color="neutral"
        trailing-icon="i-lucide-arrow-up-right"
      >
        Inspect
      </UButton>
    </header>
    <div class="h-[230px] grid grid-cols-[1fr_100px] border-y border-default" :class="surfaceClass">
      <div class="relative min-w-0">
        <StageCanvas :paint="paint" :label="`${kind} full lifecycle`" />
        <span class="absolute bottom-3 left-3.5 text-[9px] tracking-[1.4px] text-gray-400">ANIMATION</span>
      </div>
      <div class="relative min-w-0 border-l border-default/25">
        <NoteCanvas :kind="kind" :direction="review.direction" :state="{ phase: 'enter', p: 1 }" :scale="review.scale * 0.55" />
        <span class="absolute bottom-3 left-3.5 text-[9px] tracking-[1.4px] text-gray-400">READY</span>
      </div>
    </div>
  </article>
</template>
