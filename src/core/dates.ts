import type { Freq } from "./types"

const pad = (n: number) => n.toString().padStart(2, "0")

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function fromISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number)
  return new Date(y!, m! - 1, d!)
}

export function today(): string {
  return toISO(new Date())
}

export function addDays(iso: string, n: number): string {
  const d = fromISO(iso)
  d.setDate(d.getDate() + n)
  return toISO(d)
}

/** Adds months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, n: number, anchorDay?: number): string {
  const d = fromISO(iso)
  const day = anchorDay ?? d.getDate()
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  first.setDate(Math.min(day, last))
  return toISO(first)
}

export function nextOccurrence(iso: string, freq: Freq, interval: number, anchorDay: number): string {
  switch (freq) {
    case "daily":
      return addDays(iso, interval)
    case "weekly":
      return addDays(iso, 7 * interval)
    case "monthly":
      return addMonths(iso, interval, anchorDay)
    case "yearly":
      return addMonths(iso, 12 * interval, anchorDay)
  }
}

/** "2026-09" */
export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export function shiftMonth(key: string, n: number): string {
  return addMonths(`${key}-01`, n).slice(0, 7)
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number)
  return `${MONTHS[m! - 1]} ${y}`
}

/** "Today", "Yesterday" or "Mon 14 Sep" */
export function dayLabel(iso: string): string {
  const t = today()
  if (iso === t) return "Today"
  if (iso === addDays(t, -1)) return "Yesterday"
  if (iso === addDays(t, 1)) return "Tomorrow"
  const d = fromISO(iso)
  const base = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]!.slice(0, 3)}`
  return d.getFullYear() === new Date().getFullYear() ? base : `${base} ${d.getFullYear()}`
}

/**
 * Parses quick date input relative to `base`:
 * "" / "t" today, "y" yesterday, "-3" / "+2" day offsets,
 * "14" day of current month, "14.9" / "14/9" day+month, "2026-09-14" full.
 */
export function parseDate(input: string, base: string = today()): string | null {
  const s = input.trim().toLowerCase()
  if (s === "" || s === "t" || s === "today") return base
  if (s === "y" || s === "yesterday") return addDays(base, -1)
  if (/^[+-]\d+$/.test(s)) return addDays(base, parseInt(s, 10))
  const b = fromISO(base)
  let y = b.getFullYear()
  let m = b.getMonth() + 1
  let d: number
  let match: RegExpMatchArray | null
  if ((match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    y = +match[1]!
    m = +match[2]!
    d = +match[3]!
  } else if ((match = s.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\.?$/))) {
    d = +match[1]!
    m = +match[2]!
    if (match[3]) y = match[3].length === 2 ? 2000 + +match[3] : +match[3]
  } else if ((match = s.match(/^(\d{1,2})\.?$/))) {
    d = +match[1]!
  } else return null
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
  return toISO(date)
}

/** The `n` month keys ending at `end`, oldest first: monthRange("2026-09", 3) → ["2026-07", "2026-08", "2026-09"]. */
export function monthRange(end: string, n: number): string[] {
  return Array.from({ length: Math.max(0, n) }, (_, i) => shiftMonth(end, i - n + 1))
}

/** "Sep" */
export function monthShort(key: string): string {
  return MONTHS[Number(key.slice(5, 7)) - 1]!.slice(0, 3)
}
