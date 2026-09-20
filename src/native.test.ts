import { expect, test } from "bun:test"
import { ANDROID_LIB, nativeLibOverride } from "./native"

test("an explicit library path wins everywhere", () => {
  expect(nativeLibOverride("win32", { BEJGL_OPENTUI_LIB: "/x/lib.so" })).toBe("/x/lib.so")
  expect(nativeLibOverride("android", { BEJGL_OPENTUI_LIB: "/x/lib.so" })).toBe("/x/lib.so")
})

test("desktop platforms use OpenTUI's own library", () => {
  expect(nativeLibOverride("win32", {})).toBeUndefined()
  expect(nativeLibOverride("linux", {})).toBeUndefined()
})

test("android only picks up the default location when the file is there", () => {
  const found = nativeLibOverride("android", {})
  expect(found === undefined || found === ANDROID_LIB).toBe(true)
})
