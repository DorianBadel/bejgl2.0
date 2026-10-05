#!/data/data/com.termux/files/usr/bin/sh
# Sets bejgl up in Termux: fetches the Android build of OpenTUI's native library (made by the
# "OpenTUI for Android" workflow) and installs the JavaScript dependencies.
#   sh scripts/termux-setup.sh
set -eu

cd "$(dirname "$0")/.."
dest="$HOME/.bejgl"
mkdir -p "$dest"

command -v gh >/dev/null 2>&1 || { echo "gh is needed to download from the private repo:  pkg install gh && gh auth login" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "log in to GitHub first:  gh auth login" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echo "downloading libopentui.so from the release opentui-android…"
gh release download opentui-android --dir "$tmp" --pattern libopentui.so --pattern SHA256SUMS --pattern OPENTUI_VERSION ||
  { echo "no such release yet: run the \"OpenTUI for Android\" workflow on GitHub first (Actions tab)" >&2; exit 1; }
( cd "$tmp" && sha256sum -c SHA256SUMS )

# The library must match the @opentui/core that is installed, or symbols will be missing at load.
built="$(cat "$tmp/OPENTUI_VERSION")"
wanted="$(grep -oE '"@opentui/core@[0-9]+\.[0-9]+\.[0-9]+"' bun.lock | head -n1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')"
if [ "$built" != "$wanted" ]; then
  echo "the release was built for OpenTUI $built but bun.lock has $wanted: re-run the workflow, then this script" >&2
  exit 1
fi
mv "$tmp/libopentui.so" "$dest/libopentui.so"
echo "installed $dest/libopentui.so (OpenTUI $built)"

# For logging from notifications (README, "Logging from notifications"): the Termux:Tasker plugin
# runs scripts out of ~/.termux/tasker, and Termux lets other apps run them only when told so.
# This comes before the dependency install, which Android sometimes kills.
mkdir -p "$HOME/.termux/tasker"
cp scripts/bejgl-add.sh "$HOME/.termux/tasker/bejgl-add.sh"
chmod +x "$HOME/.termux/tasker/bejgl-add.sh"
props="$HOME/.termux/termux.properties"
if ! grep -qs '^allow-external-apps *= *true' "$props"; then
  printf '\n# lets MacroDroid run ~/.termux/tasker/bejgl-add.sh (added by bejgl)\nallow-external-apps = true\n' >> "$props"
  echo "enabled allow-external-apps in $props: restart Termux once for it to take"
fi
echo "installed ~/.termux/tasker/bejgl-add.sh for MacroDroid"

# Bun's default install links files with system calls that Android's sandbox kills
# ("invalid system call"); plain copying avoids them. When the lockfile has not changed since the
# last install there is nothing to do, and a kill ("Unknown signal 31") is then not fatal.
echo "installing dependencies…"
if ! bun install --backend=copyfile; then
  if [ -d node_modules ]; then
    echo "bun install was killed by Android, but node_modules is already there; carrying on. If the app complains about a missing module, retry with:  bun install --backend=copyfile" >&2
  else
    echo "bun install failed and there is no node_modules yet" >&2
    exit 1
  fi
fi

echo "done.  bun start"
