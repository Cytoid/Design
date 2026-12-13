<script setup lang="ts">
import type { NoteKind, SkinDiagnostic, SlotCoverageEntry, SlotCoverageStatus } from '@cytoid/notes'
import { KIND_LABEL, MAX_DRAW_DEPTH, NOTE_KINDS, slotRegistry } from '@cytoid/notes'
import { computed, onUnmounted, ref } from 'vue'
import {
  activeSkinEntry,
  downloadBlob,
  exportSkinAsPackage,
  fallbackToFlat,
  reloadActiveDirectorySkin,
  setFallbackToFlat,
  skinLoading,
} from '../../composables/useSkin'

const ASSET_BUDGET_BYTES = 128 * 1024 * 1024

const CORE_SINGLE_COLUMNS = [
  { key: 'enter', label: 'enter' },
  { key: 'exit', label: 'exit' },
  { key: 'miss', label: 'miss' },
  { key: 'active', label: 'active' },
  { key: 'chainLink', label: 'chainLink' },
  { key: 'body', label: 'body' },
  { key: 'press', label: 'press' },
  { key: 'loopUnder', label: 'loopUnder' },
  { key: 'loopOver', label: 'loopOver' },
  { key: 'progress', label: 'progress' },
] as const

const CLEAR_SUBSLOTS = [
  { path: 'clear:perfect', short: 'P', label: 'Perfect' },
  { path: 'clear:great', short: 'Gr', label: 'Great' },
  { path: 'clear:good', short: 'Go', label: 'Good' },
  { path: 'clear:bad', short: 'B', label: 'Bad' },
] as const

const FEEDBACK_GROUPS = [
  { view: 'judgement', label: 'judgement', prefix: 'feedback:judgement:' },
  { view: 'timing', label: 'timing', prefix: 'feedback:timing:' },
  { view: 'combined', label: 'combined', prefix: 'feedback:combined:' },
] as const

type DiagnosticFilter = 'all' | 'error' | 'warning' | 'info'

const entry = computed(() => activeSkinEntry.value)
const diagnosis = computed(() => entry.value.diagnosis)
const stats = computed(() => diagnosis.value.stats)

const fallbackEnabled = computed({
  get: () => fallbackToFlat.value,
  set: (value: boolean) => setFallbackToFlat(value),
})

const exporting = ref(false)
const copied = ref(false)
const actionError = ref('')
const diagnosticFilter = ref<DiagnosticFilter>('all')
let copiedTimer: number | null = null

onUnmounted(() => {
  if (copiedTimer != null)
    window.clearTimeout(copiedTimer)
})

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0)
    return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let val = bytes
  let unit = 0
  while (val >= 1024 && unit < units.length - 1) {
    val /= 1024
    unit++
  }
  const decimals = unit === 0 ? 0 : val >= 100 ? 0 : val >= 10 ? 1 : 2
  return `${val.toFixed(decimals)} ${units[unit]}`
}

const assetBudgetRatio = computed(() => Math.min(1, entry.value.totalAssetBytes / ASSET_BUDGET_BYTES))
const assetBudgetOver = computed(() => entry.value.totalAssetBytes > ASSET_BUDGET_BYTES)
const drawDepthOver = computed(() => stats.value.maxDrawDepth > MAX_DRAW_DEPTH)

/** Slots the PR #110 runtime never queries; the coverage pill stays truthful via its tooltip. */
const unrenderedSlots = computed(() => new Set(
  diagnosis.value.warnings
    .filter(w => w.code === 'unrendered-slot' && w.slot)
    .map(w => w.slot!),
))

const warningSeverityCount = computed(() => diagnosis.value.warnings.filter(w => w.severity === 'warning').length)
const infoSeverityCount = computed(() => diagnosis.value.warnings.filter(w => w.severity === 'info').length)

const allDiagnostics = computed<SkinDiagnostic[]>(() => {
  const rank = { error: 0, warning: 1, info: 2 } as const
  return [...diagnosis.value.errors, ...diagnosis.value.warnings]
    .sort((a, b) => rank[a.severity] - rank[b.severity])
})

const filteredDiagnostics = computed(() => {
  if (diagnosticFilter.value === 'all')
    return allDiagnostics.value
  return allDiagnostics.value.filter(d => d.severity === diagnosticFilter.value)
})

function clipParamForSlot(slotName: string, fallbackPath = 'enter'): string {
  const contract = slotRegistry.get(slotName)
  if (contract)
    return contract.id
  return fallbackPath.replace(/:/g, '-')
}

function inspectorLinkForDiagnostic(d: SkinDiagnostic): string | null {
  if (!d.slot)
    return null
  const contract = slotRegistry.get(d.slot)
  if (!contract?.kind)
    return null
  return `/notes/inspector/${contract.kind}?clip=${encodeURIComponent(contract.id)}`
}

interface FeedbackGroupSummary {
  view: 'judgement' | 'timing' | 'combined'
  status: SlotCoverageStatus
  boundCount: number
  fallbackCount: number
  missingCount: number
  totalCount: number
  clipParam: string
  tooltip: string
}

interface KindRow {
  kind: NoteKind
  label: string
  slots: Map<string, SlotCoverageEntry>
  clearSlots: { short: string, label: string, entry: SlotCoverageEntry | undefined, clipParam: string }[]
  feedback: Record<'judgement' | 'timing' | 'combined', FeedbackGroupSummary | null>
}

function aggregateGroupStatus(entries: SlotCoverageEntry[]): SlotCoverageStatus {
  if (entries.some(e => e.status === 'missing'))
    return 'missing'
  if (entries.some(e => e.status === 'fallback'))
    return 'fallback'
  if (entries.every(e => e.status === 'bound'))
    return 'bound'
  return 'optional-unbound'
}

const coverageRows = computed<KindRow[]>(() => {
  const byKind = new Map<NoteKind, SlotCoverageEntry[]>()
  for (const s of diagnosis.value.slots) {
    const list = byKind.get(s.kind)
    if (list)
      list.push(s)
    else
      byKind.set(s.kind, [s])
  }

  return NOTE_KINDS.map((kind) => {
    const list = byKind.get(kind) ?? []
    const slots = new Map<string, SlotCoverageEntry>()
    for (const item of list)
      slots.set(item.path, item)

    const clearSlots = CLEAR_SUBSLOTS.map((c) => {
      const item = slots.get(c.path)
      return {
        short: c.short,
        label: c.label,
        entry: item,
        clipParam: clipParamForSlot(`${kind}:${c.path}`, `clear-${c.label.toLowerCase()}`),
      }
    })

    const feedback = {} as Record<'judgement' | 'timing' | 'combined', FeedbackGroupSummary | null>
    for (const fg of FEEDBACK_GROUPS) {
      const groupEntries = list.filter(item => item.path.startsWith(fg.prefix))
      if (groupEntries.length === 0) {
        feedback[fg.view] = null
        continue
      }
      const boundCount = groupEntries.filter(e => e.status === 'bound').length
      const fallbackCount = groupEntries.filter(e => e.status === 'fallback').length
      const missingCount = groupEntries.filter(e => e.status === 'missing').length
      const target = groupEntries.find(e => e.status === 'missing') ?? groupEntries[0]!
      feedback[fg.view] = {
        view: fg.view,
        status: aggregateGroupStatus(groupEntries),
        boundCount,
        fallbackCount,
        missingCount,
        totalCount: groupEntries.length,
        clipParam: clipParamForSlot(target.slot, target.path),
        tooltip: [
          `${kind}:feedback:${fg.view} (${boundCount}/${groupEntries.length} bound, ${fallbackCount} fallback, ${missingCount} missing)`,
          ...groupEntries.map(e => `• ${e.path}: ${e.status}${e.animation ? ` → ${e.animation}` : ''}`),
        ].join('\n'),
      }
    }

    return {
      kind,
      label: KIND_LABEL[kind],
      slots,
      clearSlots,
      feedback,
    }
  })
})

function pillClass(status: SlotCoverageStatus): string {
  switch (status) {
    case 'bound':
      return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
    case 'fallback':
      return 'border-violet-500/35 bg-violet-500/15 text-violet-300 hover:bg-violet-500/25'
    case 'missing':
      return 'border-rose-500/35 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
    case 'optional-unbound':
      return 'border-default bg-muted/50 text-muted hover:text-default hover:bg-muted'
  }
}

function statusShortLabel(status: SlotCoverageStatus): string {
  switch (status) {
    case 'bound':
      return 'bound'
    case 'fallback':
      return 'flat'
    case 'missing':
      return 'miss'
    case 'optional-unbound':
      return 'opt'
  }
}

function slotTooltip(slot: SlotCoverageEntry): string {
  const lines = [
    `${slot.slot}`,
    `Status: ${slot.status}${slot.required ? ' (required)' : ' (optional)'}`,
  ]
  if (slot.animation)
    lines.push(`Animation: ${slot.animation}`)
  if (slot.period !== undefined)
    lines.push(`Period: ${slot.period}s`)
  if (slot.drawDepth > 0)
    lines.push(`Draw depth: ${slot.drawDepth} / ${MAX_DRAW_DEPTH}`)
  if (unrenderedSlots.value.has(slot.slot))
    lines.push('Not drawn by the PR #110 runtime (unrendered-slot).')
  const flags = [
    slot.usesImages && 'image',
    slot.usesSequence && 'sequence',
    slot.usesCurvedDash && 'curved-dash',
  ].filter(Boolean)
  if (flags.length > 0)
    lines.push(`Features: ${flags.join(', ')}`)
  return lines.join('\n')
}

function severityBadgeColor(severity: SkinDiagnostic['severity']): 'error' | 'warning' | 'info' {
  if (severity === 'error')
    return 'error'
  if (severity === 'warning')
    return 'warning'
  return 'info'
}

async function onReload() {
  actionError.value = ''
  try {
    await reloadActiveDirectorySkin()
  }
  catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  }
}

async function onExport() {
  actionError.value = ''
  exporting.value = true
  try {
    const blob = await exportSkinAsPackage(entry.value)
    const safeId = (entry.value.id || 'skin').replace(/[^\w.-]+/g, '-')
    downloadBlob(blob, `${safeId}.cytoidskin`)
  }
  catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  }
  finally {
    exporting.value = false
  }
}

async function onCopyReport() {
  actionError.value = ''
  const report = {
    generatedAt: new Date().toISOString(),
    skin: {
      id: entry.value.id,
      name: entry.value.name,
      source: entry.value.source,
      origin: entry.value.originLabel,
      author: entry.value.author,
      version: entry.value.version,
    },
    fallbackToFlat: fallbackToFlat.value,
    valid: diagnosis.value.valid,
    stats: stats.value,
    standardCompliance: {
      maxDrawDepth: stats.value.maxDrawDepth,
      maxDrawDepthLimit: MAX_DRAW_DEPTH,
      warningCount: warningSeverityCount.value,
      infoCount: infoSeverityCount.value,
    },
    assets: {
      count: entry.value.assets.length,
      totalBytes: entry.value.totalAssetBytes,
      budgetBytes: ASSET_BUDGET_BYTES,
      items: entry.value.assets.map(a => ({
        path: a.path,
        width: a.width,
        height: a.height,
        bytes: a.bytes,
      })),
    },
    errors: diagnosis.value.errors,
    warnings: diagnosis.value.warnings,
    slots: diagnosis.value.slots,
  }
  try {
    await navigator.clipboard.writeText(`${JSON.stringify(report, null, 2)}\n`)
    copied.value = true
    if (copiedTimer != null)
      window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copied.value = false
    }, 2000)
  }
  catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Unable to copy report to clipboard.'
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Header Bar -->
    <div class="rounded-xl border border-default bg-elevated px-5 py-4 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-2.5">
            <h2 class="text-lg font-semibold text-default truncate">
              {{ entry.name }}
            </h2>
            <UBadge
              :color="entry.source === 'custom' ? 'primary' : 'neutral'"
              variant="subtle"
              size="sm"
            >
              {{ entry.originLabel }}
            </UBadge>
            <UBadge
              :color="diagnosis.valid ? 'success' : 'error'"
              variant="soft"
              size="sm"
            >
              {{ diagnosis.valid ? 'Valid' : 'Invalid' }}
            </UBadge>
          </div>
          <p class="font-mono text-xs text-muted">
            id: {{ entry.id }}
            <template v-if="entry.version">
              · v{{ entry.version }}
            </template>
            <template v-if="entry.author">
              · by {{ entry.author }}
            </template>
            · {{ stats.frameCount }} frames · {{ stats.animationCount }} animations
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            v-if="entry.dirHandle"
            size="sm"
            variant="soft"
            color="primary"
            icon="i-lucide-refresh-cw"
            :loading="skinLoading"
            @click="onReload"
          >
            Reload
          </UButton>
          <UButton
            size="sm"
            variant="outline"
            color="neutral"
            icon="i-lucide-package-open"
            :loading="exporting"
            @click="onExport"
          >
            Export .cytoidskin
          </UButton>
          <UButton
            size="sm"
            variant="outline"
            color="neutral"
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            @click="onCopyReport"
          >
            {{ copied ? 'Copied report' : 'Copy report JSON' }}
          </UButton>
          <UButton
            to="/skins"
            size="sm"
            variant="soft"
            color="primary"
            icon="i-lucide-layers"
          >
            Import / switch skin
          </UButton>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-default pt-3">
        <div class="flex items-center gap-3">
          <USwitch v-model="fallbackEnabled" size="sm" aria-label="Fallback missing slots to Official Flat" />
          <div class="text-xs">
            <span class="font-medium text-default">Fallback to Official Flat</span>
            <span class="text-muted ml-1.5">
              — when enabled, incomplete note kinds inherit Official Flat instead of failing validation.
            </span>
          </div>
        </div>
        <p v-if="actionError" class="text-xs text-error">
          {{ actionError }}
        </p>
      </div>
    </div>

    <!-- 4 Summary KPI Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <div class="rounded-xl border border-default bg-elevated p-4 space-y-1.5">
        <div class="flex items-center justify-between text-xs text-muted">
          <span>Status</span>
          <UIcon
            :name="diagnosis.valid ? 'i-lucide-shield-check' : 'i-lucide-shield-alert'"
            class="size-4"
            :class="diagnosis.valid ? 'text-emerald-400' : 'text-rose-400'"
          />
        </div>
        <p
          class="text-2xl font-semibold tracking-tight"
          :class="diagnosis.valid ? 'text-emerald-400' : 'text-rose-400'"
        >
          {{ diagnosis.valid ? 'Valid' : 'Invalid' }}
        </p>
        <p class="font-mono text-xs text-muted">
          {{ diagnosis.errors.length }} {{ diagnosis.errors.length === 1 ? 'error' : 'errors' }}
          · {{ stats.frameCount }} frames · {{ stats.animationCount }} anims
        </p>
      </div>

      <div class="rounded-xl border border-default bg-elevated p-4 space-y-1.5">
        <div class="flex items-center justify-between text-xs text-muted">
          <span>Slot Coverage</span>
          <UIcon name="i-lucide-grid-2x2-check" class="size-4 text-primary" />
        </div>
        <p class="text-2xl font-semibold tracking-tight text-default font-mono">
          {{ stats.boundSlotCount }}
          <span class="text-base font-normal text-muted">/ {{ stats.slotCount }}</span>
        </p>
        <p class="font-mono text-xs text-muted">
          <span class="text-violet-300">{{ stats.fallbackSlotCount }} fallback</span>
          ·
          <span :class="stats.missingSlotCount > 0 ? 'text-rose-400' : 'text-muted'">{{ stats.missingSlotCount }} missing</span>
        </p>
      </div>

      <div class="rounded-xl border border-default bg-elevated p-4 space-y-1.5">
        <div class="flex items-center justify-between text-xs text-muted">
          <span>Standard Compliance</span>
          <UIcon
            :name="warningSeverityCount > 0 || drawDepthOver ? 'i-lucide-triangle-alert' : 'i-lucide-cpu'"
            class="size-4"
            :class="warningSeverityCount > 0 || drawDepthOver ? 'text-amber-400' : 'text-emerald-400'"
          />
        </div>
        <p class="text-2xl font-semibold tracking-tight text-default font-mono">
          {{ diagnosis.warnings.length }}
          <span class="text-sm font-normal font-sans text-muted">
            {{ diagnosis.warnings.length === 1 ? 'notice' : 'notices' }}
          </span>
        </p>
        <p class="font-mono text-xs text-muted">
          Max depth
          <span :class="drawDepthOver ? 'text-rose-400 font-semibold' : 'text-default'">
            {{ stats.maxDrawDepth }} / {{ MAX_DRAW_DEPTH }}
          </span>
          <template v-if="warningSeverityCount > 0 || infoSeverityCount > 0">
            · {{ warningSeverityCount }}W / {{ infoSeverityCount }}I
          </template>
        </p>
      </div>

      <div class="rounded-xl border border-default bg-elevated p-4 space-y-1.5">
        <div class="flex items-center justify-between text-xs text-muted">
          <span>Assets</span>
          <UIcon name="i-lucide-image" class="size-4 text-muted" />
        </div>
        <p class="text-2xl font-semibold tracking-tight text-default font-mono">
          {{ entry.assets.length }}
          <span class="text-sm font-normal font-sans text-muted">
            {{ entry.assets.length === 1 ? 'PNG' : 'PNGs' }}
          </span>
        </p>
        <div class="space-y-1">
          <p class="font-mono text-xs" :class="assetBudgetOver ? 'text-rose-400' : 'text-muted'">
            {{ formatBytes(entry.totalAssetBytes) }} / 128 MB
          </p>
          <div class="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              class="h-full rounded-full transition-all"
              :class="assetBudgetOver ? 'bg-rose-500' : 'bg-primary'"
              :style="{ width: `${Math.max(entry.totalAssetBytes > 0 ? 2 : 0, Math.round(assetBudgetRatio * 100))}%` }"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Errors & Standard Compliance Panel -->
    <section class="rounded-xl border border-default bg-elevated overflow-hidden">
      <header class="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-default">
        <div>
          <h3 class="text-sm font-semibold text-default">
            Errors &amp; Standard Compliance
          </h3>
          <p class="text-xs text-muted mt-0.5">
            Schema validation, slot contract checks, and Cytoid skin standard constraints.
          </p>
        </div>
        <div v-if="allDiagnostics.length > 0" class="flex items-center gap-1.5">
          <UButton
            size="xs"
            :variant="diagnosticFilter === 'all' ? 'soft' : 'ghost'"
            :color="diagnosticFilter === 'all' ? 'primary' : 'neutral'"
            @click="diagnosticFilter = 'all'"
          >
            All ({{ allDiagnostics.length }})
          </UButton>
          <UButton
            v-if="diagnosis.errors.length > 0"
            size="xs"
            :variant="diagnosticFilter === 'error' ? 'soft' : 'ghost'"
            :color="diagnosticFilter === 'error' ? 'error' : 'neutral'"
            @click="diagnosticFilter = 'error'"
          >
            Errors ({{ diagnosis.errors.length }})
          </UButton>
          <UButton
            v-if="warningSeverityCount > 0"
            size="xs"
            :variant="diagnosticFilter === 'warning' ? 'soft' : 'ghost'"
            :color="diagnosticFilter === 'warning' ? 'warning' : 'neutral'"
            @click="diagnosticFilter = 'warning'"
          >
            Warnings ({{ warningSeverityCount }})
          </UButton>
          <UButton
            v-if="infoSeverityCount > 0"
            size="xs"
            :variant="diagnosticFilter === 'info' ? 'soft' : 'ghost'"
            :color="diagnosticFilter === 'info' ? 'info' : 'neutral'"
            @click="diagnosticFilter = 'info'"
          >
            Info ({{ infoSeverityCount }})
          </UButton>
        </div>
      </header>

      <div v-if="allDiagnostics.length === 0" class="flex items-center gap-3 px-5 py-6 text-sm text-emerald-400">
        <UIcon name="i-lucide-check-circle-2" class="size-5 shrink-0" />
        <div>
          <p class="font-medium">
            All clear — no schema errors or standard compliance warnings.
          </p>
          <p class="text-xs text-muted mt-0.5">
            Draw depth ({{ stats.maxDrawDepth }}/{{ MAX_DRAW_DEPTH }}), frame primitives, and slot contracts match the Cytoid skin standard.
          </p>
        </div>
      </div>

      <ul v-else class="divide-y divide-default">
        <li
          v-for="(item, idx) in filteredDiagnostics"
          :key="`${item.code}-${item.slot ?? item.path ?? idx}`"
          class="flex flex-wrap items-start gap-3 px-5 py-3.5 text-xs"
        >
          <UBadge
            :color="severityBadgeColor(item.severity)"
            variant="subtle"
            size="xs"
            class="uppercase tracking-wider font-mono mt-0.5 shrink-0"
          >
            {{ item.severity }}
          </UBadge>
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <code class="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-default">{{ item.code }}</code>
              <NuxtLink
                v-if="item.slot && inspectorLinkForDiagnostic(item)"
                :to="inspectorLinkForDiagnostic(item)!"
                class="font-mono text-[11px] text-primary hover:underline"
              >
                {{ item.slot }}
              </NuxtLink>
              <span v-else-if="item.slot || item.path" class="font-mono text-[11px] text-muted">
                {{ item.slot || item.path }}
              </span>
              <span v-if="item.animation" class="font-mono text-[11px] text-muted">
                → {{ item.animation }}
              </span>
            </div>
            <p class="text-default leading-relaxed">
              {{ item.message }}
            </p>
          </div>
        </li>
      </ul>
    </section>

    <!-- Slot Coverage Matrix -->
    <section class="rounded-xl border border-default bg-elevated overflow-hidden">
      <header class="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-default">
        <div>
          <h3 class="text-sm font-semibold text-default">
            Slot Coverage Matrix
          </h3>
          <p class="text-xs text-muted mt-0.5">
            Click any slot cell to open that clip directly in the Note Inspector.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <span class="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-emerald-300">bound</span>
          <span class="inline-flex items-center gap-1.5 rounded border border-violet-500/35 bg-violet-500/15 px-2 py-0.5 text-violet-300">fallback</span>
          <span class="inline-flex items-center gap-1.5 rounded border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-rose-300">missing</span>
          <span class="inline-flex items-center gap-1.5 rounded border border-default bg-muted/50 px-2 py-0.5 text-muted">optional-unbound</span>
        </div>
      </header>

      <div v-if="diagnosis.slots.length === 0" class="px-5 py-6 text-xs text-muted">
        Slot coverage is unavailable until schema errors above are resolved.
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full border-collapse text-xs">
          <thead>
            <tr class="border-b border-default bg-muted/30 font-mono text-[10px] text-muted">
              <th class="sticky left-0 z-10 bg-elevated px-4 py-2.5 text-left font-medium text-default">
                NoteKind
              </th>
              <th class="px-2 py-2.5 text-center font-medium">
                enter
              </th>
              <th class="px-2 py-2.5 text-center font-medium">
                clear:*
              </th>
              <th
                v-for="col in CORE_SINGLE_COLUMNS.slice(1)"
                :key="col.key"
                class="px-2 py-2.5 text-center font-medium whitespace-nowrap"
              >
                {{ col.label }}
              </th>
              <th
                v-for="fg in FEEDBACK_GROUPS"
                :key="fg.view"
                class="px-2 py-2.5 text-center font-medium whitespace-nowrap border-l border-default/60"
              >
                fb:{{ fg.label }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr
              v-for="row in coverageRows"
              :key="row.kind"
              class="hover:bg-muted/20 transition-colors"
            >
              <th class="sticky left-0 z-10 bg-elevated px-4 py-2.5 text-left font-medium whitespace-nowrap">
                <NuxtLink
                  :to="`/notes/inspector/${row.kind}`"
                  class="text-default hover:text-primary transition-colors"
                >
                  {{ row.label }}
                </NuxtLink>
                <span class="block font-mono text-[10px] font-normal text-muted">{{ row.kind }}</span>
              </th>

              <!-- enter -->
              <td class="px-1.5 py-2 text-center">
                <NuxtLink
                  v-if="row.slots.get('enter')"
                  :to="`/notes/inspector/${row.kind}?clip=${encodeURIComponent(clipParamForSlot(row.slots.get('enter')!.slot, 'enter'))}`"
                  :title="slotTooltip(row.slots.get('enter')!)"
                  class="inline-flex items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors"
                  :class="pillClass(row.slots.get('enter')!.status)"
                >
                  {{ statusShortLabel(row.slots.get('enter')!.status) }}
                </NuxtLink>
                <span v-else class="text-muted/50">—</span>
              </td>

              <!-- clear:* (4 grade sub-pills) -->
              <td class="px-1.5 py-2 text-center">
                <div class="inline-flex items-center gap-1">
                  <NuxtLink
                    v-for="cs in row.clearSlots"
                    :key="cs.short"
                    :to="`/notes/inspector/${row.kind}?clip=${encodeURIComponent(cs.clipParam)}`"
                    :title="cs.entry ? slotTooltip(cs.entry) : `${row.kind}:clear:${cs.label.toLowerCase()}`"
                    class="inline-flex items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors"
                    :class="cs.entry ? pillClass(cs.entry.status) : pillClass('missing')"
                  >
                    {{ cs.short }}
                  </NuxtLink>
                </div>
              </td>

              <!-- remaining core slots: exit, miss, active, chainLink, body, press, loopUnder, loopOver, progress -->
              <td
                v-for="col in CORE_SINGLE_COLUMNS.slice(1)"
                :key="col.key"
                class="px-1.5 py-2 text-center"
              >
                <NuxtLink
                  v-if="row.slots.get(col.key)"
                  :to="`/notes/inspector/${row.kind}?clip=${encodeURIComponent(clipParamForSlot(row.slots.get(col.key)!.slot, col.key))}`"
                  :title="slotTooltip(row.slots.get(col.key)!)"
                  class="inline-flex items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors"
                  :class="pillClass(row.slots.get(col.key)!.status)"
                >
                  {{ statusShortLabel(row.slots.get(col.key)!.status) }}
                </NuxtLink>
                <span v-else class="text-muted/40">—</span>
              </td>

              <!-- 3 feedback groups: judgement, timing, combined -->
              <td
                v-for="fg in FEEDBACK_GROUPS"
                :key="fg.view"
                class="px-1.5 py-2 text-center border-l border-default/60"
              >
                <NuxtLink
                  v-if="row.feedback[fg.view]"
                  :to="`/notes/inspector/${row.kind}?clip=${encodeURIComponent(row.feedback[fg.view]!.clipParam)}`"
                  :title="row.feedback[fg.view]!.tooltip"
                  class="inline-flex items-center justify-center rounded border px-2 py-0.5 font-mono text-[10px] whitespace-nowrap transition-colors"
                  :class="pillClass(row.feedback[fg.view]!.status)"
                >
                  {{ row.feedback[fg.view]!.boundCount }}/{{ row.feedback[fg.view]!.totalCount }}
                </NuxtLink>
                <span v-else class="text-muted/40">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Image Assets Table -->
    <section v-if="entry.assets.length > 0" class="rounded-xl border border-default bg-elevated overflow-hidden">
      <header class="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-default">
        <div>
          <h3 class="text-sm font-semibold text-default">
            Image Assets
          </h3>
          <p class="text-xs text-muted mt-0.5">
            Resolved image frames bundled with this skin.
          </p>
        </div>
        <span class="font-mono text-xs" :class="assetBudgetOver ? 'text-rose-400' : 'text-muted'">
          {{ entry.assets.length }} {{ entry.assets.length === 1 ? 'file' : 'files' }} · {{ formatBytes(entry.totalAssetBytes) }} / 128 MB
        </span>
      </header>

      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-xs">
          <thead>
            <tr class="border-b border-default bg-muted/30 font-mono text-[10px] text-muted">
              <th class="px-4 py-2.5 text-left font-medium w-20">
                Preview
              </th>
              <th class="px-4 py-2.5 text-left font-medium">
                Path
              </th>
              <th class="px-4 py-2.5 text-right font-medium whitespace-nowrap">
                Dimensions
              </th>
              <th class="px-4 py-2.5 text-right font-medium whitespace-nowrap">
                Size
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr
              v-for="asset in entry.assets"
              :key="asset.path"
              class="hover:bg-muted/20 transition-colors"
            >
              <td class="px-4 py-2.5">
                <div class="flex size-12 items-center justify-center overflow-hidden rounded-md border border-default bg-[#252733] bg-[image:conic-gradient(#3a3e4c_25%,transparent_0_50%,#3a3e4c_0_75%,transparent_0)] bg-[size:12px_12px] p-1">
                  <img
                    :src="asset.dataURL"
                    :alt="asset.path"
                    class="max-h-full max-w-full object-contain"
                  >
                </div>
              </td>
              <td class="px-4 py-2.5 font-mono text-default break-all">
                {{ asset.path }}
              </td>
              <td class="px-4 py-2.5 text-right font-mono text-muted whitespace-nowrap">
                {{ asset.width }} × {{ asset.height }} px
              </td>
              <td class="px-4 py-2.5 text-right font-mono text-muted whitespace-nowrap">
                {{ formatBytes(asset.bytes) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
