// OpenTUI renders through a native library. It ships one for Windows, Linux and macOS but
// not for Android, and its lookup rejects the platform name "android" outright. A library
// path set here is loaded as-is, skipping that lookup.
import { setRenderLibPath } from "@opentui/core"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/** Where scripts/termux-setup.sh puts the Android build. */
export const ANDROID_LIB = join(homedir(), ".bejgl", "libopentui.so")

/** BEJGL_OPENTUI_LIB wins on any platform; on Android the default location is used when present. */
export function nativeLibOverride(platform: string = process.platform, env = process.env): string | undefined {
  if (env.BEJGL_OPENTUI_LIB) return env.BEJGL_OPENTUI_LIB
  return platform === "android" && existsSync(ANDROID_LIB) ? ANDROID_LIB : undefined
}

export function prepareNativeLib(): void {
  const lib = nativeLibOverride()
  if (lib) {
    if (!existsSync(lib)) exit(`bejgl: no OpenTUI library at ${lib}`)
    return setRenderLibPath(lib)
  }
  if (process.platform === "android")
    exit(
      [
        "bejgl: OpenTUI has no prebuilt library for Android, so one has to be supplied.",
        "",
        "  1. On GitHub, run the \"OpenTUI for Android\" workflow of this repo (Actions tab).",
        "  2. Here in Termux:  sh scripts/termux-setup.sh",
        "",
        `That puts the library at ${ANDROID_LIB}. See the README, section Devices.`,
      ].join("\n"),
    )
}

function exit(message: string): never {
  console.error(message)
  process.exit(1)
}
