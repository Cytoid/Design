import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './metro.skin.json'

export const metroSkin = parseSkin(document)
export const designs = compileSkin(metroSkin)
