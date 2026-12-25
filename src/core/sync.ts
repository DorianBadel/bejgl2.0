// Sync through a git repository that holds a single data.json.
// The clone in <data dir>/sync is only a transport: every round resets it to the remote,
// writes the merged data and pushes. The merge base is the last state that reached the remote.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { hostname } from "node:os"
import { dirname, join } from "node:path"
import { emptyData } from "./ledger"
import { isPristine, merge3, sameData } from "./merge"
import { dataPath } from "./storage"
import type { Data } from "./types"

export interface SyncConfig {
  url: string
  /** false: sync only when asked (S), not at start, after changes or on quit. Default on. */
  auto?: boolean
}

export type SyncResult =
  | { status: "synced"; data: Data; snapshot: Data; conflicts: number; pulled: boolean }
  | { status: "offline" | "error"; message: string }

const BRANCH = "main"
const FILE = "data.json"

export const configPath = () => join(dirname(dataPath()), "config.json")
const cloneDir = () => join(dirname(dataPath()), "sync")
const basePath = () => `${dataPath()}.base`

export function readConfig(): SyncConfig | null {
  try {
    const c = JSON.parse(readFileSync(configPath(), "utf8")) as { sync?: SyncConfig }
    return c.sync?.url ? c.sync : null
  } catch {
    return null
  }
}

export function writeConfig(sync: SyncConfig | null): void {
  mkdirSync(dirname(configPath()), { recursive: true })
  writeFileSync(configPath(), JSON.stringify(sync ? { sync } : {}, null, 1))
  if (!sync) {
    rmSync(cloneDir(), { recursive: true, force: true })
    rmSync(basePath(), { force: true })
  }
}

function readJson(path: string): Data | null {
  try {
    return { ...emptyData(), ...(JSON.parse(readFileSync(path, "utf8")) as Partial<Data>) }
  } catch {
    return null
  }
}

async function git(args: string[], cwd: string, timeoutMs = 25_000): Promise<{ ok: boolean; out: string }> {
  const proc = Bun.spawn(["git", "-c", "user.name=bejgl", "-c", `user.email=bejgl@${hostname()}`, "-c", "core.autocrlf=false", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
    // never sit waiting on a password or host-key prompt the user cannot see behind the TUI
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes -o ConnectTimeout=10" },
  })
  const timer = setTimeout(() => proc.kill(), timeoutMs)
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  clearTimeout(timer)
  return { ok: code === 0, out: (out + err).trim() }
}

const lastLine = (s: string) => s.split("\n").filter(Boolean).at(-1) ?? "git failed"

/**
 * One sync round. `getLocal` is called late, after the slow fetch, so it sees edits made meanwhile.
 * The result carries the `snapshot` of local data the merge was based on: if the caller's data has
 * moved on since, it merges again with that snapshot as the base instead of overwriting.
 */
export async function syncOnce(config: SyncConfig, getLocal: () => Data): Promise<SyncResult> {
  const dir = cloneDir()
  try {
    mkdirSync(dir, { recursive: true })
    if (!existsSync(join(dir, ".git"))) {
      const init = await git(["init", "-q", "-b", BRANCH], dir)
      if (!init.ok) return { status: "error", message: lastLine(init.out) }
      await git(["remote", "add", "origin", config.url], dir)
    } else await git(["remote", "set-url", "origin", config.url], dir)

    for (let attempt = 0; attempt < 3; attempt++) {
      const fetched = await git(["fetch", "-q", "origin", BRANCH], dir)
      // a brand-new repository has no branch yet: that is fine, this device will create it
      const emptyRemote = !fetched.ok && /couldn't find remote ref|no such ref/i.test(fetched.out)
      if (!fetched.ok && !emptyRemote) return { status: "offline", message: lastLine(fetched.out) }

      let remote: Data | null = null
      if (!emptyRemote) {
        const reset = await git(["checkout", "-q", "-f", "-B", BRANCH, `origin/${BRANCH}`], dir)
        if (!reset.ok) return { status: "error", message: lastLine(reset.out) }
        remote = readJson(join(dir, FILE))
      }

      const snapshot = getLocal()
      const base = readJson(basePath())
      let merged = snapshot
      let conflicts = 0
      if (remote) {
        // A fresh install joining existing data takes it as is, rather than adding its starter accounts to it.
        if (!base && isPristine(snapshot)) merged = remote
        else ({ data: merged, conflicts } = merge3(snapshot, remote, base))
      }

      if (!remote || !sameData(merged, remote)) {
        writeFileSync(join(dir, FILE), JSON.stringify(merged, null, 1) + "\n")
        await git(["add", FILE], dir)
        const commit = await git(["commit", "-q", "-m", `sync from ${hostname()}`], dir)
        if (!commit.ok) return { status: "error", message: lastLine(commit.out) }
        const push = await git(["push", "-q", "-u", "origin", BRANCH], dir)
        if (!push.ok) {
          // another device pushed in between: go round again on top of its data
          if (/rejected|non-fast-forward|fetch first/i.test(push.out)) continue
          return { status: "offline", message: lastLine(push.out) }
        }
      }
      writeFileSync(basePath(), JSON.stringify(merged))
      return { status: "synced", data: merged, snapshot, conflicts, pulled: !sameData(merged, snapshot) }
    }
    return { status: "error", message: "the remote kept changing; will retry" }
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : String(e) }
  }
}
