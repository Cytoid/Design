import type { PaletteOptions, SkinMeta } from '@cytoid/notes'
import { FAMILIES, GRADES } from '@cytoid/notes'
import { createPalette } from '@cytoid/skin-flat'
import { computed, ref, watch } from 'vue'

const key = 'cytoid-note-lab-palette-v1'
const hex = /^#[\da-f]{6}$/i
export function validatePalette(value: unknown): PaletteOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected a PaletteOptions JSON object.')
  const v = value as Record<string, unknown>
  const result: PaletteOptions = {}
  for (const name of ['hueShift', 'saturation'] as const) {
    if (v[name] !== undefined) {
      if (typeof v[name] !== 'number' || !Number.isFinite(v[name]) || (name === 'saturation' && (v[name] < 0 || v[name] > 2)))
        throw new Error(`Invalid ${name}.`)
      result[name] = v[name]
    }
  }
  if (v.ring !== undefined) {
    if (typeof v.ring !== 'string' || !hex.test(v.ring))
      throw new Error('Ring must be #rrggbb.')
    result.ring = v.ring
  }
  if (v.families !== undefined) {
    if (!v.families || typeof v.families !== 'object' || Array.isArray(v.families))
      throw new Error('Invalid families.')
    result.families = {}
    for (const [family, directions] of Object.entries(v.families)) {
      if (!FAMILIES.includes(family as typeof FAMILIES[number]) || !directions || typeof directions !== 'object' || Array.isArray(directions))
        throw new Error(`Invalid family: ${family}`)
      const pair: Partial<Record<'up' | 'down', number | string>> = {}
      for (const [dir, color] of Object.entries(directions)) {
        if (dir !== 'up' && dir !== 'down')
          throw new Error('Direction must be up or down.')
        if (!(typeof color === 'number' && Number.isFinite(color)) && !(typeof color === 'string' && hex.test(color)))
          throw new Error(`Invalid colour for ${family}/${dir}.`)
        pair[dir] = color
      }
      result.families[family as typeof FAMILIES[number]] = pair
    }
  }
  if (v.grades !== undefined) {
    if (!v.grades || typeof v.grades !== 'object' || Array.isArray(v.grades))
      throw new Error('Invalid grades.')
    result.grades = {}
    for (const [grade, color] of Object.entries(v.grades)) {
      if (!GRADES.includes(grade as typeof GRADES[number]) || typeof color !== 'string' || !hex.test(color))
        throw new Error(`Invalid grade: ${grade}`)
      result.grades[grade as typeof GRADES[number]] = color
    }
  }
  return result
}
export function encodePaletteQuery(opts: PaletteOptions): string {
  const bytes = new TextEncoder().encode(JSON.stringify(opts))
  let binary = ''
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]!)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodePaletteQuery(encoded: string): PaletteOptions | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4))
    const binary = atob(padded + pad)
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
    return validatePalette(JSON.parse(new TextDecoder().decode(bytes)))
  }
  catch {
    return null
  }
}

/** `meta` is an opaque JSON object in the schema, so every nested value is narrowed before use. */
function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function paletteOptionsFromSkinMeta(meta?: SkinMeta | null): PaletteOptions | null {
  const mp = record(meta?.palette)
  const metaGrades = record(meta?.grades)
  const mpGrades = record(mp?.grade)
  const rawGrades: Record<string, unknown> = { ...metaGrades, ...mpGrades }
  if (!mp && Object.keys(rawGrades).length === 0)
    return null
  const out: PaletteOptions = {}
  if (typeof mp?.ring === 'string' && hex.test(mp.ring))
    out.ring = mp.ring
  const hue = record(mp?.hue)
  if (hue) {
    const families: NonNullable<PaletteOptions['families']> = {}
    for (const family of FAMILIES) {
      const pair = record(hue[family])
      const up = finiteNumber(pair?.up)
      const down = finiteNumber(pair?.down)
      if (up !== null && down !== null)
        families[family] = { up, down }
    }
    if (Object.keys(families).length > 0)
      out.families = families
  }
  const grades: NonNullable<PaletteOptions['grades']> = {}
  for (const g of GRADES) {
    const c = rawGrades[g]
    if (typeof c === 'string' && hex.test(c))
      grades[g] = c
  }
  if (Object.keys(grades).length > 0)
    out.grades = grades
  return Object.keys(out).length > 0 ? out : null
}

function restore(): PaletteOptions {
  try {
    if (import.meta.server)
      return {}
    const param = new URLSearchParams(window.location.search).get('palette')
    if (param) {
      const decoded = decodePaletteQuery(param)
      if (decoded)
        return decoded
    }
    return validatePalette(JSON.parse(localStorage.getItem(key) || '{}'))
  }
  catch { return {} }
}
export const paletteOptions = ref<PaletteOptions>(restore())
// Read every nested option inside the computed so colour caches rebuild on slider edits.
export const palette = computed(() => createPalette(JSON.parse(JSON.stringify(paletteOptions.value))))
export const storageError = ref('')
if (import.meta.client) {
  watch(paletteOptions, (value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      storageError.value = ''
    }
    catch { storageError.value = 'Browser storage unavailable; palette changes last for this session.' }
  }, { deep: true })
}
