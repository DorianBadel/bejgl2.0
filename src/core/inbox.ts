// The inbox: how an expense gets in from outside the app, e.g. `bejgl add` run by an automation
// when a payment notification arrives. Each entry is one small JSON file in <data dir>/inbox.
// Whoever holds the data books it: the running app (it polls the folder) or, when the app is
// closed, the command itself. Ids are shared between the file and the transaction, so booking is
// idempotent however many times the folder is read.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ingest, matchIgnore } from "./ledger"
import { dataPath } from "./storage"
import type { Data, IntakeEntry } from "./types"

export const inboxDir = () => join(dirname(dataPath()), "inbox")
const lockPath = () => join(dirname(dataPath()), "app.lock")

/** Sorts by time of creation, so the inbox is booked in the order it was filled: time, a per-process sequence, then noise. */
let seq = 0
export function newIntakeId(): string {
  return `in-${Date.now().toString(36)}-${(seq++ % 1296).toString(36).padStart(2, "0")}${Math.random().toString(36).slice(2, 6)}`
}

/** Writes one entry to the inbox and returns its id. */
export function dropIntake(entry: Omit<IntakeEntry, "id" | "at">): IntakeEntry {
  mkdirSync(inboxDir(), { recursive: true })
  const full: IntakeEntry = { id: newIntakeId(), at: new Date().toISOString(), ...entry }
  const path = join(inboxDir(), `${full.id}.json`)
  writeFileSync(`${path}.tmp`, JSON.stringify(full))
  renameSync(`${path}.tmp`, path)
  return full
}

export interface InboxFile {
  path: string
  entry: IntakeEntry
}

/** Every entry waiting in the inbox, oldest first. A file that is not JSON is set aside as `.bad`. */
export function readInbox(): InboxFile[] {
  const dir = inboxDir()
  if (!existsSync(dir)) return []
  const files: InboxFile[] = []
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".json")) continue
    const path = join(dir, name)
    try {
      const entry = JSON.parse(readFileSync(path, "utf8")) as IntakeEntry
      if (typeof entry.id !== "string" || typeof entry.amount !== "string") throw new Error("not an entry")
      files.push({ path, entry })
    } catch {
      renameSync(path, `${path}.bad`)
    }
  }
  return files
}

/**
 * Books the inbox onto `d`, skipping what an ignore rule drops. Entries that cannot be booked (an unreadable amount, no accounts yet)
 * are set aside as `.bad` rather than retried forever; the caller saves the data and then `clear`s.
 */
export function ingestInbox(d: Data, files: InboxFile[] = readInbox()): { data: Data; added: number; ignored: number; problems: string[]; clear: () => void } {
  let data = d
  let added = 0
  let ignored = 0
  const problems: string[] = []
  const done: string[] = []
  for (const f of files) {
    try {
      // dropped by an ignore rule in settings: nothing is booked and the file goes
      if (!data.transactions.some((t) => t.id === f.entry.id) && matchIgnore(data, f.entry)) {
        ignored++
        done.push(f.path)
        continue
      }
      const next = ingest(data, f.entry)
      if (next !== data) added++
      data = next
      done.push(f.path)
    } catch (e) {
      problems.push(`${f.entry.amount}: ${e instanceof Error ? e.message : e}`)
      renameSync(f.path, `${f.path}.bad`)
    }
  }
  return { data, added, ignored, problems, clear: () => done.forEach((p) => rmSync(p, { force: true })) }
}

// ── app lock: lets the command line tell whether the app has the data open ──

export function acquireLock(): void {
  mkdirSync(dirname(lockPath()), { recursive: true })
  writeFileSync(lockPath(), String(process.pid))
}

export function releaseLock(): void {
  try {
    if (readFileSync(lockPath(), "utf8") === String(process.pid)) rmSync(lockPath(), { force: true })
  } catch {
    // no lock, nothing to do
  }
}

/** True when a bejgl app process holds the data file; a lock left behind by a crash does not count. */
export function appRunning(): boolean {
  let pid: number
  try {
    pid = Number(readFileSync(lockPath(), "utf8"))
  } catch {
    return false
  }
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM: it exists but belongs to someone else, which still means running
    return (e as { code?: string }).code === "EPERM"
  }
}
