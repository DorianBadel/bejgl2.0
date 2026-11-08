import { expect, test } from "bun:test"
import { buildSummary, parseAddArgs } from "./cli"
import { addTransaction, emptyData, newId, upsert } from "./core/ledger"
import type { Data } from "./core/types"

test("add: amount, then currency, account and note by position", () => {
  expect(parseAddArgs(["120,50", "NOK", "Visa", "Rema", "1000"])).toEqual({ amount: "120,50", currency: "NOK", account: "Visa", note: "Rema 1000" })
  expect(parseAddArgs(["89"])).toEqual({ amount: "89" })
  expect(parseAddArgs(["kr 89", "Visa"])).toEqual({ amount: "kr 89", account: "Visa" })
  // a three-letter account is not a currency
  expect(parseAddArgs(["50", "DnB", "lunch"])).toEqual({ amount: "50", account: "DnB", note: "lunch" })
  expect(parseAddArgs(["50", "€", "Cash"])).toEqual({ amount: "50", currency: "€", account: "Cash" })
})

test("add: automations pass empty words for what they could not extract", () => {
  expect(parseAddArgs(["12", "", "", ""])).toEqual({ amount: "12" })
  expect(parseAddArgs(["12", "", "Visa"])).toEqual({ amount: "12", account: "Visa" })
})

test("add: flags name the parts and win over position", () => {
  expect(parseAddArgs(["-i", "2400", "--account", "Bank", "-n", "pay", "-d", "2026-09-10", "-c", "EUR"])).toEqual({ amount: "2400", income: true, account: "Bank", note: "pay", date: "2026-09-10", currency: "EUR" })
  expect(parseAddArgs(["-5.5"])).toEqual({ amount: "-5.5" })
  expect(parseAddArgs(["-c", "", "5"])).toEqual({ amount: "5" })
})

test("add: what cannot be used is explained", () => {
  expect(parseAddArgs([])).toContain("amount")
  expect(parseAddArgs(["lots"])).toContain("lots")
  expect(parseAddArgs(["5", "-x"])).toContain("-x")
  expect(parseAddArgs(["5", "-d", "10.9"])).toContain("YYYY-MM-DD")
})

// ── summary ──────────────────────────────────────────────────────────────────

function summaryData(): Data {
  let d = emptyData() // rates: NOK 11.6 per EUR
  const bank = { id: newId(), name: "Bank", currency: "EUR", initial: 100_00 }
  const norge = { id: newId(), name: "Norge", currency: "NOK", initial: 1160_00 }
  const groceries = { id: newId(), name: "Groceries", kind: "expense" as const, color: "#fff" }
  d = { ...d, accounts: [bank, norge], categories: [groceries] }
  d = addTransaction(d, { type: "expense", date: "2026-11-01", amount: 20_00, accountId: bank.id, categoryId: groceries.id, note: "rema" })
  d = addTransaction(d, { type: "income", date: "2026-11-01", amount: 50_00, accountId: bank.id, note: "pay" })
  d = addTransaction(d, { type: "expense", date: "2026-10-05", amount: 116_00, accountId: norge.id, note: "last month" })
  d = addTransaction(d, { type: "expense", date: "2026-11-02", amount: 5_00, accountId: bank.id, note: "", adjustment: true })
  d = { ...d, transactions: d.transactions.map((t, i) => ({ ...t, createdAt: i })) } // deterministic order
  return d
}

test("summary: balances, totals and net worth agree with the ledger", () => {
  const d = summaryData()
  const s = buildSummary(d, "2026-11")
  const bank = s.accounts.find((a) => a.name === "Bank")!
  const norge = s.accounts.find((a) => a.name === "Norge")!
  expect(bank.balance).toBe(100_00 - 20_00 + 50_00 - 5_00)
  expect(norge.balance).toBe(1160_00 - 116_00)
  // 125.00 EUR + 1044.00 NOK / 11.6 = 125 + 90 EUR
  expect(s.netWorth).toBe(125_00 + 90_00)
  expect(s.month).toBe("2026-11")
  expect(s.income).toBe(50_00)
  expect(s.expense).toBe(20_00) // the correction is neither income nor spending
  expect(s.topCategories).toEqual([{ name: "Groceries", total: 20_00 }])
  expect(s.mainCurrency).toBe("EUR")
})

test("summary: another month, recent order, corrections and pending marked", () => {
  let d = summaryData()
  d = { ...d, transactions: d.transactions.map((t) => (t.note === "rema" ? { ...t, pending: true } : t)) }
  const october = buildSummary(d, "2026-10")
  expect(october.expense).toBe(1000) // 116 NOK → 10 EUR
  const s = buildSummary(d, "2026-11", 3)
  expect(s.recent.map((t) => t.note)).toEqual(["", "pay", "rema"]) // newest first (date, then createdAt), capped at 3
  expect(s.recent[0]!.type).toBe("correction")
  expect(s.recent[2]!.pending).toBe(true)
  expect(s.toReview).toBe(1)
  expect(buildSummary(d, "2026-11", 0).recent).toEqual([])
})

test("summary: open debts net per person; settled ones drop out", () => {
  let d = summaryData()
  d = upsert(d, "people", { name: "Ana" })
  const ana = d.people[0]!
  d = upsert(d, "debts", { personId: ana.id, direction: "they_owe", amount: 30_00, currency: "EUR", note: "", date: "2026-11-01", settled: false })
  d = upsert(d, "debts", { personId: ana.id, direction: "i_owe", amount: 116_00, currency: "NOK", note: "", date: "2026-11-01", settled: false })
  d = upsert(d, "debts", { personId: ana.id, direction: "i_owe", amount: 99_00, currency: "EUR", note: "", date: "2026-11-01", settled: true })
  expect(buildSummary(d, "2026-11").people).toEqual([{ name: "Ana", balance: 30_00 - 10_00 }])
})
