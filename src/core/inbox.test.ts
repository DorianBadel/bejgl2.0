import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { acquireLock, appRunning, dropIntake, inboxDir, ingestInbox, readInbox, releaseLock } from "./inbox"
import { emptyData } from "./ledger"
import type { Data } from "./types"

let root: string
const saved = process.env.BEJGL_DATA
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "bejgl-inbox-"))
  process.env.BEJGL_DATA = join(root, "data.json")
})
afterAll(() => {
  if (saved === undefined) delete process.env.BEJGL_DATA
  else process.env.BEJGL_DATA = saved
  rmSync(root, { recursive: true, force: true })
})

function fixture(): Data {
  const d = emptyData()
  d.rates = { NOK: 10 }
  d.accounts = [
    { id: "eur", name: "Bank", currency: "EUR", initial: 100_00 },
    { id: "nok", name: "Norge", currency: "NOK", initial: 0 },
  ]
  return d
}

test("entries dropped into the inbox are booked once and the files cleared", () => {
  const a = dropIntake({ amount: "120,50", currency: "NOK", account: "norge", note: "Rema" })
  const b = dropIntake({ amount: "9", income: true })
  expect(readInbox().map((f) => f.entry.id)).toEqual([a.id, b.id])

  const first = ingestInbox(fixture())
  expect(first.added).toBe(2)
  expect(first.problems).toEqual([])
  expect(first.data.transactions.map((t) => [t.id, t.amount, t.type, t.pending])).toEqual([
    [a.id, 120_50, "expense", true],
    [b.id, 9_00, "income", true],
  ])
  // reading again before clearing books nothing twice
  expect(ingestInbox(first.data).added).toBe(0)
  first.clear()
  expect(readInbox()).toEqual([])
  expect(ingestInbox(first.data).added).toBe(0)
})

test("what cannot be booked is set aside as .bad instead of blocking the rest", () => {
  writeFileSync(join(inboxDir(), "in-0000-junk.json"), "not json")
  dropIntake({ amount: "lots" })
  const ok = dropIntake({ amount: "5" })
  const res = ingestInbox(fixture())
  expect(res.added).toBe(1)
  expect(res.data.transactions[0]!.id).toBe(ok.id)
  expect(res.problems).toHaveLength(1)
  expect(res.problems[0]).toContain("lots")
  res.clear()
  const left = readdirSync(inboxDir())
  expect(left.every((n) => n.endsWith(".bad"))).toBe(true)
  expect(left).toHaveLength(2)
  for (const n of left) rmSync(join(inboxDir(), n))
})

test("the lock says whether the app has the data open, and a stale one does not count", () => {
  expect(appRunning()).toBe(false)
  acquireLock()
  expect(appRunning()).toBe(true)
  releaseLock()
  expect(appRunning()).toBe(false)
  expect(existsSync(join(root, "app.lock"))).toBe(false)
  // a pid that no longer exists
  writeFileSync(join(root, "app.lock"), "999999999")
  expect(appRunning()).toBe(false)
  rmSync(join(root, "app.lock"))
})

test("an entry an ignore rule matches books nothing, is counted, and its file goes", () => {
  const d = { ...fixture(), ignores: [{ id: "i", keyword: "reservert" }] }
  dropIntake({ amount: "50", note: "Reservert beløp" })
  const kept = dropIntake({ amount: "9", note: "Rema" })
  const res = ingestInbox(d)
  expect(res.ignored).toBe(1)
  expect(res.added).toBe(1)
  expect(res.data.transactions.map((t) => t.id)).toEqual([kept.id])
  res.clear()
  expect(readInbox()).toEqual([])
})
