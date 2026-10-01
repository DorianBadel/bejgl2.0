import { useKeyboard } from "@opentui/react"
import { useEffect, useState } from "react"
import { dayLabel, monthKey, monthLabel, shiftMonth, today } from "../../core/dates"
import { accountById, categoryById, deleteTransaction, monthTransactions, totalsOf } from "../../core/ledger"
import { formatMinor, formatMoney } from "../../core/money"
import type { Transaction } from "../../core/types"
import { duplicateTxForm, editTxForm } from "../forms"
import { editLine, lineOf } from "../lineEdit"
import { useStore, useVimList } from "../store"
import { C, fit, rfit, windowStart } from "../theme"
import type { TabProps } from "./Home"

export function TxRow({ t, width, selected, showDate }: { t: Transaction; width: number; selected: boolean; showDate?: boolean }) {
  const { data } = useStore()
  const account = accountById(data, t.accountId)
  const category = categoryById(data, t.categoryId)
  const to = accountById(data, t.toAccountId)
  const color = t.type === "transfer" ? C.transfer : (category?.color ?? C.dim)
  const title = t.adjustment ? "Balance correction" : t.type === "transfer" ? `${account?.name ?? "?"} → ${to?.name ?? "?"}` : (category?.name ?? "Uncategorised")
  const sign = t.type === "income" ? "+" : t.type === "expense" ? "−" : ""
  const amount = sign + formatMoney(t.amount, account?.currency ?? data.mainCurrency)
  const amountColor = t.type === "income" ? C.income : t.type === "expense" ? C.expense : C.transfer
  const dateW = showDate ? 7 : 0
  const titleW = Math.min(18, Math.max(8, Math.floor((width - 20 - dateW) / 2)))
  const noteW = Math.max(0, width - 4 - dateW - titleW - 15)
  const note = [t.note, t.recurringId ? "↻" : "", t.type !== "transfer" && width > 60 ? `· ${account?.name ?? ""}` : ""].filter(Boolean).join(" ")
  return (
    <text height={1} bg={selected ? C.sel : undefined} fg={C.text}>
      <span fg={selected ? C.accent : C.bg}>{selected ? "▌" : " "}</span>
      {showDate ? <span fg={C.faint}>{fit(t.date.slice(8) + "." + t.date.slice(5, 7), dateW)}</span> : null}
      <span fg={color}>{t.adjustment ? "≈ " : "● "}</span>
      {fit(title, titleW)}
      <span fg={C.dim}>{fit(note, noteW)}</span>
      <span fg={amountColor}>{rfit(amount, 15)}</span>
    </text>
  )
}

type Row = { header: string; total: number } | { tx: Transaction; index: number }

export function Transactions({ active, width, height }: TabProps) {
  const store = useStore()
  const { data } = store
  const [month, setMonth] = useState(monthKey(today()))
  const [search, setSearch] = useState(lineOf(""))
  const [searching, setSearching] = useState(false)
  const query = search.text
  const setQuery = (text: string) => setSearch(lineOf(text))

  const q = query.toLowerCase()
  const list = monthTransactions(data, month).filter((t) => {
    if (!q) return true
    const hay = [t.note, categoryById(data, t.categoryId)?.name, accountById(data, t.accountId)?.name, accountById(data, t.toAccountId)?.name].join(" ").toLowerCase()
    return hay.includes(q)
  })

  const [index] = useVimList({
    active: active && !searching,
    count: list.length,
    page: Math.floor(height / 2),
    onDelete: (i) => store.commit((d) => deleteTransaction(d, list[i]!.id), "deleted · u to undo"),
    onKey: (ch, key, i) => {
      if (ch === "h" || key.name === "left") return setMonth((m) => shiftMonth(m, -1))
      if (ch === "l" || key.name === "right") return setMonth((m) => shiftMonth(m, 1))
      if (ch === "T") return setMonth(monthKey(today()))
      if (ch === "/") return setSearching(true)
      if (key.name === "escape" && query) return setQuery("")
      const t = list[i]
      if (!t) return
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
  list.forEach((tx, i) => {
    const prev = list[i - 1]
    if (!prev || prev.date !== tx.date) rows.push({ header: tx.date, total: 0 })
    if (i === index) selectedRow = rows.length
    rows.push({ tx, index: i })
  })

  // header totals follow the filter, so "/" shows what the visible rows add up to, in the main currency
  const totals = totalsOf(data, list)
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
        {searching || query ? (
          <span fg={C.accent}>
            {"   /" + [...query].slice(0, search.cursor).join("")}
            {searching ? "▏" : ""}
            {[...query].slice(search.cursor).join("")}
          </span>
        ) : null}
      </text>
      <box height={1} />
      {rows.length === 0 ? <text fg={C.faint}>{query ? " nothing matches" : " nothing here yet · a expense · i income · t transfer"}</text> : null}
      {rows.slice(start, start + bodyH).map((r) =>
        "header" in r ? (
          <text key={r.header} fg={C.dim} height={1}>
            {" " + dayLabel(r.header)}
          </text>
        ) : (
          <TxRow key={r.tx.id} t={r.tx} width={w} selected={active && r.index === index} />
        ),
      )}
    </box>
  )
}
