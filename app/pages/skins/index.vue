<script setup lang="ts">
import type { NoteKind } from '@cytoid/notes'
import type { SkinEntry } from '~/composables/useSkin'
import type { OfficialSkinDefinition } from '~/utils/official-skins'
import { computed, onMounted, ref } from 'vue'
import LabNoteCanvas from '~/components/lab/NoteCanvas.vue'
import {
  activeSkinKey,
  customSkinEntries,
  downloadBlob,
  exportSkinAsPackage,
  fallbackToFlat,
  importSkinFromDirectoryPicker,
  importSkinFromFile,
  importSkinFromFileList,
  importSkinFromUrl,
  loadFromDirectoryHandle,
  officialSkinEntries,
  removeCustomSkin,
  selectSkin,
  setDirectoryWatch,
  setFallbackToFlat,
  skinLoadError,
  skinLoading,
  supportsDirectoryPicker,
  watchingDirectory,
} from '~/composables/useSkin'
import { OFFICIAL_SKINS } from '~/utils/official-skins'

definePageMeta({ layout: 'docs' })

useSeoMeta({
  title: 'Skins',
  description: 'Preview official Cytoid skins or import your own .cytoidskin, .zip, .json, or live local folder to test in real time.',
})

interface ExtendedDataTransferItem extends DataTransferItem {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
}

const router = useRouter()

const PREVIEW_KINDS: { kind: NoteKind, label: string }[] = [
  { kind: 'click', label: 'Click' },
  { kind: 'hold', label: 'Hold' },
  { kind: 'flick', label: 'Flick' },
  { kind: 'drop-click', label: 'Drop' },
]

const fileInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)
const skinUrl = ref('')
const canLiveFolder = ref(false)
const exportingKey = ref<string | null>(null)

onMounted(() => {
  canLiveFolder.value = supportsDirectoryPicker()
})

const fallbackEnabled = computed({
  get: () => fallbackToFlat.value,
  set: (value: boolean) => setFallbackToFlat(value),
})

function isOfficialActive(skin: OfficialSkinDefinition): boolean {
  return activeSkinKey.value === `official:${skin.id}`
}

function warningCount(entry: SkinEntry): number {
  return entry.diagnosis.warnings.filter(w => w.severity === 'warning').length
}

function statusDotClass(entry: SkinEntry): string {
  if (!entry.diagnosis.valid || entry.diagnosis.errors.length > 0)
    return 'bg-red-500'
  if (warningCount(entry) > 0)
    return 'bg-amber-400'
  return 'bg-emerald-400'
}

function formatBytes(bytes: number): string {
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function useOfficial(skin: OfficialSkinDefinition) {
  selectSkin(`official:${skin.id}`)
}

async function tryInPlayer(key: string) {
  selectSkin(key)
  await router.push('/player')
}

async function openDiagnostics(key: string) {
  selectSkin(key)
  await router.push('/diagnostics')
}

async function exportOfficial(skin: OfficialSkinDefinition) {
  const entry = officialSkinEntries.value.find(e => e.key === `official:${skin.id}`)
  if (!entry)
    return
  await exportEntry(entry)
}

async function exportEntry(entry: SkinEntry) {
  exportingKey.value = entry.key
  try {
    const blob = await exportSkinAsPackage(entry)
    downloadBlob(blob, `${entry.id || 'skin'}.cytoidskin`)
  }
  finally {
    exportingKey.value = null
  }
}

function triggerFileSelect() {
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file)
    return
  try {
    await importSkinFromFile(file)
  }
  catch {
    // Error is shown in the alert banner via `skinLoadError`.
  }
}

async function onOpenFolderClick() {
  if (canLiveFolder.value) {
    try {
      await importSkinFromDirectoryPicker()
    }
    catch {
      // Error is shown in the alert banner via `skinLoadError`.
    }
    return
  }
  folderInput.value?.click()
}

async function onFolderChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files
  if (!files || files.length === 0)
    return
  try {
    await importSkinFromFileList(files)
  }
  catch {
    // Error is shown in the alert banner via `skinLoadError`.
  }
  finally {
    input.value = ''
  }
}

async function readAllDirEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader()
  const entries: FileSystemEntry[] = []
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })
    if (batch.length === 0)
      break
    entries.push(...batch)
  }
  return entries
}

async function collectDroppedFiles(entry: FileSystemEntry, prefix = ''): Promise<File[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject)
    })
    const relPath = prefix ? `${prefix}/${file.name}` : file.name
    Object.defineProperty(file, 'webkitRelativePath', {
      value: relPath,
      configurable: true,
    })
    return [file]
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry
    const nextPrefix = prefix ? `${prefix}/${dirEntry.name}` : dirEntry.name
    const children = await readAllDirEntries(dirEntry)
    const nested = await Promise.all(children.map(child => collectDroppedFiles(child, nextPrefix)))
    return nested.flat()
  }
  return []
}

async function onDrop(event: DragEvent) {
  isDragging.value = false
  const dt = event.dataTransfer
  if (!dt)
    return

  try {
    const items = dt.items ? Array.from(dt.items) as ExtendedDataTransferItem[] : []

    // Prefer native FileSystemDirectoryHandle when available so folder drops gain live reload.
    for (const item of items) {
      if (typeof item.getAsFileSystemHandle === 'function') {
        const handle = await item.getAsFileSystemHandle()
        if (handle && handle.kind === 'directory') {
          await loadFromDirectoryHandle(handle as FileSystemDirectoryHandle)
          return
        }
      }
    }

    // Fallback: recursive folder drop via webkitGetAsEntry.
    const entries = items
      .map(item => item.webkitGetAsEntry?.() ?? null)
      .filter((entry): entry is FileSystemEntry => entry !== null)
    const dirEntry = entries.find(entry => entry.isDirectory)
    if (dirEntry) {
      const files = await collectDroppedFiles(dirEntry)
      await importSkinFromFileList(files, dirEntry.name)
      return
    }

    const files = dt.files
    if (!files || files.length === 0)
      return
    if (files.length === 1)
      await importSkinFromFile(files[0]!)
    else
      await importSkinFromFileList(files)
  }
  catch {
    // Error is shown in the alert banner via `skinLoadError`.
  }
}

async function onImportUrl() {
  const url = skinUrl.value.trim()
  if (!url)
    return
  try {
    await importSkinFromUrl(url)
    skinUrl.value = ''
  }
  catch {
    // Error is shown in the alert banner via `skinLoadError`.
  }
}

async function reloadEntry(entry: SkinEntry) {
  if (!entry.dirHandle)
    return
  try {
    await loadFromDirectoryHandle(entry.dirHandle, entry.key)
  }
  catch {
    // Error is shown in the alert banner via `skinLoadError`.
  }
}

function toggleEntryWatch(entry: SkinEntry, enabled: boolean) {
  if (enabled && activeSkinKey.value !== entry.key)
    selectSkin(entry.key)
  setDirectoryWatch(enabled)
}
</script>

<template>
  <div>
    <UPageHeader
      title="Skins"
      description="Switch between official Cytoid skins or load your own .cytoidskin, .zip, .json, or live local folder to preview across the entire lab."
    />

    <UPageBody class="space-y-12">
      <!-- Official Skins -->
      <section class="space-y-4">
        <div class="flex items-center justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold text-default">
              Official Skins
            </h2>
            <p class="text-sm text-muted">
              Built-in reference skins maintained alongside the Cytoid schema v2 runtime.
            </p>
          </div>
          <UBadge color="neutral" variant="subtle" size="sm" class="shrink-0 whitespace-nowrap">
            {{ OFFICIAL_SKINS.filter(s => s.status === 'available').length }} available
          </UBadge>
        </div>

        <div class="grid gap-5 lg:grid-cols-2">
          <template v-for="skin in OFFICIAL_SKINS" :key="skin.id">
            <!-- Available Official Skin -->
            <article
              v-if="skin.status === 'available' && skin.builtin"
              class="flex flex-col overflow-hidden rounded-2xl border bg-elevated transition-colors"
              :class="isOfficialActive(skin) ? 'border-primary/60' : 'border-default'"
            >
              <div class="grid h-[126px] grid-cols-4 border-b border-default bg-[#16171d]">
                <div
                  v-for="item in PREVIEW_KINDS"
                  :key="item.kind"
                  class="relative min-w-0 overflow-hidden border-r border-default/25 last:border-r-0"
                >
                  <ClientOnly>
                    <LabNoteCanvas
                      :kind="item.kind"
                      direction="up"
                      :skin="skin.builtin.compiled"
                      :state="{ phase: 'enter', p: 1 }"
                      :scale="0.38"
                    />
                  </ClientOnly>
                  <span class="pointer-events-none absolute right-0 bottom-2 left-0 text-center font-mono text-[9px] tracking-[1.2px] text-gray-400 uppercase">
                    {{ item.label }}
                  </span>
                </div>
              </div>

              <div class="flex flex-1 flex-col p-5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <h3 class="text-base font-semibold text-default">
                      {{ skin.name }}
                    </h3>
                    <UBadge color="primary" variant="subtle" size="xs">
                      {{ skin.badge }}
                    </UBadge>
                    <UBadge v-if="isOfficialActive(skin)" color="success" variant="soft" size="xs">
                      Active
                    </UBadge>
                  </div>
                  <span class="text-xs text-muted">
                    by {{ skin.author }}
                  </span>
                </div>

                <p class="mt-1 text-xs font-medium text-muted">
                  {{ skin.tagline }}
                </p>
                <p class="mt-2.5 flex-1 text-sm leading-relaxed text-muted">
                  {{ skin.description }}
                </p>

                <div class="mt-4 flex flex-wrap gap-1.5">
                  <UBadge
                    v-for="tag in skin.tags"
                    :key="tag"
                    color="neutral"
                    variant="outline"
                    size="xs"
                  >
                    {{ tag }}
                  </UBadge>
                </div>

                <div class="mt-5 flex flex-wrap items-center gap-2 border-t border-default pt-4">
                  <UButton
                    v-if="isOfficialActive(skin)"
                    size="sm"
                    color="primary"
                    variant="soft"
                    icon="i-lucide-check"
                    disabled
                  >
                    Active
                  </UButton>
                  <UButton
                    v-else
                    size="sm"
                    color="primary"
                    variant="solid"
                    icon="i-lucide-sparkles"
                    @click="useOfficial(skin)"
                  >
                    Use skin
                  </UButton>

                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-play"
                    @click="tryInPlayer(`official:${skin.id}`)"
                  >
                    Try in Player
                  </UButton>

                  <UButton
                    size="sm"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-download"
                    :loading="exportingKey === `official:${skin.id}`"
                    @click="exportOfficial(skin)"
                  >
                    Export .cytoidskin
                  </UButton>
                </div>
              </div>
            </article>

            <!-- Planned Official Skin Slot -->
            <article
              v-else
              class="flex flex-col overflow-hidden rounded-2xl border border-dashed border-default bg-elevated/40"
            >
              <div class="grid h-[126px] grid-cols-4 border-b border-dashed border-default bg-[#16171d]/70">
                <div
                  v-for="item in PREVIEW_KINDS"
                  :key="item.kind"
                  class="relative flex flex-col items-center justify-center border-r border-default/15 last:border-r-0"
                >
                  <div class="flex size-11 items-center justify-center rounded-full border border-dashed border-default/60 text-dimmed">
                    <UIcon name="i-lucide-circle-dashed" class="size-5 opacity-50" />
                  </div>
                  <span class="pointer-events-none absolute right-0 bottom-2 left-0 text-center font-mono text-[9px] tracking-[1.2px] text-dimmed uppercase">
                    {{ item.label }}
                  </span>
                </div>
              </div>

              <div class="flex flex-1 flex-col p-5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <h3 class="text-base font-semibold text-default">
                      {{ skin.name }}
                    </h3>
                    <UBadge color="neutral" variant="subtle" size="xs">
                      {{ skin.badge }}
                    </UBadge>
                  </div>
                  <span class="text-xs text-dimmed">
                    by {{ skin.author }}
                  </span>
                </div>

                <p class="mt-1 text-xs font-medium text-muted">
                  {{ skin.tagline }}
                </p>
                <p class="mt-2.5 flex-1 text-sm leading-relaxed text-muted">
                  {{ skin.description }}
                </p>

                <div class="mt-4 flex flex-wrap gap-1.5">
                  <UBadge
                    v-for="tag in skin.tags"
                    :key="tag"
                    color="neutral"
                    variant="outline"
                    size="xs"
                  >
                    {{ tag }}
                  </UBadge>
                </div>

                <div class="mt-5 flex items-center justify-between gap-2 border-t border-dashed border-default pt-4 text-xs text-muted">
                  <span class="flex items-center gap-1.5">
                    <UIcon name="i-lucide-clock" class="size-3.5 text-dimmed" />
                    Planned official slot — ready to drop in once authored.
                  </span>
                </div>
              </div>
            </article>
          </template>
        </div>
      </section>

      <!-- Import Custom Skin -->
      <section class="space-y-4">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 class="text-lg font-semibold text-default">
              Import Custom Skin
            </h2>
            <p class="text-sm text-muted">
              Load skins locally in your browser — nothing is uploaded to a server.
            </p>
          </div>
          <UButton
            to="/docs/skin-format"
            size="sm"
            variant="ghost"
            color="primary"
            icon="i-lucide-book-open"
            trailing-icon="i-lucide-arrow-up-right"
          >
            Starter kits &amp; format docs
          </UButton>
        </div>

        <div
          class="rounded-2xl border-2 border-dashed p-6 transition-colors sm:p-8"
          :class="isDragging
            ? 'border-primary bg-primary/10'
            : 'border-default bg-[#16171d] hover:border-primary/40'"
          @dragenter.prevent="isDragging = true"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="isDragging = false"
          @drop.prevent="onDrop"
        >
          <input
            ref="fileInput"
            type="file"
            accept=".cytoidskin,.zip,.json"
            class="hidden"
            @change="onFileChange"
          >
          <input
            ref="folderInput"
            type="file"
            webkitdirectory
            multiple
            class="hidden"
            @change="onFolderChange"
          >

          <div class="flex flex-col items-center text-center">
            <div class="flex size-12 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
              <UIcon :name="skinLoading ? 'i-lucide-loader-circle' : 'i-lucide-upload-cloud'" class="size-6" :class="{ 'animate-spin': skinLoading }" />
            </div>

            <h3 class="mt-4 text-base font-semibold text-default">
              Drop a skin archive, JSON, or folder here
            </h3>
            <p class="mt-1.5 max-w-lg text-sm text-muted">
              Accepts <code class="font-mono text-xs text-default">.cytoidskin</code>,
              <code class="font-mono text-xs text-default">.zip</code>,
              <code class="font-mono text-xs text-default">skin.json</code>,
              or a local skin directory containing <code class="font-mono text-xs text-default">skin.json</code> and PNG assets.
            </p>

            <div class="mt-6 flex flex-wrap justify-center gap-3">
              <UButton
                size="md"
                color="primary"
                variant="solid"
                icon="i-lucide-file-archive"
                :loading="skinLoading"
                @click="triggerFileSelect"
              >
                Choose .cytoidskin / .zip / .json
              </UButton>
              <UButton
                size="md"
                color="neutral"
                variant="outline"
                icon="i-lucide-folder-open"
                :loading="skinLoading"
                @click="onOpenFolderClick"
              >
                {{ canLiveFolder ? 'Open local folder (live reload)' : 'Open local folder' }}
              </UButton>
            </div>
          </div>

          <div class="mt-6 border-t border-default/60 pt-5">
            <form class="flex flex-col gap-2.5 sm:flex-row sm:items-center" @submit.prevent="onImportUrl">
              <UInput
                v-model="skinUrl"
                type="url"
                icon="i-lucide-link"
                placeholder="https://example.com/my-skin.cytoidskin or .../skin.json"
                class="flex-1"
                aria-label="Import skin from URL"
              />
              <UButton
                type="submit"
                size="md"
                color="neutral"
                variant="soft"
                icon="i-lucide-download"
                :loading="skinLoading"
                :disabled="!skinUrl.trim()"
              >
                Load from URL
              </UButton>
            </form>
            <p class="mt-2 text-xs text-dimmed">
              Remote URLs must allow browser CORS access. Need a template?
              <NuxtLink to="/docs/skin-format" class="text-primary underline-offset-2 hover:underline">
                Download starter kits in Skin format docs
              </NuxtLink>.
            </p>
          </div>
        </div>

        <UAlert
          v-if="skinLoadError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Could not import skin"
          :description="skinLoadError"
        />
      </section>

      <!-- Loaded Custom Skins -->
      <section v-if="customSkinEntries.length > 0" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-default bg-elevated px-4 py-3.5">
          <div class="flex items-center gap-2.5">
            <h2 class="text-lg font-semibold text-default">
              Loaded Custom Skins
            </h2>
            <UBadge color="primary" variant="subtle" size="sm">
              {{ customSkinEntries.length }}
            </UBadge>
          </div>
          <USwitch
            v-model="fallbackEnabled"
            size="sm"
            label="Inherit missing slots from Official Flat"
          />
        </div>

        <div class="space-y-4">
          <article
            v-for="entry in customSkinEntries"
            :key="entry.key"
            class="overflow-hidden rounded-2xl border bg-elevated transition-colors"
            :class="entry.key === activeSkinKey ? 'border-primary/60' : 'border-default'"
          >
            <div class="grid gap-0 lg:grid-cols-[1fr_320px]">
              <div class="flex flex-col p-5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-2.5">
                    <span class="size-2.5 shrink-0 rounded-full" :class="statusDotClass(entry)" />
                    <h3 class="truncate text-base font-semibold text-default">
                      {{ entry.name }}
                    </h3>
                    <UBadge v-if="entry.key === activeSkinKey" color="success" variant="soft" size="xs">
                      Active
                    </UBadge>
                    <UBadge v-if="entry.version" color="neutral" variant="outline" size="xs" class="font-mono">
                      v{{ entry.version }}
                    </UBadge>
                  </div>
                  <span class="text-xs text-muted">
                    {{ entry.originLabel }}
                  </span>
                </div>

                <p v-if="entry.author || entry.description" class="mt-1.5 text-xs text-muted">
                  <span v-if="entry.author" class="font-medium text-default">by {{ entry.author }}</span>
                  <span v-if="entry.author && entry.description"> · </span>
                  <span v-if="entry.description">{{ entry.description }}</span>
                </p>

                <!-- Diagnostic summary badges -->
                <div class="mt-3.5 flex flex-wrap items-center gap-1.5">
                  <UBadge color="success" variant="subtle" size="xs">
                    {{ entry.diagnosis.stats.boundSlotCount }} bound
                  </UBadge>
                  <UBadge v-if="entry.diagnosis.stats.fallbackSlotCount > 0" color="neutral" variant="subtle" size="xs">
                    {{ entry.diagnosis.stats.fallbackSlotCount }} fallback
                  </UBadge>
                  <UBadge v-if="entry.diagnosis.errors.length > 0" color="error" variant="subtle" size="xs">
                    {{ entry.diagnosis.errors.length }} error{{ entry.diagnosis.errors.length === 1 ? '' : 's' }}
                  </UBadge>
                  <UBadge v-if="warningCount(entry) > 0" color="warning" variant="subtle" size="xs">
                    {{ warningCount(entry) }} warning{{ warningCount(entry) === 1 ? '' : 's' }}
                  </UBadge>
                  <UBadge v-if="entry.assets.length > 0" color="neutral" variant="outline" size="xs">
                    {{ entry.assets.length }} asset{{ entry.assets.length === 1 ? '' : 's' }} · {{ formatBytes(entry.totalAssetBytes) }}
                  </UBadge>
                </div>

                <!-- Live folder controls -->
                <div v-if="entry.dirHandle" class="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-default bg-[#16171d] px-3 py-2">
                  <UButton
                    size="xs"
                    color="primary"
                    variant="soft"
                    icon="i-lucide-refresh-cw"
                    :loading="skinLoading"
                    @click="reloadEntry(entry)"
                  >
                    Reload
                  </UButton>
                  <USwitch
                    :model-value="watchingDirectory && entry.key === activeSkinKey"
                    size="xs"
                    label="Auto-watch folder"
                    @update:model-value="toggleEntryWatch(entry, $event)"
                  />
                </div>

                <!-- Actions -->
                <div class="mt-5 flex flex-wrap items-center gap-2 border-t border-default pt-4">
                  <UButton
                    v-if="entry.key === activeSkinKey"
                    size="sm"
                    color="primary"
                    variant="soft"
                    icon="i-lucide-check"
                    disabled
                  >
                    Active
                  </UButton>
                  <UButton
                    v-else
                    size="sm"
                    color="primary"
                    variant="solid"
                    icon="i-lucide-sparkles"
                    @click="selectSkin(entry.key)"
                  >
                    Use skin
                  </UButton>

                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-play"
                    @click="tryInPlayer(entry.key)"
                  >
                    Player
                  </UButton>

                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-stethoscope"
                    @click="openDiagnostics(entry.key)"
                  >
                    Diagnostics
                  </UButton>

                  <UButton
                    size="sm"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-download"
                    :loading="exportingKey === entry.key"
                    @click="exportEntry(entry)"
                  >
                    Export .cytoidskin
                  </UButton>

                  <UButton
                    size="sm"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    class="sm:ml-auto"
                    @click="removeCustomSkin(entry.key)"
                  >
                    Remove
                  </UButton>
                </div>
              </div>

              <!-- Mini live preview of custom skin -->
              <div class="border-t border-default bg-[#16171d] lg:border-t-0 lg:border-l">
                <div v-if="entry.compiled" class="grid h-full min-h-[120px] grid-cols-4 lg:grid-cols-2">
                  <div
                    v-for="item in PREVIEW_KINDS"
                    :key="item.kind"
                    class="relative min-h-[96px] min-w-0 overflow-hidden border-r border-b border-default/20 last:border-r-0"
                  >
                    <ClientOnly>
                      <LabNoteCanvas
                        :kind="item.kind"
                        direction="up"
                        :skin="entry.compiled"
                        :state="{ phase: 'enter', p: 1 }"
                        :scale="0.36"
                      />
                    </ClientOnly>
                    <span class="pointer-events-none absolute right-0 bottom-1.5 left-0 text-center font-mono text-[9px] tracking-[1.2px] text-gray-400 uppercase">
                      {{ item.label }}
                    </span>
                  </div>
                </div>
                <div v-else class="flex h-full min-h-[120px] flex-col items-center justify-center p-4 text-center">
                  <UIcon name="i-lucide-triangle-alert" class="size-6 text-red-400" />
                  <p class="mt-2 text-xs font-medium text-default">
                    Compilation failed
                  </p>
                  <p class="mt-0.5 text-[11px] text-muted">
                    Open Diagnostics to inspect errors
                  </p>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>
    </UPageBody>
  </div>
</template>
