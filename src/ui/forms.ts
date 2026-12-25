import {
  PALETTE, accountBalance, accountById, addTransaction, categoryById, correctBalance, matchMerchant, materialiseRecurring, planIntake, recentFirst,
  setMainCurrency, setRate, settleDebt, suggestKeyword, updateTransaction, upsert,
} from "../core/ledger"
import { CURRENCIES, convert, formatMoney, minorToInput, parseAmount, parseBalance, parseLooseAmount, symbol } from "../core/money"
import type { Account, AccountAlias, Category, Data, Debt, Freq, IgnoreRule, MerchantRule, Person, Recurring, RecurringDebt, Transaction, TxType } from "../core/types"
import type { FormSpec, Option } from "./Form"
import type { Store } from "./store"
import { C } from "./theme"

const accountOptions = (d: Data, list: Account[] = d.accounts): Option[] =>
  list.map((a) => ({ value: a.id, label: a.name, hint: formatMoney(accountBalance(d, a.id), a.currency) }))

const categoryOptions = (list: Category[]): Option[] => list.map((c) => ({ value: c.id, label: c.name, color: c.color }))

/** Pick value meaning "no account": a pick must have a value, so an empty string cannot stand for it. */
const NOWHERE = "nowhere"
const accountOrNowhere = (d: Data): Option[] => [{ value: NOWHERE, label: "nowhere", color: C.faint }, ...accountOptions(d)]

const currencyOf = (d: Data, id?: string) => accountById(d, id)?.currency ?? d.mainCurrency

const TYPE_ACCENT: Record<TxType, string> = { expense: C.expense, income: C.income, transfer: C.transfer }

/**
 * Expense / income. Flow: amount ⏎ category ⏎ note ⏎ — account and date default to last used / today.
 * Currency defaults to the account's; pick another (600 kr on a EUR card) and the account loses the
 * converted amount, or what the statement says when typed into the field that then appears.
 * A pending transaction (booked from a notification) opens on the category, since that is what it lacks.
 */
export function txForm(store: Store, type: "expense" | "income", existing?: Transaction, template?: Transaction): FormSpec {
  const d = store.data
  const from = existing ?? template
  const accounts = recentFirst(d.accounts, d, (t) => (t.type === type ? t.accountId : undefined))
  const categories = recentFirst(d.categories.filter((c) => c.kind === type), d, (t) => t.categoryId)
  const charged = (v: Record<string, string>) => v.currency || currencyOf(d, v.account)
  const foreign = (v: Record<string, string>) => charged(v) !== currencyOf(d, v.account)
  const review = !!existing?.pending
  const unmatched = (what: string | undefined) => (what ? `"${what}" not found` : "")
  return {
    title: `${review ? "review" : existing ? "edit" : "new"} ${type}`,
    accent: TYPE_ACCENT[type],
    quick: 2,
    focus: review ? 1 : undefined,
    fields: [
      { key: "amount", label: "Amount", type: "amount", initial: from ? minorToInput(from.original?.amount ?? from.amount) : "", suffix: (v) => symbol(charged(v)) },
      { key: "category", label: "Category", type: "pick", options: categoryOptions(categories), initial: from?.categoryId },
      { key: "note", label: "Note", type: "text", optional: true, initial: from?.note },
      { key: "date", label: "Date", type: "date", initial: existing?.date ?? (template ? "" : (store.dateHint.current ?? "")) },
      { key: "account", label: "Account", type: "pick", options: accountOptions(d, accounts), initial: from?.accountId ?? accountById(d, d.defaultAccountId)?.id, suffix: () => unmatched(existing?.intake?.account) },
      {
        // The account's own currency comes first, so in a new entry an untouched pick follows the account.
        // An existing one keeps what it was charged in, so moving 3 € from Wise to DnB stays 3 €.
        key: "currency", label: "Currency", type: "pick", initial: from ? (from.original?.currency ?? currencyOf(d, from.accountId)) : undefined,
        options: (v) => [currencyOf(d, v.account), ...CURRENCIES.filter((c) => c !== currencyOf(d, v.account))].map((c) => ({ value: c, label: c, hint: c === currencyOf(d, v.account) ? "account's own" : symbol(c) })),
        suffix: () => unmatched(existing?.intake?.currency),
      },
      {
        key: "debited", label: type === "expense" ? "Debited" : "Credited", type: "amount", optional: true,
        initial: from?.original ? minorToInput(from.amount) : "",
        placeholder: "auto from rate",
        hidden: (v) => !foreign(v),
        suffix: (v) => {
          const paid = parseAmount(v.amount ?? "")
          return paid && !v.debited ? `≈ ${formatMoney(convert(d, paid, charged(v), currencyOf(d, v.account)), currencyOf(d, v.account))}` : symbol(currencyOf(d, v.account))
        },
      },
    ],
    onSubmit: (v) => {
      const paid = parseAmount(v.amount!)!
      const cur = currencyOf(d, v.account)
      const amount = !foreign(v) ? paid : v.debited ? parseAmount(v.debited)! : convert(d, paid, charged(v), cur)
      const original = foreign(v) ? { amount: paid, currency: charged(v) } : undefined
      const draft = { type, amount, original, categoryId: v.category, note: v.note!.trim(), accountId: v.account!, date: v.date!, recurringId: existing?.recurringId }
      const label = `${type === "expense" ? "−" : "+"}${formatMoney(amount, cur)}`
      const ok = store.commit((x) => (existing ? updateTransaction(x, existing.id, draft) : addTransaction(x, draft)), `${label} ${review ? "reviewed" : existing ? "updated" : "saved"}`)
      // reviewing what no rule knew yet is the moment to teach it: "always file eurospar under Groceries?"
      const raw = existing?.note || draft.note
      if (ok && review && v.category && raw && !matchMerchant(d, raw, type) && suggestKeyword(raw)) {
        store.openForm(merchantForm(store, undefined, { keyword: suggestKeyword(raw), categoryId: v.category, note: draft.note !== raw ? draft.note : undefined }))
      }
    },
  }
}

export function transferForm(store: Store, existing?: Transaction, template?: Transaction): FormSpec {
  const d = store.data
  const from = existing ?? template
  const accounts = recentFirst(d.accounts, d, (t) => (t.type === "transfer" ? t.accountId : undefined))
  const crossCurrency = (v: Record<string, string>) => currencyOf(d, v.from) !== currencyOf(d, v.to)
  return {
    title: `${existing ? "edit" : "new"} transfer`,
    accent: TYPE_ACCENT.transfer,
    quick: 3,
    fields: [
      { key: "amount", label: "Amount", type: "amount", initial: from ? minorToInput(from.amount) : "", suffix: (v) => symbol(currencyOf(d, v.from)) },
      { key: "from", label: "From", type: "pick", options: accountOptions(d, accounts), initial: from?.accountId },
      { key: "to", label: "To", type: "pick", options: (v) => accountOptions(d, accounts.filter((a) => a.id !== v.from)), initial: from?.toAccountId },
      {
        key: "received", label: "Received", type: "amount", optional: true,
        initial: existing?.toAmount && existing.toAmount !== existing.amount ? minorToInput(existing.toAmount) : "",
        placeholder: "auto from rate",
        hidden: (v) => !crossCurrency(v),
        suffix: (v) => {
          const sent = parseAmount(v.amount ?? "")
          const auto = sent && !v.received ? `≈ ${formatMoney(convert(d, sent, currencyOf(d, v.from), currencyOf(d, v.to)), currencyOf(d, v.to))}` : symbol(currencyOf(d, v.to))
          return auto
        },
      },
      { key: "note", label: "Note", type: "text", optional: true, initial: from?.note },
      { key: "date", label: "Date", type: "date", initial: existing?.date ?? (template ? "" : (store.dateHint.current ?? "")) },
    ],
    onSubmit: (v) => {
      const draft = {
        type: "transfer" as const, amount: parseAmount(v.amount!)!, accountId: v.from!, toAccountId: v.to!,
        toAmount: v.received ? parseAmount(v.received)! : undefined, note: v.note!.trim(), date: v.date!, recurringId: existing?.recurringId,
      }
      store.commit((x) => (existing ? updateTransaction(x, existing.id, draft) : addTransaction(x, draft)), `transfer ${existing ? "updated" : "saved"}`)
    },
  }
}

export function editTxForm(store: Store, t: Transaction): FormSpec {
  return t.type === "transfer" ? transferForm(store, t) : txForm(store, t.type, t)
}

/** Same transaction again, dated today. */
export function duplicateTxForm(store: Store, t: Transaction): FormSpec {
  return t.type === "transfer" ? transferForm(store, undefined, t) : txForm(store, t.type, undefined, t)
}

export function accountForm(store: Store, existing?: Account): FormSpec {
  const used = existing && store.data.transactions.some((t) => t.accountId === existing.id || t.toAccountId === existing.id)
  return {
    title: existing ? "edit account" : "new account",
    fields: [
      { key: "name", label: "Name", type: "text", initial: existing?.name },
      // changing currency under existing transactions would silently re-denominate them
      { key: "currency", label: "Currency", type: "pick", options: (used ? [existing.currency] : CURRENCIES).map((c) => ({ value: c, label: c, hint: symbol(c) })), initial: existing?.currency ?? store.data.mainCurrency },
      { key: "initial", label: "Opening", type: "text", optional: true, initial: existing?.initial ? minorToInput(existing.initial) : "", placeholder: "0.00", suffix: (v) => symbol(v.currency ?? "") },
    ],
    onSubmit: (v) => {
      const raw = v.initial!.trim().replace(",", ".")
      const initial = raw ? Math.round(Number(raw) * 100) : 0
      if (!Number.isFinite(initial)) return "opening balance must be a number"
      store.commit((x) => upsert(x, "accounts", { id: existing?.id, name: v.name!.trim(), currency: v.currency!, initial }), `account ${existing ? "updated" : "added"}`)
    },
  }
}

export function categoryForm(store: Store, existing?: Category, kind: Category["kind"] = "expense"): FormSpec {
  const next = PALETTE[store.data.categories.length % PALETTE.length]
  return {
    title: existing ? "edit category" : "new category",
    fields: [
      { key: "name", label: "Name", type: "text", initial: existing?.name },
      { key: "kind", label: "Kind", type: "pick", initial: existing?.kind ?? kind, options: [{ value: "expense", label: "Expense", color: C.expense }, { value: "income", label: "Income", color: C.income }] },
      { key: "color", label: "Colour", type: "pick", initial: existing?.color ?? next, options: PALETTE.map((p) => ({ value: p, label: p, color: p })) },
    ],
    onSubmit: (v) => {
      store.commit((x) => upsert(x, "categories", { id: existing?.id, name: v.name!.trim(), kind: v.kind as Category["kind"], color: v.color! }), `category ${existing ? "updated" : "added"}`)
    },
  }
}

export const FREQ_LABEL: Record<Freq, [string, string]> = { daily: ["day", "days"], weekly: ["week", "weeks"], monthly: ["month", "months"], yearly: ["year", "years"] }

export function recurringForm(store: Store, existing?: Recurring): FormSpec {
  const d = store.data
  return {
    title: existing ? "edit repeat" : "new repeat",
    fields: [
      { key: "type", label: "Type", type: "pick", initial: existing?.type ?? "expense", options: (["expense", "income", "transfer"] as TxType[]).map((t) => ({ value: t, label: t[0]!.toUpperCase() + t.slice(1), color: TYPE_ACCENT[t] })) },
      { key: "amount", label: "Amount", type: "amount", initial: existing ? minorToInput(existing.amount) : "", suffix: (v) => symbol(currencyOf(d, v.account)) },
      { key: "account", label: "Account", type: "pick", options: accountOptions(d), initial: existing?.accountId },
      { key: "category", label: "Category", type: "pick", initial: existing?.categoryId, hidden: (v) => v.type === "transfer", options: (v) => categoryOptions(d.categories.filter((c) => c.kind === v.type)) },
      { key: "to", label: "To", type: "pick", initial: existing?.toAccountId, hidden: (v) => v.type !== "transfer", options: (v) => accountOptions(d, d.accounts.filter((a) => a.id !== v.account)) },
      { key: "note", label: "Note", type: "text", optional: true, initial: existing?.note },
      { key: "freq", label: "Every", type: "pick", initial: existing?.freq ?? "monthly", options: (Object.keys(FREQ_LABEL) as Freq[]).map((f) => ({ value: f, label: FREQ_LABEL[f][0] })) },
      { key: "interval", label: "Interval", type: "number", initial: String(existing?.interval ?? 1), suffix: (v) => `× ${v.freq ? FREQ_LABEL[v.freq as Freq][0] : ""}` },
      { key: "start", label: "Starts", type: "date", initial: existing?.startDate ?? "" },
    ],
    onSubmit: (v) => {
      const interval = Math.round(Number(v.interval))
      if (interval < 1) return "interval must be at least 1"
      const startChanged = existing?.startDate !== v.start
      const item = {
        id: existing?.id, type: v.type as TxType, amount: parseAmount(v.amount!)!, accountId: v.account!,
        categoryId: v.category || undefined, toAccountId: v.to || undefined, note: v.note!.trim(),
        freq: v.freq as Freq, interval, startDate: v.start!,
        // never re-create occurrences that were already booked
        nextDate: existing && (!startChanged || v.start! < existing.nextDate) ? existing.nextDate : v.start!,
      }
      let added = 0
      const ok = store.commit((x) => {
        const res = materialiseRecurring(upsert(x, "recurring", item))
        added = res.added
        return res.data
      })
      if (ok) store.toast(added ? `repeat saved · ${added} booked` : "repeat saved")
    },
  }
}

export function personForm(store: Store, existing?: Person): FormSpec {
  return {
    title: existing ? "rename person" : "new person",
    fields: [{ key: "name", label: "Name", type: "text", initial: existing?.name }],
    onSubmit: (v) => {
      store.commit((x) => upsert(x, "people", { id: existing?.id, name: v.name!.trim() }), `person ${existing ? "renamed" : "added"}`)
    },
  }
}

const ADVERB: Record<Freq, string> = { daily: "daily", weekly: "weekly", monthly: "monthly", yearly: "yearly" }
/** "monthly", or "every 2 weeks" */
export const cadence = (freq: Freq, interval: number) => (interval === 1 ? ADVERB[freq] : `every ${interval} ${FREQ_LABEL[freq][1]}`)

/**
 * A debt, the rule of a repeating debt, or both at once: a new debt with Repeat set becomes a
 * rule whose first occurrence is the date given. Pass `rule` to edit an existing rule.
 */
export function debtForm(store: Store, person: Person, existing?: Debt, rule?: RecurringDebt, opts: { focusSettlement?: boolean } = {}): FormSpec {
  const d = store.data
  const from = existing ?? rule
  const repeatable = !existing
  const settled = !!existing?.settled
  // the debt is denominated in the account it moved through, or in the picked currency when it came from nowhere
  const debtCurrency = (v: Record<string, string>) => accountById(d, v.account === NOWHERE ? undefined : v.account)?.currency ?? v.currency ?? d.mainCurrency
  // the settlement fields come after direction, amount, note, account, (currency when from nowhere) and date
  const settlementAt = existing?.accountId ? 5 : 6
  return {
    title: rule ? `edit repeating debt · ${person.name}` : `${existing ? "edit" : "new"} debt · ${person.name}`,
    quick: 2,
    focus: opts.focusSettlement && settled ? settlementAt : undefined,
    fields: [
      { key: "direction", label: "Who owes", type: "pick", initial: from?.direction ?? "they_owe", options: [{ value: "they_owe", label: `${person.name} owes me`, color: C.income }, { value: "i_owe", label: `I owe ${person.name}`, color: C.expense }] },
      { key: "amount", label: "Amount", type: "amount", initial: from ? minorToInput(from.amount) : "", suffix: (v) => symbol(debtCurrency(v)) },
      { key: "note", label: "Note", type: "text", optional: true, initial: from?.note },
      // lending pays out of an account, borrowing pays into one; the label follows the direction
      { key: "account", label: (v) => (v.direction === "i_owe" ? "Received in" : "Paid from"), type: "pick", initial: from?.accountId ?? NOWHERE, options: accountOrNowhere(d) },
      { key: "currency", label: "Currency", type: "pick", initial: from?.currency ?? d.mainCurrency, options: CURRENCIES.map((c) => ({ value: c, label: c, hint: symbol(c) })), hidden: (v) => v.account !== NOWHERE },
      { key: "date", label: rule ? "Starts" : "Date", type: "date", initial: existing?.date ?? rule?.startDate ?? "" },
      {
        key: "freq", label: "Repeat", type: "pick", initial: rule?.freq ?? "never", hidden: () => !repeatable,
        options: [...(rule ? [] : [{ value: "never", label: "never" }]), ...(Object.keys(FREQ_LABEL) as Freq[]).map((f) => ({ value: f, label: `every ${FREQ_LABEL[f][0]}` }))],
      },
      { key: "interval", label: "Interval", type: "number", initial: String(rule?.interval ?? 1), hidden: (v) => !repeatable || v.freq === "never", suffix: (v) => (v.freq && v.freq !== "never" ? `× ${FREQ_LABEL[v.freq as Freq][0]}, from the date above` : "") },
      // a settled debt also carries its settlement, editable like any other movement of money
      { key: "settledAccount", label: (v) => (v.direction === "i_owe" ? "Settled from" : "Settled in"), type: "pick", initial: existing?.settledAccountId ?? NOWHERE, options: accountOrNowhere(d), hidden: () => !settled },
      { key: "settledDate", label: "Settled on", type: "date", initial: existing?.settledDate ?? existing?.date ?? "", hidden: () => !settled },
    ],
    onSubmit: (v) => {
      const accountId = v.account === NOWHERE ? undefined : v.account
      const core = { personId: person.id, direction: v.direction as Debt["direction"], amount: parseAmount(v.amount!)!, currency: debtCurrency(v), note: v.note!.trim(), accountId }
      if (!repeatable || v.freq === "never") {
        const settlement = settled ? { settledAccountId: v.settledAccount === NOWHERE ? undefined : v.settledAccount, settledDate: v.settledDate } : {}
        store.commit(
          (x) => upsert(x, "debts", { ...core, id: existing?.id, date: v.date!, settled, ...settlement, recurringId: existing?.recurringId }),
          `debt ${existing ? "updated" : "saved"}`,
        )
        return
      }
      const interval = Math.round(Number(v.interval))
      if (!(interval >= 1)) return "interval must be at least 1"
      const startChanged = rule?.startDate !== v.date
      const item = {
        ...core, id: rule?.id, freq: v.freq as Freq, interval, startDate: v.date!,
        // never re-book occurrences that already exist
        nextDate: rule && (!startChanged || v.date! < rule.nextDate) ? rule.nextDate : v.date!,
      }
      let added = 0
      const ok = store.commit((x) => {
        const res = materialiseRecurring(upsert(x, "recurringDebts", item))
        added = res.added
        return res.data
      })
      if (ok) store.toast(`repeats ${cadence(item.freq, interval)}${added ? ` · ${added} booked` : ` · first on ${v.date}`}`)
    },
  }
}

/** Settles a debt: the money comes back into an account when they owed you, leaves one when you owed them, or moves nowhere. */
export function settleForm(store: Store, person: Person, debt: Debt): FormSpec {
  const d = store.data
  const lent = debt.direction === "they_owe"
  const landing = (v: Record<string, string>) => {
    const a = accountById(d, v.account === NOWHERE ? undefined : v.account)
    if (!a) return ""
    return `${lent ? "+" : "−"}${formatMoney(convert(d, debt.amount, debt.currency, a.currency), a.currency)}`
  }
  return {
    title: `settle · ${debt.note || person.name} · ${formatMoney(debt.amount, debt.currency)}`,
    accent: lent ? C.income : C.expense,
    // enter settles straight away; tab reaches the date for a settlement that happened earlier
    quick: 0,
    fields: [
      { key: "account", label: lent ? "Received in" : "Paid from", type: "pick", initial: debt.accountId ?? NOWHERE, options: accountOrNowhere(d), suffix: landing },
      { key: "date", label: "Date", type: "date", initial: "" },
    ],
    onSubmit: (v) => {
      store.commit((x) => settleDebt(x, debt.id, v.account === NOWHERE ? undefined : v.account, v.date!), "settled ✓")
    },
  }
}

export function rateForm(store: Store, currency?: string): FormSpec {
  const d = store.data
  const others = CURRENCIES.filter((c) => c !== d.mainCurrency)
  return {
    title: "exchange rate",
    focus: currency ? 1 : 0,
    fields: [
      { key: "currency", label: `1 ${d.mainCurrency} in`, type: "pick", options: others.map((c) => ({ value: c, label: c, hint: d.rates[c] ? String(Number(d.rates[c].toPrecision(6))) : "—" })), initial: currency ?? (d.mainCurrency === "NOK" ? "EUR" : "NOK") },
      { key: "rate", label: "Rate", type: "number", placeholder: "e.g. 11.6", suffix: (v) => `${v.currency} per ${d.mainCurrency}` },
    ],
    onSubmit: (v) => {
      store.commit((x) => setRate(x, v.currency!, Number(v.rate!.replace(",", "."))), `1 ${d.mainCurrency} = ${v.rate} ${v.currency}`)
    },
  }
}


/** Type what the balance really is; the difference is booked as a correction. */
export function correctionForm(store: Store, account?: Account): FormSpec {
  const d = store.data
  return {
    title: "correct balance",
    fields: [
      { key: "account", label: "Account", type: "pick", options: accountOptions(d), initial: account?.id },
      {
        key: "balance", label: "Real balance", type: "text", placeholder: "what the account shows",
        suffix: (v) => {
          const cur = currencyOf(d, v.account)
          const now = accountBalance(d, v.account ?? "")
          const real = parseBalance(v.balance ?? "")
          if (real === null) return `now ${formatMoney(now, cur)}`
          const diff = real - now
          return `${symbol(cur)}  ${diff === 0 ? "no change" : (diff > 0 ? "+" : "−") + formatMoney(Math.abs(diff), cur)}`
        },
      },
      { key: "date", label: "Date", type: "date", initial: "" },
    ],
    quick: 1,
    // the account is preselected from the cursor, so typing can start right away
    focus: account ? 1 : 0,
    onSubmit: (v) => {
      const real = parseBalance(v.balance!)
      if (real === null) return "enter a balance like 1234.50"
      const cur = currencyOf(d, v.account)
      const diff = real - accountBalance(d, v.account!)
      if (diff === 0) return "balance already matches"
      store.commit((x) => correctBalance(x, v.account!, real, v.date), `corrected by ${diff > 0 ? "+" : "−"}${formatMoney(Math.abs(diff), cur)}`)
    },
  }
}

/** Pulls ECB reference rates. Purely optional: rates can always be typed in with `r`. */
export async function fetchRates(store: Store) {
  const main = store.data.mainCurrency
  const wanted = CURRENCIES.filter((c) => c !== main)
  store.toast("fetching rates…")
  try {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${main}&to=${wanted.join(",")}`, { signal: AbortSignal.timeout(8000) })
    const body = (await res.json()) as { rates?: Record<string, number> }
    if (!body.rates) throw new Error("no rates in response")
    store.commit((d): Data => (d.mainCurrency === main ? { ...d, rates: { ...d.rates, ...body.rates }, ratesUpdated: new Date().toISOString().slice(0, 10) } : d), "rates updated")
  } catch {
    store.toast("could not fetch rates · set one with r", "warn")
  }
}

// ── settings ────────────────────────────────────────────────────────────────

/** "Vipps" in a notification means the DnB account. */
export function aliasForm(store: Store, existing?: AccountAlias): FormSpec {
  const d = store.data
  return {
    title: existing ? "edit notification name" : "new notification name",
    fields: [
      { key: "name", label: "Name", type: "text", initial: existing?.name, placeholder: "as the notification says it, e.g. Vipps" },
      { key: "account", label: "Means", type: "pick", options: accountOptions(d), initial: existing?.accountId },
    ],
    onSubmit: (v) => {
      const name = v.name!.trim()
      if (d.aliases.some((x) => x.id !== existing?.id && x.name.trim().toLowerCase() === name.toLowerCase())) return `"${name}" already has an account`
      store.commit((x) => upsert(x, "aliases", { id: existing?.id, name, accountId: v.account! }), `${name} → ${accountById(d, v.account)?.name}`)
    },
  }
}

/** A note containing the keyword gets the category; also how a review teaches the app a merchant. */
export function merchantForm(store: Store, existing?: MerchantRule, prefill?: Partial<MerchantRule>): FormSpec {
  const d = store.data
  const from = existing ?? prefill
  const categories = [...d.categories.filter((c) => c.kind === "expense"), ...d.categories.filter((c) => c.kind === "income")]
  return {
    title: existing ? "edit merchant rule" : prefill ? "remember this merchant? · esc skips" : "new merchant rule",
    quick: prefill && !existing ? 0 : undefined,
    fields: [
      { key: "keyword", label: "Note has", type: "text", initial: from?.keyword, placeholder: "e.g. eurospar", suffix: () => "any case" },
      { key: "category", label: "Category", type: "pick", initial: from?.categoryId, options: categories.map((c) => ({ value: c.id, label: c.name, color: c.color, hint: c.kind === "income" ? "income" : "" })) },
      { key: "note", label: "Note becomes", type: "text", optional: true, initial: from?.note, placeholder: "keep as it came" },
      { key: "confirm", label: "Then", type: "pick", initial: from?.autoConfirm ? "yes" : "no", options: [{ value: "no", label: "mark ◌ to review" }, { value: "yes", label: "book as reviewed" }] },
    ],
    onSubmit: (v) => {
      const keyword = v.keyword!.trim()
      if (d.merchants.some((m) => m.id !== existing?.id && m.keyword.trim().toLowerCase() === keyword.toLowerCase())) return `there is a rule for "${keyword}" already`
      const note = v.note!.trim()
      const rule = { id: existing?.id, keyword, categoryId: v.category!, ...(note ? { note } : {}), ...(v.confirm === "yes" ? { autoConfirm: true } : {}) }
      // upsert merges fields, so dropping the optional ones takes a full replacement
      store.commit(
        (x) => (existing ? { ...x, merchants: x.merchants.map((m) => (m.id === existing.id ? { ...rule, id: existing.id } : m)) } : upsert(x, "merchants", rule)),
        `"${keyword}" → ${categoryById(d, v.category)?.name}`,
      )
    },
  }
}

export function ignoreForm(store: Store, existing?: IgnoreRule): FormSpec {
  return {
    title: existing ? "edit ignore rule" : "ignore notifications that say",
    fields: [{ key: "keyword", label: "Keyword", type: "text", initial: existing?.keyword, placeholder: "e.g. reservert, refund", suffix: () => "note or account" }],
    onSubmit: (v) => {
      const keyword = v.keyword!.trim()
      store.commit((x) => upsert(x, "ignores", { id: existing?.id, keyword }), `ignoring "${keyword}"`)
    },
  }
}

export function mainCurrencyForm(store: Store): FormSpec {
  const d = store.data
  const known = [d.mainCurrency, ...CURRENCIES.filter((c) => c !== d.mainCurrency && d.rates[c])]
  return {
    title: "show totals in",
    fields: [{ key: "currency", label: "Currency", type: "pick", initial: d.mainCurrency, options: known.map((c) => ({ value: c, label: c, hint: c === d.mainCurrency ? "now" : `1 ${d.mainCurrency} = ${Number(d.rates[c]!.toPrecision(6))} ${c}` })) }],
    onSubmit: (v) => {
      store.commit((x) => setMainCurrency(x, v.currency!), `totals in ${v.currency} · rates restated`)
    },
  }
}

const LAST_USED = "last-used"

export function defaultAccountForm(store: Store): FormSpec {
  const d = store.data
  return {
    title: "new entries start on",
    fields: [{ key: "account", label: "Account", type: "pick", initial: accountById(d, d.defaultAccountId)?.id ?? LAST_USED, options: [{ value: LAST_USED, label: "the one used last", color: C.faint }, ...accountOptions(d)] }],
    onSubmit: (v) => {
      const id = v.account === LAST_USED ? undefined : v.account
      store.commit((x) => ({ ...x, defaultAccountId: id }), id ? `new entries start on ${accountById(d, id)?.name}` : "new entries start on the one used last")
    },
  }
}

export function syncForm(store: Store): FormSpec {
  return {
    title: "sync this device through",
    fields: [{ key: "url", label: "Repository", type: "text", optional: true, initial: store.sync.config?.url ?? "", placeholder: "git@github.com:you/bejgl-data.git" }],
    preview: (v) => [
      { text: v.url!.trim() ? "the first round must succeed, or nothing changes" : "empty turns sync off here; the data stays", color: C.faint },
      { text: "this device's data is merged in; a copy stays as .before-sync", color: C.faint },
    ],
    onSubmit: (v) => {
      const url = v.url!.trim() || null
      if (url === (store.sync.config?.url ?? null)) return
      void store.sync.connect(url)
    },
  }
}

/** Type what a notification would send and see what the rules make of it; nothing is booked. */
export function intakeTestForm(store: Store): FormSpec {
  const d = store.data
  return {
    title: "test a notification · nothing is booked",
    quick: 99,
    fields: [
      { key: "amount", label: "Amount", type: "text", placeholder: "120,50 · kr 89 · 3 €" },
      { key: "currency", label: "Currency", type: "text", optional: true, placeholder: "NOK · kr · €" },
      { key: "account", label: "Account", type: "text", optional: true, placeholder: "Vipps · DnB Visa" },
      { key: "note", label: "Note", type: "text", optional: true, placeholder: "EUROSPAR OSLO 1234" },
      { key: "type", label: "Money", type: "pick", initial: "out", options: [{ value: "out", label: "out (expense)", color: C.expense }, { value: "in", label: "in (income)", color: C.income }] },
    ],
    preview: (v) => {
      if (!v.amount!.trim()) return [{ text: "type an amount to see what happens", color: C.faint }]
      if (parseLooseAmount(v.amount!) === null) return [{ text: `cannot read the amount "${v.amount}"`, color: C.warn }]
      let plan
      try {
        plan = planIntake(d, { id: "test", at: new Date().toISOString(), amount: v.amount!, currency: v.currency, account: v.account, note: v.note, income: v.type === "in" })
      } catch (e) {
        return [{ text: e instanceof Error ? e.message : String(e), color: C.warn }]
      }
      if (plan.ignored) return [{ text: `ignored: says "${plan.ignored.keyword}"`, color: C.warn }]
      const { tx, alias, merchant } = plan
      const account = accountById(d, tx.accountId)!
      const how = alias ? `name "${alias.name}"` : tx.intake?.account ? `"${tx.intake.account}" unknown, used last` : v.account!.trim() ? "matched by name" : "used last"
      const category = categoryById(d, tx.categoryId)
      return [
        { text: `account   ${account.name}  · ${how}`, color: C.text },
        { text: `amount    ${tx.type === "income" ? "+" : "−"}${formatMoney(tx.amount, account.currency)}${tx.original ? `  · ${formatMoney(tx.original.amount, tx.original.currency)} charged` : ""}${tx.intake?.currency ? `  · "${tx.intake.currency}" unknown` : ""}`, color: C.text },
        { text: `category  ${category ? `${category.name}  · "${merchant!.keyword}"` : "none matched"}`, color: category?.color ?? C.faint },
        ...(merchant?.note ? [{ text: `note      ${tx.note}`, color: C.text }] : []),
        { text: tx.pending ? "◌ waits for review" : "✓ booked as reviewed", color: tx.pending ? C.warn : C.income },
      ]
    },
    onSubmit: () => {},
  }
}
