import { useKeyboard } from "@opentui/react"
import { useEffect, useState } from "react"
import { dayLabel, monthKey, monthLabel, shiftMonth, today } from "../../core/dates"
import { accountById, categoryById, deleteTransaction, monthLog, pendingCount, personById, totalsOf, type DebtLeg, type LogEntry } from "../../core/ledger"
import { formatMinor, formatMoney } from "../../core/money"
import type { Transaction } from "../../core/types"
import { debtForm, duplicateTxForm, editTxForm } from "../forms"
import { editLine, lineOf } from "../lineEdit"
import { useStore, useVimList } from "../store"
import { C, fit, rfit, windowStart } from "../theme"
import type { TabProps } from "./Home"

export function TxRow({ t, width, selected, showDate }: { t: Transaction; width: number; selected: boolean; showDate?: boolean }) {
  const { data } = useStore()
  const account = accountById(data, t.accountId)
  const category = categoryById(data, t.categoryId)
  const to = accountById(data, t.toAccountId)
  // a pending row came in from a notification and has not been looked at: it stands out until it is edited
  const color = t.pending ? C.warn : t.type === "transfer" ? C.transfer : (category?.color ?? C.dim)
  const title = t.adjustment ? "Balance correction" : t.type === "transfer" ? `${account?.name ?? "?"} → ${to?.name ?? "?"}` : (category?.name ?? (t.pending ? "To review" : "Uncategorised"))
  const sign = t.type === "income" ? "+" : t.type === "expense" ? "−" : ""
  const amount = sign + formatMoney(t.amount, account?.currency ?? data.mainCurrency)
  const amountColor = t.type === "income" ? C.income : t.type === "expense" ? C.expense : C.transfer
  const dateW = showDate ? 7 : 0
  const titleW = Math.min(18, Math.max(8, Math.floor((width - 20 - dateW) / 2)))
  const noteW = Math.max(0, width - 4 - dateW - titleW - 15)
  // what was charged in the other currency comes first, since the amount column shows what the account lost
  const unmatched = t.intake ? [t.intake.account, t.intake.currency].filter(Boolean).map((s) => `"${s}"?`).join(" ") : ""
  const lead = [t.original ? formatMoney(t.original.amount, t.original.currency) : "", unmatched].filter(Boolean).join(" ")
  const rest = [t.note, t.recurringId ? "↻" : "", t.type !== "transfer" && width > 60 ? `· ${account?.name ?? ""}` : ""].filter(Boolean).join(" ")
  const note = [...fit([lead, rest].filter(Boolean).join(" "), noteW)]
  return (
    <text height={1} bg={selected ? C.sel : undefined} fg={C.text}>
      <span fg={selected ? C.accent : C.bg}>{selected ? "▌" : " "}</span>
      {showDate ? <span fg={C.faint}>{fit(t.date.slice(8) + "." + t.date.slice(5, 7), dateW)}</span> : null}
      <span fg={color}>{t.pending ? "◌ " : t.adjustment ? "≈ " : "● "}</span>
      <span fg={t.pending ? C.warn : C.text}>{fit(title, titleW)}</span>
      {lead ? <span fg={t.pending ? C.warn : C.text}>{note.slice(0, lead.length).join("")}</span> : null}
      <span fg={C.dim}>{note.slice(lead.length).join("")}</span>
      <span fg={amountColor}>{rfit(amount, 15)}</span>
    </text>
  )
}

/** A debt leg in the log: "Lent to Ana", "Ana paid back", "Borrowed from Ana", "Paid back Ana". */
export function DebtRow({ leg, width, selected, showDate }: { leg: DebtLeg; width: number; selected: boolean; showDate?: boolean }) {
  const { data } = useStore()
  const x = leg.debt
  const account = accountById(data, leg.accountId)
  const name = personById(data, x.personId)?.name ?? "?"
  const lent = x.direction === "they_owe"
  const title = leg.settle ? (lent ? `${name} paid back` : `Paid back ${name}`) : lent ? `Lent to ${name}` : `Borrowed from ${name}`
  const amount = (leg.incoming ? "+" : "−") + formatMoney(leg.amount, account?.currency ?? data.mainCurrency)
  const dateW = showDate ? 7 : 0
  const titleW = Math.min(18, Math.max(8, Math.floor((width - 20 - dateW) / 2)))
  const noteW = Math.max(0, width - 4 - dateW - titleW - 15)
  // once a debt is settled both legs go grey; the loan leg also says so, since the settlement may sit in another month
  const note = [x.note, x.recurringId ? "↻" : "", !leg.settle && x.settled ? "✓ settled" : "", width > 60 ? `· ${account?.name ?? ""}` : ""].filter(Boolean).join(" ")
  return (
    <text height={1} bg={selected ? C.sel : undefined} fg={x.settled ? C.dim : C.text}>
      <span fg={selected ? C.accent : C.bg}>{selected ? "▌" : " "}</span>
      {showDate ? <span fg={C.faint}>{fit(leg.date.slice(8) + "." + leg.date.slice(5, 7), dateW)}</span> : null}
      <span fg={leg.settle ? C.income : C.transfer}>{leg.settle ? "✓ " : "⇆ "}</span>
      {fit(title, titleW)}
      <span fg={C.dim}>{fit(note, noteW)}</span>
      <span fg={x.settled ? C.dim : leg.incoming ? C.income : C.expense}>{rfit(amount, 15)}</span>
    </text>
  )
}

export function LogRow({ entry, width, selected, showDate }: { entry: LogEntry; width: number; selected: boolean; showDate?: boolean }) {
  return entry.kind === "tx" ? <TxRow t={entry.tx} width={width} selected={selected} showDate={showDate} /> : <DebtRow leg={entry.leg} width={width} selected={selected} showDate={showDate} />
}

type Row = { header: string; total: number } | { entry: LogEntry; index: number }

export function Transactions({ active, width, height }: TabProps) {
  const store = useStore()
  const { data } = store
  const [month, setMonth] = useState(monthKey(today()))
  const [search, setSearch] = useState(lineOf(""))
  const [searching, setSearching] = useState(false)
  const query = search.text
  const setQuery = (text: string) => setSearch(lineOf(text))

  const q = query.toLowerCase()
  const list = monthLog(data, month).filter((e) => {
    if (!q) return true
    const hay =
      e.kind === "tx"
        ? [e.tx.note, categoryById(data, e.tx.categoryId)?.name, accountById(data, e.tx.accountId)?.name, accountById(data, e.tx.toAccountId)?.name]
        : [e.leg.debt.note, personById(data, e.leg.debt.personId)?.name, accountById(data, e.leg.accountId)?.name, "debt"]
    return hay.join(" ").toLowerCase().includes(q)
  })

  const [index, setIndex] = useVimList({
    active: active && !searching,
    count: list.length,
    page: Math.floor(height / 2),
    onDelete: (i) => {
      const e = list[i]!
      if (e.kind === "debt") return store.toast("debts are deleted on the people tab · x there reopens one", "warn")
      store.commit((d) => deleteTransaction(d, e.id), "deleted · u to undo")
    },
    onKey: (ch, key, i) => {
      if (ch === "h" || key.name === "left") return setMonth((m) => shiftMonth(m, -1))
      if (ch === "l" || key.name === "right") return setMonth((m) => shiftMonth(m, 1))
      if (ch === "T") return setMonth(monthKey(today()))
      if (ch === "/") return setSearching(true)
      if (ch === "p") {
        // the next row still to review, after the cursor and round again; or the month that has one
        const isPending = (e: LogEntry) => e.kind === "tx" && !!e.tx.pending
        const after = list.findIndex((e, j) => j > i && isPending(e))
        const at = after >= 0 ? after : list.findIndex(isPending)
        if (at >= 0) return setIndex(at)
        const elsewhere = data.transactions.filter((t) => t.pending).sort((a, b) => (a.date < b.date ? 1 : -1))[0]
        if (elsewhere) return (setMonth(monthKey(elsewhere.date)), setIndex(0))
        return store.toast("nothing to review", "ok")
      }
      if (key.name === "escape" && query) return setQuery("")
      const e = list[i]
      if (!e) return
      if (e.kind === "debt") {
        const person = personById(data, e.leg.debt.personId)
        // a settlement leg opens the debt with the cursor on its settlement account and date
        if ((ch === "e" || key.name === "return") && person) return store.openForm(debtForm(store, person, e.leg.debt, undefined, { focusSettlement: e.leg.settle }))
        if (ch === "y") return store.toast("debts repeat from the people tab · o there", "warn")
        return
      }
      const t = e.tx
      // a correction is derived from a balance, so there is nothing sensible to edit
      if (t.adjustment && (ch === "e" || ch === "y" || key.name === "return")) return store.toast("corrections can't be edited · dd, then c on accounts", "warn")
      if (ch === "e" || key.name === "return") return store.openForm(editTxForm(store, t))
      if (ch === "y") return store.openForm(duplicateTxForm(store, t))
    },
  })

  // a/i/t pressed here log onto the day under the cursor, not today
  const cursorDate = active ? list[index]?.date : undefined
  useEffect(() => {
    store.dateHint.current = cursorDate
    return () => void (store.dateHint.current = undefined)
  }, [cursorDate])

  // while searching, typing belongs to the query, not to the global keymap
  useEffect(() => store.setCapture(searching), [searching])
  useKeyboard((key) => {
    if (!active || !searching) return
    if (key.name === "return") return setSearching(false)
    if (key.name === "escape") return (setQuery(""), setSearching(false))
    const next = editLine(search, key)
    if (next) setSearch(next)
  })

  const rows: Row[] = []
  let selectedRow = 0
  list.forEach((entry, i) => {
    const prev = list[i - 1]
    if (!prev || prev.date !== entry.date) rows.push({ header: entry.date, total: 0 })
    if (i === index) selectedRow = rows.length
    rows.push({ entry, index: i })
  })

  // header totals follow the filter, so "/" shows what the visible rows add up to, in the main currency;
  // debt legs are loans, not income or spending, so they stay out
  const totals = totalsOf(
    data,
    list.flatMap((e) => (e.kind === "tx" ? [e.tx] : [])),
  )
  const toReview = pendingCount(data)
  const w = Math.min(width - 2, 96)
  const bodyH = Math.max(1, height - 3)
  const start = windowStart(rows.length, selectedRow, bodyH)

  return (
    <box flexDirection="column" paddingLeft={1} width={w + 1}>
      <text height={1}>
        <span fg={C.faint}>‹ </span>
        <span fg={C.text}>
          <b>{monthLabel(month)}</b>
        </span>
        <span fg={C.faint}> ›</span>
        <span fg={C.income}>{"   +" + formatMinor(totals.income)}</span>
        <span fg={C.expense}>{"  −" + formatMinor(totals.expense)}</span>
        {toReview ? <span fg={C.warn}>{`  ◌ ${toReview} to review`}</span> : null}
        {searching || query ? (
          <span fg={C.accent}>
            {"   /" + [...query].slice(0, search.cursor).join("")}
            {searching ? "▏" : ""}
            {[...query].slice(search.cursor).join("")}
          </span>
        ) : null}
      </text>
      <box height={1} />
      {rows.length === 0 ? <text fg={C.faint}>{query ? " nothing matches" : toReview ? " nothing this month · p goes to what is waiting" : " nothing here yet · a expense · i income · t transfer"}</text> : null}
      {rows.slice(start, start + bodyH).map((r) =>
        "header" in r ? (
          <text key={r.header} fg={C.dim} height={1}>
            {" " + dayLabel(r.header)}
          </text>
        ) : (
          <LogRow key={r.entry.id} entry={r.entry} width={w} selected={active && r.index === index} />
        ),
      )}
    </box>
  )
}
