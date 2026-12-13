import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './liquid.skin.json'

export const liquidSkin = parseSkin(document)
export const designs = compileSkin(liquidSkin)
