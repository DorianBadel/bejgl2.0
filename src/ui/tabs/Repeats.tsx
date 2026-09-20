import { dayLabel } from "../../core/dates"
import { accountById, categoryById, personById, remove } from "../../core/ledger"
import { formatMoney } from "../../core/money"
import type { Recurring, RecurringDebt } from "../../core/types"
import { FREQ_LABEL, debtForm, recurringForm } from "../forms"
import { useStore, useVimList } from "../store"
import { C, fit, rfit, windowStart } from "../theme"
import type { TabProps } from "./Home"

// repeating transactions and repeating debts share the list, soonest first
type Item = { kind: "tx"; r: Recurring } | { kind: "debt"; r: RecurringDebt }

export function Repeats({ active, width, height }: TabProps) {
  const store = useStore()
  const { data } = store
  const list: Item[] = [...data.recurring.map((r): Item => ({ kind: "tx", r })), ...data.recurringDebts.map((r): Item => ({ kind: "debt", r }))].sort((a, b) =>
    a.r.nextDate < b.r.nextDate ? -1 : 1,
  )
  const [index] = useVimList({
    active,
    count: list.length,
    onDelete: (i) => {
      const it = list[i]!
      store.commit((d) => remove(d, it.kind === "tx" ? "recurring" : "recurringDebts", it.r.id), "repeat deleted · booked entries stay")
    },
    onKey: (ch, key, i) => {
      if (ch === "n") return store.openForm(recurringForm(store))
      const it = list[i]
      if (!it || !(ch === "e" || key.name === "return")) return
      if (it.kind === "tx") return store.openForm(recurringForm(store, it.r))
      const person = personById(data, it.r.personId)
      if (person) store.openForm(debtForm(store, person, undefined, it.r))
    },
  })
  const w = Math.min(width - 2, 90)
  const titleW = Math.max(10, w - 48)
  const bodyH = Math.max(1, height - 1)
  const start = windowStart(list.length, index, bodyH)
  return (
    <box flexDirection="column" paddingLeft={1}>
      <text fg={C.dim} height={1}>
        {" " + fit("repeat", titleW + 2)}
        {fit("every", 12)}
        {fit("next", 14)}
        {rfit("amount", 15)}
      </text>
      {!list.length ? <text fg={C.faint}> no repeats · n for rent, salary… · debts repeat from the people tab</text> : null}
      {list.slice(start, start + bodyH).map((it, n) => {
        const on = active && start + n === index
        const { r } = it
        const every = r.interval === 1 ? FREQ_LABEL[r.freq][0] : `${r.interval} ${FREQ_LABEL[r.freq][1]}`
        let title: string
        let dot: string
        let tone: string
        let amount: string
        if (it.kind === "tx") {
          const account = accountById(data, it.r.accountId)
          const category = categoryById(data, it.r.categoryId)
          title = it.r.note || (it.r.type === "transfer" ? `${account?.name} → ${accountById(data, it.r.toAccountId)?.name}` : (category?.name ?? it.r.type))
          dot = it.r.type === "transfer" ? C.transfer : (category?.color ?? C.dim)
          tone = it.r.type === "income" ? C.income : it.r.type === "expense" ? C.expense : C.transfer
          amount = (it.r.type === "income" ? "+" : it.r.type === "expense" ? "−" : "") + formatMoney(it.r.amount, account?.currency ?? data.mainCurrency)
        } else {
          const name = personById(data, it.r.personId)?.name ?? "?"
          title = `${it.r.direction === "they_owe" ? `${name} owes you` : `you owe ${name}`}${it.r.note ? ` · ${it.r.note}` : ""}`
          tone = dot = it.r.direction === "they_owe" ? C.income : C.expense
          amount = formatMoney(it.r.amount, it.r.currency)
        }
        return (
          <text key={r.id} height={1} bg={on ? C.sel : undefined} fg={C.text}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            <span fg={dot}>{it.kind === "debt" ? "⇄ " : "↻ "}</span>
            {fit(title, titleW)}
            <span fg={C.dim}>{fit(every, 12)}</span>
            <span fg={C.dim}>{fit(dayLabel(r.nextDate), 14)}</span>
            <span fg={tone}>{rfit(amount, 15)}</span>
          </text>
        )
      })}
    </box>
  )
}
