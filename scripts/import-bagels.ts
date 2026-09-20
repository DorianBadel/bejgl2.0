#!/usr/bin/env bun
// Converts a Bagels (https://github.com/EnhancedJax/Bagels) SQLite database into a bejgl data file.
//   bun scripts/import-bagels.ts <bagels.db> [--out <file>] [--replace]
import { Database } from "bun:sqlite"
import { copyFileSync, existsSync } from "node:fs"
import { accountBalance, emptyData, newId, PALETTE } from "../src/core/ledger"
import { formatMoney } from "../src/core/money"
import { dataPath, save } from "../src/core/storage"
import type { Account, Category, Transaction } from "../src/core/types"

const args = process.argv.slice(2)
const outAt = args.indexOf("--out")
const out = outAt >= 0 ? args[outAt + 1] : dataPath()
const src = args.find((a, i) => !a.startsWith("--") && (outAt < 0 || i !== outAt + 1))
if (!src || !out || !existsSync(src)) {
  console.error("usage: bun scripts/import-bagels.ts <bagels.db> [--out <file>] [--replace]")
  process.exit(1)
}
if (existsSync(out) && !args.includes("--replace")) {
  console.error(`${out} already exists.\nRe-run with --replace to overwrite it (a copy is kept next to it), or --out <file> to write elsewhere.`)
  process.exit(1)
}

// Rich colour names used by Bagels → hex. Near-black ones are lifted so they stay visible on a dark background.
const COLORS: Record<string, string> = {
  orange_red1: "#ff6b3d", grey63: "#a0a0a0", cyan: "#5fd7d7", dodger_blue3: "#4f94e8", hot_pink: "#ff69b4",
  green3: "#5fd75f", red3: "#e05c5c", yellow: "#e5c07b", indian_red: "#d7706f", royal_blue1: "#6f8fff",
  medium_orchid3: "#c678dd", dark_blue: "#6f7fd6", green: "#85c7a1", yellow1: "#f0e05a", red: "#e5534b",
  bright_red: "#ff6e67", white: "#e9dfd1", rosy_brown: "#c8a2a2", blue3: "#6a8be8", bright_yellow: "#f5d76e", black: "#8c8073",
}

interface BAccount { id: number; name: string; beginningBalance: number; currencyCode: string }
interface BCategory { id: number; name: string; parent: string | null; color: string }
interface BRecord {
  id: number; label: string; amount: number; currencyCode: string; exchangeRateToEur: number | null; date: string; createdAt: string
  accountId: number; categoryId: number | null; isIncome: number; isTransfer: number; transferToAccountId: number | null
}

const db = new Database(src, { readonly: true })
const bAccounts = db.query("select id, name, beginningBalance, currencyCode from account where deletedAt is null").all() as BAccount[]
const bCategories = db.query("select c.id, c.name, p.name parent, c.color from category c left join category p on p.id = c.parentCategoryId where c.deletedAt is null order by c.id").all() as BCategory[]
const bRecords = db.query("select * from record order by date, id").all() as BRecord[]
const skipped = { people: (db.query("select count(*) n from person where deletedAt is null").get() as { n: number }).n, splits: (db.query("select count(*) n from split").get() as { n: number }).n, templates: (db.query("select count(*) n from record_template").get() as { n: number }).n }

const minor = (x: number) => Math.round(x * 100)
const warnings: string[] = []
const data = emptyData()

// Bagels' hidden "Outside source" stands for the rest of the world; bejgl has no such account.
const outside = new Set(bAccounts.filter((a) => a.name === "Outside source").map((a) => a.id))
const accountIds = new Map<number, string>()
for (const a of bAccounts) {
  if (outside.has(a.id)) continue
  const acc: Account = { id: newId(), name: a.name, currency: a.currencyCode, initial: minor(a.beginningBalance) }
  accountIds.set(a.id, acc.id)
  data.accounts.push(acc)
}

// Bagels categories form a tree and have no income/expense kind. They come in flat; a name
// that occurs twice is prefixed with its parent. A category is created per kind it is used with.
const nameCount = new Map<string, number>()
for (const c of bCategories) nameCount.set(c.name, (nameCount.get(c.name) ?? 0) + 1)
const categoryIds = new Map<string, string>()
function categoryFor(id: number | null, kind: Category["kind"]): string | undefined {
  const c = bCategories.find((x) => x.id === id) ?? (db.query("select c.id, c.name, null parent, c.color from category c where c.id = ?").get(id) as BCategory | null)
  if (!c) return undefined
  const key = `${c.id}:${kind}`
  if (!categoryIds.has(key)) {
    const name = nameCount.get(c.name)! > 1 && c.parent ? `${c.parent} · ${c.name}` : c.name
    const cat: Category = { id: newId(), name, kind, color: COLORS[c.color] ?? PALETTE[c.id % PALETTE.length]! }
    data.categories.push(cat)
    categoryIds.set(key, cat.id)
  }
  return categoryIds.get(key)
}
const usedAsIncome = new Set(bRecords.filter((r) => r.isIncome).map((r) => r.categoryId))
const usedAsExpense = new Set(bRecords.filter((r) => !r.isIncome && !r.isTransfer).map((r) => r.categoryId))
for (const c of bCategories) {
  if (usedAsExpense.has(c.id) || !usedAsIncome.has(c.id)) categoryFor(c.id, "expense")
  if (usedAsIncome.has(c.id)) categoryFor(c.id, "income")
}

// keep EUR totals the same as they were in Bagels by adopting the rate its records used
const fx = new Map<string, number>()
for (const r of bRecords) if (r.currencyCode !== "EUR" && r.exchangeRateToEur) fx.set(r.currencyCode, r.exchangeRateToEur)
for (const [cur, eurPerUnit] of fx) data.rates[cur] = Math.round((1 / eurPerUnit) * 1000) / 1000

for (const r of bRecords) {
  const base = { id: newId(), date: r.date.slice(0, 10), amount: minor(r.amount), note: r.label, createdAt: Date.parse(r.createdAt.replace(" ", "T") + "Z") || Date.now() }
  const accCurrency = bAccounts.find((a) => a.id === r.accountId)?.currencyCode
  if (accCurrency && accCurrency !== r.currencyCode) warnings.push(`record ${r.id} "${r.label}" is in ${r.currencyCode} but its account is ${accCurrency}; amount kept as typed`)
  let tx: Transaction | null = null
  if (r.isTransfer) {
    const from = accountIds.get(r.accountId)
    const to = accountIds.get(r.transferToAccountId ?? -1)
    if (from && to) {
      const a = data.accounts.find((x) => x.id === from)!
      const b = data.accounts.find((x) => x.id === to)!
      // Bagels stores one amount per transfer; across currencies the received side is derived from the rate
      const rate = a.currency === b.currency ? 1 : (data.rates[b.currency] ?? 1) / (data.rates[a.currency] ?? 1)
      tx = { ...base, type: "transfer", accountId: from, toAccountId: to, toAmount: Math.round(base.amount * rate) }
    } else if (to) tx = { ...base, type: "income", accountId: to, categoryId: categoryFor(r.categoryId, "income") }
    else if (from) tx = { ...base, type: "expense", accountId: from, categoryId: categoryFor(r.categoryId, "expense") }
  } else {
    const accountId = accountIds.get(r.accountId)
    const kind = r.isIncome ? "income" : "expense"
    if (accountId) tx = { ...base, type: kind, accountId, categoryId: categoryFor(r.categoryId, kind) }
  }
  if (tx) data.transactions.push(tx)
  else warnings.push(`record ${r.id} "${r.label}" skipped: its account no longer exists`)
}

// Independent check: balances computed in SQL must match what bejgl computes from the converted data.
let ok = true
console.log(`\n  ${"account".padEnd(18)}${"bagels".padStart(18)}${"bejgl".padStart(18)}`)
for (const a of bAccounts) {
  const id = accountIds.get(a.id)
  if (!id) continue
  const expected = minor((db.query(`select beginningBalance + coalesce((select sum(case when isTransfer = 1 and transferToAccountId = a.id then amount when accountId = a.id and isIncome = 1 then amount when accountId = a.id then -amount else 0 end) from record where accountId = a.id or transferToAccountId = a.id), 0) bal from account a where a.id = ?`).get(a.id) as { bal: number }).bal)
  const got = accountBalance(data, id)
  // per-record rounding may drift by a cent or two against a float sum
  const match = Math.abs(expected - got) <= 2
  ok &&= match
  console.log(`  ${a.name.padEnd(18)}${formatMoney(expected, a.currencyCode).padStart(18)}${formatMoney(got, a.currencyCode).padStart(18)}  ${match ? "✓" : "✗ MISMATCH"}`)
}

console.log(`\n  ${data.accounts.length} accounts · ${data.categories.length} categories · ${data.transactions.length} of ${bRecords.length} records`)
for (const [cur, r] of Object.entries(data.rates)) if (fx.has(cur)) console.log(`  rate: 1 EUR = ${r} ${cur} (from Bagels)`)
if (skipped.people || skipped.splits || skipped.templates) console.log(`  not imported: ${skipped.people} people, ${skipped.splits} splits, ${skipped.templates} templates`)
for (const w of warnings) console.log(`  ! ${w}`)

if (!ok) {
  console.error("\n  balances do not match; nothing written.")
  process.exit(1)
}
if (existsSync(out)) {
  const keep = `${out}.before-import`
  copyFileSync(out, keep)
  console.log(`  previous data kept at ${keep}`)
}
save(data, out)
console.log(`  written to ${out}\n`)
