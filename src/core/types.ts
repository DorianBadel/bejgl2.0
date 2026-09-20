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
  createdAt: number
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
  settled: boolean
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
  freq: Freq
  interval: number
  startDate: string
  nextDate: string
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
}

export type TxDraft = Omit<Transaction, "id" | "createdAt">
