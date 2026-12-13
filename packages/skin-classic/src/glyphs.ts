/** Offline geometric glyph outlines for Classic EARLY / LATE & judgement feedback. */
type Stroke = [number, number][]
interface Glyph { w: number, strokes: Stroke[], closed?: boolean[] }

const W = 0.62
const K = 0.18
const M = 0.82

/** Glyphs in a 1-unit-high box, y down. */
export const GLYPHS: Record<string, Glyph> = {
  P: { w: W, strokes: [[[0, 1], [0, 0], [W - K, 0], [W, K], [W, 0.5 - K], [W - K, 0.5], [0, 0.5]]] },
  E: { w: W, strokes: [[[W, 0], [0, 0], [0, 1], [W, 1]], [[0, 0.5], [W * 0.82, 0.5]]] },
  R: { w: W, strokes: [[[0, 1], [0, 0], [W - K, 0], [W, K], [W, 0.5 - K], [W - K, 0.5], [0, 0.5]], [[W * 0.2, 0.5], [W * 0.42, 0.5], [W, 0.5 + W * 0.58], [W, 1]]] },
  F: { w: W, strokes: [[[W, 0], [0, 0], [0, 1]], [[0, 0.5], [W * 0.82, 0.5]]] },
  C: { w: W, strokes: [[[W, 0], [K, 0], [0, K], [0, 1 - K], [K, 1], [W, 1]]] },
  T: { w: W, strokes: [[[0, 0], [W, 0]], [[W / 2, 0], [W / 2, 1]]] },
  G: { w: W, strokes: [[[W, 0], [K, 0], [0, K], [0, 1 - K], [K, 1], [W, 1], [W, 0.55], [W * 0.48, 0.55]]] },
  A: { w: W, strokes: [[[0, 1], [0, K], [K, 0], [W - K, 0], [W, K], [W, 1]], [[0, 0.58], [W, 0.58]]] },
  O: { w: W, strokes: [[[K, 0], [W - K, 0], [W, K], [W, 1 - K], [W - K, 1], [K, 1], [0, 1 - K], [0, K]]], closed: [true] },
  D: { w: W, strokes: [[[0, 0], [W - K, 0], [W, K], [W, 1 - K], [W - K, 1], [0, 1]]], closed: [true] },
  B: { w: W, strokes: [[[0, 0], [W - K, 0], [W, K], [W, 0.5 - K], [W - K, 0.5], [0, 0.5]], [[W - K, 0.5], [W, 0.5 + K], [W, 1 - K], [W - K, 1], [0, 1], [0, 0]]] },
  M: { w: M, strokes: [[[0, 1], [0, K], [K, 0], [M - K, 0], [M, K], [M, 1]], [[M / 2, 0], [M / 2, 0.6]]] },
  I: { w: 0, strokes: [[[0, 0], [0, 1]]] },
  S: { w: W, strokes: [[[W, 0], [K, 0], [0, K], [0, 0.5 - K], [K, 0.5], [W - K, 0.5], [W, 0.5 + K], [W, 1 - K], [W - K, 1], [0, 1]]] },
  L: { w: W * 0.9, strokes: [[[0, 0], [0, 1], [W * 0.9, 1]]] },
  Y: { w: W, strokes: [[[0, 0], [0, 0.28], [W / 2, 0.54], [W, 0.28], [W, 0]], [[W / 2, 0.54], [W / 2, 1]]] },
}
