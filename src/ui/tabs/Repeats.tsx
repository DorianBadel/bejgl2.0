import { dayLabel } from "../../core/dates"
import { accountById, categoryById, remove } from "../../core/ledger"
import { formatMoney } from "../../core/money"
import { FREQ_LABEL, recurringForm } from "../forms"
import { useStore, useVimList } from "../store"
import { C, fit, rfit, windowStart } from "../theme"
import type { TabProps } from "./Home"

export function Repeats({ active, width, height }: TabProps) {
  const store = useStore()
  const { data } = store
  const list = [...data.recurring].sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1))
  const [index] = useVimList({
    active,
    count: list.length,
    onDelete: (i) => store.commit((d) => remove(d, "recurring", list[i]!.id), "repeat deleted · booked entries stay"),
    onKey: (ch, key, i) => {
      if (ch === "n") return store.openForm(recurringForm(store))
      const r = list[i]
      if (r && (ch === "e" || key.name === "return")) store.openForm(recurringForm(store, r))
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
      {!list.length ? <text fg={C.faint}> no repeats · n to add rent, salary, subscriptions…</text> : null}
      {list.slice(start, start + bodyH).map((r, n) => {
        const i = start + n
        const on = active && i === index
        const account = accountById(data, r.accountId)
        const category = categoryById(data, r.categoryId)
        const title = r.note || (r.type === "transfer" ? `${account?.name} → ${accountById(data, r.toAccountId)?.name}` : (category?.name ?? r.type))
        const every = r.interval === 1 ? FREQ_LABEL[r.freq][0] : `${r.interval} ${FREQ_LABEL[r.freq][1]}`
        const tone = r.type === "income" ? C.income : r.type === "expense" ? C.expense : C.transfer
        return (
          <text key={r.id} height={1} bg={on ? C.sel : undefined} fg={C.text}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            <span fg={r.type === "transfer" ? C.transfer : (category?.color ?? C.dim)}>↻ </span>
            {fit(title, titleW)}
            <span fg={C.dim}>{fit(every, 12)}</span>
            <span fg={C.dim}>{fit(dayLabel(r.nextDate), 14)}</span>
            <span fg={tone}>{rfit((r.type === "income" ? "+" : r.type === "expense" ? "−" : "") + formatMoney(r.amount, account?.currency ?? data.mainCurrency), 15)}</span>
          </text>
        )
      })}
    </box>
  )
}
