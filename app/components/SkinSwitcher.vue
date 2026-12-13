<script setup lang="ts">
import type { SkinEntry } from '~/composables/useSkin'
import { computed, ref } from 'vue'
import {
  activeSkinEntry,
  activeSkinKey,
  fallbackToFlat,
  importSkinFromDirectoryPicker,
  importSkinFromFile,
  reloadActiveDirectorySkin,
  selectSkin,
  setDirectoryWatch,
  setFallbackToFlat,
  skinEntries,
  skinLoadError,
  skinLoading,
  supportsDirectoryPicker,
  watchingDirectory,
} from '~/composables/useSkin'

const open = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const canPickDirectory = supportsDirectoryPicker()

function diagnosticTone(entry: SkinEntry): 'error' | 'warning' | 'valid' {
  if (!entry.diagnosis.valid || entry.diagnosis.errors.length > 0)
    return 'error'
  if (entry.diagnosis.warnings.some(w => w.severity === 'warning'))
    return 'warning'
  return 'valid'
}

function dotClass(entry: SkinEntry): string {
  const tone = diagnosticTone(entry)
  if (tone === 'error')
    return 'bg-red-500'
  if (tone === 'warning')
    return 'bg-amber-400'
  return 'bg-emerald-400'
}

function statusLabel(entry: SkinEntry): string {
  const errs = entry.diagnosis.errors.length
  const warns = entry.diagnosis.warnings.filter(w => w.severity === 'warning').length
  if (errs > 0)
    return `${errs} error${errs === 1 ? '' : 's'}`
  if (warns > 0)
    return `${warns} warning${warns === 1 ? '' : 's'}`
  return 'Valid'
}

const activeDotClass = computed(() => dotClass(activeSkinEntry.value))
const activeStatusText = computed(() => statusLabel(activeSkinEntry.value))

const fallbackEnabled = computed({
  get: () => fallbackToFlat.value,
  set: (value: boolean) => setFallbackToFlat(value),
})

const autoWatchEnabled = computed({
  get: () => watchingDirectory.value,
  set: (value: boolean) => setDirectoryWatch(value),
})

function triggerFileImport() {
  fileInput.value?.click()
}

async function onFileSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file)
    return
  try {
    await importSkinFromFile(file)
  }
  catch {
    // Error is surfaced through `skinLoadError`.
  }
}

async function onOpenFolder() {
  try {
    await importSkinFromDirectoryPicker()
  }
  catch {
    // Error is surfaced through `skinLoadError`.
  }
}

async function onReloadDirectory() {
  try {
    await reloadActiveDirectorySkin()
  }
  catch {
    // Error is surfaced through `skinLoadError`.
  }
}

function pickSkin(key: string) {
  selectSkin(key)
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end', sideOffset: 8 }">
    <UButton
      variant="outline"
      color="neutral"
      size="sm"
      class="gap-2 rounded-full pl-2.5 pr-2"
      :loading="skinLoading"
      aria-label="Switch active skin"
    >
      <span
        class="size-2 shrink-0 rounded-full"
        :class="activeDotClass"
        :title="activeStatusText"
      />
      <span class="max-w-28 truncate text-xs font-medium text-default sm:max-w-36">
        {{ activeSkinEntry.name }}
      </span>
      <UBadge
        :color="activeSkinEntry.source === 'custom' ? 'primary' : 'neutral'"
        variant="subtle"
        size="xs"
        class="hidden sm:inline-flex"
      >
        {{ activeSkinEntry.source === 'custom' ? 'Custom' : 'Official' }}
      </UBadge>
      <UIcon name="i-lucide-chevron-down" class="size-3.5 text-muted" />
    </UButton>

    <template #content>
      <div class="w-80 space-y-3 p-3.5 sm:w-96">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-xs font-semibold text-default">
              Active Skin
            </p>
            <p class="text-[11px] text-muted">
              {{ activeSkinEntry.originLabel }} · {{ activeStatusText }}
            </p>
          </div>
          <UBadge
            :color="activeSkinEntry.source === 'custom' ? 'primary' : 'neutral'"
            variant="subtle"
            size="xs"
          >
            {{ activeSkinEntry.source === 'custom' ? 'Custom' : 'Official' }}
          </UBadge>
        </div>

        <div class="max-h-52 space-y-1 overflow-y-auto pr-0.5">
          <button
            v-for="entry in skinEntries"
            :key="entry.key"
            type="button"
            class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors"
            :class="entry.key === activeSkinKey
              ? 'border-primary/40 bg-primary/10'
              : 'border-transparent hover:bg-elevated'"
            @click="pickSkin(entry.key)"
          >
            <span class="size-2 shrink-0 rounded-full" :class="dotClass(entry)" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-xs font-medium text-default">
                  {{ entry.name }}
                </span>
                <UBadge
                  :color="entry.source === 'custom' ? 'primary' : 'neutral'"
                  variant="soft"
                  size="xs"
                >
                  {{ entry.source === 'custom' ? 'Custom' : 'Official' }}
                </UBadge>
              </div>
              <p class="truncate text-[11px] text-muted">
                {{ entry.originLabel }}
              </p>
            </div>
            <UIcon
              v-if="entry.key === activeSkinKey"
              name="i-lucide-check"
              class="size-4 shrink-0 text-primary"
            />
          </button>
        </div>

        <div v-if="activeSkinEntry.dirHandle" class="flex items-center justify-between gap-2 rounded-lg border border-default bg-elevated/70 px-2.5 py-2">
          <UButton
            size="xs"
            variant="soft"
            color="primary"
            icon="i-lucide-refresh-cw"
            :loading="skinLoading"
            @click="onReloadDirectory"
          >
            Reload folder
          </UButton>
          <USwitch
            v-model="autoWatchEnabled"
            size="xs"
            label="Auto-watch"
          />
        </div>

        <div class="flex flex-wrap gap-2">
          <input
            ref="fileInput"
            type="file"
            accept=".cytoidskin,.zip,.json"
            class="hidden"
            @change="onFileSelected"
          >
          <UButton
            size="xs"
            variant="soft"
            color="primary"
            icon="i-lucide-upload"
            :loading="skinLoading"
            class="flex-1 justify-center"
            @click="triggerFileImport"
          >
            Import .cytoidskin / .json
          </UButton>
          <UButton
            v-if="canPickDirectory"
            size="xs"
            variant="outline"
            color="neutral"
            icon="i-lucide-folder-open"
            :loading="skinLoading"
            @click="onOpenFolder"
          >
            Live folder
          </UButton>
        </div>

        <div v-if="skinLoadError" class="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-300">
          {{ skinLoadError }}
        </div>

        <div class="flex items-center justify-between gap-3 border-t border-default pt-2.5">
          <div class="min-w-0">
            <p class="text-xs font-medium text-default">
              Fallback to Flat
            </p>
            <p class="text-[11px] text-muted">
              Inherit missing slots from Official Flat
            </p>
          </div>
          <USwitch v-model="fallbackEnabled" size="sm" aria-label="Fallback to Official Flat" />
        </div>

        <div class="flex items-center justify-between gap-2 border-t border-default pt-2.5">
          <UButton
            to="/skins"
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-layers"
            @click="open = false"
          >
            Manage skins
          </UButton>
          <UButton
            to="/diagnostics"
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-lucide-stethoscope"
            @click="open = false"
          >
            Diagnostics
          </UButton>
        </div>
      </div>
    </template>
  </UPopover>
</template>
