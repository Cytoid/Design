<script setup lang="ts">
import type { Grade, NoteSkin, Palette, Timing } from '@cytoid/notes'
import type { LoadedLevel, ParsedChart } from '@cytoid/player'
import { loadLevelFromUrl, loadLevelFromZip, parseChart, Player } from '@cytoid/player'
import { flat } from '@cytoid/skin-flat'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { palette as reviewPalette } from '../../composables/usePalette'
import { activeSkin, activeSkinEntry, isCustomSkinActive, officialSkin } from '../../composables/useSkin'

type PlayerOptions = ConstructorParameters<typeof Player>[0]
type AutoplaySimMode = 'perfect' | 'mixed' | 'stress'

interface SimEntry {
  grade: Grade
  timing: Timing | null
}

const MIXED_CYCLE: readonly SimEntry[] = [
  { grade: 'perfect', timing: null },
  { grade: 'great', timing: 'fast' },
  { grade: 'good', timing: 'slow' },
  { grade: 'perfect', timing: null },
  { grade: 'great', timing: 'slow' },
  { grade: 'bad', timing: 'fast' },
]

const STRESS_CYCLE: readonly SimEntry[] = [
  { grade: 'perfect', timing: null },
  { grade: 'great', timing: 'fast' },
  { grade: 'good', timing: 'slow' },
  { grade: 'miss', timing: null },
  { grade: 'great', timing: 'slow' },
  { grade: 'bad', timing: 'fast' },
  { grade: 'good', timing: 'fast' },
  { grade: 'miss', timing: null },
]

const hostEl = ref<HTMLElement | null>(null)
const stageContainerEl = ref<HTMLElement | null>(null)
const level = ref<LoadedLevel | null>(null)
const current = ref(-1)
const loading = ref(false)
const loadingSource = ref<'demo' | 'showcase' | 'file' | null>(null)
const error = ref('')
const playing = ref(false)
const time = ref(0)
const duration = ref(0)
const scale = ref(0.85)
const speed = ref(1)
const offsetMs = ref(0)
const bgDim = ref(65)
const judgement = ref(true)
const timing = ref(true)
const playMode = ref(false)
const autoplaySim = ref<AutoplaySimMode>('perfect')
/** Cytoid game mode: ranked / practice judgement windows (same 0.3 s miss deadline) */
const judgeMode = ref<'ranked' | 'practice'>('ranked')
const judgeModeItems = [{ label: 'Ranked', value: 'ranked' }, { label: 'Practice', value: 'practice' }]
const autoplaySimItems: { label: string, value: AutoplaySimMode }[] = [
  { label: 'All Perfect', value: 'perfect' },
  { label: 'Mixed Grades + Fast/Slow', value: 'mixed' },
  { label: 'All Grades + Miss', value: 'stress' },
]
const stats = ref<{ combo: number, maxCombo: number, perfect: number, great: number, good: number, bad: number, miss: number, judged: number, fast: number, slow: number } | null>(null)
const dragging = ref(false)
const previewOfficial = ref(false)
const isFullscreen = ref(false)
const showPerfHud = ref(false)
const measuredFps = ref(0)
const bgUrl = ref<string | null>(null)
const bgLoadFailed = ref(false)

let player: Player | null = null
let uiTimer = 0
let fpsRafId = 0

const difficulty = computed(() => (level.value && current.value >= 0 ? level.value.difficulties[current.value] : null))
const noteCount = computed(() => difficulty.value?.chart?.note_list.length ?? 0)
const effectiveSkin = computed<NoteSkin>(() => (previewOfficial.value && isCustomSkinActive.value ? officialSkin : activeSkin.value))
const effectiveSkinName = computed(() => (previewOfficial.value && isCustomSkinActive.value ? 'Flat (Official)' : activeSkinEntry.value.name))

const speedItems = [0.25, 0.5, 0.75, 1, 1.5, 2].map(s => ({ label: `${s}×`, value: s }))

function fmt(t: number) {
  const s = Math.max(0, Math.floor(t))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function autoplayJudgeOptions(mode: AutoplaySimMode): Pick<PlayerOptions, 'grades' | 'timings'> {
  if (mode === 'mixed') {
    return {
      grades: (i: number) => MIXED_CYCLE[i % MIXED_CYCLE.length]!.grade,
      timings: (i: number) => MIXED_CYCLE[i % MIXED_CYCLE.length]!.timing,
    }
  }
  if (mode === 'stress') {
    return {
      grades: (i: number) => STRESS_CYCLE[i % STRESS_CYCLE.length]!.grade,
      timings: (i: number) => STRESS_CYCLE[i % STRESS_CYCLE.length]!.timing,
    }
  }
  return {
    grades: undefined,
    timings: undefined,
  }
}

function stopFpsLoop() {
  if (fpsRafId) {
    cancelAnimationFrame(fpsRafId)
    fpsRafId = 0
  }
  measuredFps.value = 0
}

function startFpsLoop() {
  if (!import.meta.client || fpsRafId)
    return
  const deltas: number[] = []
  let lastTs = 0
  let lastEmit = 0

  const step = (ts: number) => {
    if (!showPerfHud.value) {
      fpsRafId = 0
      return
    }
    if (lastTs > 0) {
      const dt = ts - lastTs
      if (dt > 0 && dt < 1000) {
        deltas.push(dt)
        if (deltas.length > 30)
          deltas.shift()
      }
    }
    lastTs = ts
    if (ts - lastEmit >= 200 && deltas.length > 0) {
      const avg = deltas.reduce((sum, v) => sum + v, 0) / deltas.length
      measuredFps.value = avg > 0 ? Math.round(1000 / avg) : 0
      lastEmit = ts
    }
    fpsRafId = requestAnimationFrame(step)
  }

  fpsRafId = requestAnimationFrame(step)
}

watch(showPerfHud, (enabled) => {
  if (enabled)
    startFpsLoop()
  else
    stopFpsLoop()
})

watch(isCustomSkinActive, (custom) => {
  if (!custom)
    previewOfficial.value = false
})

watch(
  () => level.value?.background ?? null,
  (blob) => {
    if (bgUrl.value) {
      URL.revokeObjectURL(bgUrl.value)
      bgUrl.value = null
    }
    bgLoadFailed.value = false
    if (import.meta.client && blob && blob.size > 0 && !blob.type.startsWith('text/html'))
      bgUrl.value = URL.createObjectURL(blob)
  },
  { immediate: true },
)

function onFullscreenChange() {
  isFullscreen.value = document.fullscreenElement === stageContainerEl.value
}

async function toggleFullscreen() {
  const el = stageContainerEl.value
  if (!el)
    return
  try {
    if (document.fullscreenElement)
      await document.exitFullscreen()
    else
      await el.requestFullscreen()
  }
  catch {
    // Fullscreen may be blocked or unsupported in the current browser context.
  }
}

function toggleSkinPreview() {
  if (!isCustomSkinActive.value)
    return
  previewOfficial.value = !previewOfficial.value
}

function onKeydown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat)
    return
  const target = e.target as HTMLElement | null
  if (target) {
    if (target.isContentEditable)
      return
    const tag = target.tagName
    if (tag === 'TEXTAREA' || tag === 'SELECT')
      return
    if (tag === 'INPUT') {
      const inputType = (target as HTMLInputElement).type
      if (inputType !== 'range' && inputType !== 'checkbox' && inputType !== 'button')
        return
    }
  }
  if ((e.key === 's' || e.key === 'S') && isCustomSkinActive.value) {
    e.preventDefault()
    toggleSkinPreview()
  }
}

async function mount() {
  if (!hostEl.value || player)
    return
  player = new Player({
    appearance: flat,
    skin: effectiveSkin.value,
    palette: reviewPalette.value,
    scale: scale.value,
    judgement: judgement.value,
    timing: timing.value,
    deviceOffset: offsetMs.value / 1000,
    rate: speed.value,
    playMode: playMode.value,
    judgeMode: judgeMode.value,
    ...autoplayJudgeOptions(autoplaySim.value),
  })
  await player.attach(hostEl.value)
  uiTimer = window.setInterval(() => {
    if (!player || dragging.value)
      return
    time.value = player.time
    if (player.playing !== playing.value)
      playing.value = player.playing
    const d = player.duration
    if (d > 0 && Math.abs(d - duration.value) > 0.25)
      duration.value = d
    if (player.playMode) {
      const s = player.stats
      if (s && s.judged !== stats.value?.judged)
        stats.value = { ...s }
    }
    else if (stats.value) {
      stats.value = null
    }
  }, 1000 / 30)
}

onMounted(() => {
  void mount()
  document.addEventListener('fullscreenchange', onFullscreenChange)
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  window.clearInterval(uiTimer)
  stopFpsLoop()
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  window.removeEventListener('keydown', onKeydown)
  if (bgUrl.value) {
    URL.revokeObjectURL(bgUrl.value)
    bgUrl.value = null
  }
  player?.destroy()
  player = null
})

watch(reviewPalette, (p: Palette) => player?.setPalette(p))
watch(effectiveSkin, (skin: NoteSkin) => player?.updateOptions({ skin }))
watch([scale, judgement, timing], () => player?.updateOptions({ scale: scale.value, judgement: judgement.value, timing: timing.value }))
watch(playMode, () => {
  stats.value = null
  player?.updateOptions({ playMode: playMode.value })
})
watch(judgeMode, () => player?.updateOptions({ judgeMode: judgeMode.value }))
watch(autoplaySim, mode => player?.updateOptions(autoplayJudgeOptions(mode)))
watch(speed, () => {
  player?.updateOptions({ rate: speed.value })
  if (playing.value)
    player?.play(player.time)
})
watch(offsetMs, () => player?.updateOptions({ deviceOffset: offsetMs.value / 1000 }))

// import.meta.env.BASE_URL is Nuxt's build assets dir (/_nuxt/), not the
// router base — resolve bundled levels against the app base instead
const baseURL = useRuntimeConfig().app.baseURL
const DEMO_LEVEL = `${baseURL}level/teages.yunomi.yumeiroparedo/`
const SHOWCASE_LEVEL = `${baseURL}level/skin-showcase/`

async function loadFromBuiltInUrl(url: string, source: 'demo' | 'showcase') {
  error.value = ''
  loading.value = true
  loadingSource.value = source
  try {
    const loaded = await loadLevelFromUrl(url)
    level.value = loaded
    current.value = playableIndex(loaded)
  }
  catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    level.value = null
  }
  finally {
    loading.value = false
    loadingSource.value = null
  }
}

function loadDemo() {
  return loadFromBuiltInUrl(DEMO_LEVEL, 'demo')
}

function loadShowcase() {
  return loadFromBuiltInUrl(SHOWCASE_LEVEL, 'showcase')
}

async function load(file: File) {
  error.value = ''
  loading.value = true
  loadingSource.value = 'file'
  try {
    const loaded = await loadLevelFromZip(file)
    level.value = loaded
    current.value = playableIndex(loaded)
    if (current.value < 0)
      error.value = loaded.difficulties.some(d => d.legacy) ? 'Only legacy C1 charts found (converter not ported yet).' : 'No playable chart in this level.'
  }
  catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    level.value = null
  }
  finally {
    loading.value = false
    loadingSource.value = null
  }
}

const uploadedFile = ref<File | null>(null)
watch(uploadedFile, (file) => {
  if (file) {
    void load(file)
    // reset so picking the same file again still fires
    uploadedFile.value = null
  }
})

function playableIndex(loaded: LoadedLevel) {
  return loaded.difficulties.findIndex(d => d.chart != null)
}

watch(difficulty, (d) => {
  if (!player || !d?.chart)
    return
  player.pause()
  playing.value = false
  stats.value = null
  const parsed: ParsedChart = parseChart(d.chart)
  const audio = d.audio && !d.audio.type.startsWith('text/html') ? d.audio : null
  player.load(d.chart, audio)
  duration.value = player.duration
  time.value = 0
  player.seek(0)
  void parsed
})

function toggle() {
  if (!player || !difficulty.value?.chart)
    return
  if (player.playing) {
    player.pause()
    playing.value = false
  }
  else {
    if (player.time >= duration.value - 0.05)
      player.seek(0)
    player.play()
    playing.value = true
  }
}

function onTimeline(e: Event) {
  if (!player)
    return
  const v = Number((e.target as HTMLInputElement).value)
  time.value = v
  player.seek(v)
}

function onDrop(e: DragEvent) {
  e.preventDefault()
  const file = e.dataTransfer?.files?.[0]
  if (file)
    void load(file)
}

const activePointers = new Map<number, { x: number, y: number }>()
function toLocal(e: PointerEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
function onDown(e: PointerEvent) {
  if (!player?.playMode || !playing.value)
    return
  const p = toLocal(e)
  activePointers.set(e.pointerId, p)
  player.press(p.x, p.y, e.pointerId)
}
function onMove(e: PointerEvent) {
  if (!player)
    return
  const p = toLocal(e)
  if (activePointers.has(e.pointerId))
    activePointers.set(e.pointerId, p)
  player.move(p.x, p.y, e.pointerId)
}
function onUp(e: PointerEvent) {
  if (!player || !activePointers.has(e.pointerId))
    return
  activePointers.delete(e.pointerId)
  player.release(e.pointerId)
}
</script>

<template>
  <div>
    <div class="rounded-xl border border-default bg-elevated px-5 py-4 space-y-3.5 mb-6">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
        <UButton
          :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
          variant="soft"
          :disabled="!difficulty?.chart"
          @click="toggle"
        >
          {{ playing ? 'Pause' : 'Play' }}
        </UButton>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Speed
          <USelect v-model="speed" :items="speedItems" class="w-20" />
        </label>
        <UCheckbox v-model="playMode" label="Play mode (tap to judge)" />
        <label v-if="playMode" class="flex items-center gap-2.5 text-xs text-muted">
          Judge
          <USelect v-model="judgeMode" :items="judgeModeItems" class="w-28" />
        </label>
        <label v-else class="flex items-center gap-2.5 text-xs text-muted">
          Simulation
          <USelect v-model="autoplaySim" :items="autoplaySimItems" class="w-52" />
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Offset
          <USlider v-model="offsetMs" :min="-200" :max="200" :step="5" class="w-24" />
          <span class="font-mono text-default">{{ offsetMs }} ms</span>
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Note scale
          <USlider v-model="scale" :min="0.7" :max="1" :step="0.01" class="w-24" />
          <span class="font-mono text-default">{{ scale.toFixed(2) }}×</span>
        </label>
        <label class="flex items-center gap-2.5 text-xs text-muted">
          Background dim
          <USlider v-model="bgDim" :min="0" :max="100" :step="5" class="w-24" />
          <span class="font-mono text-default">{{ bgDim }}%</span>
        </label>
        <UCheckbox v-model="judgement" label="Judgement text" />
        <UCheckbox v-model="timing" label="Fast / slow" />
        <UCheckbox v-model="showPerfHud" label="Perf HUD" />
        <span class="ml-auto font-mono text-primary text-xs">{{ fmt(time) }} / {{ fmt(duration) }}</span>
      </div>
      <input
        type="range"
        min="0"
        :max="duration || 1"
        step="0.01"
        :value="time"
        aria-label="Chart time"
        class="w-full accent-primary cursor-pointer"
        @pointerdown="dragging = true"
        @input="onTimeline"
        @change="dragging = false"
        @pointerup="dragging = false"
      >
      <div class="flex justify-between text-xs text-muted font-mono">
        <span>00:00</span>
        <span>{{ fmt(duration) }}</span>
      </div>
    </div>

    <div class="grid lg:grid-cols-[minmax(0,1fr)_260px] gap-5 items-start">
      <div
        ref="stageContainerEl"
        class="rounded-xl border border-default bg-elevated overflow-hidden flex flex-col gap-3"
      >
        <div class="flex flex-wrap justify-between items-center gap-3 px-6 pt-5 pb-2">
          <div class="min-w-0">
            <h3 class="text-[17px] font-medium text-default truncate">
              {{ level?.title || 'No level loaded' }}
            </h3>
            <div v-if="level" class="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px] text-muted mt-0.5">
              <span>{{ level.artist }}</span>
              <span v-if="difficulty">{{ difficulty.name }} · LV {{ difficulty.difficulty }}</span>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <UButton
              v-if="isCustomSkinActive"
              size="xs"
              :variant="previewOfficial ? 'outline' : 'soft'"
              :color="previewOfficial ? 'neutral' : 'primary'"
              icon="i-lucide-arrow-left-right"
              title="Toggle between Custom Skin and Official Flat (hotkey: S)"
              @click="toggleSkinPreview"
            >
              <span>{{ previewOfficial ? 'A/B: Official Flat' : `A/B: ${activeSkinEntry.name}` }}</span>
              <span class="ml-1 rounded border border-current/25 px-1 py-0.25 font-mono text-[10px] opacity-80">S</span>
            </UButton>
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              :icon="isFullscreen ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
              :aria-label="isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'"
              @click="toggleFullscreen"
            >
              {{ isFullscreen ? 'Exit' : 'Fullscreen' }}
            </UButton>
          </div>
        </div>
        <div
          class="relative w-full bg-[#16171d] border-y border-default overflow-hidden"
          :class="isFullscreen ? 'flex-1 min-h-0' : 'aspect-video'"
          style="touch-action: none"
          @dragover.prevent
          @drop="onDrop"
          @pointerdown="onDown"
          @pointermove="onMove"
          @pointerup="onUp"
          @pointercancel="onUp"
        >
          <img
            v-if="bgUrl && !bgLoadFailed"
            :src="bgUrl"
            alt=""
            aria-hidden="true"
            class="absolute inset-0 size-full object-cover pointer-events-none select-none"
            @error="bgLoadFailed = true"
          >
          <div
            v-if="bgUrl && !bgLoadFailed"
            class="absolute inset-0 bg-black pointer-events-none"
            :style="{ opacity: bgDim / 100 }"
          />
          <div ref="hostEl" class="absolute inset-0" />
          <div
            v-if="showPerfHud"
            class="pointer-events-none absolute top-3 right-3 rounded-lg border border-white/10 bg-black/65 px-2.5 py-1.5 font-mono text-[11px] text-white/90 backdrop-blur-sm space-y-0.5"
          >
            <div class="flex items-center justify-between gap-4">
              <span class="text-white/60">FPS</span>
              <span>{{ measuredFps > 0 ? measuredFps : '—' }}</span>
            </div>
            <div class="flex items-center justify-between gap-4">
              <span class="text-white/60">NOTES</span>
              <span>{{ noteCount }}</span>
            </div>
            <div class="flex items-center justify-between gap-4">
              <span class="text-white/60">SKIN</span>
              <span class="max-w-36 truncate">{{ effectiveSkinName }}</span>
            </div>
          </div>
          <div
            v-if="!level"
            class="absolute inset-0 grid place-items-center pointer-events-none"
          >
            <div class="text-center text-xs text-muted leading-relaxed">
              <p class="text-[15px] text-default">
                Drop a <code class="text-primary/90 bg-muted px-1.5 py-1 rounded font-mono">.cytoidlevel</code> here
              </p>
              <p>or pick one on the right.</p>
            </div>
          </div>
        </div>
        <div class="flex flex-wrap justify-between items-center gap-3 px-6 pb-5 font-mono text-[10px] text-muted">
          <span>{{ difficulty?.chart ? `${noteCount} NOTES` : '—' }}</span>
          <span v-if="stats">MAX COMBO {{ stats.maxCombo }} · P{{ stats.perfect }} G{{ stats.great }} Go{{ stats.good }} B{{ stats.bad }} M{{ stats.miss }}<template v-if="timing"> · FAST {{ stats.fast }} SLOW {{ stats.slow }}</template></span>
          <span v-else>{{ playing ? 'PLAYING' : time > 0 ? 'PAUSED' : 'IDLE' }}</span>
          <span>{{ playMode ? 'PLAY MODE' : 'AUTOPLAY' }} · {{ effectiveSkinName.toUpperCase() }}</span>
        </div>
      </div>

      <aside class="rounded-xl border border-default bg-elevated p-6">
        <h3 class="text-[17px] font-medium text-default mb-3.5">
          Level
        </h3>
        <UButton
          block
          variant="soft"
          color="primary"
          icon="i-lucide-sparkles"
          :loading="loading && loadingSource === 'showcase'"
          :disabled="loading"
          class="mb-1.5"
          @click="loadShowcase"
        >
          Load Skin Showcase (All 10 Kinds)
        </UButton>
        <p class="text-[10px] text-muted leading-relaxed mb-4">
          Built-in 24 s chart exercising all 10 Cytoid note kinds (UP/DOWN clicks, holds, long-hold, drags, flicks, click-drags &amp; drops).
        </p>
        <UButton
          block
          variant="outline"
          color="neutral"
          icon="i-lucide-music"
          :loading="loading && loadingSource === 'demo'"
          :disabled="loading"
          class="mb-2"
          @click="loadDemo"
        >
          Load demo level
        </UButton>
        <p class="text-[10px] text-muted leading-relaxed mb-4">
          夢色パレード (w/ 桃箱 &amp; miko) — Yunomi · charter Teages ·
          <a href="https://creativecommons.org/licenses/by-nc-sa/3.0/" target="_blank" rel="license noopener" class="underline">CC BY-NC-SA 3.0</a>
        </p>
        <UFileUpload
          v-model="uploadedFile"
          accept=".cytoidlevel,.zip"
          icon="i-lucide-file-up"
          label="Open .cytoidlevel"
          description="Click to browse, or drop it here"
          :disabled="loading && loadingSource !== 'file'"
          class="w-full"
        />
        <div v-if="level" class="flex flex-col gap-2 mt-4">
          <UButton
            v-for="(d, i) in level.difficulties"
            :key="i"
            block
            :color="i === current ? 'primary' : 'neutral'"
            variant="outline"
            :disabled="d.chart == null"
            class="justify-start gap-2"
            @click="current = i"
          >
            <span class="font-mono text-[10px] tracking-wide uppercase">{{ d.type }}</span>
            <span class="flex-1 text-left">{{ d.name }} · LV {{ d.difficulty }}</span>
            <span v-if="d.chart == null" class="text-muted">C1</span>
          </UButton>
        </div>
        <p v-if="error" class="text-xs text-error mt-3">
          {{ error }}
        </p>
      </aside>
    </div>
  </div>
</template>
