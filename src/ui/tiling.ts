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

/** Which panes are shown starting from pane `first`, grouped into rows. */
export function flow(minWidths: number[], first: number, width: number, height: number): number[][] {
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
    // Stacking is for desktops. A terminal one pane wide (a phone) keeps the classic full-screen view.
    if (rows.length === 1 && row.length === 1) break
  }
  return rows
}

/**
 * The first pane to show so that `active` is on screen. Moves as little as possible from
 * `previous`, except that it never leaves empty room at the end while panes are hidden at the start.
 */
export function firstVisible(minWidths: number[], previous: number, active: number, width: number, height: number): number {
  const shows = (first: number, i: number) => flow(minWidths, first, width, height).flat().includes(i)
  let first = Math.min(previous, active)
  while (!shows(first, active)) first++
  const last = minWidths.length - 1
  while (first > 0 && shows(first - 1, active) && shows(first - 1, last)) first--
  return first
}

export function tile(minWidths: number[], first: number, width: number, height: number): Tile[] {
  const rows = flow(minWidths, first, width, height)
  const rowH = Math.floor(height / rows.length)
  const tiles: Tile[] = []
  rows.forEach((row, r) => {
    const total = row.reduce((s, i) => s + minWidths[i]!, 0)
    const spare = Math.max(0, width - total)
    let left = 0
    row.forEach((index, c) => {
      const lastInRow = c === row.length - 1
      const w = lastInRow ? width - left : minWidths[index]! + Math.floor((spare * minWidths[index]!) / total)
      // the last row and column absorb rounding so the screen is filled exactly
      tiles.push({ index, left, top: r * rowH, width: w, height: r === rows.length - 1 ? height - r * rowH : rowH })
      left += w
    })
  })
  return tiles
}
