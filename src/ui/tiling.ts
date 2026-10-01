// Tiling: panes flow left to right in tab order and wrap into rows, like words in a paragraph.
// A row takes panes while their minimum widths fit; leftover width is shared in proportion.

export interface Tile {
  index: number
  left: number
  top: number
  width: number
  height: number
}

/** Shortest a tiled pane may be before we stop adding rows. */
export const MIN_PANE_HEIGHT = 12

/**
 * Which panes are shown starting from pane `first`, grouped into rows. A pane whose minimum width
 * is the whole terminal takes a row of its own; with `stack` the panes after it still tile below.
 */
export function flow(minWidths: number[], first: number, width: number, height: number, stack = false): number[][] {
  const maxRows = Math.max(1, Math.floor(height / MIN_PANE_HEIGHT))
  const rows: number[][] = []
  let i = first
  while (i < minWidths.length && rows.length < maxRows) {
    const row = [i]
    let used = minWidths[i++]!
    while (i < minWidths.length && used + minWidths[i]! <= width) {
      used += minWidths[i]!
      row.push(i++)
    }
    rows.push(row)
    // Stacking is for desktops. A terminal one pane wide (a phone) keeps the classic full-screen view,
    // unless a pane asked for a row of its own on a terminal that would otherwise tile.
    if (rows.length === 1 && row.length === 1 && !stack) break
  }
  return rows
}

/**
 * The first pane to show so that `active` is on screen. Moves as little as possible from
 * `previous`, except that it never leaves empty room at the end while panes are hidden at the start.
 */
export function firstVisible(minWidths: number[], previous: number, active: number, width: number, height: number, stack = false): number {
  const shows = (first: number, i: number) => flow(minWidths, first, width, height, stack).flat().includes(i)
  let first = Math.min(previous, active)
  while (!shows(first, active)) first++
  const last = minWidths.length - 1
  while (first > 0 && shows(first - 1, active) && shows(first - 1, last)) first--
  return first
}

export function tile(minWidths: number[], first: number, width: number, height: number, stack = false): Tile[] {
  const rows = flow(minWidths, first, width, height, stack)
  // a row held by a single full-width pane (a chart) gets twice the height of an ordinary row
  const weights = rows.map((row) => (rows.length > 1 && row.length === 1 && minWidths[row[0]!]! >= width ? 2 : 1))
  const unit = height / weights.reduce((s, w) => s + w, 0)
  const tiles: Tile[] = []
  let top = 0
  rows.forEach((row, r) => {
    const total = row.reduce((s, i) => s + minWidths[i]!, 0)
    const spare = Math.max(0, width - total)
    // the last row and column absorb rounding so the screen is filled exactly
    const rowH = r === rows.length - 1 ? height - top : Math.floor(unit * weights[r]!)
    let left = 0
    row.forEach((index, c) => {
      const lastInRow = c === row.length - 1
      const w = lastInRow ? width - left : minWidths[index]! + Math.floor((spare * minWidths[index]!) / total)
      tiles.push({ index, left, top, width: w, height: rowH })
      left += w
    })
    top += rowH
  })
  return tiles
}
