import type { ChainLinkOptions, ContextOptions, DrawContext, NoteAppearance, NoteSkin, Palette, SceneNode } from '@cytoid/notes'
import type { Chart } from '../src/types'
import { derivePalette, noteTiming } from '@cytoid/notes'
import { describe, expect, it, vi } from 'vitest'
import { parseChart } from '../src/chart'
import { PlayStage } from '../src/stage'
import { deriveFrame, noteStateAt } from '../src/state'

const board = { x: 10, y: 20, width: 300, height: 500 }
const screen = { ...board }
const note = derivePalette(200, { chroma: 0.165 })
const palette: Palette = {
  note: () => note,
  family: () => note,
  grade: { perfect: '#ffffff', great: '#ffffff', good: '#ffffff', bad: '#ffffff', miss: '#ffffff' },
  ring: '#ffffff',
}

const PAGES: Chart['page_list'] = [
  { start_tick: 0, end_tick: 960, scan_line_direction: 1 },
  { start_tick: 960, end_tick: 1920, scan_line_direction: -1 },
]

function chartWith(notes: Chart['note_list'], pages: Chart['page_list'] = PAGES): Chart {
  return {
    format_version: 1,
    time_base: 480,
    start_offset_time: 0,
    music_offset: 0,
    display_boundaries: false,
    page_list: pages,
    tempo_list: [{ tick: 0, value: 500000 }],
    event_order_list: [],
    note_list: notes,
  }
}

function createContext(kind: DrawContext['kind'], options: ContextOptions = {}): DrawContext {
  const direction = options.direction ?? 'up'
  return {
    kind,
    palette: palette.note(kind, direction),
    colors: palette,
    grades: palette.grade,
    direction,
    bodyDirection: options.bodyDirection ?? direction,
    heading: options.heading ?? 0,
    approach: options.approach ?? 1.2,
    unit: 128,
    size: 128,
    ringStroke: 10,
    hairStroke: 2,
  }
}

function appearance(chainLink: NoteAppearance['chainLink']): NoteAppearance {
  const empty = (): SceneNode => ({ type: 'group', children: [] })
  return {
    metrics: { unit: 128 },
    designs: {} as NoteSkin,
    createContext,
    renderNote: () => empty(),
    holdBodyAlpha: () => 0,
    holdBody: () => empty(),
    longHoldBody: () => empty(),
    chainLink,
  }
}

/** A drag head (id 0, hit 1.25 s) chained to a child (id 1, hit 1.75 s). */
const chainChart = chartWith([
  { id: 0, type: 3, page_index: 1, tick: 1200, x: 0.2, hold_tick: 0, has_sibling: false, next_id: 1, is_forward: false },
  { id: 1, type: 4, page_index: 1, tick: 1680, x: 0.8, hold_tick: 0, has_sibling: false, next_id: 0, is_forward: false },
])

describe('playStage skin selection', () => {
  it('passes the custom skin to appearance.chainLink', () => {
    const skin = { id: 'custom-skin' } as unknown as NoteSkin
    const chainLink = vi.fn((_options: ChainLinkOptions, _context: DrawContext, _skin?: NoteSkin) => null)
    const stage = new PlayStage({
      appearance: appearance(chainLink),
      skin,
      palette,
      scale: 1,
      judgement: true,
      timing: true,
    })
    try {
      stage.update(parseChart(structuredClone(chainChart)), 1, board, screen, null)
      expect(chainLink).toHaveBeenCalled()
      for (const call of chainLink.mock.calls)
        expect(call[2]).toBe(skin)
      // the link template is evaluated in design pixels (scale 1, unit 128)
      expect(chainLink.mock.calls[0]![1].unit).toBe(128)
      expect(chainLink.mock.calls[0]![0].length).toBeGreaterThan(0)
    }
    finally {
      stage.destroy()
    }
  })

  it('keeps the third argument undefined when no skin is selected', () => {
    const chainLink = vi.fn((_options: ChainLinkOptions, _context: DrawContext, _skin?: NoteSkin) => null)
    const stage = new PlayStage({
      appearance: appearance(chainLink),
      palette,
      scale: 1,
      judgement: false,
      timing: false,
    })
    try {
      stage.update(parseChart(structuredClone(chainChart)), 1, board, screen, null)
      expect(chainLink).toHaveBeenCalled()
      for (const call of chainLink.mock.calls)
        expect(call[2]).toBeUndefined()
    }
    finally {
      stage.destroy()
    }
  })
})

describe('drop exit ride', () => {
  const { duration, travel } = noteTiming.exit.drop
  // page 0 spans 480 ticks = one beat of 0.5 s → drop fade-in = 480 / 480 / 3 s
  const fadein = 1 / 3
  const parsed = parseChart(chartWith([
    // fast drop: y 0.5 approached from the top (fromY 1) → 1.5 ratio/s
    { id: 0, type: 8, page_index: 0, tick: 240, x: 0.5, hold_tick: 0, has_sibling: false, next_id: 0, is_forward: false, NoteDirection: 0 },
    // slow drop: y 0.9 → 0.3 ratio/s, the travel cap never binds
    { id: 1, type: 8, page_index: 0, tick: 432, x: 0.2, hold_tick: 0, has_sibling: false, next_id: 0, is_forward: false, NoteDirection: 0 },
  ], [
    { start_tick: 0, end_tick: 480, scan_line_direction: 1 },
    { start_tick: 480, end_tick: 960, scan_line_direction: -1 },
  ]))
  const fast = parsed.notes[0]!
  const slow = parsed.notes[1]!
  const scale = board.height // board-local px per ratio unit

  it('sets up an approach from the opposite edge', () => {
    expect(fast.kind).toBe('drop_click')
    expect(fast.duration.fadein).toBeCloseTo(fadein, 6)
    expect(fast.position.y).toBeCloseTo(0.5, 6)
    expect(fast.position.fromY).toBe(1)
    expect(fast.time).toBeCloseTo(0.25, 6)
    expect(slow.position.y).toBeCloseTo(0.9, 6)
  })

  it('approaches from fromY and stops at y on the hit', () => {
    const early = deriveFrame(parsed, 0.1, { board }).notes.find(d => d.note.id === fast.id)!
    expect(early.state?.phase).toBe('enter')
    // p = (0.1 − timein) / fadein = 0.55 → y = 1 + (0.5 − 1) × 0.55
    expect(early.pos.y).toBeCloseTo(board.y + (1 - 0.725) * scale, 4)
    const hit = deriveFrame(parsed, fast.time, { board }).notes.find(d => d.note.id === fast.id)!
    expect(hit.pos.y).toBeCloseTo(board.y + (1 - fast.position.y) * scale, 4)
  })

  it('rides past y during exit and miss', () => {
    const exit = deriveFrame(parsed, fast.time + 0.05, { board, grades: () => 'pending' }).notes.find(d => d.note.id === fast.id)!
    expect(exit.state?.phase).toBe('exit')
    const exitRide = (exit.pos.y - (board.y + (1 - fast.position.y) * scale)) / scale
    expect(exitRide).toBeCloseTo(1.5 * 0.05, 6)

    const miss = deriveFrame(parsed, fast.time + 0.05, { board, grades: () => 'miss' as const })
      .notes
      .find(d => d.note.id === fast.id)!
    expect(miss.state?.phase).toBe('miss')
    expect(miss.pos.y).toBeCloseTo(exit.pos.y, 6)
  })

  it('clamps the ride at exit.drop.travel', () => {
    const late = deriveFrame(parsed, fast.time + 0.2, { board, grades: () => 'pending' }).notes.find(d => d.note.id === fast.id)!
    // 1.5 ratio/s × 0.2 s = 0.3 > travel
    expect(late.pos.y).toBeCloseTo(board.y + (1 - (fast.position.y - travel)) * scale, 4)
    const later = deriveFrame(parsed, fast.time + 0.26, { board, grades: () => 'pending' }).notes.find(d => d.note.id === fast.id)!
    expect(later.pos.y).toBeCloseTo(late.pos.y, 6)
  })

  it('does not clamp a slow approach', () => {
    const exit = deriveFrame(parsed, slow.time + 0.3, { board, grades: () => 'pending' }).notes.find(d => d.note.id === slow.id)!
    expect(exit.state?.phase).toBe('exit')
    // 0.3 ratio/s × 0.3 s = 0.09, still inside the 0.2 travel budget
    const ride = (exit.pos.y - (board.y + (1 - slow.position.y) * scale)) / scale
    expect(ride).toBeCloseTo(0.3 * 0.3, 6)
    expect(ride).toBeLessThan(travel)
  })

  it('compresses the exit clock when the travel cap binds', () => {
    const speed = 0.5 / fadein // 1.5 ratio/s
    const ride = Math.min(duration, travel / speed)
    const expected = 0.1 * (duration / ride)
    expect(expected).toBeGreaterThan(0.1)
    const state = noteStateAt(fast, fast.time + 0.1, 'pending')
    expect(state).toEqual({ phase: 'exit', t: expect.closeTo(expected, 6) })
  })

  it('leaves the exit clock alone when the approach is slow', () => {
    const state = noteStateAt(slow, slow.time + 0.1, 'pending')
    expect(state).toEqual({ phase: 'exit', t: expect.closeTo(0.1, 6) })
  })

  it('compresses the miss clock the same way', () => {
    const speed = 0.5 / fadein
    const ride = Math.min(duration, travel / speed)
    const state = noteStateAt(fast, fast.time + 0.05, 'miss')
    expect(state?.phase).toBe('miss')
    expect(state).toMatchObject({ t: expect.closeTo(0.05, 6), since: expect.closeTo(0.05 * (duration / ride), 6) })
  })
})
