import { useState } from "react"
import { dayLabel } from "../../core/dates"
import { accountById, personBalance, remove, reopenDebt } from "../../core/ledger"
import { formatMoney } from "../../core/money"
import { cadence, debtForm, personForm, settleForm } from "../forms"
import { useStore, useVimList } from "../store"
import { C, fit, rfit, windowStart } from "../theme"
import type { TabProps } from "./Home"

export function People({ active, width, height }: TabProps) {
  const store = useStore()
  const { data } = store
  const main = data.mainCurrency
  const [pane, setPane] = useState<"people" | "debts">("people")

  const [pIndex] = useVimList({
    active: active && pane === "people",
    count: data.people.length,
    onDelete: (i) => store.commit((d) => remove(d, "people", d.people[i]!.id), "person deleted · u to undo"),
    onKey: (ch, key, i) => {
      if (ch === "n") return store.openForm(personForm(store))
      const p = data.people[i]
      if (!p) return
      if (ch === "e") return store.openForm(personForm(store, p))
      if (ch === "l" || key.name === "return" || key.name === "right") return setPane("debts")
      // adding a debt is the common case, so it works from the people pane too
      if (ch === "o") return store.openForm(debtForm(store, p))
    },
  })
  const person = data.people[pIndex]
  // open debts first, newest first
  const debts = data.debts.filter((x) => x.personId === person?.id).sort((a, b) => Number(a.settled) - Number(b.settled) || (a.date < b.date ? 1 : -1))

  // repeating rules lead the list, then the debts themselves
  const rules = data.recurringDebts.filter((x) => x.personId === person?.id)
  const rows = rules.length + debts.length

  const [dIndex] = useVimList({
    active: active && pane === "debts",
    count: rows,
    onDelete: (i) =>
      i < rules.length
        ? store.commit((d) => remove(d, "recurringDebts", rules[i]!.id), "repeat stopped · booked debts stay")
        : store.commit((d) => remove(d, "debts", debts[i - rules.length]!.id), "debt deleted · u to undo"),
    onKey: (ch, key, i) => {
      if (ch === "h" || key.name === "escape" || key.name === "left") return setPane("people")
      if (!person) return
      if (ch === "n" || ch === "o") return store.openForm(debtForm(store, person))
      const rule = rules[i]
      if (rule) {
        if (ch === "e" || key.name === "return") return store.openForm(debtForm(store, person, undefined, rule))
        if (ch === "x") return store.toast("settle the booked debts below · dd stops the repeat", "warn")
        return
      }
      const debt = debts[i - rules.length]
      if (!debt) return
      if (ch === "e" || key.name === "return") return store.openForm(debtForm(store, person, debt))
      // settling asks where the money went; reopening just undoes that
      if (ch === "x") return debt.settled ? store.commit((d) => reopenDebt(d, debt.id), "reopened") : store.openForm(settleForm(store, person, debt))
    },
  })

  const narrow = width < 70
  const leftW = narrow ? width - 2 : width < 96 ? 26 : 30
  const rightW = narrow ? width - 2 : Math.min(60, width - leftW - 4)
  const bodyH = Math.max(1, height - 2)
  const owedToMe = data.people.reduce((s, p) => s + Math.max(0, personBalance(data, p.id)), 0)
  const iOwe = data.people.reduce((s, p) => s + Math.max(0, -personBalance(data, p.id)), 0)

  const pStart = windowStart(data.people.length, pIndex, bodyH)
  const left = (
    <box flexDirection="column" width={leftW}>
      <text fg={C.dim} height={narrow ? 1 : 2}>
        {" owed to you "}
        <span fg={C.income}>{formatMoney(owedToMe, main)}</span>
        {narrow ? "" : "\n"}
        {" you owe "}
        <span fg={C.expense}>{formatMoney(iOwe, main)}</span>
      </text>
      {!data.people.length ? <text fg={C.faint}> nobody yet · n to add a person</text> : null}
      {data.people.slice(pStart, pStart + bodyH).map((p, n) => {
        const i = pStart + n
        const bal = personBalance(data, p.id)
        const on = active && i === pIndex
        return (
          <text key={p.id} height={1} bg={on ? C.sel : undefined} fg={C.text}>
            <span fg={on ? (pane === "people" ? C.accent : C.faint) : C.bg}>{on ? "▌" : " "}</span>
            {fit(p.name, leftW - 16)}
            <span fg={bal > 0 ? C.income : bal < 0 ? C.expense : C.faint}>{rfit(bal ? formatMoney(Math.abs(bal), main) : "even", 14)}</span>
          </text>
        )
      })}
    </box>
  )

  const dStart = windowStart(rows, dIndex, bodyH)
  const right = (
    <box flexDirection="column" width={rightW}>
      <text fg={C.dim} height={1}>
        {person ? ` ${person.name}` : ""}
      </text>
      {!narrow ? <box height={1} /> : null}
      {person && !rows ? <text fg={C.faint}> no debts · o to add one</text> : null}
      {rules.slice(dStart, dStart + bodyH).map((r, n) => {
        const on = active && pane === "debts" && dStart + n === dIndex
        const tone = r.direction === "they_owe" ? C.income : C.expense
        return (
          <text key={r.id} height={1} bg={on ? C.sel : undefined} fg={C.dim}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            <span fg={tone}>↻ </span>
            {fit(`${r.note || (r.direction === "they_owe" ? "owes you" : "you owe")} · ${cadence(r.freq, r.interval)}`, rightW - 32)}
            <span fg={C.faint}>{fit("→ " + dayLabel(r.nextDate), 13)}</span>
            <span fg={tone}>{rfit(formatMoney(r.amount, r.currency), 14)}</span>
          </text>
        )
      })}
      {debts.slice(Math.max(0, dStart - rules.length), Math.max(0, dStart + bodyH - rules.length)).map((x, n) => {
        const i = Math.max(0, dStart - rules.length) + n + rules.length
        const on = active && pane === "debts" && i === dIndex
        const tone = x.settled ? C.faint : x.direction === "they_owe" ? C.income : C.expense
        // which accounts the money moved through: "Bank", "Bank → Cash", or "→ Cash"
        const via = [accountById(data, x.accountId)?.name, x.settled && x.settledAccountId ? `→ ${accountById(data, x.settledAccountId)?.name ?? "?"}` : ""].filter(Boolean).join(" ")
        return (
          <text key={x.id} height={1} bg={on ? C.sel : undefined} fg={x.settled ? C.faint : C.text}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            <span fg={tone}>{x.settled ? "✓ " : x.direction === "they_owe" ? "← " : "→ "}</span>
            {fit((x.note || (x.direction === "they_owe" ? "owes you" : "you owe")) + (x.recurringId ? " ↻" : "") + (via ? ` · ${via}` : ""), rightW - 32)}
            <span fg={C.faint}>{fit(dayLabel(x.date), 13)}</span>
            <span fg={tone}>{rfit(formatMoney(x.amount, x.currency), 14)}</span>
          </text>
        )
      })}
    </box>
  )

  if (narrow) return <box paddingLeft={1}>{pane === "people" ? left : right}</box>
  return (
    <box flexDirection="row" paddingLeft={1} gap={2}>
      {left}
      {right}
    </box>
  )
}
