import type { SceneNode } from '@cytoid/notes'
import { bounds, clipsOf, FAMILIES, frameIndex, GRADES, hexToOklch, NOTE_KINDS, oklch, sampleTimes, SHADES, tone, toSVG } from '@cytoid/notes'
import { createContext, createPalette, designs, flatSkin, judgementClips, renderNote, tokens } from '@cytoid/skin-flat'
import { describe, expect, it } from 'vitest'
import { clickSize, ringWidth } from './golden/reference/click'
import { dragChildSize, dragHeadSize } from './golden/reference/drag'

describe('color', () => {
  it('round-trips hex through oklch', () => {
    const { l, c, h } = hexToOklch('#35A7FF')
    expect(oklch(l, c, h).toLowerCase()).toBe('#35a7ff')
  })
  it('shade scale: 400 is the input colour, darkens monotonically, tone() hits the steps', () => {
    const pal = createPalette()
    for (const fam of FAMILIES) {
      const p = pal.family(fam, 'up')
      expect(hexToOklch(p[400]).h, fam).toBeCloseTo(p.hue, 0)
      const ls = SHADES.map(s => hexToOklch(p[s]).l)
      for (let i = 1; i < ls.length; i++)
        expect(ls[i]!, `${fam} ${SHADES[i]}`).toBeLessThan(ls[i - 1]!)
      for (const s of SHADES)
        expect(tone(p, s)).toBe(p[s])
    }
    const p = pal.family('click', 'up')
    expect(tone(p, 0)).toBe(p[50])
    expect(tone(p, 1000)).toBe(p[950])
    const ls = Array.from({ length: 17 }, (_, i) => hexToOklch(tone(p, 400 + i * 25)).l)
    for (let i = 1; i < ls.length; i++)
      expect(ls[i]!).toBeLessThan(ls[i - 1]!)
  })
  it('palette honours hue overrides and raw hex', () => {
    const p = createPalette({ families: { click: { up: 140, down: '#FF0000' } } })
    expect(p.family('click', 'up').hue).toBeCloseTo(140, 0)
    expect(p.family('click', 'down')[400].toLowerCase()).toBe('#ff0000')
  })
})

describe('designs', () => {
  for (const kind of NOTE_KINDS) {
    it(`${kind}: every clip renders finite geometry`, () => {
      const ctx = createContext(kind)
      for (const clip of clipsOf(designs[kind])) {
        for (const x of sampleTimes(clip, 30)) {
          const node = clip.draw(x, ctx)
          const svg = toSVG(node)
          expect(svg).not.toMatch(/NaN|Infinity/)
          const b = bounds(node)
          if (b)
            expect(b.every(Number.isFinite)).toBe(true)
        }
      }
    })
  }

  it('enter ends at a stable, fully visible pose', () => {
    for (const kind of NOTE_KINDS) {
      const b = bounds(renderNote(kind, { phase: 'enter', p: 1 }))
      expect(b, kind).not.toBeNull()
    }
  })

  it('clear effects fade out completely', () => {
    for (const kind of NOTE_KINDS) {
      const d = designs[kind]
      const ctx = createContext(kind)
      for (const clip of [...Object.values(d.clear), d.miss, d.exit].filter(c => c != null))
        expect(bounds(clip.draw(clip.duration, ctx)), `${kind}/${clip.id}`).toBeNull()
    }
  })

  it('drop enters are frozen loops (period 0)', () => {
    for (const kind of ['drop-click', 'drop-drag'] as const) {
      const clip = designs[kind].enter!
      const ctx = createContext(kind)
      expect(clip.mode).toBe('loop')
      expect(clip.duration).toBe(0)
      expect(sampleTimes(clip, 30)).toHaveLength(1)
      expect(toSVG(clip.draw(0, ctx))).toBe(toSVG(clip.draw(1, ctx)))
    }
  })

  // Edge bands (`tokens.stroke.edge`) are the only nodes stroked in `tokens.edge`;
  // `body` strips them, `halo` is how far (in ring widths) they reach past the silhouette.
  const isEdge = (n: SceneNode) => 'stroke' in n && n.stroke === tokens.edge
  const body = (n: SceneNode): SceneNode | null =>
    isEdge(n) ? null : n.type === 'group' ? { ...n, children: n.children.map(body).filter(c => c != null) } : n
  const edgeCount = (n: SceneNode): number =>
    isEdge(n) ? 1 : n.type === 'group' ? n.children.reduce((s, c) => s + edgeCount(c), 0) : 0
  const halo = tokens.stroke.edge.placement === 'outside'
    ? tokens.stroke.edge.bands.reduce((s, b) => s + b.fraction, 0)
    : 0

  it('click-drag-head active is the frozen drag-head indicator in the Click palette', () => {
    const active = designs['click-drag-head'].active!
    expect(active.mode).toBe('loop')
    expect(active.duration).toBe(0)
    const activeSlot = flatSkin.slots['click-drag-head:active']!
    expect(activeSlot.animation).not.toBe(flatSkin.slots['click-drag-head:enter']!.animation)

    const ctx = createContext('click-drag-head', { heading: 0.7 })
    const dragCtx = createContext('drag-head', { heading: 0.7 })
    const scene = active.draw(0, ctx)
    const [bx0, by0, bx1, by1] = bounds(body(scene)!)!
    const diameter = ctx.unit * tokens.size['drag-head']
    expect(bx1 - bx0).toBeCloseTo(diameter, 9)
    expect(by1 - by0).toBeCloseTo(diameter, 9)

    const full = bounds(scene)!
    const dragBounds = bounds(designs['drag-head'].enter!.draw(1, dragCtx))!
    full.forEach((v, i) => expect(v).toBeCloseTo(dragBounds[i]!, 9))
    expect(full[0]).toBeCloseTo(-45.881649641545295, 9)
    expect(full[2]).toBeCloseTo(45.881649641545295, 9)

    const nodes: SceneNode[] = []
    const collect = (n: SceneNode): void => {
      nodes.push(n)
      if (n.type === 'group')
        n.children.forEach(collect)
    }
    collect(scene)

    const arrowGroup = nodes.find((n): n is Extract<SceneNode, { type: 'group' }> =>
      n.type === 'group' && n.children.some(c => c.type === 'poly' && c.closed && c.points.length === 4))
    expect(arrowGroup).toBeDefined()
    expect(arrowGroup!.transform?.rotate).toBeCloseTo(0.7, 9)
    const arrow = arrowGroup!.children.find((c): c is Extract<SceneNode, { type: 'poly' }> => c.type === 'poly')!
    expect(arrow.closed).toBe(true)
    expect(arrow.points).toHaveLength(4)
    expect(arrow.fill).toBe(ctx.palette.ring)
    expect(arrow.fill).toBe('#f6f6f6')

    const filled = nodes.filter((n): n is Extract<SceneNode, { type: 'circle' }> => n.type === 'circle' && n.fill !== undefined)
    expect(filled).toHaveLength(1)
    expect(filled[0]!.fill).toBe(ctx.palette[400])
    expect(filled[0]!.fill).not.toBe(dragCtx.palette[400])

    const ringStrokes = nodes.filter((n): n is Extract<SceneNode, { type: 'circle' }> =>
      n.type === 'circle' && n.stroke !== undefined && n.stroke !== tokens.edge)
    expect(ringStrokes).toHaveLength(1)
    expect(ringStrokes[0]!.stroke).toBe(ctx.palette.ring)
    expect(ringStrokes[0]!.strokeWidth).toBeCloseTo(ctx.unit * tokens.stroke.ring * Math.sqrt(tokens.size['drag-head']), 9)
    expect(ringStrokes[0]!.strokeWidth).toBeCloseTo(8.938832138484312, 9)
    expect(ringStrokes[0]!.strokeWidth).not.toBeCloseTo(10.88, 9)

    expect(toSVG(active.draw(0, ctx))).toBe(toSVG(active.draw(0.37, ctx)))
  })

  it('drop notes keep the classic capsule silhouette (edge bands measured apart)', () => {
    // Classic ring sprites at the 50 %-alpha contour: Note-DropClick-Ring.png 536 × 76.8,
    // Note-DropDrag-Ring.png 404 × 76.8 (PPU = canvas width) — the body capsule (edge
    // bands stripped) is exactly the sprite silhouette; with the edge placed outside
    // the silhouette, the full bounds grow by the summed band width on every side.
    const cases = [
      ['drop-click', 76.8 / 536],
      ['drop-drag', 76.8 / 404],
    ] as const
    for (const [kind, h] of cases) {
      const ctx = createContext(kind)
      const node = designs[kind].enter!.draw(0, ctx)
      const [minX, minY, maxX, maxY] = bounds(body(node)!)!
      expect(maxX - minX, `${kind} body width`).toBeCloseTo(ctx.size)
      expect(maxY - minY, `${kind} body height`).toBeCloseTo(ctx.size * h)
      const e = ringWidth(ctx) * halo
      const [fx0, fy0, fx1, fy1] = bounds(node)!
      expect(fx1 - fx0, `${kind} width incl. edge`).toBeCloseTo(ctx.size + 2 * e)
      expect(fy1 - fy0, `${kind} height incl. edge`).toBeCloseTo(ctx.size * h + 2 * e)
    }
  })

  it('drag children wear the same edge on the bead silhouette', () => {
    // The bead has no ring band, so the edge sits on the disk at R and is sized off
    // ringWidth like every other note: one node per band, body still exactly ctx.size,
    // full bounds grown by the summed band width per side (zero for inside placement).
    for (const kind of ['drag-child', 'click-drag-child'] as const) {
      const ctx = createContext(kind)
      const node = designs[kind].enter!.draw(1, ctx)
      expect(edgeCount(node), `${kind} edge bands`).toBe(tokens.stroke.edge.bands.length)
      const [bx0, , bx1] = bounds(body(node)!)!
      expect(bx1 - bx0, `${kind} body width`).toBeCloseTo(ctx.size)
      const e = ringWidth(ctx) * halo
      const [fx0, , fx1] = bounds(node)!
      expect(fx1 - fx0, `${kind} width incl. edge`).toBeCloseTo(ctx.size + 2 * e)
    }
  })

  it('fitted size curves: growing mid-approach, peak above the hit pose, exact landing', () => {
    // click & flick peak at p 0.878 (+12 %), drag family at p 0.766 (+11 % / +6 %)
    const peaks = [
      ['click', 0.878],
      ['flick', 0.878],
      ['click-drag-head', 0.878],
      ['drag-head', 0.766],
      ['drag-child', 0.766],
      ['click-drag-child', 0.766],
    ] as const
    for (const [kind, peak] of peaks) {
      const ctx = createContext(kind)
      const draw = designs[kind].enter!.draw
      // growing mid-approach (body; flick excluded — its far-out chevrons dominate the bounds)
      if (kind !== 'flick')
        expect(bounds(draw(0.25, ctx))![2], kind).toBeLessThan(bounds(draw(1, ctx))![2])
      const big = bounds(draw(peak, ctx))!
      const hit = bounds(draw(1, ctx))!
      expect(big[0], kind).toBeLessThan(hit[0])
      expect(big[2], kind).toBeGreaterThan(hit[2])
    }
    // settled on the exact hit-pose size before p = 1 (click/flick from 0.976, drag from 0.87);
    // the click's approach ring/blink still run until p = 1, so assert on the curve there
    expect(clickSize(0.98)).toBe(1)
    expect(clickSize(1)).toBe(1)
    const drag = createContext('drag-head')
    expect(toSVG(designs['drag-head'].enter!.draw(0.9, drag))).toBe(toSVG(designs['drag-head'].enter!.draw(1, drag)))
  })

  it('size curves: one smooth sweep up, one settle — no wobble, exact landing', () => {
    const curves = [
      ['click', clickSize, 0.878, 1.06],
      ['flick', clickSize, 0.878, 1.06],
      ['drag-head', dragHeadSize, 0.766, 1.05],
      ['drag-child', dragChildSize, 0.766, 1.03],
    ] as const
    for (const [name, size, peakP, peak] of curves) {
      let prev = 0
      for (let p = 0; p <= peakP; p += 0.005) {
        const v = size(p)
        expect(v, `${name} rising at p=${p.toFixed(3)}`).toBeGreaterThanOrEqual(prev - 1e-9)
        prev = v
      }
      expect(size(peakP), `${name} peak`).toBeCloseTo(peak, 6)
      prev = size(peakP)
      for (let p = peakP; p <= 1; p += 0.005) {
        const v = size(p)
        expect(v, `${name} settling at p=${p.toFixed(3)}`).toBeLessThanOrEqual(prev + 1e-9)
        prev = v
      }
      expect(size(1), `${name} hit pose`).toBe(1)
    }
  })

  it('next-page notes read dimmer than notes about to be hit', () => {
    for (const kind of ['click', 'hold', 'drag-head', 'drag-child'] as const) {
      const ctx = createContext(kind)
      const asleep = toSVG(designs[kind].enter!.draw(0.3, ctx))
      expect(asleep, kind).not.toContain(ctx.palette[400])
    }
  })

  it('judgement text renders for every grade and fades out', () => {
    const ctx = createContext('click')
    for (const grade of GRADES) {
      const clip = judgementClips[grade]!
      expect(bounds(clip.draw(clip.duration * 0.5, ctx)), grade).not.toBeNull()
      expect(bounds(clip.draw(clip.duration, ctx)), grade).toBeNull()
    }
    const withText = toSVG(renderNote('click', { phase: 'clear', grade: 'perfect', t: 0.2 }))
    const without = toSVG(renderNote('click', { phase: 'clear', grade: 'perfect', t: 0.2 }, undefined, { judgement: false }))
    expect(withText.length).toBeGreaterThan(without.length)
  })
})

describe('sampling', () => {
  it('normalized frames: last frame is the hit pose and index inverts sampling', () => {
    const clip = designs.click.enter!
    const xs = sampleTimes(clip, 30)
    expect(xs.at(-1)).toBe(1)
    xs.forEach((x, i) => expect(frameIndex(clip, xs.length, x - 1e-9, 30)).toBe(i))
  })
})

describe('exit fade', () => {
  it('steps to 0.8 at the hit time, falls as 0.8 − p³, gone by 0.3 s', async () => {
    const { exitAlpha } = await import('../src/shared')
    expect(exitAlpha(-0.01)).toBe(1)
    expect(exitAlpha(0)).toBeCloseTo(0.8)
    expect(exitAlpha(0.15)).toBeCloseTo(0.675)
    expect(exitAlpha(0.29)).toBe(0)
    expect(exitAlpha(0.3)).toBe(0)
  })
  it('every note kind exits and rides its exit fade on a miss — no separate miss clip', () => {
    for (const kind of NOTE_KINDS) {
      expect(designs[kind].exit != null, kind).toBe(true)
      expect(designs[kind].miss, kind).toBeUndefined()
    }
  })
  it('hold head has no step, the body is gone in half the window, children fade linearly', async () => {
    const { exitAlpha } = await import('../src/shared')
    const { tokens } = await import('../src/tokens')
    const e = tokens.time.exit
    expect(exitAlpha(0, e.holdHead)).toBe(1)
    expect(exitAlpha(0.15, e.holdHead)).toBeCloseTo(0.875)
    expect(exitAlpha(0, e.holdBody)).toBeCloseTo(0.8)
    expect(exitAlpha(0.075, e.holdBody)).toBeCloseTo(0.7)
    expect(exitAlpha(0.15, e.holdBody)).toBe(0)
    expect(exitAlpha(0.075, e.dragChild)).toBeCloseTo(0.5)
  })
  it('hold body alpha: fades on the exit, gone once the miss has ridden it out', async () => {
    const { holdBodyAlpha } = await import('../src')
    expect(holdBodyAlpha('hold', { phase: 'holding', t: 0, progress: 0.5 })).toBe(1)
    expect(holdBodyAlpha('hold', { phase: 'exit', t: 0.075 })).toBeCloseTo(0.7)
    expect(holdBodyAlpha('hold', { phase: 'miss', t: 0, since: 0.1 })).toBeGreaterThan(0)
    expect(holdBodyAlpha('hold', { phase: 'miss', t: 0, since: 1 })).toBe(0)
  })
  it('a hold miss rides the exit fade, gone once past its duration', () => {
    for (const kind of ['hold', 'long-hold'] as const) {
      const ctx = createContext(kind)
      const exit = designs[kind].exit!
      expect(designs[kind].miss, kind).toBeUndefined()
      // released early or judged at the deadline: the head is only ever drawn
      // by the exit, so the miss rides it at `since` (the Cytoid Skin Runtime)
      const miss = renderNote(kind, { phase: 'miss', t: 0, since: 0.2 }, ctx, { judgement: false })
      expect(toSVG(miss), kind).toBe(toSVG(exit.draw(0.2, ctx)))
      // past the window nothing pops back
      const late = renderNote(kind, { phase: 'miss', t: 0.05, since: exit.duration + 0.05 }, ctx, { judgement: false })
      expect(bounds(late), kind).toBeNull()
    }
  })
  it('taps: a miss keeps riding the exit fade', () => {
    for (const kind of ['click', 'flick', 'drag-head', 'click-drag-head'] as const) {
      const ctx = createContext(kind)
      expect(designs[kind].exit, kind).toBeDefined()
      const late = renderNote(kind, { phase: 'miss', t: 0, since: 0.2 }, ctx, { judgement: false })
      expect(toSVG(late)).toBe(toSVG(renderNote(kind, { phase: 'exit', t: 0.2 }, ctx)))
      expect(bounds(renderNote(kind, { phase: 'miss', t: 0.1, since: 0.3 }, ctx, { judgement: false }))).toBeNull()
    }
  })
})

it('every exit starts from its own enter pose (rewound by 0), only faded', () => {
  for (const kind of NOTE_KINDS) {
    const d = designs[kind]
    if (!d.exit)
      continue
    const ctx = createContext(kind)
    const node = d.exit.draw(0, ctx) as { children: unknown[] }
    expect(toSVG(node.children[0] as never), kind).toBe(toSVG(d.enter!.draw(1, ctx)))
  }
})
