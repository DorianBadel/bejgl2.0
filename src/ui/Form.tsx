import { useKeyboard, useTerminalDimensions } from "@opentui/react"
import type { KeyEvent } from "@opentui/core"
import { useReducer, useRef } from "react"
import { dayLabel, addDays, parseDate, today } from "../core/dates"
import { looseMatch } from "../core/ledger"
import { parseAmount } from "../core/money"
import { editLine, lineOf, viewLine, type Line } from "./lineEdit"
import { charOf } from "./store"
import { C, fit, windowStart } from "./theme"

export interface Option {
  value: string
  label: string
  color?: string
  hint?: string
}

export type Values = Record<string, string>

export interface Field {
  key: string
  /** may depend on the fields above it, e.g. "Paid from" vs "Received in" */
  label: string | ((v: Values) => string)
  type: "text" | "amount" | "number" | "date" | "pick"
  initial?: string
  optional?: boolean
  placeholder?: string
  /** pick only; may depend on the fields above it */
  options?: Option[] | ((v: Values) => Option[])
  /** shown dimmed after the input, e.g. the currency */
  suffix?: (v: Values) => string
  hidden?: (v: Values) => boolean
}

export interface FormSpec {
  title: string
  accent?: string
  fields: Field[]
  /** Enter advances through the first `quick` fields and saves from any later one. Defaults to all but the last. */
  quick?: number
  /** index of the field that starts focused */
  focus?: number
  /** Lines shown under the fields, worked out from the values as they are typed. */
  preview?: (v: Values) => { text: string; color?: string }[]
  /** Return a string to reject with that message. */
  onSubmit: (v: Values) => string | void
}

interface PickState {
  query: string
  hi: number
  /**
   * The value picked, kept so that the pick stays on it when the options above change and reorder,
   * e.g. the currency when the account changes. Undefined while untouched with no initial: the pick
   * then follows the first option.
   */
  chosen?: string
}

function rank(options: Option[], query: string): Option[] {
  if (!query) return options
  const q = query.toLowerCase()
  // subsequence match, so "gro" and "grc" both find Groceries
  const hit = options.filter((o) => looseMatch(o.label, q))
  const score = (o: Option) => (o.label.toLowerCase().startsWith(q) ? 0 : o.label.toLowerCase().includes(q) ? 1 : 2)
  return hit.sort((a, b) => score(a) - score(b))
}

const labelOf = (f: Field, v: Values): string => (typeof f.label === "function" ? f.label(v) : f.label)

function validate(f: Field, value: string, label: string): string | null {
  if (f.type === "pick") return value ? null : `pick a ${label.toLowerCase()}`
  if (!value.trim()) return f.optional || f.type === "date" ? null : `${label.toLowerCase()} is required`
  if (f.type === "amount") return parseAmount(value) === null ? "enter an amount like 12.50" : null
  if (f.type === "number") return Number(value.replace(",", ".")) > 0 ? null : "enter a number above 0"
  if (f.type === "date") return parseDate(value) ? null : "try 14, 14.9, -2, y or 2026-09-14"
  return null
}

const MAX_OPTIONS = 6

export function Form({ spec, onClose }: { spec: FormSpec; onClose: () => void }) {
  const { width, height } = useTerminalDimensions()
  const accent = spec.accent ?? C.accent
  // Form state lives in a ref and is resolved at event time, so a burst of keys
  // (fast typing, paste, a laggy phone) never acts on a stale render.
  const st = useRef<{ texts: Record<string, Line>; picks: Record<string, PickState>; focus: number; error: string | null }>(null!)
  st.current ??= {
    texts: Object.fromEntries(spec.fields.map((f) => [f.key, lineOf(f.initial ?? "")])),
    // hi -1 = untouched: resolves to the initial option once the options are known
    picks: Object.fromEntries(spec.fields.filter((f) => f.type === "pick").map((f) => [f.key, { query: "", hi: -1 }])),
    focus: spec.focus ?? 0,
    error: null,
  }
  const [, redraw] = useReducer((n: number) => n + 1, 0)

  // values resolve top to bottom, since options and visibility may depend on earlier fields
  const resolve = () => {
    const s = st.current
    const values: Values = {}
    const shown: { field: Field; options: Option[]; label: string }[] = []
    for (const f of spec.fields) {
      if (f.hidden?.(values)) {
        values[f.key] = ""
        continue
      }
      let options: Option[] = []
      if (f.type === "pick") {
        const all = typeof f.options === "function" ? f.options(values) : (f.options ?? [])
        const p = s.picks[f.key]!
        options = rank(all, p.query)
        if (p.hi < 0) {
          const at = options.findIndex((o) => o.value === f.initial)
          p.hi = Math.max(0, at)
          if (at >= 0) p.chosen = f.initial
        } else if (!p.query && p.chosen !== undefined) {
          const at = options.findIndex((o) => o.value === p.chosen)
          if (at >= 0) p.hi = at
        }
        values[f.key] = options[Math.min(p.hi, options.length - 1)]?.value ?? ""
        if (p.query) p.chosen = values[f.key]
      } else values[f.key] = s.texts[f.key]?.text ?? ""
      shown.push({ field: f, options, label: labelOf(f, values) })
    }
    const at = Math.min(s.focus, shown.length - 1)
    return { values, shown, at, current: shown[at]!, quick: spec.quick ?? shown.length - 1 }
  }

  const submit = () => {
    const s = st.current
    const { values, shown } = resolve()
    for (let i = 0; i < shown.length; i++) {
      const problem = validate(shown[i]!.field, values[shown[i]!.field.key]!, shown[i]!.label)
      if (problem) {
        s.focus = i
        s.error = problem
        return
      }
    }
    const out = { ...values }
    for (const { field } of shown) if (field.type === "date") out[field.key] = parseDate(out[field.key]!)!
    const rejected = spec.onSubmit(out)
    if (rejected) s.error = rejected
    else onClose()
  }

  const onKey = (key: KeyEvent) => {
    const s = st.current
    const { values, shown, at, current, quick } = resolve()
    const f = current.field
    s.error = null
    if (key.name === "escape") return onClose()
    if (key.ctrl && key.name === "s") return submit()
    if (key.name === "return") {
      if (at >= quick || at === shown.length - 1) return submit()
      const problem = validate(f, values[f.key]!, current.label)
      if (problem) s.error = problem
      else s.focus = at + 1
      return
    }
    if (key.name === "tab") return void (s.focus = (at + (key.shift ? shown.length - 1 : 1)) % shown.length)

    const up = key.name === "up" || (key.ctrl && (key.name === "p" || key.name === "k"))
    const down = key.name === "down" || (key.ctrl && (key.name === "n" || key.name === "j"))
    const ch = charOf(key)
    if (f.type === "pick") {
      const p = s.picks[f.key]!
      const n = current.options.length
      if (up || down) {
        p.hi = n ? (Math.min(p.hi, n - 1) + (down ? 1 : n - 1)) % n : 0
        p.chosen = current.options[p.hi]?.value
      } else if (key.name === "backspace") Object.assign(p, { query: p.query.slice(0, -1), hi: 0 })
      else if (key.ctrl && key.name === "u") Object.assign(p, { query: "", hi: 0 })
      else if (ch) Object.assign(p, { query: p.query + ch, hi: 0 })
      return
    }
    const line = s.texts[f.key] ?? lineOf("")
    if (f.type === "date" && (up || down)) s.texts[f.key] = lineOf(addDays(parseDate(line.text) ?? today(), up ? 1 : -1))
    else s.texts[f.key] = editLine(line, key) ?? line
  }
  useKeyboard((key) => {
    onKey(key)
    redraw()
  })

  const { values, shown, at, current, quick } = resolve()
  const { texts, picks, error } = st.current

  const w = Math.min(54, width - 2)
  const labelW = Math.max(...shown.map((s) => s.label.length)) + 2
  const inner = w - 4 - labelW
  const listRows = current.field.type === "pick" ? Math.min(MAX_OPTIONS, Math.max(1, current.options.length)) : 0
  const preview = spec.preview?.(values) ?? []
  const h = shown.length + listRows + 5 + (preview.length ? preview.length + 1 : 0)
  const hint = at >= quick || at === shown.length - 1 ? "⏎ save" : "⏎ next"

  return (
    <box
      position="absolute"
      left={Math.max(0, Math.floor((width - w) / 2))}
      top={Math.max(0, Math.floor((height - h) / 3))}
      width={w}
      height={h}
      zIndex={10}
      border
      borderStyle="rounded"
      borderColor={accent}
      backgroundColor={C.panel}
      title={` ${spec.title} `}
      titleAlignment="left"
      paddingLeft={1}
      paddingRight={1}
      flexDirection="column"
    >
      {shown.map(({ field: f, options, label }, i) => {
        const focused = i === at
        const value = values[f.key]!
        // text fields show a movable caret; pick fields keep theirs at the end of the query
        let line: Line
        let color = C.text
        if (f.type === "pick") {
          const p = picks[f.key]!
          const chosen = options[Math.min(p.hi, options.length - 1)]
          if (focused && p.query) line = lineOf(p.query)
          else {
            line = lineOf(chosen?.label ?? "—")
            color = chosen?.color ?? C.text
          }
        } else line = texts[f.key] ?? lineOf(value)
        const placeholder = !line.text && !focused ? (f.placeholder ?? "") : ""
        const suffix = f.type === "date" ? (parseDate(value) ? dayLabel(parseDate(value)!) : "?") : (f.suffix?.(values) ?? "")
        const room = inner - (suffix ? suffix.length + 1 : 0) - 1
        const { before, after } = viewLine(line, room)
        return (
          <box key={f.key} flexDirection="column">
            <box flexDirection="row" height={1} backgroundColor={focused ? C.sel : C.panel}>
              <text fg={focused ? accent : C.dim}>{fit((focused ? "▌" : " ") + label, labelW + 1)}</text>
              <text fg={color}>
                {before}
                {focused ? <span fg={accent}>▏</span> : null}
                {after}
                <span fg={C.faint}>{placeholder}</span>
                {suffix ? <span fg={C.dim}> {suffix}</span> : null}
              </text>
            </box>
            {focused && f.type === "pick" ? <PickList options={options} hi={picks[f.key]!.hi} indent={labelW + 1} width={inner} accent={accent} /> : null}
          </box>
        )
      })}
      {preview.length ? <box height={1} /> : null}
      {preview.map((p, i) => (
        <text key={`preview-${i}`} height={1} fg={p.color ?? C.dim}>
          {fit("  " + p.text, w - 4)}
        </text>
      ))}
      <box height={1} />
      <text fg={error ? C.expense : C.faint} height={1}>
        {error ? `  ${error}` : fit(`  ${hint} · tab move · ^s save · esc cancel`, w - 4)}
      </text>
    </box>
  )
}

function PickList({ options, hi, indent, width, accent }: { options: Option[]; hi: number; indent: number; width: number; accent: string }) {
  if (!options.length) return <text fg={C.faint}>{" ".repeat(indent)}no match</text>
  const sel = Math.min(hi, options.length - 1)
  const start = windowStart(options.length, sel, MAX_OPTIONS)
  return (
    <box flexDirection="column">
      {options.slice(start, start + MAX_OPTIONS).map((o, i) => {
        const on = start + i === sel
        return (
          <text key={o.value} fg={on ? C.text : C.dim} height={1}>
            {" ".repeat(indent - 2)}
            <span fg={on ? accent : C.faint}>{on ? "› " : "  "}</span>
            <span fg={o.color ?? (on ? C.text : C.dim)}>● </span>
            {fit(o.label, Math.max(4, width - 4 - (o.hint?.length ?? 0)))}
            {o.hint ? <span fg={C.faint}>{o.hint}</span> : null}
          </text>
        )
      })}
    </box>
  )
}
