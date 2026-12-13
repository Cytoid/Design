import type { NoteSkin } from '@cytoid/notes'
import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './classic.skin.json'

export const classicSkin = parseSkin(document)
export const loadClassicSkin = (): NoteSkin => compileSkin(classicSkin)
