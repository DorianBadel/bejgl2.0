#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { acquireLock, ingestInbox, releaseLock } from "./core/inbox"
import { materialiseRecurring } from "./core/ledger"
import { dataPath, load, save } from "./core/storage"
import { readConfig } from "./core/sync"
import { runCli } from "./cli"
import { nativeLibOverride, prepareNativeLib } from "./native"
import { App } from "./ui/App"

if (await runCli(process.argv.slice(2))) process.exit()

prepareNativeLib()

let data
try {
  data = load()
} catch (e) {
  // never start from a blank slate over a file we failed to read: that would overwrite it
  console.error(`bejgl: cannot read ${dataPath()}\n${e instanceof Error ? e.message : e}\nFix or move the file (a .bak copy sits next to it) and try again.`)
  process.exit(1)
}

const due = materialiseRecurring(data)
// whatever `bejgl add` left in the inbox while the app was closed
const inbox = ingestInbox(due.data)
if (due.added || inbox.added) save(inbox.data)
inbox.clear()
const notices = [due.added ? `${due.added} repeat${due.added > 1 ? "s" : ""} booked` : "", inbox.added ? `${inbox.added} to review · 2 then p` : ""].filter(Boolean)

// tells `bejgl add` that this process has the data open, so it leaves the booking to it
acquireLock()
process.on("exit", releaseLock)

const renderer = await createCliRenderer({ exitOnCtrlC: false, targetFps: 30 }).catch((e) => {
  const lib = nativeLibOverride()
  // with a supplied library, a load failure nearly always means it was built for another OpenTUI version
  console.error(`bejgl: could not start the renderer${lib ? ` with ${lib}` : ""}`)
  console.error(e instanceof Error ? e.message : e)
  if (lib) console.error("If symbols are missing, the library does not match the installed @opentui/core: rebuild it (see README, Devices).")
  process.exit(1)
})
createRoot(renderer).render(<App initial={inbox.data} sync={readConfig()} notice={notices.length ? notices.join(" · ") : undefined} />)
