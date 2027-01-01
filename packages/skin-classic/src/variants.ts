/**
 * Classic Cytoid skin variants covering the 2×2 matrix of Classic's two
 * visual-behavior settings (`use_experimental_note_ar` × `use_experimental_note_animations`)
 * without adding any legacy flags to the unified skin schema.
 */
export interface ClassicSkinOptions {
  /**
   * Cytoid `use_experimental_note_ar` (default `false`):
   * Tap initial scale 0.1 (vs 0.4), Drag initial scale 0.4 (vs 0.7), and
   * 1.5× nominal approach for Flick arrow convergence.
   */
  experimentalAr?: boolean
  /**
   * Cytoid `use_experimental_note_animations` (default `true`):
   * Hold head press shrink to 0.85× over 0.2 s and uncompleted HoldLine
   * opacity ramp 0.5 → 1.0 while held (vs static 1.0 scale & 1.0 opacity).
   */
  experimentalAnimations?: boolean
}

export type ClassicSkinVariantId
  = | 'classic'
    | 'classic-exp-ar'
    | 'classic-legacy-anim'
    | 'classic-exp-ar-legacy-anim'

export interface ClassicSkinVariantSpec {
  id: ClassicSkinVariantId
  name: string
  fileName: `${ClassicSkinVariantId}.skin.json`
  experimentalAr: boolean
  experimentalAnimations: boolean
  tagline: string
  description: string
  tags: readonly string[]
}

export const CLASSIC_SKIN_VARIANTS: readonly ClassicSkinVariantSpec[] = [
  {
    id: 'classic',
    name: 'Classic',
    fileName: 'classic.skin.json',
    experimentalAr: false,
    experimentalAnimations: true,
    tagline: 'Original Cytoid sprite look, rebuilt as schema v2 vectors',
    description: 'Cytoid’s default Classic visual style (default AR 0.4/0.7 initial scale, experimental hold animations enabled: 0.85× hold press shrink and 0.5→1.0 hold line opacity).',
    tags: ['classic', 'vector', 'official'],
  },
  {
    id: 'classic-exp-ar',
    name: 'Classic (Experimental AR)',
    fileName: 'classic-exp-ar.skin.json',
    experimentalAr: true,
    experimentalAnimations: true,
    tagline: 'Classic with Experimental Note AR initial scale (0.1 / 0.4)',
    description: 'Classic skin variant for Cytoid’s UseExperimentalNoteAr setting: smaller 0.1 (tap) / 0.4 (drag) initial approach scale and 1.5× approach flick arrow close, with default hold animations.',
    tags: ['classic', 'vector', 'official', 'experimental-ar'],
  },
  {
    id: 'classic-legacy-anim',
    name: 'Classic (Legacy Animations)',
    fileName: 'classic-legacy-anim.skin.json',
    experimentalAr: false,
    experimentalAnimations: false,
    tagline: 'Classic with experimental hold animations disabled',
    description: 'Classic skin variant for Cytoid with UseExperimentalNoteAnimations disabled: default 0.4/0.7 initial scale, full-size hold head while pressed (no 0.85× shrink), and full-opacity hold lines.',
    tags: ['classic', 'vector', 'official', 'legacy-animations'],
  },
  {
    id: 'classic-exp-ar-legacy-anim',
    name: 'Classic (Experimental AR · Legacy Animations)',
    fileName: 'classic-exp-ar-legacy-anim.skin.json',
    experimentalAr: true,
    experimentalAnimations: false,
    tagline: 'Classic with Experimental AR and legacy hold animations',
    description: 'Classic skin variant combining UseExperimentalNoteAr (0.1/0.4 initial scale) with UseExperimentalNoteAnimations disabled (no hold press shrink, full-opacity hold lines).',
    tags: ['classic', 'vector', 'official', 'experimental-ar', 'legacy-animations'],
  },
] as const

export function resolveClassicSkinOptions(options: ClassicSkinOptions = {}): Required<ClassicSkinOptions> {
  return {
    experimentalAr: options.experimentalAr ?? false,
    experimentalAnimations: options.experimentalAnimations ?? true,
  }
}

export function classicSkinVariantId(options: ClassicSkinOptions = {}): ClassicSkinVariantId {
  const { experimentalAr, experimentalAnimations } = resolveClassicSkinOptions(options)
  if (experimentalAr && experimentalAnimations)
    return 'classic-exp-ar'
  if (!experimentalAr && !experimentalAnimations)
    return 'classic-legacy-anim'
  if (experimentalAr && !experimentalAnimations)
    return 'classic-exp-ar-legacy-anim'
  return 'classic'
}

export function getClassicSkinVariantSpec(options: ClassicSkinOptions = {}): ClassicSkinVariantSpec {
  const id = classicSkinVariantId(options)
  return CLASSIC_SKIN_VARIANTS.find(variant => variant.id === id)!
}
