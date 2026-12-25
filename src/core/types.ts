export type Currency = string // ISO code, e.g. "EUR", "NOK"

export type TxType = "expense" | "income" | "transfer"
export type CategoryKind = "expense" | "income"
export type Freq = "daily" | "weekly" | "monthly" | "yearly"
export type DebtDirection = "they_owe" | "i_owe"

export interface Account {
  id: string
  name: string
  currency: Currency
  /** opening balance, minor units */
  initial: number
}

export interface Category {
  id: string
  name: string
  kind: CategoryKind
  color: string
}

export interface Transaction {
  id: string
  type: TxType
  /** YYYY-MM-DD */
  date: string
  /** minor units in the currency of `accountId`, always positive */
  amount: number
  accountId: string
  categoryId?: string
  /** transfers only */
  toAccountId?: string
  /** transfers only: minor units received, in the currency of `toAccountId` */
  toAmount?: number
  note: string
  recurringId?: string
  /** balance correction: moves the account balance but is not counted as income or spending */
  adjustment?: boolean
  /**
   * Charged in another currency than the account's, e.g. 600 kr on a EUR card. What was actually
   * paid; `amount` is what the account lost or gained, converted at the stored rate or taken from the statement.
   */
  original?: { amount: number; currency: Currency }
  /** Booked from outside the app (a payment notification) and not looked at yet: see ledger.ingest. */
  pending?: boolean
  /** What the automation sent that could not be matched, kept until reviewed so the guess can be seen and fixed. */
  intake?: { account?: string; currency?: string }
  createdAt: number
}

/** What arrives from outside the app: only the amount is needed, the rest is matched as well as it can be. */
export interface IntakeEntry {
  id: string
  /** as extracted from the notification: "120,50", "1 234.50", "kr 89" */
  amount: string
  /** code or symbol: "NOK", "kr", "€" */
  currency?: string
  /** account name, matched loosely */
  account?: string
  note?: string
  income?: boolean
  /** YYYY-MM-DD; today when absent */
  date?: string
  /** when it was sent, ISO timestamp */
  at: string
}

export interface Recurring {
  id: string
  type: TxType
  amount: number
  accountId: string
  categoryId?: string
  toAccountId?: string
  note: string
  freq: Freq
  /** every N freq units */
  interval: number
  /** first occurrence; its day-of-month anchors monthly/yearly repeats */
  startDate: string
  /** next occurrence not yet materialised */
  nextDate: string
}

export interface Person {
  id: string
  name: string
}

export interface Debt {
  id: string
  personId: string
  direction: DebtDirection
  amount: number
  currency: Currency
  note: string
  date: string
  /**
   * Account the money moved through when the debt arose: paid from it when they owe you,
   * received into it when you owe them. Absent means nowhere, the balance is untouched.
   */
  accountId?: string
  settled: boolean
  /** Account the money moved through on settling: received into it when they owed you, paid from it when you owed them. */
  settledAccountId?: string
  /** YYYY-MM-DD of the settlement; older data has none, and the debt's own date stands in */
  settledDate?: string
  /** booked by a repeating debt */
  recurringId?: string
}

/** "Ana owes me 2 € every month": books a Debt on each occurrence. */
export interface RecurringDebt {
  id: string
  personId: string
  direction: DebtDirection
  amount: number
  currency: Currency
  note: string
  /** copied onto every booked debt, see Debt.accountId */
  accountId?: string
  freq: Freq
  interval: number
  startDate: string
  nextDate: string
}

/** A name payment notifications use that is not an account's own, e.g. "Vipps" meaning the DnB account. */
export interface AccountAlias {
  id: string
  /** matched without regard to case: the whole account text, or a word inside it */
  name: string
  accountId: string
}

/** Notification notes that contain `keyword` (any case) are filed under this category. */
export interface MerchantRule {
  id: string
  keyword: string
  categoryId: string
  /** replaces the note, e.g. "EUROSPAR OSLO 1234" becomes "Eurospar" */
  note?: string
  /** book it as reviewed, rather than marked ◌ to review */
  autoConfirm?: boolean
}

/** Notifications whose note or account text contains `keyword` (any case) are dropped, e.g. "reservert". */
export interface IgnoreRule {
  id: string
  keyword: string
}

export interface Data {
  version: 1
  mainCurrency: Currency
  /** units of currency per 1 mainCurrency, e.g. { NOK: 11.6 } */
  rates: Record<Currency, number>
  ratesUpdated?: string
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurring: Recurring[]
  people: Person[]
  debts: Debt[]
  recurringDebts: RecurringDebt[]
  /** how payment notifications are read: see ledger.planIntake */
  aliases: AccountAlias[]
  merchants: MerchantRule[]
  ignores: IgnoreRule[]
  /** account new expenses and incomes start on; the one used last when absent */
  defaultAccountId?: string
}

export type TxDraft = Omit<Transaction, "id" | "createdAt">
