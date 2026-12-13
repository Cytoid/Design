import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './shadow.skin.json'

export const shadowSkin = parseSkin(document)
export const designs = compileSkin(shadowSkin)
