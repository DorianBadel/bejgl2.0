#!/data/data/com.termux/files/usr/bin/sh
# Logs an expense into bejgl from outside the app, for automations such as MacroDroid reacting to a
# payment notification. Installed by scripts/termux-setup.sh as ~/.termux/tasker/bejgl-add.sh, where
# the Termux:Tasker plugin can run it with arguments:
#
#   bejgl-add.sh <amount> [currency] [account] [note…]      e.g.  bejgl-add.sh 120,50 NOK Visa Rema
#
# Only the amount is needed; pass "" for anything the notification did not give. The entry waits
# in the app marked ◌ until it is reviewed (p on the log). See README, "Logging from notifications".
set -u
cd "${BEJGL_DIR:-$HOME/bejgl2.0}" || { echo "bejgl-add: no bejgl checkout at ${BEJGL_DIR:-$HOME/bejgl2.0}; set BEJGL_DIR" >&2; exit 1; }
export PATH="$HOME/.bun/bin:$PATH"
exec bun src/index.tsx add "$@"
