import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './bloom.skin.json'

export const bloomSkin = parseSkin(document)
export const designs = compileSkin(bloomSkin)
