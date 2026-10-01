import { useEffect, useState } from "react"
import { monthLabel, monthShort } from "../../core/dates"
import { categorySpend, monthSeries } from "../../core/ledger"
import { formatMinor, symbol } from "../../core/money"
import { useStore, useTween } from "../store"
import { C, bar, fit, rfit } from "../theme"

/** Eases 0 → 1 over `ms` each time `on` turns true, so the bars grow in rather than appear. */
export function useGrow(on: boolean, ms = 600): number {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!on) return void setT(0)
    const start = Date.now()
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / ms)
      setT(1 - Math.pow(1 - p, 3))
      if (p >= 1) clearInterval(id)
    }, 33)
    return () => clearInterval(id)
  }, [on, ms])
  return on ? t : 0
}

/** "1.2k", "850": a short axis label for a minor-unit amount. */
function short(minor: number): string {
  const v = minor / 100
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  if (v >= 10_000) return `${Math.round(v / 1000)}k`
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`
  return String(Math.round(v))
}

const EIGHTHS = "▁▂▃▄▅▆▇"
/** The cell at `row` (0 = bottom) of a bar that is `h8` eighths tall. */
function cell(h8: number, row: number): string {
  const lvl = h8 - row * 8
  return lvl >= 8 ? "█" : lvl <= 0 ? " " : EIGHTHS[lvl - 1]!
}

const AXIS_W = 8

/** How many of the `wanted` months fit a pane `width` cells wide, and how wide each month's column gets. */
export function trendColumns(width: number, wanted: number): { count: number; colW: number } {
  const room = width - AXIS_W - 2
  // a column is a gap, an income bar and an expense bar; the bars widen when the pane allows it
  const count = Math.max(3, Math.min(wanted, Math.floor(room / 5)))
  const colW = Math.min(9, Math.max(3, Math.floor(room / count)))
  return { count, colW }
}

export function Trends({ months, cursor, width, height, grow }: { months: string[]; cursor: string; width: number; height: number; grow: number }) {
  const { data } = useStore()
  const main = data.mainCurrency
  const series = monthSeries(data, months)
  const sel = series.find((s) => s.month === cursor) ?? series[series.length - 1]!
  const income = useTween(sel.income)
  const expense = useTween(sel.expense)
  const max = Math.max(1, ...series.flatMap((s) => [s.income, s.expense]))
  const withData = series.filter((s) => s.income || s.expense)
  const avg = withData.length ? Math.round(withData.reduce((s, x) => s + x.expense, 0) / withData.length) : 0

  const { colW } = trendColumns(width, months.length)
  const barW = Math.max(1, Math.min(3, Math.floor((colW - 1) / 2)))
  const chartW = colW * months.length

  // header 2 · chart · axis 1 · labels 1 · optional details (gap, title, up to 3 rows)
  const spend = categorySpend(data, sel.month).slice(0, 3)
  const detailsH = height >= 17 && spend.length ? spend.length + 2 : 0
  const padTop = height > 14 ? 1 : 0
  const chartH = Math.max(3, height - padTop - 4 - detailsH)
  const h8 = (v: number) => Math.round((v / max) * chartH * 8 * grow)
  const isTick = (row: number) => row === chartH - 1 || row === Math.floor((chartH - 1) / 2)
  const tickLabel = (row: number) => (row === chartH - 1 ? short(max) : short(max / 2))
  // the average expense draws as a faint dotted line through the gaps between the bars
  const avgRow = avg ? Math.min(chartH - 1, Math.floor((avg / max) * chartH)) : -1
  const detailW = Math.max(4, Math.min(40, width - 32))

  const rows = []
  for (let row = chartH - 1; row >= 0; row--) {
    const dot = row === avgRow ? "·" : " "
    rows.push(
      <text key={row} height={1}>
        <span fg={C.faint}>{rfit(isTick(row) ? tickLabel(row) : "", AXIS_W - 1) + (isTick(row) ? "┤" : "│")}</span>
        {series.map((s) => {
          const on = s.month === cursor
          return (
            <span key={s.month} bg={on ? C.sel : undefined}>
              <span fg={C.faint}>{dot}</span>
              <span fg={on ? C.income : C.income + "aa"}>{cell(h8(s.income), row).repeat(barW)}</span>
              <span fg={on ? C.expense : C.expense + "aa"}>{cell(h8(s.expense), row).repeat(barW)}</span>
              <span fg={C.faint}>{dot.repeat(Math.max(0, colW - 1 - 2 * barW))}</span>
            </span>
          )
        })}
      </text>,
    )
  }

  const net = income - expense
  return (
    <box flexDirection="column" paddingLeft={1} paddingTop={padTop}>
      <text height={1} fg={C.dim}>
        {"trends · "}
        <span fg={C.text}>
          <b>{monthLabel(sel.month)}</b>
        </span>
        <span fg={C.faint}>{width > 70 ? "   ‹ j · k ›   h back" : ""}</span>
      </text>
      <text height={1} fg={C.dim}>
        <span fg={C.income}>+{formatMinor(income)}</span> <span fg={C.expense}>−{formatMinor(expense)}</span>{" "}
        <span fg={net < 0 ? C.expense : C.faint}>
          = {net < 0 ? "−" : ""}
          {formatMinor(Math.abs(net))}
        </span>
        <span fg={C.faint}>{avg && width > 60 ? `   avg −${formatMinor(avg)} ${symbol(main)} / month` : ""}</span>
      </text>
      {rows}
      <text height={1} fg={C.faint}>
        {rfit("0", AXIS_W - 1) + "└" + "─".repeat(chartW)}
      </text>
      <text height={1}>
        {" ".repeat(AXIS_W)}
        {series.map((s) => {
          const on = s.month === cursor
          const jan = s.month.endsWith("-01")
          const label = colW >= 8 && jan ? `${monthShort(s.month)} '${s.month.slice(2, 4)}` : monthShort(s.month)
          return (
            <span key={s.month} fg={on ? C.text : jan ? C.dim : C.faint} bg={on ? C.sel : undefined}>
              {fit(label, colW)}
            </span>
          )
        })}
      </text>
      {detailsH ? <box height={1} /> : null}
      {detailsH ? <text fg={C.dim}>spent in {monthShort(sel.month).toLowerCase()}</text> : null}
      {detailsH
        ? spend.map(({ category, total }) => (
            <text key={category?.id ?? "none"} fg={C.text} height={1}>
              {fit(category?.name ?? "Uncategorised", 16)}
              <span fg={category?.color ?? C.dim}>{fit(bar(total / spend[0]!.total, detailW), detailW)}</span>
              <span fg={C.dim}>{rfit(formatMinor(total), 12)}</span>
            </text>
          ))
        : null}
    </box>
  )
}
