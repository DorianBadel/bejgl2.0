import type { Currency, Data } from "./types"

export const CURRENCIES: Currency[] = ["EUR", "NOK", "USD", "SEK", "DKK", "GBP"]

const SYMBOLS: Record<string, string> = { EUR: "€", NOK: "kr", USD: "$", SEK: "kr", DKK: "kr", GBP: "£" }

export function symbol(cur: Currency): string {
  return SYMBOLS[cur] ?? cur
}

/**
 * Parses user input into minor units. Accepts "12", "12.5", "12,50" and simple
 * sums like "12+3.5-1". Returns null when invalid or not positive.
 */
export function parseAmount(input: string): number | null {
  const s = input.replace(/\s/g, "").replace(/,/g, ".")
  if (!/^\d*\.?\d+([+-]\d*\.?\d+)*$/.test(s)) return null
  let total = 0
  for (const m of s.matchAll(/([+-]?)(\d*\.?\d+)/g)) {
    const v = Math.round(parseFloat(m[2]!) * 100)
    total += m[1] === "-" ? -v : v
  }
  return total > 0 ? total : null
}

/** Parses a balance, which unlike an amount may be zero or negative: "1 234,50", "-89.7". Null when invalid. */
export function parseBalance(input: string): number | null {
  const s = input.replace(/\s/g, "").replace(",", ".").replace("−", "-")
  if (!/^-?(\d+\.?\d{0,2}|\.\d{1,2})$/.test(s)) return null
  return Math.round(parseFloat(s) * 100)
}

/** "1 234.50" — space-grouped, always two decimals. */
export function formatMinor(minor: number): string {
  const neg = minor < 0
  const abs = Math.abs(Math.round(minor))
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ")
  const frac = (abs % 100).toString().padStart(2, "0")
  return `${neg ? "-" : ""}${whole}.${frac}`
}

export function formatMoney(minor: number, cur: Currency): string {
  return `${formatMinor(minor)} ${symbol(cur)}`
}

/** Plain editable form of an amount: "12.50". */
export function minorToInput(minor: number): string {
  return (minor / 100).toFixed(2)
}

export function rateOf(data: Data, cur: Currency): number {
  if (cur === data.mainCurrency) return 1
  return data.rates[cur] ?? 1
}

export function convert(data: Data, minor: number, from: Currency, to: Currency): number {
  if (from === to) return minor
  return Math.round((minor / rateOf(data, from)) * rateOf(data, to))
}

export function toMain(data: Data, minor: number, from: Currency): number {
  return convert(data, minor, from, data.mainCurrency)
}
