// The module's own words, in German and English. Girovo says which language
// is on screen (host.ts Look). They are Girovo's own words for this tile and
// its form. A line with an amount in it is a list of pieces, so the amount
// can be an element of its own.

import type { PageNode } from './host.ts';

export const de = {
  title: 'Monatsbudgets',
  /** The way in while no budget is set. */
  set: 'Budgets festlegen',
  edit: 'Bearbeiten',
  editLabel: 'Monatsbudgets bearbeiten',
  /** A row's figures: "212,40 € von 300,00 €". */
  of: (spent: PageNode, budget: PageNode): PageNode[] => [spent, ' von ', budget],
  /** In a month that is not fully loaded: the spending is a floor. */
  atLeastOf: (spent: PageNode, budget: PageNode): PageNode[] => ['mind. ', spent, ' von ', budget],
  left: (amount: PageNode): PageNode[] => [amount, ' übrig'],
  over: (amount: PageNode): PageNode[] => [amount, ' drüber'],
  overAtLeast: (amount: PageNode): PageNode[] => ['mind. ', amount, ' drüber'],
  exact: 'Budget ausgeschöpft',
  /** Under the budget so far, in a month that is not fully loaded (the tile's note says so). */
  unknown: 'Rest offen',
  /** The whole range on view: a budget's own figure. */
  perMonth: (amount: PageNode): PageNode[] => [amount, ' pro Monat'],
  running: (day: string) => `Der Monat läuft noch. Stand: ${day}.`,
  partial: (from: string, to: string) => `Nur ${from} bis ${to} geladen. Die Ausgaben können höher sein.`,
  none: 'Für diesen Monat sind keine Umsätze geladen.',
  wholeRange: 'Budgets gelten pro Monat. Wähle oben einen Monat.',
  showMonth: (month: string) => `${month} anzeigen`,
  basis: 'Wie bei „Ausgaben nach Kategorie“: nur gebuchte Umsätze, Erstattungen abgezogen, ohne Umbuchungen.',
  /** What a row does when it is pressed, for a screen reader. */
  showBookings: 'Umsätze anzeigen',
  amountHidden: 'Betrag ausgeblendet',
  cancel: 'Abbrechen',
  save: 'Speichern',
  sessionOnly: 'Gilt nur für diese Sitzung. Girovo speichert gerade nichts.',
  dialog: {
    title: 'Monatsbudgets',
    intro: 'Wie viel willst du pro Monat höchstens ausgeben? Leer heißt: kein Budget.',
    /** Under a category: what it cost so far, as a guide. */
    average: (amount: PageNode): PageNode[] => ['bisher Ø ', amount, ' pro Monat'],
    amountFor: (category: string) => `Budget für ${category} pro Monat`,
    invalid: 'Gib einen Betrag ein, zum Beispiel 250 oder 250,50.',
    notPositive: 'Der Betrag muss größer als 0 sein.',
    tooLarge: (max: string) => `Höchstens ${max}.`,
    private: 'Verschlüsselt auf diesem Rechner. Deine Bank sieht sie nicht.',
  },
  // The module's own lines, for what Girovo could not do.
  notRead: 'Die Budgets ließen sich nicht lesen.',
  notSaved: 'Die Budgets ließen sich nicht speichern.',
  notShown: 'Das ließ sich nicht anzeigen.',
};

export type Texts = typeof de;

export const en: Texts = {
  title: 'Monthly budgets',
  set: 'Set budgets',
  edit: 'Edit',
  editLabel: 'Edit monthly budgets',
  of: (spent, budget) => [spent, ' of ', budget],
  atLeastOf: (spent, budget) => ['at least ', spent, ' of ', budget],
  left: (amount) => [amount, ' left'],
  over: (amount) => [amount, ' over'],
  overAtLeast: (amount) => ['at least ', amount, ' over'],
  exact: 'Budget used up',
  unknown: 'Amount left unknown',
  perMonth: (amount) => [amount, ' a month'],
  running: (day) => `The month is still running. As of ${day}.`,
  partial: (from, to) => `Only ${from} to ${to} loaded. Spending may be higher.`,
  none: 'No transactions are loaded for this month.',
  wholeRange: 'Budgets are per month. Choose a month above.',
  showMonth: (month) => `Show ${month}`,
  basis: 'As in “Spending by category”: booked transactions only, refunds deducted, no internal transfers.',
  showBookings: 'Show transactions',
  amountHidden: 'Amount hidden',
  cancel: 'Cancel',
  save: 'Save',
  sessionOnly: 'Only for this session. Girovo isn’t saving anything right now.',
  dialog: {
    title: 'Monthly budgets',
    intro: 'How much do you want to spend at most each month? Empty means no budget.',
    average: (amount) => ['so far ', amount, ' a month on average'],
    amountFor: (category) => `Budget for ${category} per month`,
    invalid: 'Enter an amount, for example 250 or 250.50.',
    notPositive: 'The amount must be more than 0.',
    tooLarge: (max) => `At most ${max}.`,
    private: 'Encrypted on this computer. Your bank never sees them.',
  },
  notRead: 'The budgets couldn’t be read.',
  notSaved: 'The budgets couldn’t be saved.',
  notShown: 'That couldn’t be shown.',
};

export const textsFor = (lang: string): Texts => (lang === 'en' ? en : de);
