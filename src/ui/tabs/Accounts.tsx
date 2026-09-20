import { accountBalance, netWorth, remove } from "../../core/ledger"
import { CURRENCIES, formatMoney, toMain } from "../../core/money"
import type { Data } from "../../core/types"
import { accountForm, correctionForm, rateForm } from "../forms"
import { useStore, useVimList, type Store } from "../store"
import { C, fit, rfit } from "../theme"
import type { TabProps } from "./Home"

/** Pulls ECB reference rates. Purely optional: rates can always be typed in with `r`. */
async function fetchRates(store: Store) {
  const main = store.data.mainCurrency
  const wanted = CURRENCIES.filter((c) => c !== main)
  store.toast("fetching rates…")
  try {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${main}&to=${wanted.join(",")}`, { signal: AbortSignal.timeout(8000) })
    const body = (await res.json()) as { rates?: Record<string, number> }
    if (!body.rates) throw new Error("no rates in response")
    store.commit((d): Data => ({ ...d, rates: { ...d.rates, ...body.rates }, ratesUpdated: new Date().toISOString().slice(0, 10) }), "rates updated")
  } catch {
    store.toast("could not fetch rates · set one with r", "warn")
  }
}

export function Accounts({ active, width }: TabProps) {
  const store = useStore()
  const { data } = store
  const main = data.mainCurrency
  const [index] = useVimList({
    active,
    count: data.accounts.length,
    onDelete: (i) => store.commit((d) => remove(d, "accounts", d.accounts[i]!.id), "account deleted · u to undo"),
    onKey: (ch, key, i) => {
      if (ch === "n") return store.openForm(accountForm(store))
      if (ch === "r") return store.openForm(rateForm(store))
      if (ch === "R") return void fetchRates(store)
      const a = data.accounts[i]
      if (ch === "c") return data.accounts.length ? store.openForm(correctionForm(store, a)) : undefined
      if (a && (ch === "e" || key.name === "return")) store.openForm(accountForm(store, a))
    },
  })
  const w = Math.min(width - 2, 64)
  const nameW = w - 36
  const used = [...new Set(data.accounts.map((a) => a.currency))].filter((c) => c !== main)
  return (
    <box flexDirection="column" paddingLeft={1}>
      <text fg={C.dim} height={1}>
        {" " + fit("account", nameW + 1)}
        {rfit("balance", 17)}
        {rfit(`in ${main}`, 17)}
      </text>
      {data.accounts.map((a, i) => {
        const bal = accountBalance(data, a.id)
        const on = active && i === index
        return (
          <text key={a.id} height={1} bg={on ? C.sel : undefined} fg={C.text}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            {fit(a.name, nameW)}
            <span fg={C.faint}>{a.currency} </span>
            <span fg={bal < 0 ? C.expense : C.text}>{rfit(formatMoney(bal, a.currency), 13)}</span>
            <span fg={C.dim}>{rfit(formatMoney(toMain(data, bal, a.currency), main), 17)}</span>
          </text>
        )
      })}
      {!data.accounts.length ? <text fg={C.faint}> no accounts · n to add one</text> : null}
      <text fg={C.line} height={1}>
        {" " + "─".repeat(w - 1)}
      </text>
      <text fg={C.text} height={1}>
        {" " + fit("net worth", nameW + 18)}
        <b>{rfit(formatMoney(netWorth(data), main), 17)}</b>
      </text>
      <box height={1} />
      <text fg={C.dim}>
        {" rates  "}
        {(used.length ? used : ["NOK"]).map((c) => (
          <span key={c} fg={C.text}>
            1 {main} = {data.rates[c] ?? "?"} {c}
            {"   "}
          </span>
        ))}
        <span fg={C.faint}>{data.ratesUpdated ? `as of ${data.ratesUpdated}` : "defaults · R to fetch"}</span>
      </text>
    </box>
  )
}
