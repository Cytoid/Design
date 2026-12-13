import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './orbit.skin.json'

export const orbitSkin = parseSkin(document)
export const designs = compileSkin(orbitSkin)
