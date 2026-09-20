#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { materialiseRecurring } from "./core/ledger"
import { dataPath, load, save } from "./core/storage"
import { App } from "./ui/App"

let data
try {
  data = load()
} catch (e) {
  // never start from a blank slate over a file we failed to read: that would overwrite it
  console.error(`bejgl: cannot read ${dataPath()}\n${e instanceof Error ? e.message : e}\nFix or move the file (a .bak copy sits next to it) and try again.`)
  process.exit(1)
}

const due = materialiseRecurring(data)
if (due.added) save(due.data)

const renderer = await createCliRenderer({ exitOnCtrlC: false, targetFps: 30 })
createRoot(renderer).render(<App initial={due.data} notice={due.added ? `${due.added} repeat${due.added > 1 ? "s" : ""} booked` : undefined} />)
