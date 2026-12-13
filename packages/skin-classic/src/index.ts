import type { NoteAppearance, NoteSkin } from '@cytoid/notes'
import { loadSkin as compileDocument } from '@cytoid/notes'
import * as bodies from './bodies'
import { createPalette } from './palette'
import * as render from './render'
import { tokens } from './tokens'

export * from './bodies'
export * from './glyphs'
export * from './palette'
export * from './render'
export * from './skin'
export * from './tokens'

const appearance = { ...bodies, ...render, createPalette, metrics: tokens }
export const classic = appearance satisfies NoteAppearance

export function loadSkin(json: unknown, fallback: NoteSkin = render.designs): NoteSkin {
  return compileDocument(json, fallback)
}
