import { expect, test } from "bun:test"
import { parseAddArgs } from "./cli"

test("add: amount, then currency, account and note by position", () => {
  expect(parseAddArgs(["120,50", "NOK", "Visa", "Rema", "1000"])).toEqual({ amount: "120,50", currency: "NOK", account: "Visa", note: "Rema 1000" })
  expect(parseAddArgs(["89"])).toEqual({ amount: "89" })
  expect(parseAddArgs(["kr 89", "Visa"])).toEqual({ amount: "kr 89", account: "Visa" })
  // a three-letter account is not a currency
  expect(parseAddArgs(["50", "DnB", "lunch"])).toEqual({ amount: "50", account: "DnB", note: "lunch" })
  expect(parseAddArgs(["50", "€", "Cash"])).toEqual({ amount: "50", currency: "€", account: "Cash" })
})

test("add: automations pass empty words for what they could not extract", () => {
  expect(parseAddArgs(["12", "", "", ""])).toEqual({ amount: "12" })
  expect(parseAddArgs(["12", "", "Visa"])).toEqual({ amount: "12", account: "Visa" })
})

test("add: flags name the parts and win over position", () => {
  expect(parseAddArgs(["-i", "2400", "--account", "Bank", "-n", "pay", "-d", "2026-09-10", "-c", "EUR"])).toEqual({ amount: "2400", income: true, account: "Bank", note: "pay", date: "2026-09-10", currency: "EUR" })
  expect(parseAddArgs(["-5.5"])).toEqual({ amount: "-5.5" })
  expect(parseAddArgs(["-c", "", "5"])).toEqual({ amount: "5" })
})

test("add: what cannot be used is explained", () => {
  expect(parseAddArgs([])).toContain("amount")
  expect(parseAddArgs(["lots"])).toContain("lots")
  expect(parseAddArgs(["5", "-x"])).toContain("-x")
  expect(parseAddArgs(["5", "-d", "10.9"])).toContain("YYYY-MM-DD")
})
