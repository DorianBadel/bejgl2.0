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

/**
 * Parses an amount as a notification might print it: "120,50", "1 234.50", "1.234,50", "kr 89", "-12.00 €".
 * Letters, symbols and the sign are dropped; when both separators appear the last one is the decimal point.
 */
export function parseLooseAmount(input: string): number | null {
  let s = input.replace(/[^\d.,]/g, "")
  const dot = s.lastIndexOf(".")
  const comma = s.lastIndexOf(",")
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, "") : s.replace(/\./g, "")
  // a lone separator followed by exactly three digits is a thousands separator ("1.234", "1,234")
  else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "")
  return parseAmount(s)
}

const BY_SYMBOL: Record<string, Currency[]> = { "€": ["EUR"], eur: ["EUR"], $: ["USD"], "£": ["GBP"], kr: ["NOK", "SEK", "DKK"], "kr.": ["DKK"], nok: ["NOK"], sek: ["SEK"], dkk: ["DKK"], usd: ["USD"], gbp: ["GBP"] }

/**
 * The currency a notification names, as a code: "NOK", "kr", "€". "kr" is ambiguous, so `preferred`
 * (the account's currency, then those in use) settles it. Undefined when nothing is recognised.
 */
export function recogniseCurrency(text: string | undefined, preferred: Currency[] = []): Currency | undefined {
  const s = text?.trim().toLowerCase()
  if (!s) return undefined
  const candidates = BY_SYMBOL[s] ?? (/^[a-z]{3}$/.test(s) ? [s.toUpperCase()] : [])
  if (!candidates.length) return undefined
  return preferred.find((c) => candidates.includes(c)) ?? candidates[0]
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
