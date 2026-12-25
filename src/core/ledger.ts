// Pure functions over Data: every mutation returns a new Data, which keeps undo trivial.
import { monthKey, nextOccurrence, fromISO, today } from "./dates"
import { convert, parseLooseAmount, recogniseCurrency, toMain } from "./money"
import type { Account, AccountAlias, Category, Currency, Data, Debt, IgnoreRule, IntakeEntry, MerchantRule, Person, Recurring, RecurringDebt, Transaction, TxDraft } from "./types"

export const PALETTE = ["#e8a87c", "#85c7a1", "#7fb3d5", "#d98cb3", "#c9b458", "#a79ce0", "#e07a6e", "#6fc5c0", "#b8b8a0", "#d4a05a"]

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 10)
}

export function emptyData(): Data {
  return {
    version: 1,
    mainCurrency: "EUR",
    rates: { NOK: 11.6, USD: 1.1, SEK: 11.2, DKK: 7.46, GBP: 0.86 },
    accounts: [],
    categories: [],
    transactions: [],
    recurring: [],
    people: [],
    debts: [],
    recurringDebts: [],
    aliases: [],
    merchants: [],
    ignores: [],
  }
}

export function seedData(): Data {
  const d = emptyData()
  d.accounts = [
    { id: newId(), name: "Cash", currency: "EUR", initial: 0 },
    { id: newId(), name: "Bank", currency: "EUR", initial: 0 },
    { id: newId(), name: "Norge", currency: "NOK", initial: 0 },
  ]
  const exp = ["Groceries", "Eating out", "Transport", "Home", "Bills", "Fun", "Health", "Shopping", "Travel", "Other"]
  const inc = ["Salary", "Gift", "Refund", "Other income"]
  d.categories = [
    ...exp.map((name, i): Category => ({ id: newId(), name, kind: "expense", color: PALETTE[i % PALETTE.length]! })),
    ...inc.map((name, i): Category => ({ id: newId(), name, kind: "income", color: PALETTE[(i + 1) % PALETTE.length]! })),
  ]
  return d
}

// ── selectors ───────────────────────────────────────────────────────────────

export const accountById = (d: Data, id?: string) => d.accounts.find((a) => a.id === id)
export const categoryById = (d: Data, id?: string) => d.categories.find((c) => c.id === id)
export const personById = (d: Data, id?: string) => d.people.find((p) => p.id === id)

export function accountBalance(d: Data, accountId: string): number {
  const account = accountById(d, accountId)
  let bal = account?.initial ?? 0
  for (const t of d.transactions) {
    if (t.accountId === accountId) bal += t.type === "income" ? t.amount : -t.amount
    if (t.type === "transfer" && t.toAccountId === accountId) bal += t.toAmount ?? t.amount
  }
  if (!account) return bal
  for (const x of d.debts) for (const leg of debtLegs(d, x)) if (leg.accountId === accountId) bal += leg.incoming ? leg.amount : -leg.amount
  return bal
}

/** One movement of money that a debt caused on an account: the loan itself, or its settlement. */
export interface DebtLeg {
  debt: Debt
  /** false: the money moved when the debt arose; true: when it was settled */
  settle: boolean
  date: string
  accountId: string
  /** minor units in the account's currency */
  amount: number
  /** the money came into the account, rather than leaving it */
  incoming: boolean
}

/** The legs of a debt that touch an account: lending pays out and borrowing pays in, settling does the reverse. */
export function debtLegs(d: Data, x: Debt): DebtLeg[] {
  const legs: DebtLeg[] = []
  const leg = (settle: boolean, accountId: string | undefined, date: string, incoming: boolean) => {
    const a = accountById(d, accountId)
    if (a) legs.push({ debt: x, settle, date, accountId: a.id, amount: convert(d, x.amount, x.currency, a.currency), incoming })
  }
  leg(false, x.accountId, x.date, x.direction === "i_owe")
  if (x.settled) leg(true, x.settledAccountId, x.settledDate ?? x.date, x.direction === "they_owe")
  return legs
}

/** Marks a debt settled, moving the money through `accountId` when one is given. */
export function settleDebt(d: Data, id: string, accountId?: string, date: string = today()): Data {
  return { ...d, debts: d.debts.map((x) => (x.id === id ? { ...x, settled: true, settledAccountId: accountId || undefined, settledDate: date } : x)) }
}

export function reopenDebt(d: Data, id: string): Data {
  return { ...d, debts: d.debts.map((x) => (x.id === id ? { ...x, settled: false, settledAccountId: undefined, settledDate: undefined } : x)) }
}

/** A row of the log: a transaction, or a debt leg that moved money on an account. */
export type LogEntry = { kind: "tx"; id: string; date: string; tx: Transaction } | { kind: "debt"; id: string; date: string; leg: DebtLeg }

/** Transactions and debt legs of a month, newest first. Debt legs sort after the transactions of their day. */
export function monthLog(d: Data, month: string): LogEntry[] {
  // within a day: transactions newest first, then settlements, then the loans themselves
  const order = (e: LogEntry) => (e.kind === "tx" ? e.tx.createdAt : e.leg.settle ? 1 : 0)
  const entries: LogEntry[] = monthTransactions(d, month).map((tx) => ({ kind: "tx", id: tx.id, date: tx.date, tx }))
  for (const x of d.debts)
    for (const leg of debtLegs(d, x)) if (monthKey(leg.date) === month) entries.push({ kind: "debt", id: `${x.id}${leg.settle ? "+settled" : ""}`, date: leg.date, leg })
  return entries.sort((a, b) => (a.date === b.date ? order(b) - order(a) : a.date < b.date ? 1 : -1))
}

/** Sum of all account balances in the main currency. */
export function netWorth(d: Data): number {
  return d.accounts.reduce((sum, a) => sum + toMain(d, accountBalance(d, a.id), a.currency), 0)
}

function txMain(d: Data, t: Transaction): number {
  return toMain(d, t.amount, accountById(d, t.accountId)?.currency ?? d.mainCurrency)
}

export function monthTransactions(d: Data, month: string): Transaction[] {
  return d.transactions
    .filter((t) => monthKey(t.date) === month)
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
}

/** Income and expense of the given transactions, each converted to the main currency. Corrections and transfers are skipped. */
export function totalsOf(d: Data, txs: Iterable<Transaction>): { income: number; expense: number } {
  let income = 0
  let expense = 0
  for (const t of txs) {
    if (t.adjustment) continue
    if (t.type === "income") income += txMain(d, t)
    else if (t.type === "expense") expense += txMain(d, t)
  }
  return { income, expense }
}

export function monthTotals(d: Data, month: string): { income: number; expense: number } {
  return totalsOf(d, d.transactions.filter((t) => monthKey(t.date) === month))
}

/** Income and expense of each month given, in the main currency, in the order given. */
export function monthSeries(d: Data, months: string[]): { month: string; income: number; expense: number }[] {
  const byMonth = new Map<string, Transaction[]>()
  for (const t of d.transactions) {
    const k = monthKey(t.date)
    if (!byMonth.has(k)) byMonth.set(k, [])
    byMonth.get(k)!.push(t)
  }
  return months.map((month) => ({ month, ...totalsOf(d, byMonth.get(month) ?? []) }))
}

/** The month of the oldest transaction, or undefined when there is none. */
export function earliestMonth(d: Data): string | undefined {
  let min: string | undefined
  for (const t of d.transactions) if (!min || t.date < min) min = t.date
  return min && monthKey(min)
}

/** Expense totals per category for a month, in main currency, largest first. */
export function categorySpend(d: Data, month: string): { category: Category | undefined; total: number }[] {
  const totals = new Map<string, number>()
  for (const t of d.transactions) {
    if (t.type !== "expense" || t.adjustment || monthKey(t.date) !== month) continue
    const k = t.categoryId ?? ""
    totals.set(k, (totals.get(k) ?? 0) + txMain(d, t))
  }
  return [...totals.entries()].map(([id, total]) => ({ category: categoryById(d, id), total })).sort((a, b) => b.total - a.total)
}

/** Net per person in main currency: positive means they owe you. */
export function personBalance(d: Data, personId: string): number {
  return d.debts
    .filter((x) => x.personId === personId && !x.settled)
    .reduce((sum, x) => sum + (x.direction === "they_owe" ? 1 : -1) * toMain(d, x.amount, x.currency), 0)
}

/** Most recently used ids first, so pickers default to what you used last. */
export function recentFirst<T extends { id: string }>(items: T[], d: Data, pick: (t: Transaction) => string | undefined): T[] {
  const lastUse = new Map<string, number>()
  for (const t of d.transactions) {
    const id = pick(t)
    if (id) lastUse.set(id, Math.max(lastUse.get(id) ?? 0, t.createdAt))
  }
  return [...items].sort((a, b) => (lastUse.get(b.id) ?? 0) - (lastUse.get(a.id) ?? 0))
}

// ── mutations ───────────────────────────────────────────────────────────────

/** Fills in the received amount of a cross-currency transfer when not given; drops an original amount in the account's own currency. */
function normaliseTx<T extends TxDraft>(d: Data, t: T): T {
  if (t.type !== "transfer") {
    const original = t.original && t.original.currency !== accountById(d, t.accountId)?.currency ? t.original : undefined
    return { ...t, toAccountId: undefined, toAmount: undefined, original }
  }
  const from = accountById(d, t.accountId)
  const to = accountById(d, t.toAccountId)
  if (!from || !to) throw new Error("transfer needs two accounts")
  if (from.id === to.id) throw new Error("cannot transfer to the same account")
  const toAmount = t.toAmount ?? convert(d, t.amount, from.currency, to.currency)
  return { ...t, categoryId: undefined, toAmount }
}

export function addTransaction(d: Data, draft: TxDraft): Data {
  const tx: Transaction = { ...normaliseTx(d, draft), id: newId(), createdAt: Date.now() }
  return { ...d, transactions: [...d.transactions, tx] }
}

/** Saving an edit also counts as reviewing: a pending transaction stops being one. */
export function updateTransaction(d: Data, id: string, draft: TxDraft): Data {
  return {
    ...d,
    transactions: d.transactions.map((t) => {
      if (t.id !== id) return t
      const { pending: _p, intake: _i, ...kept } = t
      return { ...kept, ...normaliseTx(d, draft) }
    }),
  }
}

// ── intake: transactions that arrive from outside the app ───────────────────

/** "gro" matches "Groceries", "dnb" matches "DnB Visa": case-insensitive subsequence. */
export function looseMatch(label: string, query: string): boolean {
  const l = label.toLowerCase()
  let i = 0
  for (const ch of query.toLowerCase()) {
    i = l.indexOf(ch, i)
    if (i < 0) return false
    i++
  }
  return true
}

/** The account a name points at: exact, then prefix, then containing, then subsequence. Undefined when nothing fits. */
export function matchAccount(d: Data, name: string | undefined): Account | undefined {
  const q = name?.trim().toLowerCase()
  if (!q) return undefined
  const by = (f: (n: string) => boolean) => d.accounts.find((a) => f(a.name.toLowerCase()))
  return by((n) => n === q) ?? by((n) => n.startsWith(q)) ?? by((n) => n.includes(q)) ?? by((n) => looseMatch(n, q))
}

const knownCurrency = (d: Data, c: string | undefined): c is Currency => !!c && (c === d.mainCurrency || c in d.rates)

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** The alias a notification's account text stands for: the whole text, else a word of it ("Vipps *1234"). */
export function matchAlias(d: Data, name: string | undefined): AccountAlias | undefined {
  const q = name?.trim().toLowerCase()
  if (!q) return undefined
  const live = (d.aliases ?? []).filter((x) => accountById(d, x.accountId) && x.name.trim())
  const hit = live.find((x) => x.name.trim().toLowerCase() === q)
  if (hit) return hit
  const ws = words(q).join(" ")
  return live.find((x) => ` ${ws} `.includes(` ${words(x.name).join(" ")} `))
}

/** The merchant rule a note falls under: the longest keyword it contains wins, so "eurospar" beats "spar". */
export function matchMerchant(d: Data, note: string | undefined, kind: Category["kind"]): MerchantRule | undefined {
  const n = note?.toLowerCase()
  if (!n) return undefined
  return (d.merchants ?? [])
    .filter((m) => m.keyword.trim() && n.includes(m.keyword.trim().toLowerCase()) && categoryById(d, m.categoryId)?.kind === kind)
    .sort((a, b) => b.keyword.trim().length - a.keyword.trim().length)[0]
}

/** The ignore rule that drops a notification: its keyword appears in the note or the account text. */
export function matchIgnore(d: Data, e: Pick<IntakeEntry, "note" | "account">): IgnoreRule | undefined {
  const hay = `${e.note ?? ""}\n${e.account ?? ""}`.toLowerCase()
  return (d.ignores ?? []).find((x) => x.keyword.trim() && hay.includes(x.keyword.trim().toLowerCase()))
}

/** A keyword to remember a merchant by, from a note like "EUROSPAR OSLO 1234": its first real word. */
export function suggestKeyword(note: string): string {
  return words(note).find((w) => w.length > 2 && !/^\d+$/.test(w)) ?? words(note)[0] ?? ""
}

/** What an incoming entry becomes, and which rules decided it. */
export type IntakePlan = { ignored: IgnoreRule } | { ignored?: undefined; tx: Transaction; alias?: AccountAlias; merchant?: MerchantRule }

/**
 * Reads an entry that came from outside the app. An ignore rule drops it. The account is an alias's,
 * else the one named, else the last one used in the entry's currency, else the last one used at all.
 * Charged in another currency than that account's, the amount is converted at the stored rate and the
 * charged amount kept as `original`. A merchant rule matching the note sets the category (and may tidy
 * the note, and book it as reviewed); otherwise it is marked pending. Whatever could not be matched is
 * kept in `intake` for the review.
 */
export function planIntake(d: Data, e: IntakeEntry, fallbackDate: string = today()): IntakePlan {
  const ignored = matchIgnore(d, e)
  if (ignored) return { ignored }
  const amount = parseLooseAmount(e.amount)
  if (amount === null) throw new Error(`cannot read the amount "${e.amount}"`)
  if (!d.accounts.length) throw new Error("no accounts to book onto")
  const type = e.income ? "income" : "expense"
  const alias = matchAlias(d, e.account)
  const named = alias ? accountById(d, alias.accountId) : matchAccount(d, e.account)
  const recent = recentFirst(d.accounts, d, (t) => (t.type === type ? t.accountId : undefined))
  const inUse = [...new Set([named?.currency, ...recent.map((a) => a.currency)])].filter((c): c is Currency => !!c)
  // "kr 600" or "600 NOK" names the currency inside the amount when nothing separate was sent
  const currencyText = e.currency?.trim() || e.amount.match(/€|\$|£|(?<![a-z])(?:kr\.?|[a-z]{3})(?![a-z])/i)?.[0]
  const currency = recogniseCurrency(currencyText, inUse)
  const currencyKnown = knownCurrency(d, currency)
  const account = named ?? (currencyKnown ? recent.find((a) => a.currency === currency) : undefined) ?? recent[0]!
  const foreign = currencyKnown && currency !== account.currency
  const intake = { ...(e.account && !named ? { account: e.account } : {}), ...(currencyText && !currencyKnown ? { currency: currencyText } : {}) }
  const date = e.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : fallbackDate
  const note = e.note?.trim() ?? ""
  const merchant = matchMerchant(d, note, type)
  // a rule only confirms what it fully settled: an unmatched account or currency still wants a look
  const confirmed = !!merchant?.autoConfirm && !Object.keys(intake).length
  const tx: Transaction = {
    id: e.id,
    type,
    date,
    amount: foreign ? convert(d, amount, currency, account.currency) : amount,
    accountId: account.id,
    categoryId: merchant?.categoryId,
    note: merchant?.note?.trim() || note,
    original: foreign ? { amount, currency } : undefined,
    pending: confirmed ? undefined : true,
    intake: Object.keys(intake).length ? intake : undefined,
    createdAt: Date.parse(e.at) || Date.now(),
  }
  return { tx, alias, merchant }
}

/**
 * Books an entry that came from outside the app, as `planIntake` reads it. Booking the same id twice
 * is a no-op, so the app and the command line can both try; an ignored entry books nothing.
 */
export function ingest(d: Data, e: IntakeEntry, fallbackDate: string = today()): Data {
  if (d.transactions.some((t) => t.id === e.id)) return d
  const plan = planIntake(d, e, fallbackDate)
  if (plan.ignored) return d
  return { ...d, transactions: [...d.transactions, plan.tx] }
}

export const pendingCount = (d: Data) => d.transactions.filter((t) => t.pending).length

/** Books whatever difference brings the account to `newBalance` (minor units). */
export function correctBalance(d: Data, accountId: string, newBalance: number, date: string = today()): Data {
  if (!accountById(d, accountId)) throw new Error("no such account")
  const diff = newBalance - accountBalance(d, accountId)
  if (diff === 0) throw new Error("balance already matches")
  const tx: Transaction = { id: newId(), type: diff > 0 ? "income" : "expense", date, amount: Math.abs(diff), accountId, note: "", adjustment: true, createdAt: Date.now() }
  return { ...d, transactions: [...d.transactions, tx] }
}

export function deleteTransaction(d: Data, id: string): Data {
  return { ...d, transactions: d.transactions.filter((t) => t.id !== id) }
}

type Coll = "accounts" | "categories" | "recurring" | "people" | "debts" | "recurringDebts" | "aliases" | "merchants" | "ignores"
type Item<K extends Coll> = Data[K][number]

export function upsert<K extends Coll>(d: Data, key: K, item: Omit<Item<K>, "id"> & { id?: string }): Data {
  const list = d[key] as Item<K>[]
  if (item.id && list.some((x) => x.id === item.id)) {
    return { ...d, [key]: list.map((x) => (x.id === item.id ? { ...x, ...item } : x)) }
  }
  return { ...d, [key]: [...list, { ...item, id: newId() }] }
}

/** Why an item cannot be deleted, or null if it can. */
export function deleteBlocker(d: Data, key: Coll, id: string): string | null {
  if (key === "accounts") {
    if (d.transactions.some((t) => t.accountId === id || t.toAccountId === id)) return "account has transactions"
    if (d.recurring.some((r) => r.accountId === id || r.toAccountId === id)) return "account is used by a repeat"
    if (d.debts.some((x) => x.accountId === id || x.settledAccountId === id)) return "account is used by a debt"
    if (d.recurringDebts.some((r) => r.accountId === id)) return "account is used by a repeating debt"
    if ((d.aliases ?? []).some((x) => x.accountId === id)) return "account has notification names · see settings"
  }
  if (key === "categories") {
    if (d.transactions.some((t) => t.categoryId === id)) return "category has transactions"
    if (d.recurring.some((r) => r.categoryId === id)) return "category is used by a repeat"
    if ((d.merchants ?? []).some((m) => m.categoryId === id)) return "category is used by a merchant rule · see settings"
  }
  return null
}

export function remove(d: Data, key: Coll, id: string): Data {
  const blocker = deleteBlocker(d, key, id)
  if (blocker) throw new Error(blocker)
  const next = { ...d, [key]: (d[key] as { id: string }[]).filter((x) => x.id !== id) } as Data
  if (key === "accounts" && next.defaultAccountId === id) next.defaultAccountId = undefined
  if (key === "people") {
    next.debts = next.debts.filter((x) => x.personId !== id)
    next.recurringDebts = next.recurringDebts.filter((x) => x.personId !== id)
  }
  return next
}

export function setRate(d: Data, currency: string, rate: number): Data {
  return { ...d, rates: { ...d.rates, [currency]: rate }, ratesUpdated: today() }
}

/**
 * Makes `currency` the one totals are shown in. Rates are stored per 1 main currency, so they are
 * all restated against the new one; nothing else changes, since amounts live in their accounts' currencies.
 */
export function setMainCurrency(d: Data, currency: Currency): Data {
  if (currency === d.mainCurrency) return d
  const per = d.rates[currency]
  if (!per) throw new Error(`set a rate for ${currency} first`)
  const rates: Record<Currency, number> = { [d.mainCurrency]: precise(1 / per) }
  for (const [c, r] of Object.entries(d.rates)) if (c !== currency) rates[c] = precise(r / per)
  return { ...d, mainCurrency: currency, rates }
}

/** Ten significant digits: enough that converting back and forth lands on the same cent, without float noise. */
const precise = (n: number) => Number(n.toPrecision(10))

// ── recurring ───────────────────────────────────────────────────────────────

/** Creates every occurrence due on or before `upTo`. Returns the new data and how many were added. */
export function materialiseRecurring(d: Data, upTo: string = today()): { data: Data; added: number } {
  let data = d
  let added = 0
  const recurring = d.recurring.map((r) => {
    const anchor = fromISO(r.startDate).getDate()
    let next = r.nextDate
    // guard against runaway loops on corrupt data
    for (let i = 0; next <= upTo && i < 1000; i++) {
      // The id and timestamp derive from the repeat and the date, so two devices that each book
      // the same occurrence produce the identical record and sync merges them into one.
      const id = `${r.id}-${next}`
      try {
        if (data.transactions.some((t) => t.id === id)) throw new Error("already booked")
        data = addTransaction(data, {
          type: r.type,
          date: next,
          amount: r.amount,
          accountId: r.accountId,
          categoryId: r.categoryId,
          toAccountId: r.toAccountId,
          note: r.note,
          recurringId: r.id,
        })
        data = { ...data, transactions: data.transactions.map((t, i, all) => (i === all.length - 1 ? { ...t, id, createdAt: fromISO(next).getTime() } : t)) }
        added++
      } catch {
        // already booked elsewhere, or the account vanished: skip the occurrence but keep advancing
      }
      next = nextOccurrence(next, r.freq, Math.max(1, r.interval), anchor)
    }
    return next === r.nextDate ? r : { ...r, nextDate: next }
  })
  // repeating debts work the same way, and share the deterministic ids that keep sync from doubling them
  const debts = [...data.debts]
  const recurringDebts = (d.recurringDebts ?? []).map((r) => {
    const anchor = fromISO(r.startDate).getDate()
    let next = r.nextDate
    for (let i = 0; next <= upTo && i < 1000; i++) {
      const id = `${r.id}-${next}`
      if (!debts.some((x) => x.id === id)) {
        debts.push({ id, personId: r.personId, direction: r.direction, amount: r.amount, currency: r.currency, note: r.note, accountId: r.accountId, date: next, settled: false, recurringId: r.id })
        added++
      }
      next = nextOccurrence(next, r.freq, Math.max(1, r.interval), anchor)
    }
    return next === r.nextDate ? r : { ...r, nextDate: next }
  })
  return { data: { ...data, recurring, debts, recurringDebts }, added }
}

export type { Account, AccountAlias, Category, Data, Debt, IgnoreRule, MerchantRule, Person, Recurring, RecurringDebt, Transaction }
