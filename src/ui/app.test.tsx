import { testRender } from "@opentui/react/test-utils"
import { expect, test } from "bun:test"
import { act } from "react"
import { today } from "../core/dates"
import { addTransaction, ingest, seedData } from "../core/ledger"
import type { Data } from "../core/types"
import { App } from "./App"

const SHOW = !!process.env.BEJGL_SHOW_FRAMES

async function boot(width = 100, height = 30, initial: Data = seedData()) {
  const t = await testRender(<App initial={initial} persist={false} />, { width, height })
  const frame = async (label: string) => {
    await t.flush()
    await t.renderOnce()
    const f = t.captureCharFrame()
    if (SHOW) console.log(`\n── ${label} ${"─".repeat(60)}\n${f}`)
    return f
  }
  // every key goes through act() so React has re-rendered before the next one lands
  const step = (fn: () => unknown) => act(async () => void (await fn(), await Bun.sleep(5)))
  const keys = {
    pressKey: (k: string, mods?: { ctrl?: boolean; shift?: boolean }) => step(() => t.mockInput.pressKey(k, mods)),
    typeText: (text: string) => step(() => t.mockInput.typeText(text)),
    pressEnter: () => step(() => t.mockInput.pressEnter()),
    // a lone ESC is held briefly by the parser, since ESC also starts arrow-key sequences
    pressEscape: () => step(async () => (t.mockInput.pressEscape(), await Bun.sleep(150))),
  }
  return { ...t, keys, frame }
}

test("quick expense: a, amount, enter, filter category, enter, enter", async () => {
  const { keys, frame, renderer } = await boot()
  expect(await frame("home")).toContain("net worth")

  await keys.pressKey("a")
  expect(await frame("form")).toContain("new expense")
  await keys.typeText("12,5")
  await keys.pressEnter()
  await frame("category focused")
  await keys.typeText("tra")
  expect(await frame("filtered")).toContain("Transport")
  await keys.pressEnter()
  await keys.typeText("bus")
  await keys.pressEnter()

  const home = await frame("saved")
  expect(home).not.toContain("new expense")
  expect(home).toContain("12.50")

  await keys.pressKey("2")
  const log = await frame("log")
  expect(log).toContain("Transport")
  expect(log).toContain("bus")
  expect(log).toContain("−12.50 €")

  // dd deletes, u brings it back
  await keys.pressKey("d")
  await keys.pressKey("d")
  expect(await frame("deleted")).not.toContain("bus")
  await keys.pressKey("u")
  expect(await frame("undone")).toContain("bus")
  renderer.destroy()
})

test("invalid amount keeps the form open with a hint", async () => {
  const { keys, frame, renderer } = await boot()
  await keys.pressKey("a")
  await keys.typeText("abc")
  await keys.pressEnter()
  expect(await frame("error")).toContain("enter an amount")
  await keys.pressEscape()
  expect(await frame("closed")).not.toContain("new expense")
  renderer.destroy()
})

test("cross-currency transfer converts at the stored rate", async () => {
  const { keys, frame, renderer } = await boot()
  await keys.pressKey("t")
  await keys.typeText("100")
  await keys.pressEnter()
  await keys.typeText("bank")
  await keys.pressEnter()
  await keys.typeText("norge")
  expect(await frame("transfer")).toContain("Received")
  await keys.pressKey("s", { ctrl: true })
  await keys.pressKey("3")
  const accounts = await frame("accounts")
  expect(accounts).toContain("-100.00 €")
  expect(accounts).toContain("1 160.00 kr")
  renderer.destroy()
})

test("people: add a person and a debt, settle it", async () => {
  const { keys, frame, renderer, mockInput } = await boot()
  await keys.pressKey("6")
  await keys.pressKey("n")
  await keys.typeText("Ana")
  await keys.pressEnter()
  await keys.pressKey("o")
  await frame("debt form")
  await keys.pressEnter()
  await keys.typeText("30")
  await keys.pressEnter()
  await act(async () => void (mockInput.pressTab(), await Bun.sleep(5))) // note -> paid from
  await keys.typeText("bank")
  await keys.pressKey("s", { ctrl: true })
  const owed = await frame("debt saved")
  expect(owed).toContain("Ana")
  expect(owed).toContain("30.00 €")
  // the loan shows in the log as a debt leg, and lowered the bank
  await keys.pressKey("2")
  const log = await frame("log")
  expect(log).toContain("Lent to Ana")
  expect(log).toContain("−30.00 €")
  await keys.pressKey("6")
  await keys.pressKey("l")
  await keys.pressKey("x")
  const settle = await frame("settle form")
  expect(settle).toContain("settle · Ana")
  expect(settle).toContain("nowhere")
  await keys.typeText("cash")
  await keys.pressEnter()
  // back to the list of people, which a narrow pane shows instead of the debts
  await keys.pressKey("h")
  expect(await frame("settled")).toContain("even")
  // the settlement is its own log row, and editing it reopens the debt on the settlement fields
  await keys.pressKey("2")
  const settledLog = await frame("settled log")
  expect(settledLog).toContain("✓ Ana paid back")
  expect(settledLog).toContain("+30.00 €")
  expect(settledLog).toContain("✓ settled")
  await keys.pressKey("e")
  const edit = await frame("edit settlement")
  expect(edit).toContain("▌Settled in")
  expect(edit).toContain("Settled on")
  await keys.pressEscape()
  renderer.destroy()
})

test("fits a phone-sized terminal", async () => {
  const { keys, frame, renderer } = await boot(44, 36)
  expect(await frame("phone home")).toContain("net worth")
  await keys.pressKey("a")
  expect(await frame("phone form")).toContain("Amount")
  renderer.destroy()
})

test("a new expense takes the date of the row under the cursor in the log", async () => {
  const first = today().slice(0, 8) + "01"
  let d = seedData()
  const accountId = d.accounts[0]!.id
  d = addTransaction(d, { type: "expense", date: first, amount: 500, accountId, note: "older" })
  d = addTransaction(d, { type: "expense", date: today(), amount: 700, accountId, note: "newer" })
  const { keys, frame, renderer } = await boot(100, 30, d)

  // from home there is no cursor, so the date stays empty (= today)
  await keys.pressKey("a")
  expect(await frame("from home")).not.toContain(first)
  await keys.pressEscape()

  await keys.pressKey("2")
  await keys.pressKey("G")
  await keys.pressKey("a")
  expect(await frame("from log")).toContain(first)
  await keys.typeText("3")
  await keys.pressKey("s", { ctrl: true })
  expect((await frame("saved")).match(/−3.00 €/g)).toHaveLength(1)

  // y means "same again today", so it ignores the cursor date
  await keys.pressKey("G")
  await keys.pressKey("y")
  const again = await frame("again")
  expect(again).toContain("new expense")
  if (first !== today()) expect(again).not.toContain(first + " ")
  renderer.destroy()
})

test("c on accounts books the difference to a typed balance, outside the month totals", async () => {
  const { keys, frame, renderer } = await boot()
  await keys.pressKey("3")
  await keys.pressKey("j")
  await keys.pressKey("c")
  await keys.typeText("250,5")
  const form = await frame("correction form")
  expect(form).toContain("correct balance")
  expect(form).toContain("Bank")
  expect(form).toContain("+250.50 €")
  await keys.pressEnter()
  expect(await frame("corrected")).toContain("250.50 €")

  await keys.pressKey("2")
  const log = await frame("log")
  expect(log).toContain("Balance correction")
  expect(log).toContain("+0.00  −0.00")

  // correcting downwards from there
  await keys.pressKey("3")
  await keys.pressKey("c")
  await keys.typeText("200")
  expect(await frame("down")).toContain("−50.50 €")
  await keys.pressEnter()
  await keys.pressKey("c")
  await keys.typeText("200")
  await keys.pressEnter()
  expect(await frame("no-op")).toContain("balance already matches")
  renderer.destroy()
})

test("wide terminals tile panes and number keys move focus between them", async () => {
  const { keys, frame, renderer } = await boot(130, 32)
  const tiled = await frame("tiled")
  for (const title of ["1 home", "2 log", "3 accounts", "4 categories"]) expect(tiled).toContain(`─ ${title} ─`)
  expect(tiled).not.toContain("─ 5 repeats ─")
  await keys.pressKey("5")
  const scrolled = await frame("scrolled")
  expect(scrolled).toContain("─ 5 repeats ─")
  expect(scrolled).not.toContain("─ 1 home ─")
  renderer.destroy()
})

test("a debt with Repeat set becomes a rule, books what is due, and shows on the repeats tab", async () => {
  const { addMonths } = await import("../core/dates")
  const { keys, frame, renderer, mockInput } = await boot(80, 30) // narrow enough that nothing tiles
  const tab = () => act(async () => void (mockInput.pressTab(), await Bun.sleep(5)))
  await keys.pressKey("6")
  await keys.pressKey("n")
  await keys.typeText("Ana")
  await keys.pressEnter()

  await keys.pressKey("o")
  await keys.pressEnter() // Ana owes me
  await keys.typeText("2")
  await keys.pressEnter() // -> note
  await keys.typeText("spotify")
  await tab() // paid from
  await tab() // currency
  await tab() // date
  await keys.typeText(addMonths(today(), -2))
  await tab() // repeat
  await keys.typeText("month")
  const form = await frame("repeat debt form")
  expect(form).toContain("every month")
  expect(form).toContain("Interval")
  await keys.pressKey("s", { ctrl: true })

  await act(async () => void (await Bun.sleep(400))) // let the toast finish typing
  const people = await frame("booked")
  expect(people).toContain("3 booked")
  expect(people).toContain("6.00 €") // three open debts of 2 €
  expect(people).toContain("spotify · monthly")

  // settle one occurrence: the balance drops, the rule stays
  await keys.pressKey("l")
  await keys.pressKey("j")
  await keys.pressKey("x")
  await keys.pressEnter() // settled nowhere
  expect(await frame("one settled")).toContain("4.00 €")

  await keys.pressKey("5")
  const repeats = await frame("repeats tab")
  expect(repeats).toContain("Ana owes you · spotify")
  // stopping the repeat keeps what was booked
  await keys.pressKey("d")
  await keys.pressKey("d")
  await keys.pressKey("6")
  const after = await frame("rule deleted")
  expect(after).not.toContain("· monthly")
  expect(after).toContain("4.00 €")
  renderer.destroy()
})

test("the expense form asks for the date before the account", async () => {
  const { keys, frame, renderer } = await boot()
  await keys.pressKey("a")
  const form = await frame("field order")
  expect(form.indexOf("Date")).toBeGreaterThan(0)
  expect(form.indexOf("Date")).toBeLessThan(form.indexOf("Account"))
  renderer.destroy()
})

/** Seed data plus a few months of spending and income, so the trends chart has something to draw. */
function withHistory(): Data {
  const { addMonths } = require("../core/dates") as typeof import("../core/dates")
  let d = seedData()
  const bank = d.accounts[1]!.id
  const food = d.categories[0]!.id
  const fun = d.categories[5]!.id
  const salary = d.categories.find((c) => c.kind === "income")!.id
  for (let back = 7; back >= 0; back--) {
    const date = addMonths(today(), -back).slice(0, 8) + "10"
    d = addTransaction(d, { type: "income", date, amount: 2400_00, accountId: bank, categoryId: salary, note: "pay" })
    d = addTransaction(d, { type: "expense", date, amount: (300 + back * 90) * 100, accountId: bank, categoryId: food, note: "groceries" })
    if (back % 2) d = addTransaction(d, { type: "expense", date, amount: 150_00, accountId: bank, categoryId: fun, note: "cinema" })
  }
  return d
}

test("l on home opens the trends chart, j/k walk the months, h returns", async () => {
  const { keys, frame, renderer } = await boot(100, 30, withHistory())
  expect(await frame("home")).toContain("net worth")
  await keys.pressKey("l")
  await act(async () => void (await Bun.sleep(700))) // let the bars grow in
  const trends = await frame("trends")
  expect(trends).toContain("trends · ")
  expect(trends).toContain("+2 400.00")
  expect(trends).toContain("−300.00")
  expect(trends).toContain("avg −")
  expect(trends).toContain("█")
  expect(trends).toContain("spent in")
  await keys.pressKey("j")
  await act(async () => void (await Bun.sleep(500)))
  expect(await frame("one month back")).toContain("−540.00") // 390 groceries + 150 cinema
  await keys.pressKey("h")
  expect(await frame("back")).toContain("net worth")
  renderer.destroy()
})

test("the trends chart takes a full row when panes are tiled", async () => {
  const { keys, frame, renderer } = await boot(130, 40, withHistory())
  expect(await frame("tiled")).toContain("─ 2 log ─")
  await keys.pressKey("l")
  await act(async () => void (await Bun.sleep(700)))
  const wide = await frame("wide trends")
  // the home pane now spans the whole width, so the log is on the next row rather than beside it
  const homeLine = wide.split("\n").find((l) => l.includes("─ 1 home ─"))!
  expect(homeLine).not.toContain("─ 2 log ─")
  expect(wide).toContain("─ 2 log ─")
  await keys.pressKey("h")
  const backLine = (await frame("tiled again")).split("\n").find((l) => l.includes("─ 1 home ─"))!
  expect(backLine).toContain("─ 2 log ─")
  renderer.destroy()
})

test("an expense booked from a notification stands out, p finds it, and editing it reviews it", async () => {
  let d = seedData()
  // 600 kr charged on the EUR bank card, and one whose account name matched nothing
  const now = Date.now()
  d = ingest(d, { id: "in-1", amount: "600", currency: "kr", account: "Bank", note: "Rema", at: new Date(now - 1000).toISOString() })
  d = ingest(d, { id: "in-2", amount: "7", account: "Visa", at: new Date(now).toISOString() })
  const { keys, frame, renderer } = await boot(100, 30, d)
  const home = await frame("home")
  expect(home).toContain("2 to review")
  await keys.pressKey("2")
  const log = await frame("log")
  expect(log).toContain("◌ To review")
  expect(log).toContain("600.00 kr")
  expect(log).toContain("−51.72 €")
  expect(log).toContain('"Visa"?')
  expect(log).toContain("2 to review")

  // p lands on the first pending row, then wraps to the other
  await keys.pressKey("p")
  await keys.pressKey("e")
  let form = await frame("review")
  expect(form).toContain("review expense")
  expect(form).toContain("▌Category")
  expect(form).toContain("600.00")
  await keys.pressEscape()
  await keys.pressKey("p")
  await keys.pressKey("e")
  form = await frame("review the other")
  expect(form).toContain('"Visa" not found')
  await keys.pressEscape()

  // category, enter, note, enter: reviewed
  await keys.pressKey("p")
  await keys.pressKey("e")
  await keys.typeText("gro")
  await keys.pressEnter()
  await keys.pressEnter()
  // nothing knew "Rema" yet, so the review offers to remember it; esc skips
  const offer = await frame("remember?")
  expect(offer).toContain("remember this merchant?")
  expect(offer).toContain("rema")
  await keys.pressEscape()
  const after = await frame("reviewed")
  expect(after).toContain("1 to review")
  expect(after).toContain("Groceries")
  expect(after).toContain("600.00 kr")
  expect(after).toContain("−51.72 €")
  await keys.pressKey("3")
  // the bank lost the converted amount, in euro
  expect(await frame("accounts")).toContain("-58.72 €")
  renderer.destroy()
})

test("a charge in another currency than the account's converts at the rate, or takes the debited amount", async () => {
  const { keys, frame, renderer, mockInput } = await boot(100, 30)
  const tab = () => act(async () => void (mockInput.pressTab(), await Bun.sleep(5)))
  await keys.pressKey("a")
  await keys.typeText("600")
  for (let i = 0; i < 5; i++) await tab() // category, note, date, account, currency
  await keys.typeText("nok")
  const form = await frame("foreign")
  expect(form).toContain("600 kr")
  expect(form).toContain("Debited")
  expect(form).toContain("≈ 51.72 €")
  await tab()
  await keys.typeText("52")
  await keys.pressKey("s", { ctrl: true })
  await keys.pressKey("2")
  const log = await frame("log")
  expect(log).toContain("−52.00 €")
  expect(log).toContain("600.00 kr")
  // editing shows what was charged and what was debited
  await keys.pressKey("e")
  const edit = await frame("edit")
  expect(edit).toContain("600.00 kr")
  expect(edit).toContain("52.00")
  await keys.pressEscape()
  renderer.destroy()
})

/** Wise in euro and DnB in kroner, with Vipps known as DnB and Eurospar as groceries. */
function rulesData(): Data {
  const d = seedData()
  d.accounts = [
    { id: "wise", name: "Wise", currency: "EUR", initial: 100_00 },
    { id: "dnb", name: "DnB", currency: "NOK", initial: 1000_00 },
  ]
  d.rates = { ...d.rates, NOK: 10 }
  return d
}

test("moving a reviewed expense to an account in another currency keeps what it was charged in", async () => {
  // 3 € came in on Wise; it was really paid from DnB, which only holds kroner
  const d = ingest(rulesData(), { id: "in-1", amount: "3", currency: "EUR", account: "Wise", note: "coffee", at: new Date().toISOString() })
  const { keys, frame, renderer, mockInput } = await boot(100, 30, d)
  const tab = () => act(async () => void (mockInput.pressTab(), await Bun.sleep(5)))
  await keys.pressKey("2")
  await keys.pressKey("p")
  await keys.pressKey("e")
  await tab() // category -> note
  await tab() // date
  await tab() // account
  await keys.typeText("dnb")
  const form = await frame("moved to DnB")
  expect(form).toContain("3.00 €")
  expect(form).toMatch(/Currency\s+EUR/)
  expect(form).toContain("≈ 30.00 kr")
  await keys.pressKey("s", { ctrl: true })
  await keys.pressEscape() // skip "remember this merchant?"
  const log = await frame("log")
  expect(log).toContain("3.00 €")
  expect(log).toContain("−30.00 kr")
  renderer.destroy()
})

test("settings: name Vipps as DnB and see a notification read with it in the test box", async () => {
  const { keys, frame, renderer } = await boot(60, 40, rulesData())
  await keys.pressKey("7")
  const settings = await frame("settings")
  expect(settings).toContain("Totals in")
  expect(settings).toContain("notification names")
  expect(settings).toContain("merchants")
  // n from anywhere in general adds a notification name
  await keys.pressKey("n")
  expect(await frame("alias form")).toContain("new notification name")
  await keys.typeText("Vipps")
  await keys.pressEnter()
  await keys.typeText("dnb")
  await keys.pressEnter()
  expect(await frame("alias saved")).toContain("→ DnB")

  await keys.pressKey("T")
  await keys.typeText("3")
  await keys.pressEnter()
  await keys.typeText("EUR")
  await keys.pressEnter()
  await keys.typeText("Vipps")
  await keys.pressEnter()
  await keys.typeText("EUROSPAR OSLO")
  const test = await frame("test box")
  expect(test).toContain("account   DnB")
  expect(test).toContain('name "Vipps"')
  expect(test).toContain("−30.00 kr")
  expect(test).toContain("3.00 € charged")
  expect(test).toContain("none matched")
  expect(test).toContain("◌ waits for review")
  await keys.pressEscape()
  renderer.destroy()
})

test("reviewing teaches a merchant: the next notification from it is filed by itself", async () => {
  const at = (s: number) => new Date(Date.now() - s * 1000).toISOString()
  const d = ingest(rulesData(), { id: "in-1", amount: "34,50", account: "DnB", note: "EUROSPAR OSLO 1234", at: at(10) })
  const { keys, frame, renderer, mockInput } = await boot(60, 40, d)
  const tab = () => act(async () => void (mockInput.pressTab(), await Bun.sleep(5)))
  await keys.pressKey("2")
  await keys.pressKey("p")
  await keys.pressKey("e")
  await keys.typeText("gro")
  await keys.pressEnter()
  await keys.pressKey("u", { ctrl: true })
  await keys.typeText("Eurospar")
  await keys.pressEnter()
  const offer = await frame("offer")
  expect(offer).toContain("remember this merchant?")
  expect(offer).toContain("eurospar")
  expect(offer).toContain("Groceries")
  expect(offer).toContain("Eurospar") // the tidied note becomes the rule's
  for (let i = 0; i < 3; i++) await tab() // keyword -> category -> note -> then
  await keys.typeText("book")
  await keys.pressKey("s", { ctrl: true })
  await keys.pressKey("7")
  const settings = await frame("rule listed")
  expect(settings).toContain("eurospar")
  expect(settings).toContain("→ Groceries")
  expect(settings).toContain("✓ auto")
  renderer.destroy()
})

test("settings: new entries can start on a chosen account instead of the one used last", async () => {
  const { keys, frame, renderer } = await boot(60, 40, rulesData())
  await keys.pressKey("7")
  await keys.pressKey("j")
  await keys.pressKey("e")
  expect(await frame("default form")).toContain("new entries start on")
  await keys.typeText("dnb")
  await keys.pressEnter()
  expect(await frame("default set")).toMatch(/New entries on\s+DnB/)
  await keys.pressKey("a")
  const form = await frame("expense form")
  expect(form).toMatch(/Account\s+DnB/)
  await keys.pressEscape()
  renderer.destroy()
})
