import { monthKey, today } from "../../core/dates"
import { remove } from "../../core/ledger"
import { formatMinor, toMain } from "../../core/money"
import { accountById } from "../../core/ledger"
import { categoryForm } from "../forms"
import { useStore, useVimList } from "../store"
import { C, fit, rfit, windowStart } from "../theme"
import type { TabProps } from "./Home"

export function Categories({ active, width, height }: TabProps) {
  const store = useStore()
  const { data } = store
  const month = monthKey(today())
  // expenses first, then income; selection runs through both groups
  const list = [...data.categories.filter((c) => c.kind === "expense"), ...data.categories.filter((c) => c.kind === "income")]
  const totals = new Map<string, number>()
  for (const t of data.transactions) {
    if (!t.categoryId || monthKey(t.date) !== month) continue
    totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) + toMain(data, t.amount, accountById(data, t.accountId)?.currency ?? data.mainCurrency))
  }

  const [index] = useVimList({
    active,
    count: list.length,
    onDelete: (i) => store.commit((d) => remove(d, "categories", list[i]!.id), "category deleted · u to undo"),
    onKey: (ch, key, i) => {
      const c = list[i]
      if (ch === "n") return store.openForm(categoryForm(store, undefined, c?.kind))
      if (c && (ch === "e" || key.name === "return")) store.openForm(categoryForm(store, c))
    },
  })

  const w = Math.min(width - 2, 48)
  const rows: ({ header: string } | { i: number })[] = []
  let selectedRow = 0
  list.forEach((c, i) => {
    if (i === 0 || list[i - 1]!.kind !== c.kind) rows.push({ header: c.kind === "expense" ? "expenses" : "income" })
    if (i === index) selectedRow = rows.length
    rows.push({ i })
  })
  const bodyH = Math.max(1, height - 1)
  const start = windowStart(rows.length, selectedRow, bodyH)

  return (
    <box flexDirection="column" paddingLeft={1}>
      {!list.length ? <text fg={C.faint}> no categories · n to add one</text> : null}
      {rows.slice(start, start + bodyH).map((r) => {
        if ("header" in r)
          return (
            <text key={r.header} fg={C.dim} height={1}>
              {" " + fit(r.header, w - 15)}
              {rfit("this month", 14)}
            </text>
          )
        const c = list[r.i]!
        const on = active && r.i === index
        const total = totals.get(c.id) ?? 0
        return (
          <text key={c.id} height={1} bg={on ? C.sel : undefined} fg={C.text}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            <span fg={c.color}>● </span>
            {fit(c.name, w - 17)}
            <span fg={total ? C.dim : C.faint}>{rfit(total ? formatMinor(total) : "·", 14)}</span>
          </text>
        )
      })}
    </box>
  )
}
