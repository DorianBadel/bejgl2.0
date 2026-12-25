import { accountById, categoryById, remove } from "../../core/ledger"
import { CURRENCIES } from "../../core/money"
import {
  aliasForm, defaultAccountForm, fetchRates, ignoreForm, intakeTestForm, mainCurrencyForm, merchantForm, rateForm, syncForm,
} from "../forms"
import { useStore, useVimList } from "../store"
import { C, fit, windowStart } from "../theme"
import type { TabProps } from "./Home"

type Section = "general" | "rates" | "aliases" | "merchants" | "ignores" | "test"

interface Item {
  section: Section
  label: string
  value: string
  color?: string
  /** e / enter */
  open: () => void
  /** dd */
  del?: () => void
}

type Row = { header: string; note?: string } | { i: number }

const NEW = "+ new…"

/** 0.08695652174 reads as 0.0869565 */
export const showRate = (r: number) => String(Number(r.toPrecision(6)))

/**
 * Settings: how payment notifications are read (names that mean an account, merchants that mean a
 * category, what to ignore, and a box to try it out), plus totals, default account, rates and sync.
 * Everything but the sync settings lives in the data file and syncs; the sync settings are this device's.
 */
export function Settings({ active, width, height }: TabProps) {
  const store = useStore()
  const { data, sync } = store
  const main = data.mainCurrency
  const items: Item[] = []
  const add = (section: Section) => () => {
    if (section === "aliases") return data.accounts.length ? store.openForm(aliasForm(store)) : store.toast("add an account first", "warn")
    if (section === "merchants") return data.categories.length ? store.openForm(merchantForm(store)) : store.toast("add a category first", "warn")
    if (section === "ignores") return store.openForm(ignoreForm(store))
    if (section === "rates") return store.openForm(rateForm(store))
    if (section === "test") return store.openForm(intakeTestForm(store))
  }

  const defaultAccount = accountById(data, data.defaultAccountId)
  items.push(
    { section: "general", label: "Totals in", value: main, open: () => store.openForm(mainCurrencyForm(store)) },
    { section: "general", label: "New entries on", value: defaultAccount?.name ?? "the one used last", color: defaultAccount ? C.text : C.dim, open: () => store.openForm(defaultAccountForm(store)) },
    { section: "general", label: "Sync", value: sync.config?.url ?? "off", color: sync.config ? C.text : C.dim, open: () => store.openForm(syncForm(store)) },
  )
  if (sync.config) {
    const on = sync.config.auto !== false
    items.push({ section: "general", label: "Background sync", value: on ? "on · start, changes, quit" : "off · S syncs", color: on ? C.text : C.dim, open: () => sync.setAuto(!on) })
  }

  for (const c of CURRENCIES.filter((c) => c !== main))
    items.push({ section: "rates", label: `1 ${main} =`, value: data.rates[c] ? `${showRate(data.rates[c])} ${c}` : `? ${c}`, color: data.rates[c] ? C.text : C.faint, open: () => store.openForm(rateForm(store, c)) })

  for (const x of data.aliases)
    items.push({
      section: "aliases", label: x.name, value: `→ ${accountById(data, x.accountId)?.name ?? "?"}`,
      open: () => store.openForm(aliasForm(store, x)),
      del: () => store.commit((d) => remove(d, "aliases", x.id), `"${x.name}" removed · u to undo`),
    })
  items.push({ section: "aliases", label: NEW, value: "", color: C.faint, open: add("aliases") })

  for (const m of [...data.merchants].sort((a, b) => a.keyword.localeCompare(b.keyword))) {
    const cat = categoryById(data, m.categoryId)
    items.push({
      section: "merchants", label: m.keyword,
      value: [`→ ${cat?.name ?? "?"}`, m.note ? `"${m.note}"` : "", m.autoConfirm ? "✓ auto" : ""].filter(Boolean).join("  "),
      color: cat?.color,
      open: () => store.openForm(merchantForm(store, m)),
      del: () => store.commit((d) => remove(d, "merchants", m.id), `"${m.keyword}" removed · u to undo`),
    })
  }
  items.push({ section: "merchants", label: NEW, value: "", color: C.faint, open: add("merchants") })

  for (const x of data.ignores)
    items.push({
      section: "ignores", label: x.keyword, value: "dropped", color: C.dim,
      open: () => store.openForm(ignoreForm(store, x)),
      del: () => store.commit((d) => remove(d, "ignores", x.id), `no longer ignoring "${x.keyword}" · u to undo`),
    })
  items.push({ section: "ignores", label: NEW, value: "", color: C.faint, open: add("ignores") })

  items.push({ section: "test", label: "Notification", value: "⏎ or T to try one out", color: C.dim, open: add("test") })

  const [index] = useVimList({
    active,
    count: items.length,
    page: Math.floor(height / 2),
    onDelete: (i) => {
      const it = items[i]!
      if (it.del) it.del()
      else store.toast(it.section === "rates" ? "rates stay · type another with e" : "nothing to delete here", "warn")
    },
    onKey: (ch, key, i) => {
      const it = items[i]
      if (ch === "T") return add("test")()
      if (ch === "R") return void fetchRates(store)
      if (ch === "n" && it) return add(it.section === "general" ? "aliases" : it.section)()
      if (it && (ch === "e" || key.name === "return")) it.open()
    },
  })

  const HEADERS: Record<Section, [string, string?]> = {
    general: ["general"],
    rates: ["exchange rates", data.ratesUpdated ? `as of ${data.ratesUpdated} · R fetch` : "defaults · R fetch"],
    aliases: ["notification names", "account text that means one of yours"],
    merchants: ["merchants", "note text that means a category · longest wins"],
    ignores: ["ignore", "notifications that book nothing"],
    test: ["test"],
  }
  const rows: Row[] = []
  let selectedRow = 0
  items.forEach((it, i) => {
    if (i === 0 || items[i - 1]!.section !== it.section) {
      if (i > 0) rows.push({ header: "" })
      const [header, note] = HEADERS[it.section]
      rows.push({ header, note })
    }
    if (i === index) selectedRow = rows.length
    rows.push({ i })
  })

  const w = Math.min(width - 2, 72)
  const labelW = Math.min(20, Math.max(12, Math.floor(w * 0.34)))
  const bodyH = Math.max(1, height)
  const start = windowStart(rows.length, selectedRow, bodyH)

  return (
    <box flexDirection="column" paddingLeft={1}>
      {rows.slice(start, start + bodyH).map((r, n) => {
        if ("header" in r)
          return (
            <text key={`h${start + n}`} height={1} fg={C.dim}>
              {" " + r.header}
              {r.note ? <span fg={C.faint}>{fit(`  ${r.note}`, Math.max(0, w - r.header.length - 1))}</span> : null}
            </text>
          )
        const it = items[r.i]!
        const on = active && r.i === index
        const isNew = it.label === NEW
        return (
          <text key={`${it.section}${r.i}`} height={1} bg={on ? C.sel : undefined} fg={C.text}>
            <span fg={on ? C.accent : C.bg}>{on ? "▌" : " "}</span>
            <span fg={isNew ? C.faint : C.text}>{fit(it.label, labelW)}</span>
            <span fg={it.color ?? C.text}>{fit(it.value, Math.max(0, w - labelW - 1))}</span>
          </text>
        )
      })}
    </box>
  )
}
