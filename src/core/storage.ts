import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { emptyData, seedData } from "./ledger"
import type { Data } from "./types"

/** BEJGL_DATA overrides the file, e.g. to point at a synced folder. */
export function dataPath(): string {
  return process.env.BEJGL_DATA || join(homedir(), ".bejgl", "data.json")
}

export function load(path: string = dataPath()): Data {
  if (!existsSync(path)) return seedData()
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<Data>
  // one backup per launch, taken only after the file parsed fine
  copyFileSync(path, `${path}.bak`)
  return { ...emptyData(), ...parsed }
}

/** Write-then-rename so a crash or a dying phone battery never leaves half a file. */
export function save(data: Data, path: string = dataPath()): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 1))
  renameSync(tmp, path)
}
