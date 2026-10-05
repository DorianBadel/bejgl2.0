import { expect, test } from "bun:test"
import { addMonths, nextOccurrence, parseDate } from "./dates"
import { accountBalance, addTransaction, correctBalance, monthLog, monthTotals, totalsOf, deleteBlocker, emptyData, ingest, materialiseRecurring, netWorth, pendingCount, personBalance, remove, reopenDebt, settleDebt, updateTransaction, upsert } from "./ledger"
import { convert, formatMinor, parseAmount, parseBalance, parseLooseAmount, recogniseCurrency } from "./money"
import type { Data, IntakeEntry } from "./types"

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

test("parseLooseAmount reads amounts the way notifications print them", () => {
  expect(parseLooseAmount("120,50")).toBe(120_50)
  expect(parseLooseAmount("1 234.50")).toBe(1234_50)
  expect(parseLooseAmount("1.234,50")).toBe(1234_50)
  expect(parseLooseAmount("1,234.50")).toBe(1234_50)
  expect(parseLooseAmount("1.234")).toBe(1234_00)
  expect(parseLooseAmount("kr 89")).toBe(89_00)
  expect(parseLooseAmount("-12.00 €")).toBe(12_00)
  expect(parseLooseAmount("12.5")).toBe(12_50)
  expect(parseLooseAmount("")).toBeNull()
  expect(parseLooseAmount("abc")).toBeNull()
})

test("recogniseCurrency reads codes and symbols, settling kr by what is in use", () => {
  expect(recogniseCurrency("NOK")).toBe("NOK")
  expect(recogniseCurrency(" eur ")).toBe("EUR")
  expect(recogniseCurrency("€")).toBe("EUR")
  expect(recogniseCurrency("kr")).toBe("NOK")
  expect(recogniseCurrency("kr", ["EUR", "SEK"])).toBe("SEK")
  expect(recogniseCurrency("")).toBeUndefined()
  expect(recogniseCurrency("kroner")).toBeUndefined()
})

const entry = (over: Partial<IntakeEntry> & { amount: string }): IntakeEntry => ({ id: `in-${over.amount}-${over.account ?? ""}-${over.currency ?? ""}`, at: "2026-09-20T10:00:00Z", ...over })

test("ingest books a pending expense on the named account, in its currency", () => {
  let d = fixture()
  d = ingest(d, entry({ amount: "120,50", currency: "NOK", account: "norge", note: "Rema" }), "2026-09-20")
  const t = d.transactions[0]!
  expect(t).toMatchObject({ type: "expense", amount: 120_50, accountId: "nok", note: "Rema", pending: true, date: "2026-09-20" })
  expect(t.original).toBeUndefined()
  expect(t.intake).toBeUndefined()
  expect(t.createdAt).toBe(Date.parse("2026-09-20T10:00:00Z"))
  expect(pendingCount(d)).toBe(1)
  // the same entry again is a no-op, so the app and the command line can both try
  expect(ingest(d, entry({ amount: "120,50", currency: "NOK", account: "norge", note: "Rema" }))).toBe(d)
})

test("ingest converts a charge in another currency and keeps what was charged", () => {
  let d = fixture()
  d = ingest(d, entry({ amount: "600", currency: "kr", account: "Bank" }))
  expect(d.transactions[0]).toMatchObject({ accountId: "eur", amount: 60_00, original: { amount: 600_00, currency: "NOK" }, pending: true })
  expect(accountBalance(d, "eur")).toBe(40_00)
  // editing clears the pending mark; an original in the account's own currency is dropped
  d = updateTransaction(d, d.transactions[0]!.id, { type: "expense", date: "2026-09-20", amount: 61_00, accountId: "eur", categoryId: "food", note: "", original: { amount: 600_00, currency: "NOK" } })
  expect(d.transactions[0]!.pending).toBeUndefined()
  expect(d.transactions[0]!.amount).toBe(61_00)
  d = updateTransaction(d, d.transactions[0]!.id, { type: "expense", date: "2026-09-20", amount: 61_00, accountId: "eur", categoryId: "food", note: "", original: { amount: 61_00, currency: "EUR" } })
  expect(d.transactions[0]!.original).toBeUndefined()
})

test("ingest falls back by currency, then by last use, and remembers what it could not match", () => {
  let d = fixture()
  d = addTransaction(d, { type: "expense", date: "2026-09-01", amount: 1_00, accountId: "nok", note: "" })
  // only the currency: the account in that currency
  d = ingest(d, entry({ amount: "50", currency: "EUR" }))
  expect(d.transactions.at(-1)).toMatchObject({ accountId: "eur", amount: 50_00 })
  // nothing but the amount: the account used last
  d = ingest(d, entry({ amount: "7" }))
  expect(d.transactions.at(-1)).toMatchObject({ accountId: "nok", amount: 7_00, intake: undefined })
  // an unknown account name and currency are kept for the review; the amount stays as typed
  d = ingest(d, entry({ amount: "9", currency: "XYZ", account: "Visa" }))
  expect(d.transactions.at(-1)).toMatchObject({ accountId: "nok", amount: 9_00, intake: { account: "Visa", currency: "XYZ" } })
  expect(d.transactions.at(-1)!.original).toBeUndefined()
  // income, and a date of its own
  d = ingest(d, entry({ amount: "100", income: true, date: "2026-08-02", account: "ban" }))
  expect(d.transactions.at(-1)).toMatchObject({ type: "income", accountId: "eur", date: "2026-08-02" })
  expect(() => ingest(d, entry({ amount: "lots" }))).toThrow("amount")
  expect(() => ingest(emptyData(), entry({ amount: "1" }))).toThrow("no accounts")
})

test("ingest reads a currency printed inside the amount when none was sent separately", () => {
  let d = fixture()
  d = ingest(d, entry({ amount: "kr 600", account: "Bank" }))
  expect(d.transactions.at(-1)).toMatchObject({ accountId: "eur", amount: 60_00, original: { amount: 600_00, currency: "NOK" } })
  d = ingest(d, entry({ amount: "600 NOK", account: "Bank", id: "x1" }))
  expect(d.transactions.at(-1)!.original).toEqual({ amount: 600_00, currency: "NOK" })
  d = ingest(d, entry({ amount: "12.00 €", account: "Bank", id: "x2" }))
  expect(d.transactions.at(-1)).toMatchObject({ amount: 12_00, original: undefined })
  // a separate currency wins over what the amount says
  d = ingest(d, entry({ amount: "kr 100", currency: "EUR", account: "Bank", id: "x3" }))
  expect(d.transactions.at(-1)).toMatchObject({ amount: 100_00, original: undefined })
})
