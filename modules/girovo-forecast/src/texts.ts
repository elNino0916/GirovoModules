// The module's own words, in German and English. Girovo says which language
// is on screen (host.ts Look).
//
// They are Girovo's words for this tile, as its built-in screen had them.

/** "3 Vorgemerkte Umsätze": a count and its noun, joined by a no-break space so they never wrap apart. */
const counted = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')}\u00a0${n === 1 ? one : many}`;
const countedEn = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')}\u00a0${n === 1 ? one : many}`;

export const de = {
  /** "Ende Oktober": the month's name as the language writes it. */
  title: (month: string) => `Kontostand Ende ${month}`,
  estimate: 'Prognose',
  /** Before an estimate: "ca. 13 €". */
  approx: 'ca.',
  chartLabel: 'Erwarteter Kontostand bis zum Monatsende',
  /** A reserved amount in what is due, which carries no name. */
  pendingName: 'Vorgemerkter Umsatz',
  /** The heading of what is due under the chart: the chart runs to the month's end. */
  dueToMonthEnd: 'Fällig bis Monatsende',
  // A sentence with a figure in it comes in pieces, so the figure can be an element of its own.
  low: <T>(amount: T, day: string): (string | T)[] => ['Tiefster Stand ca. ', amount, ` am ${day}`],
  zero: <T>(day: string, amount: T): (string | T)[] => [`Am ${day} könnte das Konto ins Minus gehen (ca. `, amount, '). Dann fallen Dispozinsen an.'],
  limit: <T>(day: string, amount: T): (string | T)[] => [`Am ${day} könnte der Dispo nicht reichen (ca. `, amount, '). Dann kann eine Zahlung zurückgehen.'],
  basis: 'Gerechnet aus',
  balance: 'Kontostand heute',
  pending: (n: number) => counted(n, 'Vorgemerkter Umsatz', 'Vorgemerkte Umsätze'),
  regular: (n: number) => counted(n, 'regelmäßige Zahlung', 'regelmäßige Zahlungen'),
  orders: (n: number) => counted(n, 'Auftrag deiner Bank', 'Aufträge deiner Bank'),
  usual: (months: number) => (months === 1 ? 'übliche Ausgaben des letzten Monats' : `übliche Ausgaben der letzten ${months} Monate`),
  noUsual: 'ohne übliche Ausgaben (dafür fehlt ein voller Monat)',
  notToday: 'Die Prognose braucht den heutigen Kontostand.',
  hint: 'Nur eine Schätzung. Deine Bank kann anders buchen.',
  amountHidden: 'Betrag ausgeblendet',
};

export type Texts = typeof de;

export const en: Texts = {
  title: (month) => `Balance at the end of ${month}`,
  estimate: 'Forecast',
  approx: 'approx.',
  chartLabel: 'Expected balance to the end of the month',
  pendingName: 'Pending transaction',
  dueToMonthEnd: 'Due by the end of the month',
  low: (amount, day) => ['Lowest approx. ', amount, ` on ${day}`],
  zero: (day, amount) => [`On ${day} the account could go overdrawn (approx. `, amount, '). Overdraft interest then applies.'],
  limit: (day, amount) => [`On ${day} the overdraft may not be enough (approx. `, amount, '). A payment could then be returned.'],
  basis: 'Worked out from',
  balance: 'today’s balance',
  pending: (n) => countedEn(n, 'pending transaction', 'pending transactions'),
  regular: (n) => countedEn(n, 'regular payment', 'regular payments'),
  orders: (n) => countedEn(n, 'order at your bank', 'orders at your bank'),
  usual: (months) => `usual spending of the last ${months === 1 ? 'month' : `${months} months`}`,
  noUsual: 'without usual spending (that needs a full month)',
  notToday: 'The forecast needs today’s balance.',
  hint: 'Only an estimate. Your bank may book differently.',
  amountHidden: 'Amount hidden',
};

export const textsFor = (lang: string): Texts => (lang === 'en' ? en : de);
