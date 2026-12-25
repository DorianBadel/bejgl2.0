import { expect, test } from "bun:test"
import { deleteBlocker, emptyData, ingest, matchAlias, netWorth, planIntake, remove, setMainCurrency, suggestKeyword, upsert } from "./ledger"
import { merge3 } from "./merge"
import { toMain } from "./money"
import type { Data, IntakeEntry } from "./types"

function fixture(): Data {
  const d = emptyData()
  d.rates = { NOK: 10 }
  d.accounts = [
    { id: "wise", name: "Wise", currency: "EUR", initial: 100_00 },
    { id: "dnb", name: "DnB", currency: "NOK", initial: 1000_00 },
  ]
  d.categories = [
    { id: "gro", name: "Groceries", kind: "expense", color: "#fff" },
    { id: "out", name: "Eating out", kind: "expense", color: "#fff" },
    { id: "pay", name: "Salary", kind: "income", color: "#fff" },
  ]
  d.aliases = [{ id: "a1", name: "Vipps", accountId: "dnb" }]
  d.merchants = [
    { id: "m1", keyword: "spar", categoryId: "out" },
    { id: "m2", keyword: "eurospar", categoryId: "gro", note: "Eurospar" },
  ]
  d.ignores = [{ id: "i1", keyword: "reservert" }]
  return d
}

const entry = (e: Partial<IntakeEntry>): IntakeEntry => ({ id: "x", amount: "1", at: "2026-12-01T10:00:00Z", ...e })
const booked = (d: Data, e: Partial<IntakeEntry>) => ingest(d, entry(e)).transactions.at(-1)!

test("a notification name stands for an account, and a charge in another currency is converted onto it", () => {
  const t = booked(fixture(), { amount: "3", currency: "EUR", account: "Vipps" })
  expect(t.accountId).toBe("dnb")
  expect(t.amount).toBe(30_00) // 3 € at 10 NOK per €, taken from the NOK account
  expect(t.original).toEqual({ amount: 3_00, currency: "EUR" })
  expect(t.intake).toBeUndefined()
})

test("a notification name matches any case, and as a word inside the account text", () => {
  const d = fixture()
  expect(matchAlias(d, "VIPPS")?.accountId).toBe("dnb")
  expect(matchAlias(d, "Vipps *1234")?.accountId).toBe("dnb")
  expect(matchAlias(d, "Vippsen")).toBeUndefined()
  // an alias wins over an account whose name merely resembles it
  d.aliases.push({ id: "a2", name: "wi", accountId: "dnb" })
  expect(booked(d, { account: "wi" }).accountId).toBe("dnb")
})

test("a merchant keyword in the note files the category; the longest keyword wins and may tidy the note", () => {
  const t = booked(fixture(), { amount: "34,50", account: "Vipps", note: "EUROSPAR OSLO 1234" })
  expect(t.categoryId).toBe("gro")
  expect(t.note).toBe("Eurospar")
  expect(t.pending).toBe(true)
  const other = booked(fixture(), { note: "Spar Majorstuen" })
  expect(other.categoryId).toBe("out")
  expect(other.note).toBe("Spar Majorstuen")
})

test("a merchant rule only files what fits its kind", () => {
  const t = booked(fixture(), { note: "eurospar refund", income: true })
  expect(t.categoryId).toBeUndefined()
})

test("auto-confirm books as reviewed, unless the account or currency could not be matched", () => {
  const d = fixture()
  d.merchants[1]!.autoConfirm = true
  expect(booked(d, { account: "Vipps", note: "eurospar" }).pending).toBeUndefined()
  expect(booked(d, { note: "eurospar" }).pending).toBeUndefined()
  const unknown = booked(d, { account: "Revolut", note: "eurospar" })
  expect(unknown.pending).toBe(true)
  expect(unknown.categoryId).toBe("gro")
})

test("an ignore rule drops the notification, matched in the note or the account text", () => {
  const d = fixture()
  expect(ingest(d, entry({ note: "Reservert beløp" }))).toBe(d)
  expect(ingest(d, entry({ account: "RESERVERT" }))).toBe(d)
  expect(planIntake(d, entry({ note: "reservert" })).ignored?.keyword).toBe("reservert")
  expect(ingest(d, entry({ note: "Rema" })).transactions).toHaveLength(1)
})

test("suggestKeyword takes the first real word of a note", () => {
  expect(suggestKeyword("EUROSPAR OSLO 1234")).toBe("eurospar")
  expect(suggestKeyword("Rema 1000")).toBe("rema")
  expect(suggestKeyword("7-Eleven Oslo S")).toBe("eleven")
  expect(suggestKeyword("")).toBe("")
})

test("changing the main currency restates the rates and keeps every total's value", () => {
  const d = fixture()
  d.rates = { NOK: 11.5, USD: 1.15 }
  const before = netWorth(d)
  const n = setMainCurrency(d, "NOK")
  expect(n.mainCurrency).toBe("NOK")
  expect(n.rates.EUR).toBeCloseTo(1 / 11.5, 6)
  expect(n.rates.USD).toBeCloseTo(0.1, 6)
  expect(n.rates.NOK).toBeUndefined()
  // the euro figure was itself rounded to the cent, so a few øre either way is the same value
  expect(Math.abs(netWorth(n) - before * 11.5)).toBeLessThan(12)
  expect(toMain(n, 100_00, "EUR")).toBe(1150_00)
  expect(() => setMainCurrency(d, "GBP")).toThrow("set a rate for GBP first")
})

test("accounts and categories that rules use are not deleted from under them; the default account is let go", () => {
  let d = fixture()
  expect(deleteBlocker(d, "accounts", "dnb")).toContain("notification names")
  expect(deleteBlocker(d, "categories", "gro")).toContain("merchant rule")
  d = { ...d, defaultAccountId: "wise" }
  d = remove(d, "accounts", "wise")
  expect(d.defaultAccountId).toBeUndefined()
})

test("rules and the default account sync like everything else", () => {
  const base = fixture()
  const phone = upsert(base, "aliases", { name: "Apple Pay", accountId: "wise" })
  const laptop = { ...remove(base, "ignores", "i1"), defaultAccountId: "dnb" }
  const { data, conflicts } = merge3(phone, laptop, base)
  expect(conflicts).toBe(0)
  expect(data.aliases.map((x) => x.name).sort()).toEqual(["Apple Pay", "Vipps"])
  expect(data.ignores).toEqual([])
  expect(data.defaultAccountId).toBe("dnb")
})

test("data from before rules existed loads and books as it always did", () => {
  const old = { ...fixture() } as Partial<Data>
  delete old.aliases
  delete old.merchants
  delete old.ignores
  const d = { ...emptyData(), ...old }
  const t = booked(d, { account: "Vipps", note: "eurospar" })
  expect(t.accountId).toBe("wise") // nothing says what Vipps is, so it falls back
  expect(t.intake).toEqual({ account: "Vipps" })
  expect(t.categoryId).toBeUndefined()
})
