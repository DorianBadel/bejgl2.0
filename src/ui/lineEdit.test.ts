import { expect, test } from "bun:test"
import type { KeyEvent } from "@opentui/core"
import { editLine, lineOf, viewLine } from "./lineEdit"

const key = (name: string, mods: { ctrl?: boolean; meta?: boolean } = {}, sequence = ""): KeyEvent =>
  ({ name, sequence, ctrl: mods.ctrl ?? false, meta: mods.meta ?? false, shift: false }) as unknown as KeyEvent
const ch = (c: string) => key(c, {}, c)

test("cursor moves and inserts in the middle", () => {
  let l = lineOf("helo")
  l = editLine(l, key("left"))!
  l = editLine(l, ch("l"))!
  expect(l).toEqual({ text: "hello", cursor: 4 })
  l = editLine(l, key("home"))!
  l = editLine(l, ch("¡"))!
  expect(l).toEqual({ text: "¡hello", cursor: 1 })
  l = editLine(l, key("end"))!
  expect(l.cursor).toBe(6)
  expect(editLine(lineOf(""), key("left"))!.cursor).toBe(0)
})

test("backspace and delete act around the cursor", () => {
  let l = { text: "abcd", cursor: 2 }
  l = editLine(l, key("backspace"))!
  expect(l).toEqual({ text: "acd", cursor: 1 })
  l = editLine(l, key("delete"))!
  expect(l).toEqual({ text: "ad", cursor: 1 })
  expect(editLine({ text: "ad", cursor: 0 }, key("backspace"))).toEqual({ text: "ad", cursor: 0 })
})

test("word motions and kills", () => {
  let l = lineOf("coffee with ana")
  l = editLine(l, key("left", { ctrl: true }))!
  expect(l.cursor).toBe(12)
  l = editLine(l, key("w", { ctrl: true }))!
  expect(l).toEqual({ text: "coffee ana", cursor: 7 })
  l = editLine(l, key("k", { ctrl: true }))!
  expect(l).toEqual({ text: "coffee ", cursor: 7 })
  l = editLine({ text: "coffee ana", cursor: 7 }, key("u", { ctrl: true }))!
  expect(l).toEqual({ text: "ana", cursor: 0 })
  expect(editLine(lineOf("x"), key("return"))).toBeNull()
})

test("viewLine keeps the cursor in view", () => {
  expect(viewLine(lineOf("abcdef"), 4)).toEqual({ before: "cdef", after: "" })
  expect(viewLine({ text: "abcdef", cursor: 0 }, 4)).toEqual({ before: "", after: "abcd" })
  expect(viewLine({ text: "abcdef", cursor: 3 }, 4)).toEqual({ before: "c", after: "def" })
  expect(viewLine({ text: "abcdef", cursor: 1 }, 4)).toEqual({ before: "", after: "bcde" })
})
