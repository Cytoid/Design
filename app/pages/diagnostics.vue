<script setup lang="ts">
import LabSkinDiagnostics from '../components/lab/SkinDiagnostics.vue'

definePageMeta({ layout: 'docs' })

useSeoMeta({
  title: 'Skin Diagnostics',
  description: 'Inspect schema validation, slot coverage across all 10 Cytoid note kinds, Cytoid skin standard compliance, and bundled image assets for the active skin.',
})
</script>

<template>
  <div>
    <UPageHeader
      title="Skin Diagnostics"
      description="Inspect schema validation, slot coverage across all 10 note kinds, Cytoid skin standard compliance, and bundled image assets for the active skin."
    />
    <UPageBody>
      <LabSkinDiagnostics />
    </UPageBody>
  </div>
</template>
