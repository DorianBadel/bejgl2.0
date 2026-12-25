import type { KeyEvent } from "@opentui/core"
import { useKeyboard } from "@opentui/react"
import { copyFileSync, existsSync } from "node:fs"
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { ingestInbox, readInbox } from "../core/inbox"
import { merge3, sameData } from "../core/merge"
import { dataPath, save } from "../core/storage"
import { syncOnce, writeConfig, type SyncConfig, type SyncResult } from "../core/sync"
import type { Data } from "../core/types"
import { kickDonut } from "./Donut"
import type { FormSpec } from "./Form"

export interface Store {
  data: Data
  /** Applies a mutation, persists it and shows `message`. Errors become a toast instead. */
  commit: (fn: (d: Data) => Data, message?: string) => boolean
  undo: () => void
  redo: () => void
  toast: (message: string, tone?: "ok" | "warn") => void
  openForm: (spec: FormSpec) => void
  /** date of the row under the cursor in the log; new transactions default to it instead of today */
  dateHint: { current?: string }
  /** lets a tab claim the keyboard for inline typing such as search */
  setCapture: (on: boolean) => void
  sync: SyncState
  /** true while a form, overlay or capture owns the keyboard */
  modal: boolean
}

export type SyncStatus = "off" | "synced" | "syncing" | "pending" | "offline"
export interface SyncState {
  status: SyncStatus
  /** Runs a round now; resolves when it is over, whatever the outcome. */
  now: () => Promise<void>
  /** Local changes that have not reached the remote yet. */
  dirty: () => boolean
  /** This device's sync settings; null when sync is off. */
  config: SyncConfig | null
  /** Points sync at another repository, or turns it off with null. Kept only if the first round succeeds. */
  connect: (url: string | null) => Promise<void>
  /** Background syncing on or off; S always works. */
  setAuto: (on: boolean) => void
}

export const StoreContext = createContext<Store>(null as never)
export const useStore = () => useContext(StoreContext)

export function useStoreState(initial: Data, persist: boolean, initialSync: SyncConfig | null = null) {
  const [data, setData] = useState(initial)
  const dataRef = useRef(initial)
  const past = useRef<Data[]>([])
  const future = useRef<Data[]>([])
  const [toastState, setToast] = useState<{ message: string; tone: "ok" | "warn"; id: number } | null>(null)

  const toast = useCallback((message: string, tone: "ok" | "warn" = "ok") => {
    setToast({ message, tone, id: Date.now() })
  }, [])

  const [syncConfig, setSyncConfig] = useState(initialSync)
  const configRef = useRef(initialSync)
  const auto = () => configRef.current?.auto !== false
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(initialSync ? "pending" : "off")
  const running = useRef<Promise<void> | null>(null)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Takes in what a round brought back. Returns true when local edits made meanwhile still need to go out. */
  const absorb = useCallback(
    (res: Extract<SyncResult, { status: "synced" }>, joining = false): boolean => {
      // edits made while the push was in flight are merged on top, never overwritten
      const movedOn = dataRef.current !== res.snapshot
      const next = movedOn ? merge3(dataRef.current, res.data, res.snapshot).data : res.data
      if (!sameData(next, dataRef.current)) {
        // joining another repository rewrites this device's data, so what was here is kept beside it
        if (joining && persist && existsSync(dataPath())) copyFileSync(dataPath(), `${dataPath()}.before-sync`)
        dataRef.current = next
        setData(next)
        if (persist) save(next)
        // undoing past a pull would push the other device's entries out as deletions
        past.current = []
        future.current = []
        if (res.pulled) toast(res.conflicts ? `synced · ${res.conflicts} clash(es), kept this device's` : "synced from your other device", res.conflicts ? "warn" : "ok")
      }
      return movedOn
    },
    [persist, toast],
  )

  const syncNow = useCallback((): Promise<void> => {
    const cfg = configRef.current
    if (!cfg) return Promise.resolve()
    if (running.current) return running.current
    if (timer.current) clearTimeout(timer.current)
    setSyncStatus("syncing")
    dirty.current = false
    running.current = syncOnce(cfg, () => dataRef.current).then((res) => {
      running.current = null
      if (res.status !== "synced") {
        dirty.current = true
        setSyncStatus("offline")
        return
      }
      const movedOn = absorb(res)
      if (movedOn) dirty.current = true
      setSyncStatus(movedOn ? "pending" : "synced")
      if (movedOn) schedule()
    })
    return running.current
  }, [absorb])

  const schedule = useCallback(() => {
    if (!configRef.current) return
    dirty.current = true
    setSyncStatus((s) => (s === "syncing" ? s : "pending"))
    if (timer.current) clearTimeout(timer.current)
    if (auto()) timer.current = setTimeout(() => void syncNow(), 3000)
  }, [syncNow])

  useEffect(() => {
    if (auto()) void syncNow()
    return () => void (timer.current && clearTimeout(timer.current))
  }, [])

  const connect = useCallback(
    async (url: string | null) => {
      if (!persist) return toast("sync cannot be set up here", "warn")
      if (running.current) await running.current
      if (timer.current) clearTimeout(timer.current)
      const previous = configRef.current
      // the clone and merge base belong to the old repository: merging against them would read
      // everything the new one lacks as deleted, so they go before anything else happens
      writeConfig(null)
      configRef.current = null
      setSyncConfig(null)
      if (!url) {
        setSyncStatus("off")
        return toast("sync is off on this device · your data is untouched")
      }
      const cfg: SyncConfig = { url, ...(previous?.auto === false ? { auto: false } : {}) }
      setSyncStatus("syncing")
      toast("connecting…")
      const res = await syncOnce(cfg, () => dataRef.current)
      if (res.status !== "synced") {
        if (previous) writeConfig(previous)
        configRef.current = previous
        setSyncConfig(previous)
        setSyncStatus(previous ? "offline" : "off")
        return toast(`could not sync with that address: ${res.message}`, "warn")
      }
      writeConfig(cfg)
      configRef.current = cfg
      setSyncConfig(cfg)
      const movedOn = absorb(res, true)
      setSyncStatus(movedOn ? "pending" : "synced")
      if (movedOn) schedule()
      if (!res.pulled) toast("sync is on")
    },
    [persist, toast, absorb, schedule],
  )

  const setAuto = useCallback(
    (on: boolean) => {
      const cfg = configRef.current
      if (!cfg) return
      const next: SyncConfig = { url: cfg.url, ...(on ? {} : { auto: false }) }
      if (persist) writeConfig(next)
      configRef.current = next
      setSyncConfig(next)
      if (on && dirty.current) void syncNow()
      if (!on && timer.current) clearTimeout(timer.current)
      toast(on ? "syncing in the background" : "background sync off · S syncs")
    },
    [persist, syncNow, toast],
  )

  const apply = useCallback(
    (next: Data) => {
      dataRef.current = next
      setData(next)
      if (persist) save(next)
      schedule()
    },
    [persist, schedule],
  )

  // Entries dropped into the inbox by `bejgl add` while the app is open are booked here, outside the
  // undo history: undoing one would lose it, since its file is gone once it is booked.
  useEffect(() => {
    if (!persist) return
    const id = setInterval(() => {
      const files = readInbox()
      if (!files.length) return
      const res = ingestInbox(dataRef.current, files)
      if (res.added) {
        const waiting = res.data.transactions.filter((t) => t.pending).length - dataRef.current.transactions.filter((t) => t.pending).length
        apply(res.data)
        kickDonut()
        toast(`${res.added} came in${waiting > 0 ? " · p on the log to review" : " · filed by your rules"}${res.ignored ? ` · ${res.ignored} ignored` : ""}`)
      } else if (res.ignored) toast(`${res.ignored} notification${res.ignored > 1 ? "s" : ""} ignored by your rules`)
      res.clear()
      if (res.problems.length) toast(`could not book: ${res.problems[0]}`, "warn")
    }, 2000)
    return () => clearInterval(id)
  }, [persist, apply, toast])

  const commit = useCallback(
    (fn: (d: Data) => Data, message?: string) => {
      try {
        const next = fn(dataRef.current)
        past.current = [...past.current.slice(-49), dataRef.current]
        future.current = []
        apply(next)
        if (message) toast(message)
        kickDonut()
        return true
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), "warn")
        return false
      }
    },
    [apply, toast],
  )

  const undo = useCallback(() => {
    const prev = past.current.pop()
    if (!prev) return toast("nothing to undo", "warn")
    future.current.push(dataRef.current)
    apply(prev)
    toast("undone")
  }, [apply, toast])

  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next) return toast("nothing to redo", "warn")
    past.current.push(dataRef.current)
    apply(next)
    toast("redone")
  }, [apply, toast])

  const sync: SyncState = { status: syncStatus, now: syncNow, dirty: () => dirty.current || !!running.current, config: syncConfig, connect, setAuto }
  return { data, commit, undo, redo, toast, toastState, sync }
}

/** Eases a displayed number toward `target` so balances roll instead of jumping. */
export function useTween(target: number, ms = 450): number {
  const [value, setValue] = useState(target)
  const current = useRef(target)
  useEffect(() => {
    const from = current.current
    if (from === target) return
    const start = Date.now()
    const id = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      current.current = Math.round(from + (target - from) * eased)
      setValue(current.current)
      if (t >= 1) clearInterval(id)
    }, 33)
    return () => clearInterval(id)
  }, [target, ms])
  return value
}

/** The single printable character of a key press, or "" for control/navigation keys. */
export function charOf(key: KeyEvent): string {
  if (key.ctrl || key.meta) return ""
  const s = key.sequence
  return s && [...s].length === 1 && s >= " " && s !== "\x7f" ? s : ""
}

interface ListKeys {
  active: boolean
  count: number
  /** rows moved by ctrl+d / ctrl+u */
  page?: number
  onDelete?: (index: number) => void
  /** any other key; `ch` is the printable char if there is one */
  onKey?: (ch: string, key: KeyEvent, index: number) => void
}

/** Vim list motions: j k g g G ctrl+d ctrl+u, and d d to delete. */
export function useVimList({ active, count, page = 8, onDelete, onKey }: ListKeys) {
  const { modal } = useStore()
  const [index, setIndex] = useState(0)
  const pending = useRef<{ ch: string; at: number } | null>(null)
  const clamped = Math.max(0, Math.min(count - 1, index))
  // mirrors the index synchronously so held-down j/k never acts on a stale render
  const live = useRef(clamped)
  live.current = Math.max(0, Math.min(count - 1, live.current))
  useEffect(() => {
    if (clamped !== index) setIndex(clamped)
  }, [clamped, index])

  useKeyboard((key) => {
    if (!active || modal) return
    const ch = charOf(key)
    const at = live.current
    const move = (to: number) => setIndex((live.current = Math.max(0, Math.min(count - 1, to))))
    const prev = pending.current && Date.now() - pending.current.at < 700 ? pending.current.ch : ""
    pending.current = null
    if (ch === "j" || key.name === "down") return move(at + 1)
    if (ch === "k" || key.name === "up") return move(at - 1)
    if (ch === "G") return move(count - 1)
    if (key.ctrl && key.name === "d") return move(at + page)
    if (key.ctrl && key.name === "u") return move(at - page)
    if (ch === "g" || ch === "d") {
      if (prev === ch) {
        if (ch === "g") return move(0)
        if (count > 0) onDelete?.(at)
        return
      }
      pending.current = { ch, at: Date.now() }
      return
    }
    onKey?.(ch, key, at)
  })

  // a jump from outside (e.g. "next row to review") must land in the mirror too, or the next key acts on the old row
  const jump = useCallback((to: number) => setIndex((live.current = Math.max(0, Math.min(count - 1, to)))), [count])
  return [clamped, jump] as const
}
