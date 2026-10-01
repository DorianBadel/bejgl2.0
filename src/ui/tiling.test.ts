import { expect, test } from "bun:test"
import { firstVisible, flow, tile } from "./tiling"

const W = [52, 56, 52, 36, 60, 44]

test("a terminal one pane wide shows one pane, however tall", () => {
  expect(flow(W, 0, 44, 80)).toEqual([[0]])
  expect(flow(W, 0, 100, 60)).toEqual([[0]])
})

test("panes fill a row while their minimum widths fit, then wrap", () => {
  expect(flow(W, 0, 120, 12)).toEqual([[0, 1]])
  expect(flow(W, 0, 120, 29)).toEqual([[0, 1], [2, 3]])
  expect(flow(W, 0, 200, 47)).toEqual([[0, 1, 2, 3], [4, 5]])
})

test("tiles cover the screen exactly, with no gaps or overlap", () => {
  for (const [w, h] of [[120, 29], [200, 47], [163, 40], [44, 33]] as const) {
    const tiles = tile(W, 0, w, h)
    const area = tiles.reduce((s, t) => s + t.width * t.height, 0)
    expect(area).toBe(w * h)
    for (const t of tiles) {
      expect(t.width).toBeGreaterThanOrEqual(Math.min(w, W[t.index]!))
      expect(t.left + t.width).toBeLessThanOrEqual(w)
      expect(t.top + t.height).toBeLessThanOrEqual(h)
    }
  }
})

test("the focused pane is always on screen and the view scrolls as little as needed", () => {
  // 120 wide, one row: two panes at a time
  expect(firstVisible(W, 0, 1, 120, 12)).toBe(0)
  expect(firstVisible(W, 0, 2, 120, 12)).toBe(1) // log + accounts: scrolled by one, not two
  expect(firstVisible(W, 2, 0, 120, 12)).toBe(0)
  // everything fits: never scrolled
  expect(firstVisible(W, 3, 5, 200, 47)).toBe(0)
  // at the end, earlier panes are pulled in rather than leaving empty room
  expect(flow(W, firstVisible(W, 0, 5, 120, 29), 120, 29).flat()).toEqual([2, 3, 4, 5])
})

test("a pane as wide as the terminal takes a row of its own and the rest stack below it", () => {
  const wide = [130, 56, 52, 36, 60, 44]
  // without stacking it is the phone layout: that one pane, full screen
  expect(flow(wide, 0, 130, 40)).toEqual([[0]])
  expect(flow(wide, 0, 130, 40, true)).toEqual([[0], [1, 2], [3, 4]])
  const tiles = tile(wide, 0, 130, 40, true)
  expect(tiles[0]).toMatchObject({ index: 0, left: 0, top: 0, width: 130 })
  // the chart row is twice as tall as an ordinary row, and the rows still cover the screen exactly
  expect(tiles[0]!.height).toBe(20)
  expect(tiles.reduce((s, t) => s + t.width * t.height, 0)).toBe(130 * 40)
  expect(Math.max(...tiles.map((t) => t.top + t.height))).toBe(40)
})
