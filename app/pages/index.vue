<script setup lang="ts">
import LabHeroStage from '~/components/lab/HeroStage.vue'

useSeoMeta({
  titleTemplate: '',
  title: 'Cytoid Skin Lab',
  ogTitle: 'Cytoid Skin Lab',
  description: 'Preview official Cytoid skins, import and test your own .cytoidskin, .zip, or .json skins live in the browser, inspect every note clip, and play charts.',
  ogDescription: 'Preview official Cytoid skins, import and test your own .cytoidskin, .zip, or .json skins live in the browser, inspect every note clip, and play charts.',
})

const playerHighlights = [
  'Compare official and custom skins across all 10 note kinds and feedback states',
  'Play full charts in the browser with live scanlines, hold bodies, and drag chains',
  'Customize note colour palettes and preview FAST / SLOW timing indicators',
]

const creatorHighlights = [
  'Drop .cytoidskin, .zip, .json, or open a local folder with live auto-reload',
  'Scrub every clip, parametric hold body, chain link, and raw animation side-by-side vs Official Flat',
  'Catch schema issues, missing slots, and Cytoid skin standard notices in Diagnostics',
]
</script>

<template>
  <div>
    <section class="mx-auto grid max-w-[1600px] items-center gap-12 px-6 pt-12 pb-14 sm:px-12 lg:grid-cols-2 lg:pt-20 lg:pb-20">
      <div>
        <UBadge color="primary" variant="subtle" size="md" class="mb-5">
          Cytoid Skin Lab
        </UBadge>

        <h1 class="text-5xl font-bold tracking-tight text-pretty text-default sm:text-6xl">
          Preview &amp; craft
          <span class="block text-primary">Cytoid skins</span>
        </h1>

        <p class="mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
          Explore official Cytoid skins or import your own
          <code class="font-mono text-sm text-default">.cytoidskin</code>,
          <code class="font-mono text-sm text-default">.zip</code>, or
          <code class="font-mono text-sm text-default">.json</code>
          packages live in the browser — inspect every note clip frame-by-frame and test them directly in the chart player.
        </p>

        <div class="mt-8 flex flex-wrap gap-3">
          <UButton
            to="/skins"
            size="xl"
            color="primary"
            icon="i-lucide-layers"
          >
            Explore &amp; import skins
          </UButton>
          <UButton
            to="/player"
            size="xl"
            color="neutral"
            variant="outline"
            icon="i-lucide-play"
          >
            Open player
          </UButton>
          <UButton
            to="/docs/skin-format"
            size="xl"
            color="neutral"
            variant="ghost"
            icon="i-lucide-book-open"
          >
            Skin format docs
          </UButton>
        </div>
      </div>

      <ClientOnly>
        <LabHeroStage />
        <template #fallback>
          <div class="min-h-[420px] rounded-2xl border border-default bg-[#16171d]" />
        </template>
      </ClientOnly>
    </section>

    <section class="mx-auto max-w-[1600px] px-6 pb-20 sm:px-12">
      <div class="grid gap-6 md:grid-cols-2">
        <UCard :ui="{ root: 'bg-[#16171d] border border-default rounded-2xl shadow-lg shadow-black/25', body: 'p-6 sm:p-7' }">
          <div class="flex items-start justify-between gap-4">
            <div class="flex items-center gap-3">
              <div class="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                <UIcon name="i-lucide-gamepad-2" class="size-5" />
              </div>
              <div>
                <UBadge color="neutral" variant="subtle" size="xs">
                  Players
                </UBadge>
                <h2 class="mt-1 text-lg font-semibold text-default">
                  For Players
                </h2>
              </div>
            </div>
          </div>

          <p class="mt-3 text-sm leading-relaxed text-muted">
            Preview official designs and community skin packages before taking them into Cytoid, right inside a live chart stage.
          </p>

          <ul class="mt-4 space-y-2 text-sm text-muted">
            <li v-for="item in playerHighlights" :key="item" class="flex items-start gap-2.5">
              <UIcon name="i-lucide-check" class="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{{ item }}</span>
            </li>
          </ul>

          <div class="mt-6 flex flex-wrap gap-2.5">
            <UButton to="/skins" size="sm" variant="soft" color="primary" trailing-icon="i-lucide-arrow-right">
              Browse skins
            </UButton>
            <UButton to="/player" size="sm" variant="outline" color="neutral" icon="i-lucide-play">
              Chart player
            </UButton>
            <UButton to="/notes" size="sm" variant="ghost" color="neutral">
              Note overview
            </UButton>
          </div>
        </UCard>

        <UCard :ui="{ root: 'bg-[#16171d] border border-default rounded-2xl shadow-lg shadow-black/25', body: 'p-6 sm:p-7' }">
          <div class="flex items-start justify-between gap-4">
            <div class="flex items-center gap-3">
              <div class="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                <UIcon name="i-lucide-wrench" class="size-5" />
              </div>
              <div>
                <UBadge color="primary" variant="subtle" size="xs">
                  Creators
                </UBadge>
                <h2 class="mt-1 text-lg font-semibold text-default">
                  For Skin Creators
                </h2>
              </div>
            </div>
          </div>

          <p class="mt-3 text-sm leading-relaxed text-muted">
            Iterate on schema v2 skins with zero packaging friction — live-reload local folders, diff against Official Flat, and export ready-to-share bundles.
          </p>

          <ul class="mt-4 space-y-2 text-sm text-muted">
            <li v-for="item in creatorHighlights" :key="item" class="flex items-start gap-2.5">
              <UIcon name="i-lucide-check" class="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{{ item }}</span>
            </li>
          </ul>

          <div class="mt-6 flex flex-wrap gap-2.5">
            <UButton to="/skins" size="sm" variant="soft" color="primary" icon="i-lucide-upload">
              Import custom skin
            </UButton>
            <UButton to="/diagnostics" size="sm" variant="outline" color="neutral" icon="i-lucide-stethoscope">
              Diagnostics
            </UButton>
            <UButton to="/docs/skin-format" size="sm" variant="ghost" color="neutral" icon="i-lucide-book-open">
              Skin format docs
            </UButton>
          </div>
        </UCard>
      </div>
    </section>
  </div>
</template>
