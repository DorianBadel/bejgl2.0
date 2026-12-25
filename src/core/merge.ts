// Three-way merge of two devices' data against the last state they had in common.
// Records are matched by id, so both sides' additions, edits and deletions combine;
// only the same record changed differently on both sides is a real conflict.
import { emptyData } from "./ledger"
import type { Data } from "./types"

const COLLECTIONS = ["accounts", "categories", "transactions", "recurring", "people", "debts", "recurringDebts", "aliases", "merchants", "ignores"] as const

/** Stable JSON: key order must not make equal records look different. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  )
}

export const sameData = (a: unknown, b: unknown) => canonical(a) === canonical(b)

function mergeRecords<T extends { id: string }>(local: T[], remote: T[], base: T[]): { items: T[]; conflicts: number } {
  const R = new Map(remote.map((x) => [x.id, x]))
  const B = new Map(base.map((x) => [x.id, x]))
  const L = new Set(local.map((x) => x.id))
  const items: T[] = []
  let conflicts = 0
  for (const l of local) {
    const r = R.get(l.id)
    const b = B.get(l.id)
    if (r) {
      if (sameData(l, r) || sameData(r, b)) items.push(l)
      else if (sameData(l, b)) items.push(r)
      else {
        // changed on both sides: keep this device's version, which the user is looking at
        conflicts++
        items.push(l)
      }
    } else if (!b || !sameData(l, b)) items.push(l) // new here, or edited here after the other side deleted it
    // else: untouched here and deleted there, so it goes
  }
  for (const r of remote) {
    if (L.has(r.id)) continue
    const b = B.get(r.id)
    if (!b || !sameData(r, b)) items.push(r) // new there, or edited there after being deleted here
  }
  return { items, conflicts }
}

/** A plain value: whichever side changed it wins, and this device wins a tie. */
function mergeValue<T>(local: T, remote: T, base: T | undefined): T {
  return sameData(local, base) ? remote : local
}

export function merge3(local: Data, remote: Data, base: Data | null): { data: Data; conflicts: number } {
  const b = base ?? emptyData()
  const data: Data = { ...local }
  let conflicts = 0
  for (const key of COLLECTIONS) {
    const res = mergeRecords<{ id: string }>(local[key] ?? [], remote[key] ?? [], base ? (b[key] ?? []) : [])
    ;(data[key] as { id: string }[]) = res.items
    conflicts += res.conflicts
  }
  data.mainCurrency = mergeValue(local.mainCurrency, remote.mainCurrency, base ? b.mainCurrency : undefined)
  data.defaultAccountId = mergeValue(local.defaultAccountId, remote.defaultAccountId, base ? b.defaultAccountId : undefined)
  data.ratesUpdated = mergeValue(local.ratesUpdated, remote.ratesUpdated, base ? b.ratesUpdated : undefined)
  data.rates = {}
  for (const cur of new Set([...Object.keys(local.rates), ...Object.keys(remote.rates ?? {})])) {
    const value = mergeValue(local.rates[cur], remote.rates?.[cur], base ? b.rates[cur] : undefined) ?? local.rates[cur] ?? remote.rates[cur]
    if (value !== undefined) data.rates[cur] = value
  }
  return { data, conflicts }
}

/** Nothing of the user's own in it yet: a fresh install that only holds the starter accounts and categories. */
export function isPristine(d: Data): boolean {
  return !d.transactions.length && !d.recurring.length && !d.people.length && !d.debts.length && !d.recurringDebts?.length
}
