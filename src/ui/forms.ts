import { PALETTE, accountBalance, accountById, addTransaction, correctBalance, materialiseRecurring, recentFirst, setRate, settleDebt, updateTransaction, upsert } from "../core/ledger"
import { CURRENCIES, convert, formatMoney, minorToInput, parseAmount, parseBalance, symbol } from "../core/money"
import type { Account, Category, Data, Debt, Freq, Person, Recurring, RecurringDebt, Transaction, TxType } from "../core/types"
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
      { key: "account", label: "Account", type: "pick", options: accountOptions(d, accounts), initial: from?.accountId, suffix: () => unmatched(existing?.intake?.account) },
      {
        // the account's own currency comes first, so an untouched pick follows the account
        key: "currency", label: "Currency", type: "pick", initial: from?.original?.currency,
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
      store.commit((x) => (existing ? updateTransaction(x, existing.id, draft) : addTransaction(x, draft)), `${label} ${review ? "reviewed" : existing ? "updated" : "saved"}`)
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

export function rateForm(store: Store): FormSpec {
  const d = store.data
  const others = CURRENCIES.filter((c) => c !== d.mainCurrency)
  return {
    title: "exchange rate",
    fields: [
      { key: "currency", label: `1 ${d.mainCurrency} in`, type: "pick", options: others.map((c) => ({ value: c, label: c, hint: String(d.rates[c] ?? "—") })), initial: "NOK" },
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
