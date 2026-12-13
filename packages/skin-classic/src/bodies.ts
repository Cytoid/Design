import type { ChainLinkOptions, DrawContext, HoldBodyOptions, LongHoldBodyOptions, NoteSkin, SceneNode } from '@cytoid/notes'
import { designs } from './render'

export function holdBody(options: HoldBodyOptions, ctx: DrawContext, skin: NoteSkin = designs): SceneNode {
  return skin.hold.body?.draw(options, ctx) ?? { type: 'group', children: [] }
}

export function longHoldBody(options: LongHoldBodyOptions, ctx: DrawContext, skin: NoteSkin = designs): SceneNode {
  return skin['long-hold'].body?.draw(options, ctx) ?? { type: 'group', children: [] }
}

export function chainLink(options: ChainLinkOptions, ctx: DrawContext, skin: NoteSkin = designs): SceneNode | null {
  return skin[ctx.kind].chainLink?.draw(options, ctx) ?? null
}
