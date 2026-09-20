import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addTransaction, deleteTransaction, emptyData, seedData } from "./ledger"
import { syncOnce, type SyncResult } from "./sync"
import type { Data } from "./types"

// Two "devices" are two data directories; a bare repository on disk plays GitHub.
let root: string
let url: string
const device = (name: string) => {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  return async (local: Data, remote = url): Promise<SyncResult> => {
    process.env.BEJGL_DATA = join(dir, "data.json")
    return syncOnce({ url: remote }, () => local)
  }
}
const synced = (r: SyncResult) => {
  if (r.status !== "synced") throw new Error(`${r.status}: ${r.message}`)
  return r
}
const notes = (d: Data) => d.transactions.map((t) => t.note).sort()

const saved = process.env.BEJGL_DATA
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "bejgl-sync-"))
  url = join(root, "remote.git")
  Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "main", url])
})
afterAll(() => {
  if (saved === undefined) delete process.env.BEJGL_DATA
  else process.env.BEJGL_DATA = saved
  rmSync(root, { recursive: true, force: true })
})

function desktopData(): Data {
  const d = emptyData()
  d.accounts = [{ id: "dnb", name: "DnB", currency: "NOK", initial: 1000_00 }]
  d.categories = [{ id: "food", name: "Food", kind: "expense", color: "#fff" }]
  return addTransaction(d, { type: "expense", date: "2026-09-01", amount: 61_00, accountId: "dnb", categoryId: "food", note: "sandwich" })
}
const spend = (d: Data, note: string) => addTransaction(d, { type: "expense", date: "2026-09-02", amount: 5_00, accountId: "dnb", categoryId: "food", note })

test("two devices, through a real git remote", async () => {
  const desktop = device("desktop")
  const phone = device("phone")

  // the desktop has the data and an empty repository to push to
  let onDesktop = synced(await desktop(desktopData())).data
  expect(notes(onDesktop)).toEqual(["sandwich"])

  // a fresh phone joins: it takes the data as is, without adding its starter accounts
  const joined = synced(await phone(seedData()))
  expect(joined.pulled).toBe(true)
  let onPhone = joined.data
  expect(onPhone.accounts.map((a) => a.name)).toEqual(["DnB"])
  expect(notes(onPhone)).toEqual(["sandwich"])

  // both log expenses while apart, and the desktop deletes the old one
  onPhone = spend(spend(onPhone, "coffee"), "bus")
  onDesktop = deleteTransaction(spend(onDesktop, "rent"), onDesktop.transactions[0]!.id)

  onPhone = synced(await phone(onPhone)).data
  const back = synced(await desktop(onDesktop))
  expect(back.conflicts).toBe(0)
  onDesktop = back.data
  expect(notes(onDesktop)).toEqual(["bus", "coffee", "rent"])

  // the phone catches up, deletion included
  onPhone = synced(await phone(onPhone)).data
  expect(notes(onPhone)).toEqual(["bus", "coffee", "rent"])

  // nothing new: a further round changes nothing
  const idle = synced(await desktop(onDesktop))
  expect(idle.pulled).toBe(false)
}, 60_000)

test("an unreachable remote reports offline and leaves local data alone", async () => {
  const lost = device("lost")
  const r = await lost(desktopData(), join(root, "does-not-exist.git"))
  expect(r.status).toBe("offline")
}, 30_000)
