import type { KeyEvent } from "@opentui/core"
import { useKeyboard } from "@opentui/react"
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { save } from "../core/storage"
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
  /** true while a form, overlay or capture owns the keyboard */
  modal: boolean
}

export const StoreContext = createContext<Store>(null as never)
export const useStore = () => useContext(StoreContext)

export function useStoreState(initial: Data, persist: boolean) {
  const [data, setData] = useState(initial)
  const dataRef = useRef(initial)
  const past = useRef<Data[]>([])
  const future = useRef<Data[]>([])
  const [toastState, setToast] = useState<{ message: string; tone: "ok" | "warn"; id: number } | null>(null)

  const toast = useCallback((message: string, tone: "ok" | "warn" = "ok") => {
    setToast({ message, tone, id: Date.now() })
  }, [])

  const apply = useCallback(
    (next: Data) => {
      dataRef.current = next
      setData(next)
      if (persist) save(next)
    },
    [persist],
  )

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

  return { data, commit, undo, redo, toast, toastState }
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

  return [clamped, setIndex] as const
}
