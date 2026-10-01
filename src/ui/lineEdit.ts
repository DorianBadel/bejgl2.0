import type { KeyEvent } from "@opentui/core"
import { charOf } from "./store"

/** A single-line text being edited. `cursor` counts code points, not UTF-16 units. */
export interface Line {
  text: string
  cursor: number
}

export function lineOf(text: string): Line {
  return { text, cursor: [...text].length }
}

const isWord = (ch: string) => /\S/.test(ch)

/** Index of the start of the word before `at` (skips trailing spaces first). */
function wordLeft(chars: string[], at: number): number {
  let i = at
  while (i > 0 && !isWord(chars[i - 1]!)) i--
  while (i > 0 && isWord(chars[i - 1]!)) i--
  return i
}

/** Index just past the word after `at`. */
function wordRight(chars: string[], at: number): number {
  let i = at
  while (i < chars.length && !isWord(chars[i]!)) i++
  while (i < chars.length && isWord(chars[i]!)) i++
  return i
}

/**
 * Applies a key to a line. Returns the new line, or null when the key is not an
 * editing key so the caller can handle it (enter, tab, up/down, …).
 *
 *   ← → · ctrl+← ctrl+→ / alt+b alt+f (by word) · home end · ctrl+a ctrl+e
 *   backspace · delete / ctrl+d · ctrl+w (word back) · ctrl+u (to start) · ctrl+k (to end)
 */
export function editLine(line: Line, key: KeyEvent): Line | null {
  const chars = [...line.text]
  const cur = Math.max(0, Math.min(chars.length, line.cursor))
  const join = (cs: string[], cursor: number): Line => ({ text: cs.join(""), cursor })
  const name = key.name
  const word = key.ctrl || key.meta

  if (name === "left") return { text: line.text, cursor: word ? wordLeft(chars, cur) : Math.max(0, cur - 1) }
  if (name === "right") return { text: line.text, cursor: word ? wordRight(chars, cur) : Math.min(chars.length, cur + 1) }
  if (key.meta && name === "b") return { text: line.text, cursor: wordLeft(chars, cur) }
  if (key.meta && name === "f") return { text: line.text, cursor: wordRight(chars, cur) }
  if (name === "home" || (key.ctrl && name === "a")) return { text: line.text, cursor: 0 }
  if (name === "end" || (key.ctrl && name === "e")) return { text: line.text, cursor: chars.length }

  if (name === "backspace") return cur ? join([...chars.slice(0, cur - 1), ...chars.slice(cur)], cur - 1) : line
  if (name === "delete" || (key.ctrl && name === "d")) return join([...chars.slice(0, cur), ...chars.slice(cur + 1)], cur)
  if (key.ctrl && name === "w") {
    const from = wordLeft(chars, cur)
    return join([...chars.slice(0, from), ...chars.slice(cur)], from)
  }
  if (key.ctrl && name === "u") return join(chars.slice(cur), 0)
  if (key.ctrl && name === "k") return join(chars.slice(0, cur), cur)

  const ch = charOf(key)
  if (ch) return join([...chars.slice(0, cur), ch, ...chars.slice(cur)], cur + 1)
  return null
}

/**
 * The slice of a line that fits in `room` cells, keeping the cursor in view, split
 * at the cursor so the caller can draw a caret between the two halves.
 */
export function viewLine(line: Line, room: number): { before: string; after: string } {
  const chars = [...line.text]
  const cur = Math.max(0, Math.min(chars.length, line.cursor))
  const n = Math.max(1, room)
  // scroll so the cursor is visible, preferring to show as much text as possible
  let start = Math.max(0, chars.length - n)
  if (cur < start) start = cur
  if (cur > start + n) start = cur - n
  const end = Math.min(chars.length, start + n)
  return { before: chars.slice(start, cur).join(""), after: chars.slice(cur, end).join("") }
}
