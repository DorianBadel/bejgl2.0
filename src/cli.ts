// `bejgl sync …` — set up and run sync without opening the app.
import { copyFileSync, existsSync } from "node:fs"
import { readConfig, syncOnce, writeConfig } from "./core/sync"
import { dataPath, load, save } from "./core/storage"

const HELP = `usage:
  bejgl                    open the app
  bejgl sync <git-url>     sync this device through a private git repository, e.g.
                           git@github.com:you/bejgl-data.git  or  https://github.com/you/bejgl-data.git
  bejgl sync               sync once now
  bejgl sync off           stop syncing on this device (data stays)`

/** Returns true when the arguments were a command and the app should not start. */
export async function runCli(args: string[]): Promise<boolean> {
  if (!args.length) return false
  if (args[0] !== "sync") {
    console.log(HELP)
    return true
  }
  const arg = args[1]
  if (arg === "off") {
    writeConfig(null)
    console.log("sync is off on this device; your data is untouched.")
    return true
  }
  const previous = readConfig()
  const config = arg ? { url: arg } : previous
  if (!config) {
    console.log(HELP)
    return true
  }

  console.log(`syncing ${dataPath()}\n   with ${config.url} …`)
  const local = load()
  const res = await syncOnce(config, () => local)
  if (res.status !== "synced") {
    console.error(`\n${res.status}: ${res.message}`)
    if (arg) console.error("sync was not turned on. Check that the repository exists and that git can reach it from this device.")
    process.exitCode = 1
    return true
  }
  if (arg) writeConfig(config)
  if (res.pulled) {
    // joining replaces or rewrites this device's file, so what was here is kept beside it
    if (arg && existsSync(dataPath())) copyFileSync(dataPath(), `${dataPath()}.before-sync`)
    save(res.data)
  }
  const d = res.data
  console.log(`\ndone: ${d.accounts.length} accounts, ${d.transactions.length} transactions${res.pulled ? " (this device was updated)" : ""}.`)
  if (res.conflicts) console.log(`${res.conflicts} record(s) were changed on both sides; this device's version was kept.`)
  if (arg) console.log("sync is on: bejgl now syncs at start, after changes and on quit.")
  return true
}
