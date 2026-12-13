<script setup lang="ts">
import type { NoteKind } from '@cytoid/notes'
import type { CanvasFrame } from './StageCanvas.vue'
import { drawScene, group } from '@cytoid/notes'
import { createContext, holdBody, holdBodyAlpha, longHoldBody, renderNote } from '@cytoid/skin-flat'
import { computed, ref } from 'vue'
import { drawScanline, paintDragChain } from '~/utils/drag-chain'
import { DEMO_HOLD_SECONDS, lifecycle } from '../../composables/clips'
import { palette } from '../../composables/usePalette'
import { activeSkin, activeSkinEntry } from '../../composables/useSkin'
import StageCanvas from './StageCanvas.vue'

const tabs: { label: string, kind: NoteKind }[] = [
  { label: 'Click', kind: 'click' },
  { label: 'Hold', kind: 'hold' },
  { label: 'Drag', kind: 'drag-child' },
  { label: 'Flick', kind: 'flick' },
  { label: 'Drop click', kind: 'drop-click' },
]
const tabItems = tabs.map(t => ({ label: t.label, value: t.kind }))
const active = ref(tabs[0]!.kind)
const kind = computed(() => active.value as NoteKind)
let elapsed = 0

function paint({ ctx, width, height, dt }: CanvasFrame) {
  elapsed += dt
  const skin = activeSkin.value
  const scale = 0.9
  if (kind.value === 'drag-child') {
    paintDragChain(ctx, {
      width,
      height,
      elapsed,
      kind: 'drag-child',
      direction: 'up',
      grade: 'perfect',
      scale,
      judgement: true,
      palette: palette.value,
      skin,
    })
    return
  }

  const grade = 'perfect' as const
  const direction = 'up' as const
  const { state, t, span } = lifecycle(kind.value, elapsed, grade, undefined, skin)
  const dc = createContext(kind.value, { palette: palette.value, direction, scale: 1 })
  const hold = kind.value === 'hold' || kind.value === 'long-hold'
  ctx.translate(width / 2, height / 2 + (hold ? 64 : 0))
  const drop = kind.value.startsWith('drop-')
  const bodyLength = height * 0.55
  const anchor = hold ? (kind.value === 'hold' ? -bodyLength : -height * 0.325) : 0
  const near = height / 2 - (hold ? 64 : 0)
  const scanStart = kind.value === 'hold' ? bodyLength * (1.5 / DEMO_HOLD_SECONDS) : near
  const scanY = drop ? 0 : scanStart + ((anchor - scanStart) / (hold ? span : 1.5)) * t
  const onStage = Math.abs(scanY) <= height / 2 + (hold ? 64 : 0)
  if (!state) {
    if (onStage)
      drawScanline(ctx, width, scanY)
    return
  }
  const bodyAlpha = hold ? holdBodyAlpha(kind.value, state, skin) : 0
  if (hold && bodyAlpha > 0.001) {
    const progress = state.phase === 'holding' ? state.progress : 0
    const appear = state.phase === 'enter' ? state.p : 1
    const body = kind.value === 'hold'
      ? holdBody({ length: bodyLength / scale, progress, appear, t: state.phase === 'holding' ? state.t : 0 }, dc, skin)
      : longHoldBody({ top: height / scale, bottom: height / scale, progress, appear, t: state.phase === 'holding' ? state.t : 0, holdDuration: DEMO_HOLD_SECONDS }, dc, skin)
    const scaledBody = group([body], { transform: { scale } })
    drawScene(ctx, bodyAlpha < 0.999 ? group([scaledBody], { opacity: bodyAlpha, isolate: true }) : scaledBody)
  }

  const fall = drop && state.phase === 'enter' ? -(1 - t / 1.5) * height * 0.35 : 0
  const fx = renderNote(kind.value, state, dc, { judgement: true, skin })
  const fy = (hold && state.phase === 'clear' ? anchor : 0) + fall
  drawScene(ctx, group([fx], { transform: { y: fy, scale } }))
  if (onStage)
    drawScanline(ctx, width, scanY)
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between gap-3 mb-4">
      <UTabs
        v-model="active"
        :items="tabItems"
        :content="false"
        size="sm"
      />
      <UBadge :color="activeSkinEntry.source === 'custom' ? 'primary' : 'neutral'" variant="subtle" size="sm">
        {{ activeSkinEntry.name }}
      </UBadge>
    </div>
    <div class="rounded-2xl border border-default bg-[#16171d] overflow-hidden shadow-2xl shadow-black/40">
      <div class="relative h-[360px]">
        <StageCanvas :paint="paint" :label="`${kind} note preview`" />
      </div>
    </div>
  </div>
</template>
