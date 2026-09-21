import { expect, test } from "bun:test"
import { accountBalance, addTransaction, deleteTransaction, emptyData, materialiseRecurring, seedData, updateTransaction, upsert } from "./ledger"
import { isPristine, merge3, sameData } from "./merge"
import type { Data } from "./types"

function base(): Data {
  let d = emptyData()
  d.rates = { NOK: 10 }
  d.accounts = [{ id: "eur", name: "Bank", currency: "EUR", initial: 100_00 }]
  d.categories = [{ id: "food", name: "Food", kind: "expense", color: "#fff" }]
  d = addTransaction(d, { type: "expense", date: "2026-09-01", amount: 10_00, accountId: "eur", categoryId: "food", note: "shared" })
  return d
}
const spend = (d: Data, note: string, amount: number) => addTransaction(d, { type: "expense", date: "2026-09-02", amount, accountId: "eur", categoryId: "food", note })

test("expenses logged on both devices while apart all survive", () => {
  const b = base()
  const phone = spend(spend(b, "coffee", 3_00), "bus", 2_00)
  const desktop = spend(b, "rent", 50_00)
  const { data, conflicts } = merge3(phone, desktop, b)
  expect(conflicts).toBe(0)
  expect(data.transactions.map((t) => t.note).sort()).toEqual(["bus", "coffee", "rent", "shared"])
  expect(accountBalance(data, "eur")).toBe(100_00 - 10_00 - 3_00 - 2_00 - 50_00)
  // and it does not matter which device does the merging
  expect(accountBalance(merge3(desktop, phone, b).data, "eur")).toBe(accountBalance(data, "eur"))
})

test("a delete on one side and an edit on the other side of different records both apply", () => {
  let b = spend(base(), "typo", 9_99)
  const [shared, typo] = b.transactions
  const phone = deleteTransaction(b, typo!.id)
  const desktop = updateTransaction(b, shared!.id, { ...shared!, note: "renamed" })
  const { data, conflicts } = merge3(phone, desktop, b)
  expect(conflicts).toBe(0)
  expect(data.transactions.map((t) => t.note)).toEqual(["renamed"])
})

test("a record deleted there is not resurrected here, and the reverse", () => {
  const b = base()
  const gone = deleteTransaction(b, b.transactions[0]!.id)
  expect(merge3(b, gone, b).data.transactions).toHaveLength(0)
  expect(merge3(gone, b, b).data.transactions).toHaveLength(0)
})

test("an edit beats a delete of the same record", () => {
  const b = base()
  const t = b.transactions[0]!
  const edited = updateTransaction(b, t.id, { ...t, amount: 12_00 })
  const gone = deleteTransaction(b, t.id)
  expect(merge3(edited, gone, b).data.transactions[0]!.amount).toBe(12_00)
  expect(merge3(gone, edited, b).data.transactions[0]!.amount).toBe(12_00)
})

test("the same record edited differently on both sides keeps this device's version and reports it", () => {
  const b = base()
  const t = b.transactions[0]!
  const here = updateTransaction(b, t.id, { ...t, note: "here" })
  const there = updateTransaction(b, t.id, { ...t, note: "there" })
  const { data, conflicts } = merge3(here, there, b)
  expect(conflicts).toBe(1)
  expect(data.transactions[0]!.note).toBe("here")
})

test("identical edits on both sides are not a conflict", () => {
  const b = base()
  const t = b.transactions[0]!
  const same = updateTransaction(b, t.id, { ...t, note: "same" })
  expect(merge3(same, structuredClone(same), b).conflicts).toBe(0)
})

test("rates: the side that changed one wins, per currency", () => {
  const b = base()
  const here = { ...b, rates: { ...b.rates, USD: 1.2 } }
  const there = { ...b, rates: { NOK: 11.5 } }
  expect(merge3(here, there, b).data.rates).toEqual({ NOK: 11.5, USD: 1.2 })
})

test("merging is stable: syncing again with nothing new changes nothing", () => {
  const b = base()
  const once = merge3(spend(b, "a", 1_00), spend(b, "b", 2_00), b).data
  expect(sameData(merge3(once, once, once).data, once)).toBe(true)
})

test("both devices booking the same repeat produce one transaction, not two", () => {
  let b = upsert(base(), "recurring", { type: "expense", amount: 5_00, accountId: "eur", categoryId: "food", note: "sub", freq: "monthly", interval: 1, startDate: "2026-09-05", nextDate: "2026-09-05" })
  const phone = materialiseRecurring(b, "2026-09-20").data
  const desktop = materialiseRecurring(b, "2026-09-20").data
  const { data, conflicts } = merge3(phone, desktop, b)
  expect(conflicts).toBe(0)
  expect(data.transactions.filter((t) => t.note === "sub")).toHaveLength(1)
  // and a device that receives the booking through sync does not book it again
  expect(materialiseRecurring({ ...data, recurring: b.recurring }, "2026-09-20").added).toBe(0)
})

test("a fresh install counts as pristine; one with any entry does not", () => {
  expect(isPristine(seedData())).toBe(true)
  expect(isPristine(base())).toBe(false)
})

test("every field of the data file syncs: nothing is left device-local by accident", () => {
  const b = base()
  // walks the real shape, so a field added to Data later is covered without touching this test
  for (const key of Object.keys(emptyData()) as (keyof Data)[]) {
    if (key === "version") continue // the file format, not user data
    const there = structuredClone(b) as unknown as Record<string, unknown>
    const value = there[key]
    if (Array.isArray(value)) value.push({ id: `new-${key}` })
    else if (value && typeof value === "object") (value as Record<string, number>).XXX = 42
    else there[key] = `changed-${key}`
    const merged = merge3(b, there as unknown as Data, b).data as unknown as Record<string, unknown>
    expect([key, merged[key]]).toEqual([key, there[key]])
  }
  // ratesUpdated is absent from emptyData, so check it by name
  expect(merge3(b, { ...b, ratesUpdated: "2026-09-21" }, b).data.ratesUpdated).toBe("2026-09-21")
})
