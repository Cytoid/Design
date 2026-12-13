import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './ink.skin.json'

export const inkSkin = parseSkin(document)
export const designs = compileSkin(inkSkin)
