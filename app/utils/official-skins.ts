import type { NoteSkin, Skin } from '@cytoid/notes'
import { designs as bloomDesigns, bloomSkin } from '@cytoid/skin-bloom'
import { designs as classicDesigns, classicSkin } from '@cytoid/skin-classic'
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
  {
    id: 'classic',
    name: 'Classic',
    tagline: 'Original Cytoid sprite look, rebuilt as schema v2 vectors',
    description: 'Cytoid’s original Classic note designs ported to schema v2 from the C# renderers, Unity prefabs, and sprite geometry: white sprite rings, theme:400 fills, dashed drag lines, and Classic-styled judgement labels.',
    author: 'Cytoid Team',
    badge: 'Classic',
    tags: ['Classic', 'Vector', 'Schema v2'],
    status: 'available',
    builtin: {
      document: classicSkin,
      compiled: classicDesigns,
    },
  },
  {
    id: 'bloom',
    name: 'Bloom',
    tagline: 'Petals opening on the beat',
    description: 'Five petals open around a pollen center. Leafy vines connect drag notes, while petals drift away on each successful hit.',
    author: 'GPT 6.3 Astra',
    badge: 'Experimental',
    tags: ['Vector', 'Flowers', 'Garden'],
    status: 'available',
    builtin: {
      document: bloomSkin,
      compiled: bloomDesigns,
    },
  },
]
