// `bejgl sync …`, `bejgl add …` and `bejgl summary` — things done without opening the app.
import { copyFileSync, existsSync, readdirSync } from "node:fs"
import { appRunning, dropIntake, inboxDir, ingestInbox } from "./core/inbox"
import { monthKey, today } from "./core/dates"
import { accountBalance, accountById, categorySpend, monthTotals, netWorth, pendingCount, personBalance } from "./core/ledger"
import { CURRENCIES, formatMoney, parseLooseAmount } from "./core/money"
import { readConfig, syncOnce, writeConfig } from "./core/sync"
import { dataPath, load, save } from "./core/storage"
import type { Data } from "./core/types"

const HELP = `usage:
  bejgl                    open the app
  bejgl add <amount> [currency] [account] [note…]
                           log an expense from outside the app, e.g. from a payment notification:
                           bejgl add 120,50 NOK Visa Rema 1000
                           only the amount is needed; the rest is matched as well as it can be and
                           the entry waits in the app, marked ◌, until you review it (p on the log).
                           -i/--income for money in, -d/--date YYYY-MM-DD, -n/--note "…",
                           -c/--currency and -a/--account name them explicitly.
  bejgl summary            print the state of things as JSON, for widgets and other apps:
                           balances, net worth, this month's income and spending, what waits
                           for review, open debts and the latest transactions. Amounts are
                           integer minor units. -m/--month YYYY-MM, -r/--recent N (default 10).
  bejgl sync <git-url>     sync this device through a private git repository, e.g.
                           git@github.com:you/bejgl-data.git  or  https://github.com/you/bejgl-data.git
  bejgl sync               sync once now
  bejgl sync off           stop syncing on this device (data stays)`

/** Returns true when the arguments were a command and the app should not start. */
export async function runCli(args: string[]): Promise<boolean> {
  if (!args.length) return false
  if (args[0] === "add") return (await runAdd(args.slice(1)), true)
  if (args[0] === "summary") return (runSummary(args.slice(1)), true)
  if (args[0] !== "sync") {
    console.log(HELP)
    return true
  }
  const arg = args[1]
  if (arg === "off") {
    writeConfig(null)
    console.log("sync is off on this device; your data is untouched.")
    return true
  }
  const previous = readConfig()
  const config = arg ? { url: arg } : previous
  if (!config) {
    console.log(HELP)
    return true
  }

  console.log(`syncing ${dataPath()}\n   with ${config.url} …`)
  const local = load()
  const res = await syncOnce(config, () => local)
  if (res.status !== "synced") {
    console.error(`\n${res.status}: ${res.message}`)
    if (arg) console.error("sync was not turned on. Check that the repository exists and that git can reach it from this device.")
    process.exitCode = 1
    return true
  }
  if (arg) writeConfig(config)
  if (res.pulled) {
    // joining replaces or rewrites this device's file, so what was here is kept beside it
    if (arg && existsSync(dataPath())) copyFileSync(dataPath(), `${dataPath()}.before-sync`)
    save(res.data)
  }
  const d = res.data
  console.log(`\ndone: ${d.accounts.length} accounts, ${d.transactions.length} transactions${res.pulled ? " (this device was updated)" : ""}.`)
  if (res.conflicts) console.log(`${res.conflicts} record(s) were changed on both sides; this device's version was kept.`)
  if (arg) console.log("sync is on: bejgl now syncs at start, after changes and on quit.")
  return true
}

export interface AddArgs {
  amount: string
  currency?: string
  account?: string
  note?: string
  income?: boolean
  date?: string
}

/**
 * `add 120,50 NOK Visa Rema 1000`: amount, then an optional currency (a code or symbol), then an
 * account name, then the note. Automations often pass an empty string for what they failed to
 * extract, so empty words are skipped. Flags name the parts explicitly and win over position.
 */
export function parseAddArgs(args: string[]): AddArgs | string {
  const out: AddArgs = { amount: "" }
  const words: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    const next = () => args[++i] ?? ""
    if (a === "-i" || a === "--income") out.income = true
    else if (a === "-c" || a === "--currency") out.currency = next()
    else if (a === "-a" || a === "--account") out.account = next()
    else if (a === "-n" || a === "--note") out.note = next()
    else if (a === "-d" || a === "--date") out.date = next()
    else if (a.startsWith("-") && !/^-[\d.,]/.test(a)) return `unknown option ${a}`
    else if (a.trim()) words.push(a.trim())
  }
  if (!words.length) return "an amount is needed"
  out.amount = words.shift()!
  if (parseLooseAmount(out.amount) === null) return `cannot read the amount "${out.amount}"`
  // only a known code or symbol counts here, so a three-letter account name ("DnB") is not mistaken for one
  const isCurrency = (w: string) => /^(?:kr\.?|€|\$|£)$/i.test(w) || CURRENCIES.includes(w.toUpperCase())
  if (out.currency === undefined && words[0] && isCurrency(words[0])) out.currency = words.shift()
  if (out.account === undefined && words.length) out.account = words.shift()
  if (out.note === undefined && words.length) out.note = words.join(" ")
  if (out.date && !/^\d{4}-\d{2}-\d{2}$/.test(out.date)) return `date must be YYYY-MM-DD, not "${out.date}"`
  for (const k of ["currency", "account", "note"] as const) if (out[k] !== undefined && !out[k]!.trim()) delete out[k]
  return out
}

async function runAdd(args: string[]): Promise<void> {
  const parsed = parseAddArgs(args)
  if (typeof parsed === "string") {
    console.error(`bejgl add: ${parsed}\n\n${HELP}`)
    process.exitCode = 2
    return
  }
  const entry = dropIntake(parsed)
  if (appRunning()) {
    console.log(`queued ${entry.amount}${entry.currency ? ` ${entry.currency}` : ""}: the app is open and will book it`)
    return
  }
  // nobody has the data open, so book it here, and pass it on when sync is set up
  let data: Data
  try {
    data = load()
  } catch (e) {
    console.error(`bejgl add: cannot read ${dataPath()}: ${e instanceof Error ? e.message : e}\nthe entry waits in the inbox and is booked when the app next opens.`)
    process.exitCode = 1
    return
  }
  const res = ingestInbox(data)
  if (res.added) save(res.data)
  res.clear()
  for (const p of res.problems) console.error(`bejgl add: could not book ${p}`)
  const booked = res.data.transactions.find((t) => t.id === entry.id)
  if (!booked && res.ignored) return console.log("ignored: an ignore rule in settings matched it")
  if (!booked) {
    process.exitCode = 1
    return
  }
  const account = accountById(res.data, booked.accountId)
  const charged = booked.original ? ` (${formatMoney(booked.original.amount, booked.original.currency)})` : ""
  console.log(`${booked.type === "income" ? "+" : "−"}${formatMoney(booked.amount, account?.currency ?? res.data.mainCurrency)}${charged} on ${account?.name ?? "?"}${booked.pending ? " · to review in the app" : " · filed by a merchant rule"}`)
  const config = readConfig()
  if (!config) return
  const sync = await syncOnce(config, () => res.data)
  if (sync.status !== "synced") return console.error(`sync ${sync.status}: ${sync.message} (will go out next time)`)
  if (sync.pulled) save(sync.data)
  console.log("synced")
}

// ── summary: the state of things as one JSON blob, for widgets and other apps ──

export interface Summary {
  generatedAt: string
  mainCurrency: string
  /** sum of all balances, minor units of mainCurrency */
  netWorth: number
  accounts: { id: string; name: string; currency: string; balance: number }[]
  /** YYYY-MM the totals below are for */
  month: string
  /** minor units of mainCurrency, transfers and corrections excluded */
  income: number
  expense: number
  topCategories: { name: string; total: number }[]
  /** booked from outside the app and not yet reviewed */
  toReview: number
  /** open debts, net per person in mainCurrency: positive means they owe you */
  people: { name: string; balance: number }[]
  recent: {
    id: string
    type: string
    date: string
    /** minor units in `currency` (the account's) */
    amount: number
    currency: string
    account: string
    category?: string
    note: string
    pending?: boolean
    /** charged in another currency than the account's */
    original?: { amount: number; currency: string }
  }[]
}

/** Everything a widget needs, computed with the same functions the app uses. */
export function buildSummary(d: Data, month: string = monthKey(today()), recent = 10): Summary {
  const totals = monthTotals(d, month)
  const categoryName = (id?: string) => d.categories.find((c) => c.id === id)?.name
  return {
    generatedAt: new Date().toISOString(),
    mainCurrency: d.mainCurrency,
    netWorth: netWorth(d),
    accounts: d.accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency, balance: accountBalance(d, a.id) })),
    month,
    income: totals.income,
    expense: totals.expense,
    topCategories: categorySpend(d, month)
      .slice(0, 5)
      .map((c) => ({ name: c.category?.name ?? "Uncategorised", total: c.total })),
    toReview: pendingCount(d),
    people: d.people
      .map((p) => ({ name: p.name, balance: personBalance(d, p.id) }))
      .filter((p) => p.balance !== 0),
    recent: [...d.transactions]
      .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
      .slice(0, Math.max(0, recent))
      .map((t) => {
        const account = accountById(d, t.accountId)
        return {
          id: t.id,
          type: t.adjustment ? "correction" : t.type,
          date: t.date,
          amount: t.amount,
          currency: account?.currency ?? d.mainCurrency,
          account: account?.name ?? "?",
          category: categoryName(t.categoryId),
          note: t.note,
          pending: t.pending || undefined,
          original: t.original,
        }
      }),
  }
}

function runSummary(args: string[]): void {
  let month: string | undefined
  let recent = 10
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === "-m" || a === "--month") month = args[++i]
    else if (a === "-r" || a === "--recent") recent = Number(args[++i])
    else {
      console.error(`bejgl summary: unknown option ${a}\n\n${HELP}`)
      process.exitCode = 2
      return
    }
  }
  if (month && !/^\d{4}-\d{2}$/.test(month)) {
    console.error(`bejgl summary: month must be YYYY-MM, not "${month}"`)
    process.exitCode = 2
    return
  }
  if (!Number.isInteger(recent) || recent < 0) {
    console.error(`bejgl summary: -r needs a number`)
    process.exitCode = 2
    return
  }
  let data: Data
  try {
    data = load()
  } catch (e) {
    console.error(`bejgl summary: cannot read ${dataPath()}: ${e instanceof Error ? e.message : e}`)
    process.exitCode = 1
    return
  }
  // entries dropped by `bejgl add` while the app was open and not yet booked; counted without touching them
  let inboxWaiting = 0
  try {
    inboxWaiting = readdirSync(inboxDir()).filter((n) => n.endsWith(".json")).length
  } catch {
    // no inbox directory yet
  }
  console.log(JSON.stringify({ ...buildSummary(data, month, recent), inboxWaiting }))
}
