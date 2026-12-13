import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './origami.skin.json'

export const origamiSkin = parseSkin(document)
export const designs = compileSkin(origamiSkin)
