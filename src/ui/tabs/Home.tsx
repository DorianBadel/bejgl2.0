import { monthKey, monthLabel, today } from "../../core/dates"
import { accountBalance, categorySpend, monthTotals, monthTransactions, netWorth } from "../../core/ledger"
import { formatMinor, formatMoney, symbol, toMain } from "../../core/money"
import { Donut } from "../Donut"
import { useStore, useTween } from "../store"
import { C, bar, fit, rfit } from "../theme"
import { TxRow } from "./Transactions"

export interface TabProps {
  active: boolean
  width: number
  height: number
}

export function Home({ active, width, height }: TabProps) {
  const { data } = useStore()
  const month = monthKey(today())
  const main = data.mainCurrency
  const totals = monthTotals(data, month)
  const worth = useTween(netWorth(data))
  const income = useTween(totals.income)
  const expense = useTween(totals.expense)

  const wide = width >= 74
  const donutH = wide ? Math.min(15, height - 3) : Math.min(11, height - 14)
  const showDonut = donutH >= 7
  const donutW = donutH * 2
  const colW = wide ? width - donutW - 8 : width - 4

  const spend = categorySpend(data, month)
  const top = spend[0]?.total ?? 0
  const recent = monthTransactions(data, month)
  // fixed rows: worth 3 + month 2 + accounts header/gap 2
  let room = height - 7 - data.accounts.length - (wide || !showDonut ? 0 : donutH + 1)
  const catRows = Math.max(0, Math.min(spend.length, 5, room - 2))
  room -= catRows ? catRows + 2 : 0
  const recentRows = Math.max(0, Math.min(recent.length, 5, room - 2))

  const info = (
    <box flexDirection="column" width={colW}>
      <text fg={C.dim}>net worth</text>
      <text fg={C.text}>
        <b>{formatMinor(worth)}</b> <span fg={C.accent}>{symbol(main)}</span>
      </text>
      <box height={1} />
      <text fg={C.dim}>
        {monthLabel(month).split(" ")[0]} <span fg={C.income}>+{formatMinor(income)}</span> <span fg={C.expense}>−{formatMinor(expense)}</span>{" "}
        <span fg={C.faint}>= {formatMinor(income - expense)}</span>
      </text>
      <box height={1} />
      <text fg={C.dim}>accounts</text>
      {data.accounts.map((a) => {
        const bal = accountBalance(data, a.id)
        const foreign = a.currency !== main
        return (
          <text key={a.id} fg={C.text} height={1}>
            {fit(a.name, Math.min(16, colW - 30))}
            <span fg={bal < 0 ? C.expense : C.text}>{rfit(formatMoney(bal, a.currency), 16)}</span>
            {foreign && colW >= 50 ? <span fg={C.faint}>{rfit(`≈ ${formatMoney(toMain(data, bal, a.currency), main)}`, 16)}</span> : null}
          </text>
        )
      })}
      {catRows ? <box height={1} /> : null}
      {catRows ? <text fg={C.dim}>spent this month</text> : null}
      {spend.slice(0, catRows).map(({ category, total }) => (
        <text key={category?.id ?? "none"} fg={C.text} height={1}>
          {fit(category?.name ?? "Uncategorised", 14)}
          <span fg={category?.color ?? C.dim}>{fit(bar(top ? total / top : 0, Math.max(4, colW - 28)), Math.max(4, colW - 28))}</span>
          <span fg={C.dim}>{rfit(formatMinor(total), 12)}</span>
        </text>
      ))}
      {recentRows ? <box height={1} /> : null}
      {recentRows ? <text fg={C.dim}>latest</text> : null}
      {recent.slice(0, recentRows).map((t) => (
        <TxRow key={t.id} t={t} width={colW} selected={false} showDate />
      ))}
      {!data.transactions.length ? (
        <text fg={C.faint}>
          {"\n"}press <span fg={C.accent}>a</span> to log your first expense
        </text>
      ) : null}
    </box>
  )

  if (!showDonut) return <box padding={1}>{info}</box>
  return (
    <box flexDirection={wide ? "row" : "column"} paddingLeft={2} paddingTop={1} gap={wide ? 3 : 1} alignItems={wide ? "flex-start" : "center"}>
      <box flexDirection="column" alignItems="center" width={donutW}>
        <Donut width={donutW} height={donutH} paused={!active} />
        {wide ? <text fg={C.faint}>b e j g l</text> : null}
      </box>
      {info}
    </box>
  )
}
