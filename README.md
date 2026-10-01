# ◯ bejgl

A minimal, keyboard-first finance app for the terminal, built on [OpenTUI](https://opentui.com). Accounts in several
currencies, expenses, incomes, transfers, categories, repeating transactions and debts between people, with a spinning
donut to keep you company.

## Setup

You need [Bun](https://bun.sh) 1.3 or newer and git. Then it is the same three steps everywhere, with one extra on Android.

### Windows

```
powershell -c "irm bun.sh/install.ps1 | iex"      # Bun (or: npm install -g bun)
git clone git@github.com:DorianBadel/bejgl2.0.git
cd bejgl2.0
bun install
bun start
```

Use Windows Terminal; the old console host does not draw it properly.

### Linux

```
curl -fsSL https://bun.sh/install | bash          # Bun
git clone git@github.com:DorianBadel/bejgl2.0.git
cd bejgl2.0
bun install
bun start
```

### Android (Termux)

Needs Bun 1.4 or newer, the first with an Android build. OpenTUI ships no native library for Android, so this repo
builds one; that is the extra step.

1. Once, on GitHub: **Actions → OpenTUI for Android → Run workflow**. It publishes the library as the release
   `opentui-android`. Run it again whenever `@opentui/core` is upgraded.
2. In Termux:

```
pkg install git gh
gh auth login                                     # choose HTTPS
gh auth setup-git
gh repo clone DorianBadel/bejgl2.0
cd bejgl2.0
sh scripts/termux-setup.sh                        # fetches the library, installs dependencies
bun start
```

Do not run plain `bun install` in Termux: Android kills it ("invalid system call"). The script uses
`bun install --backend=copyfile`, which works.

### Same data on every device (optional)

Each device keeps its own data until you turn sync on. Create an empty private repository once (github.com → New →
`bejgl-data`, private, no README), then:

```
bun start sync git@github.com:DorianBadel/bejgl-data.git        # FIRST on the device that has your data
bun start sync https://github.com/DorianBadel/bejgl-data.git    # then on the others (HTTPS form in Termux)
```

Order matters: the device holding your data goes first, and the rest take it over from there. After that there is
nothing to do; see *Sync between devices* for how it behaves.

### Updating

`git pull`, then `bun install` (in Termux: `sh scripts/termux-setup.sh`). Update all devices together when sync is on,
so that an older version never writes a file a newer one has added fields to.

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
| `l` `h` `j` `k` `T` | home: trends chart, back to overview, older/newer month, this month |
| `h` `l` `T` | log: previous, next, current month |
| `/` `y` | log: find, same transaction again today |
| `o` `l` `h` `x` | people: add debt, open debts, back, settle |
| `c` | accounts: correct a balance |
| `r` `R` | accounts: set a rate, fetch ECB rates |
| `?` `q` | help, quit |

In forms: `⏎` next field then save, `tab`/`⇧tab` move, `^s` save now, `esc` cancel, typing filters lists and `↑↓` or
`^n ^p` choose.

## Trends

`l` on the home tab slides from the overview to a chart of income and spending per month, in EUR, and `h` slides back.
Each month has a green income bar and a red expense bar; the dotted line is the average monthly spend over the months
shown. `j` and `k` walk the months, `T` jumps back to this month, and the header and the top categories below the chart
follow the selected month. The chart shows every month since your first transaction, at least a year, as many as fit.
When panes are tiled the home pane takes a full-width, double-height row while the chart is up, so it gets the room,
and the other panes tile below it.

## Debts and accounts

A debt can move money through an account or through nowhere. When adding one, **Paid from** (they owe you) or
**Received in** (you owe them) picks the account; the debt then takes that account's currency, and the balance moves.
Settling with `x` asks the same question the other way round: where the money came back in, or which account you paid
from, and on which date. Nowhere is always an option and leaves the balances alone. Settled debts show the route,
e.g. `Bank → Cash`. Cross-currency legs use the stored rates.

Every leg that touches an account appears in the log, marked `⇆`: "Lent to Ana", "Ana paid back", "Borrowed from
Ana", "Paid back Ana". Once a debt is settled both its legs are greyed out: the settlement is marked `✓` and the loan it closes says `✓ settled`. Legs booked by
a repeating debt carry `↻` like any other repeat. They move balances but are not income or spending, so the month totals
ignore them. `e` on a leg edits the debt; on a settlement it lands on **Settled in** and **Settled on**, so the account
and date of a settlement can be changed like any transaction. Settling and deleting stay on the people tab.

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

Everything lives in one JSON file, `~/.bejgl/data.json`. Set `BEJGL_DATA` to keep it elsewhere.

Amounts are stored as integer minor units. Writes are atomic (write, then rename), and each launch leaves a `.bak` copy
of the last file that loaded cleanly. To share it between devices, see *Sync between devices* below.

All totals are shown in EUR. Rates are stored as units per 1 EUR and only change when you set or fetch them.

## Sync between devices

Turning it on is covered under *Setup*. Sync goes through a private git repository that holds nothing but `data.json`;
bejgl drives `git` itself, using whatever access git already has on the device. Everything in the data file syncs:
accounts, categories, transactions, repeats, people, debts, repeating debts and exchange rates. What stays on the
device is the sync address itself, undo history, and where you were in the app.

A device with no entries of its own takes the synced data as is; one that already has entries is merged in. Either way
the previous file is kept as `data.json.before-sync`.

After that it is automatic: bejgl syncs in the background at start, a few seconds after each change, and on quit. `S`
syncs now, and the top right corner shows the state (`✓ synced`, `⇅` changes waiting, `⇅ offline`). Offline is fine:
changes wait and go out next time.

Devices are merged record by record against the last state they shared, so expenses logged on the phone and on the
desktop while apart all survive, as do edits and deletions. Only the same record changed differently on two devices is
a clash; the device you are on wins and tells you. Undo history is cleared when changes arrive from another device.
`bun start sync off` stops syncing on a device and leaves its data alone.

## Coming from Bagels

```
bun run import-bagels path/to/db.db
```

Converts accounts, categories and records, and adopts the exchange rate Bagels used. It checks every account balance
against the original before writing, and refuses to overwrite existing data unless you pass `--replace` (the old file
is kept as `.before-import`). `--out <file>` writes somewhere else. Bagels' category tree is flattened, its hidden
"Outside source" account is dropped, and people, splits and templates are not imported.

## Android notes

The library is compiled from OpenTUI's source at the exact version in `bun.lock`, with a build recipe borrowed from
`Leonisaurov/bravecode-termux` (pinned to a commit), and installed to `~/.bejgl/libopentui.so`. It must match the
installed `@opentui/core`; if bejgl reports missing symbols, re-run the workflow and `scripts/termux-setup.sh`.
`BEJGL_OPENTUI_LIB=/path/to/lib` loads a library from anywhere, on any platform. The layout adapts to phone-sized
terminals, and every key used is reachable from the Termux extra-keys row; `h` is quicker than `esc` for going back.

## Development

```
bun test          # core logic + end-to-end UI tests on OpenTUI's test renderer
bun run typecheck
BEJGL_SHOW_FRAMES=1 bun test src/ui   # print the rendered frames
```

`src/core` is plain TypeScript with no UI imports (ledger, money, dates, storage). `src/ui` is the OpenTUI React layer.
