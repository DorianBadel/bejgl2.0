import { expect, test } from "bun:test"
import { addMonths, nextOccurrence, parseDate } from "./dates"
import { accountBalance, addTransaction, correctBalance, monthLog, monthTotals, totalsOf, deleteBlocker, emptyData, materialiseRecurring, netWorth, personBalance, remove, reopenDebt, settleDebt, upsert } from "./ledger"
import { convert, formatMinor, parseAmount, parseBalance } from "./money"
import type { Data } from "./types"

function fixture(): Data {
  let d = emptyData()
  d.rates = { NOK: 10 }
  d.accounts = [
    { id: "eur", name: "Bank", currency: "EUR", initial: 100_00 },
    { id: "nok", name: "Norge", currency: "NOK", initial: 0 },
  ]
  d.categories = [{ id: "food", name: "Food", kind: "expense", color: "#fff" }]
  return d
}

test("parseAmount", () => {
  expect(parseAmount("12")).toBe(1200)
  expect(parseAmount("12,5")).toBe(1250)
  expect(parseAmount(".99")).toBe(99)
  expect(parseAmount("12+3.5-1")).toBe(1450)
  expect(parseAmount("0.1+0.2")).toBe(30)
  expect(parseAmount("abc")).toBeNull()
  expect(parseAmount("0")).toBeNull()
  expect(parseAmount("5-9")).toBeNull()
})

test("formatMinor", () => {
  expect(formatMinor(123456789)).toBe("1 234 567.89")
  expect(formatMinor(-5)).toBe("-0.05")
})

test("convert goes through the main currency", () => {
  const d = fixture()
  expect(convert(d, 100_00, "EUR", "NOK")).toBe(1000_00)
  expect(convert(d, 1000_00, "NOK", "EUR")).toBe(100_00)
})

test("balances: expense, income, cross-currency transfer", () => {
  let d = fixture()
  d = addTransaction(d, { type: "expense", date: "2026-09-01", amount: 20_00, accountId: "eur", categoryId: "food", note: "" })
  d = addTransaction(d, { type: "income", date: "2026-09-02", amount: 5_00, accountId: "eur", note: "" })
  d = addTransaction(d, { type: "transfer", date: "2026-09-03", amount: 50_00, accountId: "eur", toAccountId: "nok", note: "" })
  expect(accountBalance(d, "eur")).toBe(35_00)
  expect(accountBalance(d, "nok")).toBe(500_00)
  expect(netWorth(d)).toBe(85_00)
})

test("totalsOf converts a filtered list to the main currency", () => {
  let d = fixture()
  d = addTransaction(d, { type: "expense", date: "2026-09-01", amount: 20_00, accountId: "eur", categoryId: "food", note: "lunch" })
  d = addTransaction(d, { type: "expense", date: "2026-09-02", amount: 300_00, accountId: "nok", categoryId: "food", note: "lunch" })
  d = addTransaction(d, { type: "income", date: "2026-09-03", amount: 1000_00, accountId: "nok", note: "salary" })
  d = addTransaction(d, { type: "transfer", date: "2026-09-04", amount: 50_00, accountId: "eur", toAccountId: "nok", note: "lunch" })
  const lunch = d.transactions.filter((t) => t.note === "lunch")
  // 20 EUR + 300 NOK at 10 NOK/EUR = 50 EUR; the transfer does not count
  expect(totalsOf(d, lunch)).toEqual({ income: 0, expense: 50_00 })
  expect(monthTotals(d, "2026-09")).toEqual({ income: 100_00, expense: 50_00 })
})

test("transfer keeps an explicit received amount", () => {
  let d = fixture()
  d = addTransaction(d, { type: "transfer", date: "2026-09-03", amount: 50_00, accountId: "eur", toAccountId: "nok", toAmount: 480_00, note: "" })
  expect(accountBalance(d, "nok")).toBe(480_00)
})

test("transfer to the same account is rejected", () => {
  expect(() => addTransaction(fixture(), { type: "transfer", date: "2026-09-03", amount: 1, accountId: "eur", toAccountId: "eur", note: "" })).toThrow()
})

test("used accounts cannot be deleted", () => {
  let d = fixture()
  d = addTransaction(d, { type: "expense", date: "2026-09-01", amount: 1, accountId: "eur", note: "" })
  expect(deleteBlocker(d, "accounts", "eur")).not.toBeNull()
  expect(() => remove(d, "accounts", "eur")).toThrow()
  expect(remove(d, "accounts", "nok").accounts).toHaveLength(1)
})

test("month arithmetic clamps and re-anchors", () => {
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28")
  expect(nextOccurrence("2026-02-28", "monthly", 1, 31)).toBe("2026-03-31")
})

test("recurring materialises everything due and advances", () => {
  let d = fixture()
  d = upsert(d, "recurring", {
    type: "expense", amount: 10_00, accountId: "eur", categoryId: "food", note: "rent",
    freq: "monthly", interval: 1, startDate: "2026-06-30", nextDate: "2026-06-30",
  })
  const res = materialiseRecurring(d, "2026-09-20")
  expect(res.added).toBe(3)
  expect(res.data.transactions.map((t) => t.date)).toEqual(["2026-06-30", "2026-07-30", "2026-08-30"])
  expect(res.data.recurring[0]!.nextDate).toBe("2026-09-30")
  expect(materialiseRecurring(res.data, "2026-09-20").added).toBe(0)
})

test("person balance nets unsettled debts in main currency", () => {
  let d = fixture()
  d = upsert(d, "people", { name: "Ana" })
  const pid = d.people[0]!.id
  d = upsert(d, "debts", { personId: pid, direction: "they_owe", amount: 30_00, currency: "EUR", note: "", date: "2026-09-01", settled: false })
  d = upsert(d, "debts", { personId: pid, direction: "i_owe", amount: 100_00, currency: "NOK", note: "", date: "2026-09-01", settled: false })
  d = upsert(d, "debts", { personId: pid, direction: "they_owe", amount: 999_00, currency: "EUR", note: "", date: "2026-09-01", settled: true })
  expect(personBalance(d, pid)).toBe(20_00)
})

test("debts move money through the accounts they came from and went back to", () => {
  let d = fixture()
  d = upsert(d, "people", { name: "Ana" })
  const pid = d.people[0]!.id
  // lent 30 € from the bank: the bank drops, Ana owes 30
  d = upsert(d, "debts", { personId: pid, direction: "they_owe", amount: 30_00, currency: "EUR", note: "", date: "2026-09-01", accountId: "eur", settled: false })
  expect(accountBalance(d, "eur")).toBe(70_00)
  expect(personBalance(d, pid)).toBe(30_00)
  // she pays it back in kroner: the NOK account gains 300 kr at 10 kr/€, the bank stays down
  d = settleDebt(d, d.debts[0]!.id, "nok")
  expect(accountBalance(d, "nok")).toBe(300_00)
  expect(accountBalance(d, "eur")).toBe(70_00)
  expect(personBalance(d, pid)).toBe(0)
  expect(deleteBlocker(d, "accounts", "nok")).toBe("account is used by a debt")
  d = reopenDebt(d, d.debts[0]!.id)
  expect(accountBalance(d, "nok")).toBe(0)
  expect(d.debts[0]!.settledAccountId).toBeUndefined()
  // borrowed 100 kr into the NOK account from nowhere in particular, then paid it back from the bank
  d = upsert(d, "debts", { personId: pid, direction: "i_owe", amount: 100_00, currency: "NOK", note: "", date: "2026-09-02", accountId: "nok", settled: false })
  expect(accountBalance(d, "nok")).toBe(100_00)
  d = settleDebt(d, d.debts[1]!.id, "eur")
  expect(accountBalance(d, "eur")).toBe(60_00)
  // settling nowhere leaves every balance alone
  d = settleDebt(d, d.debts[0]!.id)
  expect(accountBalance(d, "nok")).toBe(100_00)
  expect(netWorth(d)).toBe(70_00)
})

test("the log lists debt legs beside transactions, dated when the money moved", () => {
  let d = fixture()
  d = upsert(d, "people", { name: "Ana" })
  const pid = d.people[0]!.id
  d = addTransaction(d, { type: "expense", date: "2026-09-05", amount: 20_00, accountId: "eur", categoryId: "food", note: "" })
  // lent from the bank on the 1st, paid back into the NOK account on the 20th of next month
  d = upsert(d, "debts", { personId: pid, direction: "they_owe", amount: 30_00, currency: "EUR", note: "", date: "2026-09-01", accountId: "eur", settled: false })
  // from nowhere: never in the log
  d = upsert(d, "debts", { personId: pid, direction: "i_owe", amount: 5_00, currency: "EUR", note: "", date: "2026-09-02", settled: false })
  d = settleDebt(d, d.debts[0]!.id, "nok", "2026-10-20")
  const sep = monthLog(d, "2026-09")
  expect(sep.map((e) => [e.kind, e.date])).toEqual([
    ["tx", "2026-09-05"],
    ["debt", "2026-09-01"],
  ])
  expect(sep[1]).toMatchObject({ leg: { settle: false, accountId: "eur", amount: 30_00, incoming: false } })
  const oct = monthLog(d, "2026-10")
  expect(oct).toHaveLength(1)
  expect(oct[0]).toMatchObject({ leg: { settle: true, accountId: "nok", amount: 300_00, incoming: true } })
  // the legs are not income or spending
  expect(monthTotals(d, "2026-09")).toEqual({ income: 0, expense: 20_00 })
  expect(monthLog(reopenDebt(d, d.debts[0]!.id), "2026-10")).toHaveLength(0)
})

test("balance correction books the difference without touching month totals", () => {
  let d = fixture()
  d = correctBalance(d, "eur", 80_50, "2026-09-10")
  expect(accountBalance(d, "eur")).toBe(80_50)
  expect(d.transactions[0]).toMatchObject({ type: "expense", amount: 19_50, adjustment: true })
  d = correctBalance(d, "eur", -5_00, "2026-09-11")
  expect(accountBalance(d, "eur")).toBe(-5_00)
  d = correctBalance(d, "eur", 0, "2026-09-12")
  expect(d.transactions[2]).toMatchObject({ type: "income", amount: 5_00 })
  expect(monthTotals(d, "2026-09")).toEqual({ income: 0, expense: 0 })
  expect(() => correctBalance(d, "eur", 0)).toThrow("already matches")
})

test("parseBalance allows zero and negatives", () => {
  expect(parseBalance("1 234,5")).toBe(123450)
  expect(parseBalance("0")).toBe(0)
  expect(parseBalance("-89.70")).toBe(-8970)
  expect(parseBalance("12.345")).toBeNull()
  expect(parseBalance("abc")).toBeNull()
})

test("a repeating debt books one open debt per occurrence, once", () => {
  let d = upsert(fixture(), "people", { name: "Ana" })
  const personId = d.people[0]!.id
  d = upsert(d, "recurringDebts", { personId, direction: "they_owe", amount: 2_00, currency: "EUR", note: "spotify", freq: "monthly", interval: 1, startDate: "2026-07-31", nextDate: "2026-07-31" })
  const res = materialiseRecurring(d, "2026-09-20")
  expect(res.added).toBe(2)
  expect(res.data.debts.map((x) => x.date)).toEqual(["2026-07-31", "2026-08-31"])
  expect(res.data.recurringDebts[0]!.nextDate).toBe("2026-09-30")
  expect(personBalance(res.data, personId)).toBe(4_00)
  expect(materialiseRecurring(res.data, "2026-09-20").added).toBe(0)
  // settling one occurrence leaves the rule and the others alone
  const settled = upsert(res.data, "debts", { ...res.data.debts[0]!, settled: true })
  expect(personBalance(settled, personId)).toBe(2_00)
  // deleting the person takes the rule along
  expect(remove(settled, "people", personId).recurringDebts).toHaveLength(0)
})

test("parseDate shortcuts", () => {
  const base = "2026-09-20"
  expect(parseDate("", base)).toBe(base)
  expect(parseDate("y", base)).toBe("2026-09-19")
  expect(parseDate("-3", base)).toBe("2026-09-17")
  expect(parseDate("14", base)).toBe("2026-09-14")
  expect(parseDate("3.8", base)).toBe("2026-08-03")
  expect(parseDate("2025-12-24", base)).toBe("2025-12-24")
  expect(parseDate("31.2", base)).toBeNull()
  expect(parseDate("nope", base)).toBeNull()
})
