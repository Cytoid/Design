import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './eclipse.skin.json'

export const eclipseSkin = parseSkin(document)
export const designs = compileSkin(eclipseSkin)
