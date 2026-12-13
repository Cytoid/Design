<script setup lang="ts">
import { onMounted } from 'vue'
import { importSkinFromUrl } from '~/composables/useSkin'

const { seo } = useAppConfig()
const toast = useToast()

onMounted(async () => {
  const skinUrl = new URLSearchParams(window.location.search).get('skin')
  if (!skinUrl)
    return
  try {
    const entry = await importSkinFromUrl(skinUrl)
    toast.add({
      title: `Loaded skin: ${entry.name}`,
      description: entry.diagnosis.valid ? 'Ready to preview across all tools.' : `${entry.diagnosis.errors.length} error(s) found — check Diagnostics.`,
      color: entry.diagnosis.valid ? 'success' : 'warning',
    })
  }
  catch (err) {
    toast.add({
      title: 'Failed to load skin URL',
      description: err instanceof Error ? err.message : String(err),
      color: 'error',
    })
  }
})

useHead({
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1' },
  ],
  link: [
    { rel: 'icon', type: 'image/png', href: '/cytoid-icon.png' },
  ],
  htmlAttrs: {
    lang: 'en',
  },
})

useSeoMeta({
  titleTemplate: `%s - ${seo?.siteName}`,
  ogSiteName: seo?.siteName,
  twitterCard: 'summary_large_image',
})
</script>

<template>
  <UApp>
    <NuxtLoadingIndicator />

    <AppHeader />

    <UMain>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </UMain>

    <AppFooter />
  </UApp>
</template>
