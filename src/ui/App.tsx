import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react"
import { useEffect, useMemo, useRef, useState } from "react"
import type { SyncConfig } from "../core/sync"
import type { Data } from "../core/types"
import { Form, type FormSpec } from "./Form"
import { transferForm, txForm } from "./forms"
import { StoreContext, charOf, useStoreState, type Store } from "./store"
import { Accounts } from "./tabs/Accounts"
import { Categories } from "./tabs/Categories"
import { Home } from "./tabs/Home"
import { People } from "./tabs/People"
import { Repeats } from "./tabs/Repeats"
import { Settings } from "./tabs/Settings"
import { Transactions } from "./tabs/Transactions"
import { C, fit } from "./theme"
import { firstVisible, flow, tile } from "./tiling"

// minW: the narrowest a pane stays readable, border included. Wider terminals tile several panes.
const TABS = [
  { name: "home", view: Home, minW: 52, hints: "l trends · h overview · j/k month · T now" },
  { name: "log", view: Transactions, minW: 56, hints: "h/l month · / find · p review · e edit · y again · dd del" },
  { name: "accounts", view: Accounts, minW: 52, hints: "n new · e edit · c correct balance · r rate · R fetch" },
  { name: "categories", view: Categories, minW: 36, hints: "n new · e edit · dd del" },
  { name: "repeats", view: Repeats, minW: 60, hints: "n new · e edit · dd del" },
  { name: "people", view: People, minW: 44, hints: "n person · o debt · l open · h back · x settle · dd del" },
  { name: "settings", view: Settings, minW: 52, hints: "e edit · n new · dd del · T test a notification · R fetch rates" },
]

const HELP: [string, string][] = [
  ["a  i  t", "add expense · income · transfer"],
  ["1-7  tab", "switch tab"],
  ["j k  gg G", "move · top · bottom"],
  ["^d ^u", "half page down · up"],
  ["n  e  dd", "new · edit · delete"],
  ["u  ^r", "undo · redo"],
  ["S", "sync now"],
  ["h l", "prev · next month (log)"],
  ["l  h  j k", "trends · overview · month (home)"],
  ["/  y  p", "find · same again today · next to review (log)"],
  ["o  x", "add debt · settle (people)"],
  ["c", "correct a balance (accounts)"],
  ["r  R", "set · fetch rates (accounts)"],
  ["T", "test a notification (settings)"],
  ["", ""],
  ["in forms", ""],
  ["⏎", "next field, then save"],
  ["tab  ⇧tab", "move between fields"],
  ["type", "filter lists · ↑↓ or ^n ^p choose"],
  ["amount", "12.5 · 12,50 · 8+4.20"],
  ["date", "14 · 14.9 · -2 · y · ↑↓ by day"],
  ["^s  esc", "save now · cancel"],
]

const SYNC_LABEL = { off: "", synced: "✓ synced", syncing: "⇅ syncing", pending: "⇅", offline: "⇅ offline" }

export function App({ initial, persist = true, notice, sync = null }: { initial: Data; persist?: boolean; notice?: string; sync?: SyncConfig | null }) {
  const renderer = useRenderer()
  const { width, height } = useTerminalDimensions()
  const state = useStoreState(initial, persist, persist ? sync : null)
  const [tab, setTab] = useState(0)
  // each form opened gets a fresh id, so one opened from another's submit starts clean and is not closed by it
  const [form, setFormState] = useState<{ spec: FormSpec; id: number } | null>(null)
  const formId = useRef(0)
  const setForm = (spec: FormSpec | null) => setFormState(spec ? { spec, id: ++formId.current } : null)
  const [help, setHelp] = useState(false)
  const [capture, setCapture] = useState(false)
  const dateHint = useRef<string | undefined>(undefined)
  // a tab may ask for a row of its own, e.g. the home tab while it shows the trends chart
  const [wideTabs, setWideTabs] = useState<boolean[]>(() => TABS.map(() => false))
  const setWide = (i: number, wide: boolean) => setWideTabs((w) => (w[i] === wide ? w : w.map((x, j) => (j === i ? wide : x))))

  const store: Store = useMemo(
    () => ({ data: state.data, commit: state.commit, undo: state.undo, redo: state.redo, toast: state.toast, sync: state.sync, openForm: setForm, dateHint, setCapture, modal: !!form || help || capture }),
    [state.data, state.commit, state.undo, state.redo, state.toast, state.sync.status, state.sync.config, form, help, capture],
  )

  useEffect(() => {
    if (notice) state.toast(notice)
  }, [])

  // unsynced changes get one last chance to leave the device, but quitting never hangs on the network
  const quitting = useRef(false)
  const quit = async () => {
    if (quitting.current) return renderer.destroy()
    quitting.current = true
    if (state.sync.dirty() && state.sync.config?.auto !== false) {
      state.toast("syncing before quit… (q again to skip)")
      await Promise.race([state.sync.now(), Bun.sleep(8000)])
    }
    renderer.destroy()
  }

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") return void quit()
    if (help) return setHelp(false)
    if (form || capture) return
    const ch = charOf(key)
    if (ch === "q") return void quit()
    if (ch === "S") return state.sync.config ? void state.sync.now() : state.toast("sync is off · set it up on the settings tab (7)", "warn")
    if (ch === "?") return setHelp(true)
    if (ch === "a") return setForm(txForm(store, "expense"))
    if (ch === "i") return setForm(txForm(store, "income"))
    if (ch === "t") return state.data.accounts.length < 2 ? state.toast("a transfer needs two accounts", "warn") : setForm(transferForm(store))
    if (ch === "u") return state.undo()
    if (key.ctrl && key.name === "r") return state.redo()
    if (ch >= "1" && ch <= String(TABS.length)) return setTab(Number(ch) - 1)
    if (key.name === "tab") return setTab((tab + (key.shift ? TABS.length - 1 : 1)) % TABS.length)
  })

  const bodyH = height - 3
  const compact = width < 66
  const minWidths = TABS.map((t, i) => (wideTabs[i] ? Math.max(t.minW, width) : t.minW))
  const first = useRef(0)
  // a wide pane still lets the others tile below it, but only where the terminal tiles anyway:
  // a one-pane terminal keeps the whole screen for the wide pane
  const stack = wideTabs.some(Boolean) && flow(TABS.map((t) => t.minW), first.current, width, bodyH).flat().length > 1
  first.current = firstVisible(minWidths, first.current, tab, width, bodyH, stack)
  const tiles = tile(minWidths, first.current, width, bodyH, stack)
  // a lone pane needs no frame; that is also the phone layout
  const framed = tiles.length > 1
  return (
    <StoreContext.Provider value={store}>
      <box width={width} height={height} backgroundColor={C.bg} flexDirection="column">
        <text height={1} fg={C.dim}>
          <span fg={C.accent}>
            <b> ◯ bejgl </b>
          </span>
          {TABS.map((t, i) => (
            <span key={t.name} fg={i === tab ? C.text : tiles.some((x) => x.index === i) ? C.dim : C.faint} bg={i === tab ? C.sel : undefined}>
              {compact && i !== tab ? ` ${i + 1} ` : ` ${i + 1} ${t.name} `}
            </span>
          ))}
        </text>
        {state.sync.status !== "off" ? (
          <text position="absolute" top={0} right={1} height={1} fg={state.sync.status === "offline" ? C.warn : state.sync.status === "synced" ? C.faint : C.accent}>
            {compact ? SYNC_LABEL[state.sync.status].slice(0, 1) : SYNC_LABEL[state.sync.status]}
          </text>
        ) : null}
        <box height={1} />
        <box height={bodyH} width={width}>
          {TABS.map((t, i) => {
            // Panes are absolutely placed siblings and never unmount, so a pane keeps its
            // cursor and month while the layout reflows around it or scrolls it off screen.
            const View = t.view
            const at = tiles.find((x) => x.index === i)
            const edge = framed ? 2 : 0
            return (
              <box
                key={t.name}
                position="absolute"
                visible={!!at}
                left={at?.left ?? 0}
                top={at?.top ?? 0}
                width={at?.width ?? width}
                height={at?.height ?? bodyH}
                // border props are only passed when framed: a borderStyle alone is enough to draw one
                {...(framed ? { border: true, borderStyle: "rounded" as const, borderColor: i === tab ? C.accent : C.line, title: ` ${i + 1} ${t.name} ` } : { border: false })}
                flexDirection="column"
                overflow="hidden"
              >
                <View active={i === tab} visible={!!at} width={(at?.width ?? width) - edge} height={(at?.height ?? bodyH) - edge} setWide={(wide) => setWide(i, wide)} />
              </box>
            )
          })}
        </box>
        <Footer toast={state.toastState} hints={TABS[tab]!.hints} width={width} />
        {form ? <Form key={form.id} spec={form.spec} onClose={() => setFormState((f) => (f?.id === form.id ? null : f))} /> : null}
        {help ? <Help width={width} height={height} /> : null}
      </box>
    </StoreContext.Provider>
  )
}

function Footer({ toast, hints, width }: { toast: { message: string; tone: "ok" | "warn"; id: number } | null; hints: string; width: number }) {
  const [shown, setShown] = useState(0)
  const [live, setLive] = useState(false)
  // the message types itself in, lingers, then gives the line back to the hints
  useEffect(() => {
    if (!toast) return
    setLive(true)
    setShown(0)
    const len = [...toast.message].length
    const typing = setInterval(() => setShown((n) => (n >= len ? n : n + 2)), 16)
    const done = setTimeout(() => setLive(false), 2600)
    return () => (clearInterval(typing), clearTimeout(done))
  }, [toast?.id])

  if (live && toast)
    return (
      <text height={1} fg={toast.tone === "warn" ? C.warn : C.accent}>
        {toast.tone === "warn" ? " ! " : " ◯ "}
        {[...toast.message].slice(0, shown).join("")}
      </text>
    )
  const base = "a expense · i income · t transfer · ? help · q quit"
  return (
    <text height={1} fg={C.faint}>
      {" " + fit(hints && width > 60 ? `${hints}  ·  a/i/t add · ? help` : hints || base, width - 2)}
    </text>
  )
}

function Help({ width, height }: { width: number; height: number }) {
  const w = Math.min(52, width - 2)
  const h = Math.min(HELP.length + 2, height)
  return (
    <box position="absolute" left={Math.floor((width - w) / 2)} top={Math.max(0, Math.floor((height - h) / 2))} width={w} height={h} zIndex={20} border borderStyle="rounded" borderColor={C.accent} backgroundColor={C.panel} title=" keys " paddingLeft={1} flexDirection="column">
      {HELP.slice(0, h - 2).map(([k, v], i) => (
        <text key={i} height={1} fg={C.dim}>
          <span fg={v ? C.accent : C.text}>{fit(k, 12)}</span>
          {fit(v, w - 16)}
        </text>
      ))}
    </box>
  )
}
