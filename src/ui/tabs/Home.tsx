import { useKeyboard } from "@opentui/react"
import { useEffect, useState } from "react"
import { monthKey, monthLabel, monthRange, shiftMonth, today } from "../../core/dates"
import { accountBalance, categorySpend, earliestMonth, monthLog, monthTotals, netWorth, pendingCount } from "../../core/ledger"
import { formatMinor, formatMoney, symbol, toMain } from "../../core/money"
import { Donut } from "../Donut"
import { charOf, useStore, useTween } from "../store"
import { C, bar, fit, rfit } from "../theme"
import { Trends, trendColumns, useGrow } from "./Trends"
import { LogRow } from "./Transactions"

export interface TabProps {
  active: boolean
  /** on screen, though not necessarily focused */
  visible: boolean
  width: number
  height: number
  /** ask the layout for a row of this tab's own, or give it back */
  setWide?: (wide: boolean) => void
}

/** Months between two month keys, inclusive: monthsBetween("2026-07", "2026-09") → 3. */
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1

export function Home({ active, visible, width, height, setWide }: TabProps) {
  const store = useStore()
  const now = monthKey(today())
  // l slides from the overview to the trends chart and h slides back; j/k walk the months while charting
  const [view, setView] = useState<"overview" | "trends">("overview")
  const [cursor, setCursor] = useState(now)
  const trends = view === "trends"
  // every month since the first transaction, at least a year, as many as the pane fits
  const wanted = Math.max(12, monthsBetween(earliestMonth(store.data) ?? now, now))
  const months = monthRange(now, trendColumns(width, wanted).count)
  const oldest = months[0]!

  useKeyboard((key) => {
    if (!active || store.modal) return
    const ch = charOf(key)
    if (!trends) {
      if (ch === "l" || key.name === "right") return (setCursor(now), setView("trends"))
      return
    }
    if (ch === "h" || key.name === "left") return setView("overview")
    if (ch === "j" || key.name === "down") return setCursor((m) => (m > oldest ? shiftMonth(m, -1) : m))
    if (ch === "k" || key.name === "up") return setCursor((m) => (m < now ? shiftMonth(m, 1) : m))
    if (ch === "T") return setCursor(now)
  })
  // the chart wants the whole width, so the tiling gives this pane a row of its own while it shows
  useEffect(() => setWide?.(trends), [trends])
  const grow = useGrow(trends && visible)

  if (trends) return <Trends months={months} cursor={cursor < oldest ? oldest : cursor} width={width} height={height} grow={grow} />
  return <Overview visible={visible} width={width} height={height} />
}

function Overview({ visible, width, height }: { visible: boolean; width: number; height: number }) {
  const { data } = useStore()
  const month = monthKey(today())
  const main = data.mainCurrency
  const totals = monthTotals(data, month)
  const worth = useTween(netWorth(data))
  const income = useTween(totals.income)
  const expense = useTween(totals.expense)

  const spend = categorySpend(data, month)
  const top = spend[0]?.total ?? 0
  const recent = monthLog(data, month)
  const toReview = pendingCount(data)
  // net worth 2 + gap + month 1 (+ review line) + gap + accounts header
  const summaryH = 6 + data.accounts.length + (toReview ? 1 : 0)
  const wanted = (spend.length ? Math.min(spend.length, 5) + 2 : 0) + (recent.length ? Math.min(recent.length, 5) + 2 : 0)

  // The donut sits beside the summary when the pane can spare the columns (leaving 28 for the text),
  // otherwise on top of it when it can spare the rows, as on a phone. Beside, it grows as tall as it
  // can without starving the full-width sections below, but never shorter than the summary next to it.
  const besideH = Math.min(15, height - 2, Math.floor((width - 33) / 2), Math.max(summaryH, height - 2 - wanted))
  const wide = besideH >= 6
  const donutH = wide ? besideH : Math.min(11, height - 14)
  const showDonut = donutH >= 6
  const donutW = donutH * 2
  const fullW = Math.min(width - (wide ? 2 : 4), 96)
  const colW = wide ? width - donutW - 5 : fullW
  const padTop = height > 14 ? 1 : 0
  const wordmark = wide && donutH >= 12

  const headH = !showDonut ? summaryH : wide ? Math.max(summaryH, donutH + (wordmark ? 1 : 0)) : donutH + 1 + summaryH
  let room = height - padTop - headH
  const catRows = Math.max(0, Math.min(spend.length, 5, room - 2))
  room -= catRows ? catRows + 2 : 0
  const recentRows = Math.max(0, Math.min(recent.length, 5, room - 2))
  const barW = Math.max(4, fullW - 28)

  const summary = (
    <box flexDirection="column" width={colW}>
      <text fg={C.dim}>net worth</text>
      <text fg={C.text}>
        <b>{formatMinor(worth)}</b> <span fg={C.accent}>{symbol(main)}</span>
      </text>
      <box height={1} />
      <text fg={C.dim} height={1}>
        {monthLabel(month).split(" ")[0]} <span fg={C.income}>+{formatMinor(income)}</span> <span fg={C.expense}>−{formatMinor(expense)}</span>{" "}
        {colW >= 44 ? <span fg={C.faint}>= {formatMinor(income - expense)}</span> : null}
      </text>
      {toReview ? (
        <text fg={C.warn} height={1}>
          ◌ {toReview} to review <span fg={C.faint}>· 2 then p</span>
        </text>
      ) : null}
      <box height={1} />
      <text fg={C.dim}>accounts</text>
      {data.accounts.map((a) => {
        const bal = accountBalance(data, a.id)
        const foreign = a.currency !== main
        return (
          <text key={a.id} fg={C.text} height={1}>
            {fit(a.name, Math.max(6, Math.min(16, colW - 16)))}
            <span fg={bal < 0 ? C.expense : C.text}>{rfit(formatMoney(bal, a.currency), 16)}</span>
            {foreign && colW >= 50 ? <span fg={C.faint}>{rfit(`≈ ${formatMoney(toMain(data, bal, a.currency), main)}`, 16)}</span> : null}
          </text>
        )
      })}
    </box>
  )

  // full width, under the donut and the summary
  const details = (
    <box flexDirection="column" width={fullW}>
      {catRows ? <box height={1} /> : null}
      {catRows ? <text fg={C.dim}>spent this month</text> : null}
      {spend.slice(0, catRows).map(({ category, total }) => (
        <text key={category?.id ?? "none"} fg={C.text} height={1}>
          {fit(category?.name ?? "Uncategorised", 16)}
          <span fg={category?.color ?? C.dim}>{fit(bar(top ? total / top : 0, barW), barW)}</span>
          <span fg={C.dim}>{rfit(formatMinor(total), 12)}</span>
        </text>
      ))}
      {recentRows ? <box height={1} /> : null}
      {recentRows ? <text fg={C.dim}>latest</text> : null}
      {recent.slice(0, recentRows).map((e) => (
        <LogRow key={e.id} entry={e} width={fullW} selected={false} showDate />
      ))}
      {!data.transactions.length ? (
        <text fg={C.faint}>
          {"\n"}press <span fg={C.accent}>a</span> to log your first expense
        </text>
      ) : null}
    </box>
  )

  const donut = showDonut ? (
    <box flexDirection="column" alignItems="center" width={wide ? donutW : fullW} flexShrink={0}>
      <Donut width={donutW} height={donutH} paused={!visible} />
      {wordmark ? <text fg={C.faint}>b e j g l</text> : null}
    </box>
  ) : null

  return (
    <box flexDirection="column" paddingLeft={wide ? 1 : 2} paddingTop={padTop}>
      <box flexDirection={wide ? "row" : "column"} gap={wide ? 2 : 1} height={headH} flexShrink={0}>
        {donut}
        {summary}
      </box>
      {details}
    </box>
  )
}
