import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './glass.skin.json'

export const glassSkin = parseSkin(document)
export const designs = compileSkin(glassSkin)
