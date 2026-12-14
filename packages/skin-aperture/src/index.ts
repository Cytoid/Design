import { compileSkin, parseSkin } from '@cytoid/notes'
import document from './aperture.skin.json'

export const apertureSkin = parseSkin(document)
export const designs = compileSkin(apertureSkin)
