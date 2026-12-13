import type { Frame, Input, Layer, Skin, Track } from './schema'
import { isColorTrack } from './schema'
import { slotRegistry } from './slots'

export const propertyNames: Record<Frame['type'], readonly string[]> = {
  image: ['x', 'y', 'w', 'h'],
  circle: ['cx', 'cy', 'r', 'stroke', 'strokeWidth', 'fill'],
  arc: ['cx', 'cy', 'r', 'start', 'end', 'stroke', 'strokeWidth', 'dash', 'dashOffset'],
  rect: ['x', 'y', 'w', 'h', 'rx', 'stroke', 'strokeWidth', 'fill'],
  line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'strokeWidth', 'dash', 'dashOffset'],
  poly: ['points', 'stroke', 'strokeWidth', 'fill'],
  ring: ['r', 'width', 'assemble', 'spin', 'stroke', 'strokeWidth', 'dash', 'dashOffset'],
  group: ['clip'],
}
const COMMON = new Set(['unit', 'size', 'heading', 'R', 'W', 'inner', 'ringC', 'innerHalf', 'hair', 'ringW'])
const HOLD = new Set(['bracketR', 'bracketW', 'holdLanding', 'glyphW', 'coreR', 'progressR', 'progressW'])
const FLICK = new Set(['flickW', 'rv', 'flickInner', 'coreMax', 'frameOuter', 'near', 'nearFar', 'approachNear', 'arrowSize', 'arrowTip', 'arrowHalf'])
const BODY = new Set(['appear', 'progress', 'elapsed', 'remaining', 'duration', 'bodyWidth', 'dashPeriod'])
const CHAIN = new Set(['length', 'elapsed'])
const MAX_NODES = 20_000
/** Maximum nested group depth supported by the Cytoid skin standard (40 painter stack levels minus 3 engine wrapper levels). */
export const MAX_DRAW_DEPTH = 37

function inspect(value: unknown, fn: (key: string, val: unknown) => void): void {
  if (!value || typeof value !== 'object')
    return
  for (const [key, val] of Object.entries(value)) {
    fn(key, val)
    inspect(val, fn)
  }
}
function validateTrack(track: Track, label: string): void {
  if ('keys' in track) {
    track.keys.forEach((key, i) => {
      if (i === 0 && key.ease)
        throw new Error(`${label}: first key cannot have ease`)
      if (typeof key.at === 'number') {
        if (key.at < 0 || key.at > 1)
          throw new Error(`${label}: key time outside 0..1`)
        const prev = track.keys[i - 1]?.at
        if (typeof prev === 'number' && prev >= key.at)
          throw new Error(`${label}: key times must increase strictly`)
      }
      if (key.window && typeof key.window.from === 'number' && typeof key.window.to === 'number' && key.window.from >= key.window.to)
        throw new Error(`${label}: invalid ease window`)
    })
  }
  if ('curve' in track && track.curve === 'damped' && typeof track.from === 'number' && typeof track.to === 'number' && track.from >= track.to)
    throw new Error(`${label}: invalid damped window`)
  if ('curve' in track && track.curve === 'bump') {
    for (const w of track.windows) {
      if (typeof w.from === 'number' && typeof w.to === 'number' && w.from >= w.to)
        throw new Error(`${label}: invalid bump window`)
    }
  }
}
function frameCost(frame: Frame): number {
  if (frame.type === 'group')
    return 1 + (frame.children ?? []).reduce((n, child) => n + frameCost(child), 0)
  if (frame.type === 'ring')
    return 1 + (1 + (frame.edge?.bands.length ?? 0)) * (1 + frame.segments)
  return 1
}

function frameDrawDepth(frame: Frame): number {
  if (frame.type !== 'group')
    return 0
  let deepest = 0
  for (const child of frame.children ?? [])
    deepest = Math.max(deepest, frameDrawDepth(child))
  return 1 + deepest
}

/**
 * Compute per-animation maximum draw-time group stack depth using the exact
 * painter accounting of the Cytoid Skin Runtime (`SkinValidator.cs:527-569`):
 * - 1 for the animation root group;
 * - +1 per layer with `blend: "add"`;
 * - for a frame source: +1 if a non-group frame carries `properties.transform`,
 *   then `frameDrawDepth(frame)`, with child `layer.layers` nested at `inner + 1`;
 * - for an animation reference: +1 if `properties.opacity` or `properties.transform`
 *   is set, plus the referenced animation's depth;
 * - `otherwise` draws in the layer's place without the outer blend group.
 */
export function animationDrawDepths(skin: Skin): Map<string, number> {
  const depths = new Map<string, number>()
  const active = new Set<string>()

  function layerDepth(layer: Layer, at: number): number {
    let deepest = at
    let inner = at + (layer.blend === 'add' ? 1 : 0)
    if ('frame' in layer.source) {
      const frame = skin.frames[layer.source.frame]
      if (frame) {
        if (frame.type !== 'group' && layer.properties?.transform !== undefined)
          inner++
        deepest = Math.max(deepest, inner + frameDrawDepth(frame))
        for (const child of layer.layers ?? [])
          deepest = Math.max(deepest, layerDepth(child, inner + 1))
      }
    }
    else {
      if (layer.properties?.opacity !== undefined || layer.properties?.transform !== undefined)
        inner++
      deepest = Math.max(deepest, inner + visit(layer.source.animation))
    }
    if (layer.otherwise)
      deepest = Math.max(deepest, layerDepth(layer.otherwise, at))
    return deepest
  }

  function visit(id: string): number {
    const cached = depths.get(id)
    if (cached !== undefined)
      return cached
    if (active.has(id))
      return 0
    const animation = skin.animations[id]
    if (!animation)
      return 0
    active.add(id)
    let deepest = 0
    if (animation.type === 'layers') {
      for (const layer of animation.layers)
        deepest = Math.max(deepest, layerDepth(layer, 0))
    }
    else {
      for (const name of animation.frames) {
        const frame = skin.frames[name]
        if (frame)
          deepest = Math.max(deepest, frameDrawDepth(frame))
      }
    }
    active.delete(id)
    const result = 1 + deepest
    depths.set(id, result)
    return result
  }

  for (const id of Object.keys(skin.animations))
    visit(id)
  return depths
}

export interface ValidateSkinOptions {
  /** Enforce the Cytoid painter draw-depth ceiling (`MAX_DRAW_DEPTH`). Default true. */
  checkDrawDepth?: boolean
}

/** Validate every asset, including unused assets, before any draw is exposed. */
export function validateSkin(skin: Skin, options?: ValidateSkinOptions): Map<string, Set<Input>> {
  const inputs = new Map<string, Set<Input>>()
  const costs = new Map<string, number>()
  const active = new Set<string>()
  const heights = new Map<string, number>()
  if (Object.keys(skin.frames).length > 4096 || Object.keys(skin.animations).length > 4096)
    throw new Error('asset count budget exceeded')
  const visit = (id: string, depth = 0): number => {
    if (depth > 32)
      throw new Error('animation reference depth exceeds 32')
    if (active.has(id))
      throw new Error(`animation reference cycle: ${[...active, id].join(' -> ')}`)
    if (costs.has(id))
      return costs.get(id)!
    const animation = skin.animations[id]
    if (!animation)
      throw new Error(`unknown animation "${id}"`)
    active.add(id)
    const required = new Set<Input>()
    let height = 1
    const check = (value: unknown) => inspect(value, (key, val) => {
      if (key === 'input')
        required.add(val as Input)
      if (key === 'track' && !Object.hasOwn(animation.tracks ?? {}, val as string))
        throw new Error(`${id}: unknown track "${val}"`)
      if (key === 'clamp') {
        const c = val as { min?: number, max?: number }
        if ((c.min ?? 0) > (c.max ?? 1))
          throw new Error(`${id}: invalid clamp bounds`)
      }
    })
    for (const [name, track] of Object.entries(animation.tracks ?? {})) validateTrack(track, `${id}.${name}`)
    check(animation.tracks)
    check(animation.properties)
    const checkTypes = (value: unknown, color = false): void => {
      if (!value || typeof value !== 'object')
        return
      const obj = value as Record<string, unknown>
      if (typeof obj.track === 'string') {
        const track = animation.tracks?.[obj.track]
        if (track && !obj.phase && isColorTrack(track) !== color)
          throw new Error(`${id}: expected ${color ? 'color' : 'numeric'} track "${obj.track}"`)
      }
      for (const [key, child] of Object.entries(obj)) {
        if (key !== 'track')
          checkTypes(child, key === 'fill' || key === 'stroke')
      }
    }
    checkTypes(animation.tracks)
    checkTypes(animation.properties)
    const trackHeights = new Map<string, number>()
    const activeTracks = new Set<string>()
    const visitTrack = (name: string, depth = 0): number => {
      if (depth > 32)
        throw new Error(`${id}: track dependency depth exceeds 32`)
      if (activeTracks.has(name))
        throw new Error(`${id}: track dependency cycle at "${name}"`)
      if (trackHeights.has(name))
        return trackHeights.get(name)!
      activeTracks.add(name)
      let height = 1
      inspect(animation.tracks![name], (key, value) => {
        if (key === 'track')
          height = Math.max(height, 1 + visitTrack(value as string, depth + 1))
      })
      if (height > 32)
        throw new Error(`${id}: track dependency depth exceeds 32`)
      activeTracks.delete(name)
      trackHeights.set(name, height)
      return height
    }
    for (const name of Object.keys(animation.tracks ?? {})) visitTrack(name)
    const layerCost = (layer: Layer, nesting: number): number => {
      if (nesting > 32)
        throw new Error(`${id}: layer nesting exceeds 32`)
      if ((layer.at ?? 0) >= (layer.until ?? 1))
        throw new Error(`${id}: invalid layer interval`)
      if (layer.otherwise && !layer.when)
        throw new Error(`${id}: otherwise requires when`)
      if (layer.when?.phase && !layer.when.track)
        throw new Error(`${id}: phase requires track`)
      check(layer.properties)
      checkTypes(layer.properties)
      check(layer.when)
      checkTypes(layer.when)
      let cost = 1
      if ('frame' in layer.source) {
        const frame = skin.frames[layer.source.frame]
        if (!frame)
          throw new Error(`${id}: unknown frame "${layer.source.frame}"`)
        for (const key of Object.keys(layer.properties ?? {})) {
          if (!['opacity', 'transform', ...propertyNames[frame.type]].includes(key))
            throw new Error(`${id}: property "${key}" is invalid on ${frame.type}`)
        }
        if (layer.layers && frame.type !== 'group')
          throw new Error(`${id}: only group frames accept child layers`)
        const merged = { ...frame, ...layer.properties }
        if ((frame.type === 'arc' || frame.type === 'line' || frame.type === 'ring') && (!merged.stroke || (merged.strokeWidth === undefined && frame.type !== 'ring')))
          throw new Error(`${id}: ${frame.type} requires stroke and strokeWidth`)
        cost += frameCost(frame)
      }
      else {
        if (layer.layers)
          throw new Error(`${id}: animation references cannot append child layers`)
        for (const key of Object.keys(layer.properties ?? {})) {
          if (key !== 'opacity' && key !== 'transform')
            throw new Error(`${id}: animation instances only accept opacity and transform`)
        }
        check(layer.source.sample)
        cost += visit(layer.source.animation, depth + 1)
        height = Math.max(height, 1 + heights.get(layer.source.animation)!)
        if (height > 32)
          throw new Error(`${id}: animation reference depth exceeds 32`)
        for (const input of inputs.get(layer.source.animation)!) required.add(input)
      }
      for (const child of layer.layers ?? []) cost += layerCost(child, nesting + 1)
      if (layer.otherwise)
        cost += layerCost(layer.otherwise, nesting + 1)
      if (cost > MAX_NODES)
        throw new Error(`${id}: expanded node budget exceeded`)
      return cost
    }
    let cost = 1
    if (animation.type === 'layers') {
      cost += animation.layers.reduce((n, layer) => n + layerCost(layer, 0), 0)
    }
    else {
      const validateFrame = (frame: Frame): void => {
        if (frame.type === 'group')
          frame.children?.forEach(validateFrame)
        else if ((frame.type === 'arc' || frame.type === 'line' || frame.type === 'ring') && (!frame.stroke || (frame.type !== 'ring' && frame.strokeWidth === undefined)))
          throw new Error(`${id}: sequence frame requires stroke and strokeWidth`)
      }
      for (const name of animation.frames) {
        const frame = skin.frames[name]
        if (!frame)
          throw new Error(`${id}: unknown frame "${name}"`)
        validateFrame(frame)
        cost = Math.max(cost, 1 + frameCost(frame))
      }
    }
    if (cost > MAX_NODES)
      throw new Error(`${id}: expanded node budget exceeded`)
    active.delete(id)
    costs.set(id, cost)
    heights.set(id, height)
    inputs.set(id, required)
    return cost
  }
  for (const id of Object.keys(skin.animations)) visit(id)
  const drawDepths = options?.checkDrawDepth === false ? null : animationDrawDepths(skin)
  for (const [name, slot] of Object.entries(skin.slots)) {
    const contract = slotRegistry.get(name)
    if (!contract)
      throw new Error(`unknown slot "${name}"`)
    if (!Object.hasOwn(skin.animations, slot.animation))
      throw new Error(`${name}: unknown animation "${slot.animation}"`)
    if (drawDepths) {
      const drawDepth = drawDepths.get(slot.animation) ?? 0
      if (drawDepth > MAX_DRAW_DEPTH)
        throw new Error(`${name}: animation "${slot.animation}" needs up to ${drawDepth} nested groups at draw time; the painter supports ${MAX_DRAW_DEPTH}`)
    }
    for (const input of inputs.get(slot.animation)!) {
      const allowed = COMMON.has(input)
        || ((contract.kind === 'hold' || contract.kind === 'long-hold') && HOLD.has(input))
        || (contract.kind === 'flick' && FLICK.has(input))
        || (contract.path === 'exit' && input === 'exitRewindEnd')
      const bodyInput = contract.path === 'body' && (BODY.has(input)
        || (contract.kind === 'hold' && input === 'length')
        || (contract.kind === 'long-hold' && ['top', 'bottom', 'collapse'].includes(input)))
      const chainInput = contract.path === 'chainLink' && CHAIN.has(input)
      if (!allowed && !bodyInput && !chainInput)
        throw new Error(`${name}: input "${input}" is not available`)
    }
  }
  return inputs
}
