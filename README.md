# ◯ bejgl

A minimal, keyboard-first finance app for the terminal, built on [OpenTUI](https://opentui.com). Accounts in several
currencies, expenses, incomes, transfers, categories, repeating transactions and debts between people, with a spinning
donut to keep you company.

```
bun install
bun start
```

Needs [Bun](https://bun.sh) 1.3 or newer.

## Logging an expense

`a` `12.5` `⏎` `gro` `⏎` `⏎`

That is: amount, Enter, type a few letters of the category, Enter, optional note, Enter. Account defaults to the one you
used last and the date to today; `tab` reaches them when you need to change them. `i` does the same for income and `t`
for a transfer. When the two accounts of a transfer differ in currency, the received amount is filled in from the stored
rate, or you can type what actually arrived.

Amounts accept `12.5`, `12,50` and sums like `8+4.20`. Dates accept `14`, `14.9`, `-2`, `y`, or `↑`/`↓` to step by day.

## Keys

| | |
|---|---|
| `a` `i` `t` | add expense, income, transfer (from anywhere) |
| `1`–`6`, `tab` | switch tab: home, log, accounts, categories, repeats, people |
| `j` `k` `gg` `G` `^d` `^u` | move |
| `n` `e` `dd` | new, edit, delete |
| `u` `^r` | undo, redo |
| `S` | sync now |
| `h` `l` `T` | log: previous, next, current month |
| `/` `y` | log: find, same transaction again today |
| `o` `l` `h` `x` | people: add debt, open debts, back, settle |
| `c` | accounts: correct a balance |
| `r` `R` | accounts: set a rate, fetch ECB rates |
| `?` `q` | help, quit |

In forms: `⏎` next field then save, `tab`/`⇧tab` move, `^s` save now, `esc` cancel, typing filters lists and `↑↓` or
`^n ^p` choose.

## Repeating debts

When adding a debt (`o` on the people tab), set **Repeat** to make it recur: "Ana owes me 2 € monthly". The debt's date
is the first occurrence. Every occurrence that comes due is booked as an ordinary debt you can settle (`x`) on its own.
The rule sits at the top of that person's debts, marked `↻`, and on the repeats tab, marked `⇄`: `e` edits it and
`dd` stops it, keeping what was already booked.

## Correcting a balance

When an account has drifted from reality, press `c` on it in the accounts tab and type what the balance really is. The
difference is booked as a *Balance correction*. It moves the balance but is left out of the month's income and spending,
since it is neither. Corrections can be deleted (`dd`) but not edited.

## Tiling

Each tab has a minimum width. When the terminal has room for two or more, they are shown side by side, and on tall
terminals in rows as well. `1`–`6` and `tab` work the same either way: they move the focus, and the view scrolls when
the pane you ask for is off screen. A terminal only one pane wide, such as a phone, shows a single full-screen tab.

## Data

Everything lives in one JSON file, `~/.bejgl/data.json`. Set `BEJGL_DATA` to keep it elsewhere, for example in a folder
that Syncthing shares between your devices:

```
export BEJGL_DATA=~/Sync/bejgl.json
```

Amounts are stored as integer minor units. Writes are atomic (write, then rename), and each launch leaves a `.bak` copy
of the last file that loaded cleanly. To share it between devices, see *Sync between devices* below.

All totals are shown in EUR. Rates are stored as units per 1 EUR and only change when you set or fetch them.

## Sync between devices

Data is per device until you turn sync on. Sync goes through a private git repository that holds nothing but
`data.json`; bejgl drives `git` itself, using whatever access git already has on the device.

```
gh repo create bejgl-data --private          # once, anywhere
bun start sync git@github.com:you/bejgl-data.git     # on the device that has your data, first
bun start sync https://github.com/you/bejgl-data.git # then on each other device
```

Use the SSH form where you have SSH keys, and the HTTPS form where you logged in with `gh auth login` (as in Termux;
run `gh auth setup-git` once so git can use that login). A device with no entries of its own takes the synced data as
is; one that already has entries is merged in. Either way the previous file is kept as `data.json.before-sync`.

After that it is automatic: bejgl syncs in the background at start, a few seconds after each change, and on quit. `S`
syncs now, and the top right corner shows the state (`✓ synced`, `⇅` changes waiting, `⇅ offline`). Offline is fine:
changes wait and go out next time.

Devices are merged record by record against the last state they shared, so expenses logged on the phone and on the
desktop while apart all survive, as do edits and deletions. Only the same record changed differently on two devices is
a clash; the device you are on wins and tells you. Undo history is cleared when changes arrive from another device.
`bun start sync off` stops syncing on a device and leaves its data alone.

### Coming from Bagels

```
bun run import-bagels path/to/db.db
```

Converts accounts, categories and records, and adopts the exchange rate Bagels used. It checks every account balance
against the original before writing, and refuses to overwrite existing data unless you pass `--replace` (the old file
is kept as `.before-import`). `--out <file>` writes somewhere else. Bagels' category tree is flattened, its hidden
"Outside source" account is dropped, and people, splits and templates are not imported.

## Devices

**Windows, Linux** — install Bun, then the two commands above. Works in Windows Terminal and any modern Linux terminal.

**Android (Termux)** — OpenTUI publishes no native library for Android, so bejgl builds its own and loads it
in place of the missing one:

1. On GitHub, open the Actions tab and run **OpenTUI for Android**. It compiles `libopentui.so` for aarch64 Android from
   OpenTUI's source, at the exact version in `bun.lock`, and publishes it as the release `opentui-android`.
2. In Termux: `pkg install gh && gh auth login`, then `sh scripts/termux-setup.sh`. That downloads the library to
   `~/.bejgl/libopentui.so`, checks its checksum and version, and installs dependencies with
   `bun install --backend=copyfile` (Bun's default install is killed by Android's sandbox with "invalid system call").
3. `bun start`.

Re-run both steps after upgrading `@opentui/core`: the library must match it. `BEJGL_OPENTUI_LIB=/path/to/lib` loads a
library from anywhere, on any platform. The build recipe is borrowed from `Leonisaurov/bravecode-termux`, pinned to a
commit; the layout adapts to phone-sized terminals, and every key used is reachable from the Termux extra-keys row.

## Development

```
bun test          # core logic + end-to-end UI tests on OpenTUI's test renderer
bun run typecheck
BEJGL_SHOW_FRAMES=1 bun test src/ui   # print the rendered frames
```

`src/core` is plain TypeScript with no UI imports (ledger, money, dates, storage). `src/ui` is the OpenTUI React layer.
