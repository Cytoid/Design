import type { Direction, Grade, NoteKind, NoteSkin, NoteState, Palette, SceneNode, Timing } from '@cytoid/notes'
import { bounds, clamp01, drawScene } from '@cytoid/notes'
import { chainLink, createContext, renderNote, tokens } from '@cytoid/skin-flat'
import { MISS_DEADLINE } from '~/composables/clips'

/**
 * Scanline recipe shared by the gallery cards, hero stage and drag chains:
 * 1.5px line, 6px caps.
 */
export function drawScanline(ctx: CanvasRenderingContext2D, width: number, scanY: number) {
  ctx.fillStyle = '#e1e5f5'
  ctx.fillRect(-width / 2, scanY - 0.75, width, 1.5)
  ctx.fillRect(-width / 2, scanY - 3, 6, 6)
  ctx.fillRect(width / 2 - 6, scanY - 3, 6, 6)
}

export interface DragChainOptions {
  width: number
  height: number
  elapsed: number
  kind: NoteKind
  direction: Direction
  grade: Grade
  scale: number
  judgement: boolean
  /** FAST / SLOW label on the head's clear (children auto-clear: no timing) */
  timing?: Timing | null
  palette: Palette
  skin?: NoteSkin
}

/**
 * Drag kinds tell their story with a three-node chain. The focused node stays
 * horizontally centred: the head card lays the chain out 中右中 (centre → right
 * → centre, a zigzag that doubles back), a child card 左中右 (head left, focus
 * centre, next child right). Every node is judged when the scanline crosses its
 * lane — so the node times fall straight out of the geometry — and the head
 * keeps sliding along the chain after its own hit, its burst left at the
 * trigger point (Cytoid chain-follow).
 */
export function paintDragChain(ctx: CanvasRenderingContext2D, opts: DragChainOptions) {
  const { width, height, elapsed } = opts
  const up = opts.direction === 'up'
  const click = opts.kind.startsWith('click-')
  const headKind = click ? 'click-drag-head' : 'drag-head'
  const childKind = click ? 'click-drag-child' : 'drag-child'
  const focusHead = opts.kind.endsWith('head')
  const step = up ? -1 : 1
  const near = height / 2
  // taller than it is wide: the chain reads as a vertical zigzag
  const spreadX = width * 0.16
  const stepY = 64
  const nodes = focusHead
    ? [{ x: 0, y: 0 }, { x: spreadX, y: step * stepY }, { x: 0, y: step * stepY * 2 }]
    : [{ x: -spreadX, y: -step * stepY / 2 }, { x: 0, y: 0 }, { x: spreadX, y: step * stepY / 2 }]
  const kinds: NoteKind[] = [headKind, childKind, childKind]
  const hits = nodes.map(n => 1.5 * (near - n.y * (up ? 1 : -1)) / near)
  const miss = opts.grade === 'miss'
  // a missed head exits from its hit and is judged MISS at the deadline; its
  // dead-chain children exit and show MISS at their own times
  const lateOf = (i: number) => (miss && i === 0 ? MISS_DEADLINE : 0)
  const clearDur = tokens.time.clear[opts.grade]
  const t = elapsed % (hits[2]! + clearDur + 0.35 + lateOf(0))
  ctx.translate(width / 2, height / 2)
  const safeScale = Math.max(1e-4, opts.scale)
  // Evaluate at design pixels (scale = 1) and scale the scene transform so
  // static-coordinate PNG/sequence skins match vector skins.
  const base = { palette: opts.palette, direction: opts.direction, scale: 1 }
  const headingTo = (a: { x: number, y: number }, b: { x: number, y: number }) => Math.atan2(b.x - a.x, -(b.y - a.y))
  const focus = focusHead ? 0 : 1

  // Pre-evaluate every visible node so we know each node's live outer radius
  // before painting the chain links — replicating Cytoid's per-note SpriteMask
  // (`VisibleOutsideMask`) so drag lines never show through semi-transparent
  // entering heads or children. Capped to `ctx.size / 2` so Flat's translucent
  // approach halo and outer shadow bands never over-clip chain links.
  const bodyMaskRadius = (scene: SceneNode, kind: NoteKind): number => {
    const box = bounds(scene)
    if (!box)
      return 0
    const measured = Math.max(box[2] - box[0], box[3] - box[1]) * 0.5
    const maxBody = createContext(kind, base).size * 0.5
    return Math.min(measured, maxBody) * safeScale * 0.98
  }
  const preparedNodes: ({ x: number, y: number, scene: SceneNode, maskRadius: number } | null)[] = [null, null, null]
  for (let i = 0; i < 3; i++) {
    const n = nodes[i]!
    const kind = kinds[i]!
    const hit = hits[i]!
    if (t < hit) {
      const win = i === focus ? 1.5 : 1.2
      const p = clamp01((t - (hit - win)) / win)
      if (p > 0) {
        const scene = renderNote(kind, { phase: 'enter', p, t: t - (hit - win) }, createContext(kind, { ...base, heading: headingTo(n, nodes[i + 1] ?? n) }), { judgement: false, skin: opts.skin })
        preparedNodes[i] = { x: n.x, y: n.y, scene, maskRadius: bodyMaskRadius(scene, kind) }
      }
    }
    else if (t - hit <= clearDur + lateOf(i)) {
      const since = t - hit
      const nctx = createContext(kind, { ...base, heading: headingTo(n, nodes[i + 1] ?? n) })
      const timing = i === 0 ? opts.timing ?? undefined : undefined
      const state: NoteState = !miss
        ? { phase: 'clear', grade: opts.grade as Exclude<Grade, 'miss'>, t: since, timing }
        : since < lateOf(i)
          ? { phase: 'exit', t: since }
          : { phase: 'miss', t: since - lateOf(i), since }
      const scene = renderNote(kind, state, nctx, { judgement: opts.judgement, timing: !!opts.timing, skin: opts.skin })
      preparedNodes[i] = { x: n.x, y: n.y, scene, maskRadius: state.phase === 'exit' ? bodyMaskRadius(scene, kind) : 0 }
    }
  }

  // the head sprite slides along the chain after its hit (a missed head stops
  // it); Cytoid paints earlier chain notes above later ones, so it rides on top
  // of the node it is approaching — only its own trigger burst sits above it
  const follow = t >= hits[0]! && t < hits[2]! && opts.grade !== 'miss'
    ? (() => {
        const seg = t < hits[1]! ? 0 : 1
        const a = nodes[seg]!
        const b = nodes[seg + 1]!
        const alpha = (t - hits[seg]!) / (hits[seg + 1]! - hits[seg]!)
        const followKind: NoteKind = click ? 'drag-head' : headKind
        const followCtx = click
          ? { ...createContext(followKind, { ...base, heading: headingTo(a, b) }), palette: opts.palette.family('click', opts.direction) }
          : createContext(followKind, { ...base, heading: headingTo(a, b) })
        const scene = renderNote(followKind, { phase: 'active', t: t - hits[0]! }, followCtx, { judgement: false, skin: opts.skin })
        return { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha, scene, maskRadius: bodyMaskRadius(scene, followKind) }
      })()
    : null

  // connections grow toward the next node (arriving ~1s before its judgement,
  // like Cytoid's DragLineElement) and retract behind it after the source is
  // hit — intersect each node's inverse circle clip sequentially so overlapping
  // nodes (e.g. `follow` sliding over an entering child) stay masked.
  ctx.save()
  const maskCircles = [
    ...preparedNodes.filter((n): n is NonNullable<typeof n> => n !== null && n.maskRadius > 0.5),
    ...(follow && follow.maskRadius > 0.5 ? [follow] : []),
  ]
  for (const circle of maskCircles) {
    ctx.beginPath()
    ctx.rect(-width / 2, -height / 2, width, height)
    ctx.moveTo(circle.x + circle.maskRadius, circle.y)
    ctx.arc(circle.x, circle.y, circle.maskRadius, 0, Math.PI * 2, true)
    ctx.clip('evenodd')
  }
  for (let i = 0; i < 2; i++) {
    const growStart = hits[i]! - 1.233
    const lead = clamp01((t - growStart) / ((hits[i + 1]! - 0.968) - growStart))
    const trail = clamp01((t - hits[i]!) / (hits[i + 1]! - hits[i]!))
    if (lead <= trail)
      continue
    const a = nodes[i]!
    const b = nodes[i + 1]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = Math.hypot(dx, dy)
    const template = chainLink({ length: length / safeScale, t: Math.max(0, t - growStart) }, createContext(headKind, base), opts.skin)
    if (!template)
      continue
    const half = 16 * 128 * safeScale
    drawScene(ctx, {
      type: 'group',
      transform: { x: a.x, y: a.y, rotate: Math.atan2(-dx, dy) },
      clip: { type: 'rect', x: -half, y: trail * length, w: half * 2, h: (lead - trail) * length },
      children: [{ type: 'group', transform: { scale: safeScale }, children: [template] }],
    })
  }
  ctx.restore()

  const drawNode = (i: number) => {
    const prepared = preparedNodes[i]
    if (!prepared)
      return
    ctx.save()
    ctx.translate(prepared.x, prepared.y)
    ctx.scale(safeScale, safeScale)
    drawScene(ctx, prepared.scene)
    ctx.restore()
  }
  drawNode(1)
  drawNode(2)
  if (follow) {
    ctx.save()
    ctx.translate(follow.x, follow.y)
    ctx.scale(safeScale, safeScale)
    drawScene(ctx, follow.scene)
    ctx.restore()
  }
  drawNode(0)
  // the scanline sweeps straight through, judging each node as it passes
  const scanY = step * near * (t / 1.5 - 1)
  if (Math.abs(scanY) <= height / 2 + 3)
    drawScanline(ctx, width, scanY)
}
