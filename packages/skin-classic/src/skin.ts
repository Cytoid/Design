import type { NoteSkin, Skin } from '@cytoid/notes'
import type { ClassicSkinOptions, ClassicSkinVariantId } from './variants'
import { compileSkin, parseSkin } from '@cytoid/notes'
import classicExpArLegacyAnimDocument from './classic-exp-ar-legacy-anim.skin.json'
import classicExpArDocument from './classic-exp-ar.skin.json'
import classicLegacyAnimDocument from './classic-legacy-anim.skin.json'
import classicDocument from './classic.skin.json'
import { classicSkinVariantId } from './variants'

/**
 * Every shipped Classic document (`CLASSIC_SKIN_VARIANTS`), keyed by variant id:
 * the 2×2 matrix of Cytoid's `use_experimental_note_ar` × `use_experimental_note_animations`.
 */
export const classicSkins: Record<ClassicSkinVariantId, Skin> = {
  'classic': parseSkin(classicDocument),
  'classic-exp-ar': parseSkin(classicExpArDocument),
  'classic-legacy-anim': parseSkin(classicLegacyAnimDocument),
  'classic-exp-ar-legacy-anim': parseSkin(classicExpArLegacyAnimDocument),
}

/** Default Classic (`use_experimental_note_ar` off, `use_experimental_note_animations` on). */
export const classicSkin = classicSkins.classic

/** The Classic document matching the given Cytoid settings (defaults to the default Classic). */
export function selectClassicSkin(options: ClassicSkinOptions = {}): Skin {
  return classicSkins[classicSkinVariantId(options)]
}

/** Compile the Classic skin matching the given Cytoid settings. */
export function loadClassicSkin(options: ClassicSkinOptions = {}): NoteSkin {
  return compileSkin(selectClassicSkin(options))
}
