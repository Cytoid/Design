import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './porcelain.skin.json'

export const porcelainSkin = parseSkin(document)
export const designs = compileSkin(porcelainSkin)
