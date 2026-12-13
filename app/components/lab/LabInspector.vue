<script setup lang="ts">
import type { Clip, ClipMode, Direction, DrawContext, Grade, NoteKind, NoteSkin, SceneNode, Skin, Timing } from '@cytoid/notes'
import type { SelectItem } from '@nuxt/ui'
import type { SkinEntry } from '../../composables/useSkin'
import {
  clipsOf,
  compileAnimation,
  drawScene,
  GRADES,
  group,
  noteTiming,
  renderFeedback,
  slotRegistry,
  TIMED_GRADES,
  TIMINGS,
} from '@cytoid/notes'
import { chainLink, createContext, holdBody, longHoldBody } from '@cytoid/skin-flat'
import { computed, ref, watch } from 'vue'
import { clipMax } from '../../composables/clips'
import { palette } from '../../composables/usePalette'
import { review } from '../../composables/useReview'
import {
  activeSkin,
  activeSkinEntry,
  downloadBlob,
  officialSkin,
  officialSkinDocument,
} from '../../composables/useSkin'
import { useTransport } from '../../composables/useTransport'
import LabNoteCanvas from './NoteCanvas.vue'

type CompareMode = 'off' | 'direction' | 'official'
type CustomDrawFn = (x: number, ctx: DrawContext) => SceneNode | null

interface ResolvedClipTarget {
  id: string
  mode: ClipMode
  duration: number
  clip?: Clip
  customDraw?: CustomDrawFn
  note?: string
  error?: string
}

const props = defineProps<{ kind: NoteKind }>()
const route = useRoute()

const SLOT_ALIAS: Record<string, string> = {
  'body': 'hold-body',
  'chainLink': 'chain-link',
  'press': 'hold-press',
  'loopUnder': 'hold-loop-under',
  'loopOver': 'hold-loop-over',
  'progress': 'hold-progress',
  'clear:perfect': 'clear-perfect',
  'clear:great': 'clear-great',
  'clear:good': 'clear-good',
  'clear:bad': 'clear-bad',
}

function feedbackClipsOf(skin: NoteSkin, kind: NoteKind): Clip[] {
  const fb = skin[kind].feedback
  return [
    ...GRADES.map(grade => fb.judgement[grade]),
    ...TIMED_GRADES.flatMap(grade => TIMINGS.map(tm => fb.timing[grade]?.[tm])),
    ...TIMED_GRADES.flatMap(grade => TIMINGS.map(tm => fb.combined[grade]?.[tm])),
  ].filter((clip): clip is Clip => clip != null)
}

const standardClips = computed(() => clipsOf(activeSkin.value[props.kind]))
const feedbackClips = computed(() => feedbackClipsOf(activeSkin.value, props.kind))
const hasHoldBody = computed(() => props.kind === 'hold' || props.kind === 'long-hold')
const hasChainLink = computed(() => props.kind === 'drag-head' || props.kind === 'click-drag-head')

const rawAnimationIds = computed(() => {
  const anims = activeSkinEntry.value.document?.animations
  return anims ? Object.keys(anims).sort((a, b) => a.localeCompare(b)) : []
})

const validClipIds = computed(() => {
  const set = new Set<string>()
  for (const contract of slotRegistry.values()) {
    if (contract.kind === props.kind)
      set.add(contract.id)
  }
  for (const c of standardClips.value)
    set.add(c.id)
  if (hasHoldBody.value)
    set.add('hold-body')
  if (hasChainLink.value)
    set.add('chain-link')
  for (const c of feedbackClips.value)
    set.add(c.id)
  for (const id of rawAnimationIds.value)
    set.add(`anim:${id}`)
  return set
})

const clipItems = computed<SelectItem[][]>(() => {
  const groups: SelectItem[][] = []
  if (standardClips.value.length > 0) {
    groups.push([
      { type: 'label', label: 'Note clips' },
      ...standardClips.value.map(c => ({ label: c.id, value: c.id })),
    ])
  }

  const parametric: SelectItem[] = []
  if (hasHoldBody.value)
    parametric.push({ label: 'hold-body (parametric)', value: 'hold-body' })
  if (hasChainLink.value)
    parametric.push({ label: 'chain-link (parametric)', value: 'chain-link' })
  if (parametric.length > 0)
    groups.push([{ type: 'label', label: 'Parametric' }, ...parametric])

  if (feedbackClips.value.length > 0) {
    groups.push([
      { type: 'label', label: 'Feedback' },
      ...feedbackClips.value.map(c => ({ label: c.id, value: c.id })),
    ])
  }

  if (rawAnimationIds.value.length > 0) {
    groups.push([
      { type: 'label', label: 'Raw animations (sandbox)' },
      ...rawAnimationIds.value.map(id => ({ label: id, value: `anim:${id}` })),
    ])
  }

  return groups
})

const clipId = ref<string>(standardClips.value[0]?.id ?? 'enter')

function resolveQueryClip(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw)
    return null
  const trimmed = raw.trim()
  const candidates = [trimmed]
  if (SLOT_ALIAS[trimmed])
    candidates.push(SLOT_ALIAS[trimmed]!)
  const prefix = `${props.kind}:`
  if (trimmed.startsWith(prefix)) {
    const stripped = trimmed.slice(prefix.length)
    candidates.push(stripped)
    if (SLOT_ALIAS[stripped])
      candidates.push(SLOT_ALIAS[stripped]!)
  }
  candidates.push(`anim:${trimmed}`)

  for (const candidate of candidates) {
    if (validClipIds.value.has(candidate))
      return candidate
  }
  return null
}

watch(
  [() => route.query.clip, validClipIds],
  ([queryClip]) => {
    const matched = resolveQueryClip(queryClip)
    if (matched) {
      clipId.value = matched
    }
    else if (!validClipIds.value.has(clipId.value)) {
      clipId.value = standardClips.value[0]?.id ?? 'enter'
    }
  },
  { immediate: true },
)

function resolveTarget(
  id: string,
  skin: NoteSkin,
  doc: Skin | null,
  loadedSource?: SkinEntry['loaded'],
): ResolvedClipTarget | null {
  const std = clipsOf(skin[props.kind]).find(c => c.id === id)
  if (std) {
    return {
      id: std.id,
      mode: std.mode,
      duration: std.duration,
      clip: std,
      note: std.note,
    }
  }

  if (id === 'hold-body' && (props.kind === 'hold' || props.kind === 'long-hold')) {
    if (!skin[props.kind].body)
      return null
    return {
      id: 'hold-body',
      mode: 'progress',
      duration: 1.8,
      customDraw: (progress, dc) => {
        const t = progress * 1.8
        return props.kind === 'hold'
          ? holdBody({ length: 140, progress, appear: 1, t, holdDuration: 1.8 }, dc, skin)
          : longHoldBody({ top: 180, bottom: 180, progress, appear: 1, t, holdDuration: 1.8 }, dc, skin)
      },
      note: 'Parametric hold body evaluated across progress 0..1 (length 140 / top & bottom 180, duration 1.8s).',
    }
  }

  if (id === 'chain-link' && (props.kind === 'drag-head' || props.kind === 'click-drag-head')) {
    if (!skin[props.kind].chainLink)
      return null
    const period = doc?.slots[`${props.kind}:chainLink`]?.period ?? noteTiming.chainLinkLoop
    return {
      id: 'chain-link',
      mode: 'loop',
      duration: period,
      customDraw: (t, dc) => chainLink({ length: 180, t }, dc, skin),
      note: 'Parametric drag chain link evaluated along +y (length 180).',
    }
  }

  const fb = feedbackClipsOf(skin, props.kind).find(c => c.id === id)
  if (fb) {
    return {
      id: fb.id,
      mode: fb.mode,
      duration: fb.duration,
      clip: fb,
      note: fb.note,
    }
  }

  if (id.startsWith('anim:')) {
    const animId = id.slice(5)
    const anim = doc?.animations[animId]
    if (!doc || !anim)
      return null
    const duration = anim.type === 'sequence' && anim.fps && anim.fps > 0
      ? Math.max(0.1, anim.frames.length / anim.fps)
      : 1
    try {
      const compiled = compileAnimation(loadedSource ?? doc, animId)
      return {
        id,
        mode: 'normalized',
        duration,
        customDraw: (p, dc) => compiled(p, dc, { elapsed: p * duration, duration }),
        note: `Raw animation sandbox (${anim.type}) — progress 0..1.`,
      }
    }
    catch (err) {
      return {
        id,
        mode: 'normalized',
        duration: 1,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  return null
}

const activeTarget = computed<ResolvedClipTarget>(() => {
  const resolved = resolveTarget(
    clipId.value,
    activeSkin.value,
    activeSkinEntry.value.document,
    activeSkinEntry.value.loaded,
  )
  if (resolved)
    return resolved
  return {
    id: clipId.value || 'enter',
    mode: 'normalized',
    duration: 1,
    note: 'This slot is not defined by the active skin and renders transparent.',
  }
})

const officialTarget = computed<ResolvedClipTarget | null>(() =>
  resolveTarget(clipId.value, officialSkin, officialSkinDocument, null),
)

const transportClip = computed(() => ({
  mode: activeTarget.value.mode,
  duration: activeTarget.value.duration,
}))

const { x, playing, loop, speed, step } = useTransport(transportClip)
const fps = ref(30)
const zoom = ref(1)
const onion = ref(false)
const showBounds = ref(false)
const showReference = ref(false)
const compareMode = ref<CompareMode>('off')
const filmstrip = ref(true)
const count = ref(9)
const samples = computed(() => Array.from({ length: count.value }, (_, i) => i / (count.value - 1) * clipMax(transportClip.value)))

const directions: { label: string, value: Direction }[] = [
  { label: 'up', value: 'up' },
  { label: 'down', value: 'down' },
]
const compareItems: { label: string, value: CompareMode }[] = [
  { label: 'Off', value: 'off' },
  { label: 'Direction (↑ / ↓)', value: 'direction' },
  { label: 'vs Official Flat', value: 'official' },
]
const timingItems: { label: string, value: Timing }[] = [
  { label: 'Fast', value: 'fast' },
  { label: 'Slow', value: 'slow' },
]
const timing = computed(() => review.timing ? review.timingSide : null)
const fpsItems = [{ label: '30', value: 30 }, { label: '60', value: 60 }]
const speedItems = [0.25, 0.5, 1, 2].map(s => ({ label: `${s}×`, value: s }))
const countItems = [{ label: '5', value: 5 }, { label: '9', value: 9 }, { label: '13', value: 13 }]
const surfaceClass = computed(() => ({
  dark: 'bg-[#16171d]',
  light: 'bg-gray-200',
  checker: 'bg-[#252733] bg-[image:conic-gradient(#3a3e4c_25%,transparent_0_50%,#3a3e4c_0_75%,transparent_0)] bg-[size:24px_24px]',
}[review.background] ?? 'bg-[#16171d]'))

const isSplit = computed(() => compareMode.value !== 'off')
const isRawAnimation = computed(() => clipId.value.startsWith('anim:'))

function snapshotPng() {
  if (!import.meta.client)
    return
  const size = 512
  const dpr = 2
  const canvas = document.createElement('canvas')
  canvas.width = size * dpr
  canvas.height = size * dpr
  const ctx = canvas.getContext('2d')
  if (!ctx)
    return

  if (review.background === 'dark') {
    ctx.fillStyle = '#16171d'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  else if (review.background === 'light') {
    ctx.fillStyle = '#e5e7eb'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }

  const dc = createContext(props.kind, {
    palette: palette.value,
    direction: review.direction,
    scale: 1,
  })
  const safeScale = Math.max(1e-4, zoom.value) * dpr
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.scale(safeScale, safeScale)

  const target = activeTarget.value
  let node: SceneNode | null = null
  if (target.customDraw) {
    node = target.customDraw(x.value, dc)
  }
  else if (target.clip) {
    node = target.clip.draw(x.value, dc)
    const grade = target.clip.id.startsWith('clear-')
      ? target.clip.id.slice(6) as Grade
      : target.clip.id === 'miss'
        ? 'miss'
        : null
    if (node && grade) {
      const fb = renderFeedback(grade, timing.value ?? undefined, x.value, dc, activeSkin.value, {
        judgement: review.judgement,
        timing: !!timing.value,
      })
      if (fb)
        node = group([node, fb])
    }
  }

  if (node)
    drawScene(ctx, node)

  const filename = `${activeSkinEntry.value.id}-${props.kind}-${clipId.value}.png`
  canvas.toBlob((blob) => {
    if (blob)
      downloadBlob(blob, filename)
  }, 'image/png')
}
</script>

<template>
  <div>
    <div class="space-y-3.5 rounded-xl border border-default bg-elevated px-5 py-4">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Clip
          <USelect v-model="clipId" :items="clipItems" class="w-56" />
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Direction
          <USelect v-model="review.direction" :items="directions" class="w-24" />
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Compare
          <USelect v-model="compareMode" :items="compareItems" class="w-40" />
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Zoom
          <USlider v-model="zoom" :min="1" :max="4" :step="0.25" class="w-24" />
          <span class="font-mono text-default">{{ zoom }}×</span>
        </label>
        <UCheckbox v-model="review.judgement" label="Judgement text" />
        <UCheckbox v-model="review.timing" label="Fast / slow" />
        <USelect v-model="review.timingSide" :items="timingItems" :disabled="!review.timing" class="w-24" aria-label="Timing" />
      </div>

      <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
        <UButton
          :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
          variant="solid"
          color="primary"
          @click="playing = !playing"
        >
          {{ playing ? 'Pause' : 'Play' }}
        </UButton>
        <UButton variant="ghost" icon="i-lucide-arrow-left" aria-label="Previous frame" @click="step(-1, fps)">
          Frame
        </UButton>
        <UButton variant="ghost" trailing-icon="i-lucide-arrow-right" @click="step(1, fps)">
          Frame
        </UButton>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Step FPS
          <USelect v-model="fps" :items="fpsItems" class="w-20" />
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Speed
          <USelect v-model="speed" :items="speedItems" class="w-20" />
        </label>
        <UCheckbox v-model="loop" label="Loop" />
        <span class="ml-auto font-mono text-xs text-primary">{{ x.toFixed(4) }}{{ transportClip.mode === 'once' || transportClip.mode === 'loop' ? ' s' : '' }}</span>
      </div>

      <input
        v-model.number="x"
        type="range"
        min="0"
        :max="clipMax(transportClip)"
        step="0.0001"
        aria-label="Clip timeline"
        class="my-4 w-full cursor-pointer accent-primary"
        @input="playing = false"
      >

      <div class="mb-4 flex justify-between font-mono text-xs text-muted">
        <span>0</span>
        <span>{{ transportClip.mode }} · {{ transportClip.duration > 0 ? `${transportClip.duration}s nominal` : 'frozen (period 0)' }}</span>
        <span>{{ clipMax(transportClip) }}</span>
      </div>

      <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
        <UCheckbox v-model="onion" label="Onion skin ±2 frames" />
        <UCheckbox v-model="showBounds" label="Scene bounds" />
        <UCheckbox v-model="showReference" label="Hitbox & unit guide" />
        <UCheckbox v-model="filmstrip" label="Filmstrip" />
        <label v-if="filmstrip" class="flex items-center gap-2.5 text-xs text-muted">
          Samples
          <USelect v-model="count" :items="countItems" class="w-20" />
        </label>
        <UButton
          size="xs"
          variant="outline"
          color="neutral"
          icon="i-lucide-camera"
          class="sm:ml-auto"
          @click="snapshotPng"
        >
          Snapshot PNG
        </UButton>
      </div>
    </div>

    <UAlert
      v-if="activeTarget.error"
      class="mt-4"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="Animation compile error"
      :description="activeTarget.error"
    />

    <!-- Stage viewport -->
    <div
      class="mt-4 grid h-[470px] overflow-hidden rounded-xl border border-default"
      :class="[surfaceClass, isSplit ? 'grid-cols-2' : 'grid-cols-1']"
    >
      <!-- Official compare: Left pane = Official Flat -->
      <template v-if="compareMode === 'official'">
        <div class="relative min-w-0 overflow-hidden">
          <span class="pointer-events-none absolute top-5 left-6 z-10 text-[10px] tracking-[1.5px] text-gray-400">
            OFFICIAL FLAT · {{ review.direction.toUpperCase() }}
          </span>
          <LabNoteCanvas
            v-if="officialTarget"
            :kind="kind"
            :direction="review.direction"
            :skin="officialSkin"
            :clip="officialTarget.clip"
            :custom-draw="officialTarget.customDraw"
            :x="x"
            :scale="zoom"
            :onion="onion"
            :fps="fps"
            :show-bounds="showBounds"
            :show-reference="showReference"
            :judgement="review.judgement"
            :timing="timing"
          />
          <div v-else class="flex h-full items-center justify-center p-6 text-center text-xs text-muted">
            No matching animation ID in Official Flat
          </div>
        </div>

        <div class="relative min-w-0 overflow-hidden border-l border-default">
          <span class="pointer-events-none absolute top-5 left-6 z-10 text-[10px] tracking-[1.5px] text-gray-400">
            {{ activeSkinEntry.name.toUpperCase() }} · {{ review.direction.toUpperCase() }}
          </span>
          <LabNoteCanvas
            :kind="kind"
            :direction="review.direction"
            :skin="activeSkin"
            :clip="activeTarget.clip"
            :custom-draw="activeTarget.customDraw"
            :x="x"
            :scale="zoom"
            :onion="onion"
            :fps="fps"
            :show-bounds="showBounds"
            :show-reference="showReference"
            :judgement="review.judgement"
            :timing="timing"
          />
        </div>
      </template>

      <!-- Single or Direction compare -->
      <template v-else>
        <div class="relative min-w-0 overflow-hidden">
          <span class="pointer-events-none absolute top-5 left-6 z-10 text-[10px] tracking-[1.5px] text-gray-400">
            {{ compareMode === 'direction' ? 'UP' : review.direction.toUpperCase() }} / {{ activeSkinEntry.name.toUpperCase() }}
          </span>
          <LabNoteCanvas
            :kind="kind"
            :direction="compareMode === 'direction' ? 'up' : review.direction"
            :skin="activeSkin"
            :clip="activeTarget.clip"
            :custom-draw="activeTarget.customDraw"
            :x="x"
            :scale="zoom"
            :onion="onion"
            :fps="fps"
            :show-bounds="showBounds"
            :show-reference="showReference"
            :judgement="review.judgement"
            :timing="timing"
          />
        </div>
        <div v-if="compareMode === 'direction'" class="relative min-w-0 overflow-hidden border-l border-default">
          <span class="pointer-events-none absolute top-5 left-6 z-10 text-[10px] tracking-[1.5px] text-gray-400">
            DOWN / {{ activeSkinEntry.name.toUpperCase() }}
          </span>
          <LabNoteCanvas
            :kind="kind"
            direction="down"
            :skin="activeSkin"
            :clip="activeTarget.clip"
            :custom-draw="activeTarget.customDraw"
            :x="x"
            :scale="zoom"
            :onion="onion"
            :fps="fps"
            :show-bounds="showBounds"
            :show-reference="showReference"
            :judgement="review.judgement"
            :timing="timing"
          />
        </div>
      </template>
    </div>

    <div
      v-if="filmstrip"
      class="mt-4 grid gap-2 overflow-x-auto"
      :style="{ gridTemplateColumns: `repeat(${count}, minmax(70px, 1fr))` }"
    >
      <button
        v-for="(sample, i) in samples"
        :key="i"
        type="button"
        class="relative h-[110px] cursor-pointer overflow-hidden rounded-lg border border-default bg-[#16171d]"
        :class="surfaceClass"
        :aria-label="`Seek to ${sample.toFixed(3)}`"
        @click="x = sample; playing = false"
      >
        <LabNoteCanvas
          :kind="kind"
          :direction="review.direction"
          :skin="activeSkin"
          :clip="activeTarget.clip"
          :custom-draw="activeTarget.customDraw"
          :x="sample"
          :scale="0.4"
        />
        <span class="absolute bottom-1.5 left-2 font-mono text-[10px] text-gray-400">{{ sample.toFixed(3) }}</span>
      </button>
    </div>

    <p v-if="activeTarget.note" class="mt-4 text-xs leading-relaxed text-muted">
      {{ activeTarget.note }}
    </p>
    <p v-else-if="transportClip.mode === 'progress'" class="mt-4 text-xs leading-relaxed text-muted">
      The timeline drives gameplay progress, from 0 to 1.
    </p>
    <p v-else-if="transportClip.mode === 'loop' && transportClip.duration <= 0" class="mt-4 text-xs leading-relaxed text-muted">
      A loop bound with <code>period: 0</code> is frozen on its first frame, so the timeline has nothing to drive.
    </p>
    <p v-else-if="isRawAnimation" class="mt-4 text-xs leading-relaxed text-muted">
      Raw animation sandbox compiles the animation directly from the active skin document without slot binding.
    </p>
  </div>
</template>
