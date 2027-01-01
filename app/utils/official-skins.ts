import type { NoteSkin, Skin } from '@cytoid/notes'
import type { ClassicSkinVariantId } from '@cytoid/skin-classic'
import { compileSkin } from '@cytoid/notes'
import { CLASSIC_SKIN_VARIANTS, classicSkins } from '@cytoid/skin-classic'
import { designs as flatDesigns, flatSkin } from '@cytoid/skin-flat'

export interface OfficialSkinDefinition {
  id: string
  name: string
  tagline: string
  description: string
  author: string
  badge: string
  tags: string[]
  status: 'available' | 'coming-soon'
  /** Built-in synchronously available skin */
  builtin?: {
    document: Skin
    compiled: NoteSkin
  }
  /** Optional static URL under public/skins/<id>/skin.json for future official skins */
  baseURL?: string
}

/**
 * Badge per Classic variant: which pair of Cytoid's Classic settings
 * (`use_experimental_note_ar` × `use_experimental_note_animations`) it reproduces.
 */
const CLASSIC_VARIANT_BADGES: Record<ClassicSkinVariantId, string> = {
  'classic': 'Default settings',
  'classic-exp-ar': 'Experimental note AR',
  'classic-legacy-anim': 'Legacy animations',
  'classic-exp-ar-legacy-anim': 'Exp. AR · legacy anim',
}

const CLASSIC_BASE_TAGS = ['Classic', 'Vector', 'Schema v2']

function classicTags(spec: (typeof CLASSIC_SKIN_VARIANTS)[number]): string[] {
  return [
    ...CLASSIC_BASE_TAGS,
    ...(spec.experimentalAr ? ['Exp. AR'] : []),
    ...(spec.experimentalAnimations ? [] : ['Legacy Anim']),
  ]
}

function compileClassicVariants(): Record<ClassicSkinVariantId, NoteSkin> {
  const out = {} as Record<ClassicSkinVariantId, NoteSkin>
  for (const spec of CLASSIC_SKIN_VARIANTS)
    out[spec.id] = compileSkin(classicSkins[spec.id])
  return out
}

const classicCompiled = compileClassicVariants()

const classicOfficialSkins: OfficialSkinDefinition[] = CLASSIC_SKIN_VARIANTS.map(spec => ({
  id: spec.id,
  name: spec.name,
  tagline: spec.tagline,
  description: spec.description,
  author: 'Cytoid Team',
  badge: CLASSIC_VARIANT_BADGES[spec.id],
  tags: classicTags(spec),
  status: 'available',
  builtin: {
    document: classicSkins[spec.id],
    compiled: classicCompiled[spec.id],
  },
}))

/**
 * Official skin registry.
 * To ship new model-generated official skins, add an entry with either
 * `builtin` (imported package) or `baseURL` (static folder under `public/skins/`).
 */
export const OFFICIAL_SKINS: OfficialSkinDefinition[] = [
  {
    id: 'flat',
    name: 'Flat',
    tagline: 'Vector-first modern flat design',
    description: 'Cytoid’s schema v2 reference skin: crisp vector rings, stepped dark overlap edges, parametric hold bodies, parallel-capsule drop clears, and per-kind FAST / SLOW feedback.',
    author: 'Cytoid Team',
    badge: 'Reference',
    tags: ['Vector', 'Schema v2', 'Standard'],
    status: 'available',
    builtin: {
      document: flatSkin,
      compiled: flatDesigns,
    },
  },
  // default Classic first, then the three settings variants (`CLASSIC_SKIN_VARIANTS` order)
  ...classicOfficialSkins,
]
