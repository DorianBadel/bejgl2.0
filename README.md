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
nothing to do; see *Sync between devices* for how it behaves. The same can be done in the app: **Sync** on the
settings tab (`7`).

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
| `1`–`7`, `tab` | switch tab: home, log, accounts, categories, repeats, people, settings |
| `j` `k` `gg` `G` `^d` `^u` | move |
| `n` `e` `dd` | new, edit, delete |
| `u` `^r` | undo, redo |
| `S` | sync now |
| `l` `h` `j` `k` `T` | home: trends chart, back to overview, older/newer month, this month |
| `h` `l` `T` | log: previous, next, current month |
| `/` `y` `p` | log: find, same transaction again today, next to review |
| `o` `l` `h` `x` | people: add debt, open debts, back, settle |
| `c` | accounts: correct a balance |
| `r` `R` | accounts: set a rate, fetch ECB rates |
| `T` `R` | settings: test a notification, fetch ECB rates |
| `?` `q` | help, quit |

In forms: `⏎` next field then save, `tab`/`⇧tab` move, `^s` save now, `esc` cancel, typing filters lists and `↑↓` or
`^n ^p` choose.

## Logging from notifications

An expense can be logged without opening the app, so that an automation can do it when a payment notification
arrives:

```
bejgl add 120,50 NOK Visa Rema 1000        # amount, then optionally currency, account, note
bejgl add 89                               # the amount alone is enough
bejgl add -i 2400 -a Bank -n pay           # money in; -c currency, -d YYYY-MM-DD; flags win over position
```

Amounts are read the way notifications print them: `120,50`, `1 234.50`, `1.234,50`, `kr 89`. The currency may be
a code or a symbol, and `kr` is taken as whatever kroner your accounts use. The account is matched first against your
notification names (see *Settings*: "Vipps" means DnB), then loosely by name (`dnb` finds "DnB Visa"); when it is
missing or matches nothing, the entry goes to the account you last used in that currency, or the one you used last
at all. Anything that could not be matched is kept and shown so you can fix it.

What comes in this way is marked `◌ To review` in the log, counted on the home tab, and otherwise counts like any
expense. `p` on the log jumps to the next one. `e` opens it on the category: category, Enter, note, Enter, and it
is an ordinary transaction. Saving any edit clears the mark. Delete one with `dd` like anything else.

When the note names a merchant no rule knows yet, saving the review asks **remember this merchant?** with the
keyword, category and tidied note filled in: Enter remembers it, `esc` skips. The next notification from that
merchant arrives with its category already set.

### Charges in another currency

A card in euro charged 600 kr is logged with the amount in kroner and the account in euro, by `bejgl add` or in the
expense form via the **Currency** field (`tab` reaches it). The account loses the converted amount at the stored
rate, or what the statement shows when you type it into **Debited**. The log shows both: `600.00 kr` beside
`−51.72 €`. Editing keeps both, and moving the entry to another account keeps the currency it was charged in: 3 €
booked on Wise and moved to DnB stays 3 €, and DnB loses the kroner.

## Settings

The settings tab (`7`) decides how notifications are read, and holds a few preferences. `e` or Enter edits a row,
`n` adds to the section the cursor is in, `dd` removes a rule. Everything here syncs with the data except the two
sync rows, which belong to the device.

- **Totals in**: the currency totals and net worth are shown in. Changing it restates the stored rates, so nothing
  changes value.
- **New entries on**: the account new expenses and incomes start on, or the one used last.
- **Sync**: the repository this device syncs through; empty turns sync off. The first round must succeed before the
  address is kept, and the data that was here is kept as `data.json.before-sync`.
- **Background sync**: off means bejgl syncs only when you press `S`.
- **Exchange rates**: one row per currency, `e` to type one, `R` to fetch them all.
- **Notification names**: account text that means one of your accounts. Matched without regard to case, as the
  whole text or a word in it (`Vipps *1234`), and ahead of the account names themselves.
- **Merchants**: a keyword in the note (any case) sets the category, and can replace the note ("EUROSPAR OSLO 1234"
  becomes "Eurospar"). The longest matching keyword wins, so `eurospar` beats `spar`. **Book as reviewed** skips the
  `◌` mark, unless the account or currency could not be matched.
- **Ignore**: a keyword in the note or account text drops the notification; nothing is booked.
- **Test** (`T`): type what a notification would send and see the account, amount, category and status it would
  get. Nothing is booked.

### How it gets in

`bejgl add` drops the entry into `~/.bejgl/inbox/`. If the app is open it books it within a couple of seconds and
says so; if not, the command books it itself, syncs when sync is on, and the app finds it already there. Booking is
idempotent, so nothing is ever logged twice. An entry that cannot be read is set aside as `.bad` in the inbox.

### From MacroDroid, through Termux

MacroDroid cannot run Bun itself, but the [Termux:Tasker](https://f-droid.org/packages/com.termux.tasker/) plugin
runs a script inside Termux, and MacroDroid can call Tasker plugins.

1. Install Termux:Tasker (from F-Droid, same source as Termux). `sh scripts/termux-setup.sh` installs
   `~/.termux/tasker/bejgl-add.sh` and enables `allow-external-apps` in `~/.termux/termux.properties`; restart
   Termux once after the first time.
2. In MacroDroid: trigger **Notification Received** for your bank app; extract the amount, currency and account
   into variables with **Text Manipulation** or a regex; then the action **Locale/Tasker Plugin → Termux:Tasker**
   with executable `bejgl-add.sh` and arguments
   `{lv=amount} {lv=currency} {lv=account} {lv=note}`, *Run in background* on. Pass `""` for anything you
   could not extract, or leave the variable empty.
3. Pay for something.

If the repository is not at `~/bejgl2.0`, set `BEJGL_DIR` in `~/.termux/tasker/bejgl-add.sh`.

## Reading from outside

`bejgl summary` prints the state of things as one line of JSON, for widgets, launchers and other apps:

```
bejgl summary                 # this month, the 10 latest transactions
bejgl summary -m 2026-10      # another month's totals
bejgl summary -r 25           # more of the log
```

Per-account balances, net worth, the month's income and spending, top categories, what waits for review, open
debts per person and the latest transactions — all computed by the same code the app uses. Amounts are integer
minor units; `netWorth`, `income`, `expense`, `topCategories` and `people` are in `mainCurrency`, each entry in
`recent` in its account's currency (with `original` beside it when the charge was in another). `inboxWaiting`
counts entries dropped by `bejgl add` that no one has booked yet. It only reads, so it is always safe to call.
See `docs/ANDROID_LAUNCHER_INTEGRATION.md` for calling it from another Android app through Termux.

## Trends

`l` on the home tab slides from the overview to a chart of income and spending per month, in the main currency, and `h` slides back.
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

Everything lives in one JSON file, `~/.bejgl/data.json`. Set `BEJGL_DATA` to keep it elsewhere. Beside it sit
`inbox/` (entries from `bejgl add` waiting to be booked) and `app.lock` (present while the app is open).

Amounts are stored as integer minor units. Writes are atomic (write, then rename), and each launch leaves a `.bak` copy
of the last file that loaded cleanly. To share it between devices, see *Sync between devices* below.

All totals are shown in the main currency, EUR unless changed under *Settings*. Rates are stored as units per 1 of
it and only change when you set or fetch them.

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
