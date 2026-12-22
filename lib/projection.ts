import {
  buildDateForMonth,
  CATEGORIES,
  CATEGORY_COLORS,
  computeInvoiceClosingDate,
  diffMonths,
  formatMonthShort,
  roundMoney,
  shiftMonthKey,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type PaymentMethod,
  type SeriesOverrideRecord,
  type TransactionRecord,
  type TxStatus,
  type TxType,
} from './domain';

export type EntryOrigin = 'single' | 'fixed' | 'installment';

export interface ResolvedEntry {
  id: string;
  origin: EntryOrigin;
  seriesId?: string;
  overrideId?: string;
  type: TxType;
  description: string;
  amount: number;
  date: string;
  /** Month key where this entry impacts cashflow/cost (equals invoiceMonth for credit card entries). */
  monthKey: string;
  category: Category;
  method: PaymentMethod;
  status: TxStatus;
  installmentIndex?: number;
  totalInstallments?: number;
  installmentLabel?: string;
  sourcePurchaseId?: string;
  creditCardId?: string;
  invoiceMonth?: string;
  tagIds?: string[];
  hasOverride?: boolean;
}

/**
 * Resolves all transactions, fixed series, and installments impacting `monthKey`.
 * Credit card transactions use their `invoiceMonth` so the card's invoice sums
 * into the monthly cost EXACTLY ONCE (zero double-counting).
 */
export function resolveMonthEntries(
  monthKey: string,
  transactions: TransactionRecord[],
  seriesList: FinancialSeriesRecord[],
  overrides: SeriesOverrideRecord[]
): ResolvedEntry[] {
  const overrideMap = new Map<string, SeriesOverrideRecord>();
  for (const ov of overrides) {
    if (ov.monthKey === monthKey) {
      overrideMap.set(ov.seriesId, ov);
    }
  }

  const entries: ResolvedEntry[] = [];

  for (const tx of transactions) {
    const effectiveMonth = tx.creditCardId && tx.invoiceMonth ? tx.invoiceMonth : tx.monthKey;
    if (effectiveMonth !== monthKey) continue;
    entries.push({
      id: tx.id,
      origin: 'single',
      type: tx.type,
      description: tx.description,
      amount: roundMoney(tx.amount),
      date: tx.date,
      monthKey: effectiveMonth,
      category: tx.category,
      method: tx.method,
      status: tx.status,
      sourcePurchaseId: tx.sourcePurchaseId,
      creditCardId: tx.creditCardId,
      invoiceMonth: tx.invoiceMonth,
      tagIds: tx.tagIds,
    });
  }

  for (const s of seriesList) {
    const offset = diffMonths(s.startMonth, monthKey);
    if (offset < 0) continue;
    if (s.endMonth && diffMonths(monthKey, s.endMonth) < 0) continue;

    let installmentIndex: number | undefined;
    let totalInstallments: number | undefined;
    if (s.kind === 'installment') {
      totalInstallments = s.totalInstallments ?? 2;
      installmentIndex = offset + 1;
      if (installmentIndex < 1 || installmentIndex > totalInstallments) continue;
    }

    const ov = overrideMap.get(s.id);
    if (ov?.skipped) continue;

    const amount = roundMoney(ov?.amountOverride ?? s.amount);
    const description = ov?.descriptionOverride ?? s.description;
    const status: TxStatus = ov?.status ?? 'Pendente';
    const date = buildDateForMonth(monthKey, s.dueDay);

    entries.push({
      id: `${s.id}__${monthKey}`,
      origin: s.kind,
      seriesId: s.id,
      overrideId: ov?.id ?? `${s.id}_${monthKey}`,
      type: s.type,
      description,
      amount,
      date,
      monthKey,
      category: s.category,
      method: s.method,
      status,
      installmentIndex,
      totalInstallments,
      installmentLabel:
        installmentIndex && totalInstallments ? `${installmentIndex}/${totalInstallments}` : undefined,
      creditCardId: s.creditCardId,
      invoiceMonth: s.creditCardId ? monthKey : undefined,
      tagIds: s.tagIds,
      hasOverride: Boolean(ov),
    });
  }

  entries.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.description.localeCompare(b.description, 'pt-BR');
  });

  return entries;
}

export interface CreditCardLimitUsage {
  usedLimit: number;
  availableLimit: number;
  overLimitAmount: number;
  limitPct: number;
  futureInstallments: number;
}

/**
 * Computes real credit card limit consumption:
 * - All unpaid single credit card expenses across all months (including post-closing purchases).
 * - ALL unpaid installments of installment plans linked to the card (full remaining commitment,
 *   not just the current month's slice).
 * - Unpaid fixed recurring series billed on the card in `referenceMonthKey`.
 */
export function computeCardLimitUsage(
  card: CreditCardRecord,
  referenceMonthKey: string,
  transactions: TransactionRecord[],
  seriesList: FinancialSeriesRecord[],
  overrides: SeriesOverrideRecord[]
): CreditCardLimitUsage {
  const overrideByKey = new Map<string, SeriesOverrideRecord>();
  for (const ov of overrides) {
    overrideByKey.set(`${ov.seriesId}__${ov.monthKey}`, ov);
  }

  let usedLimit = 0;
  let futureInstallments = 0;

  for (const tx of transactions) {
    if (tx.type !== 'Despesa' || tx.creditCardId !== card.id) continue;
    if (tx.status !== 'Pago') {
      usedLimit += roundMoney(tx.amount);
    }
  }

  for (const s of seriesList) {
    if (s.type !== 'Despesa' || s.creditCardId !== card.id) continue;

    if (s.kind === 'installment') {
      const total = s.totalInstallments ?? 2;
      for (let k = 0; k < total; k += 1) {
        const mk = shiftMonthKey(s.startMonth, k);
        if (s.endMonth && diffMonths(mk, s.endMonth) < 0) break;
        const ov = overrideByKey.get(`${s.id}__${mk}`);
        if (ov?.skipped) continue;
        const status: TxStatus = ov?.status ?? 'Pendente';
        if (status !== 'Pago') {
          const amt = roundMoney(ov?.amountOverride ?? s.amount);
          usedLimit += amt;
          if (diffMonths(referenceMonthKey, mk) > 0) {
            futureInstallments += amt;
          }
        }
      }
    } else {
      const offset = diffMonths(s.startMonth, referenceMonthKey);
      if (offset >= 0 && (!s.endMonth || diffMonths(referenceMonthKey, s.endMonth) >= 0)) {
        const ov = overrideByKey.get(`${s.id}__${referenceMonthKey}`);
        if (!ov?.skipped && (ov?.status ?? 'Pendente') !== 'Pago') {
          usedLimit += roundMoney(ov?.amountOverride ?? s.amount);
        }
      }
    }
  }

  const rUsed = roundMoney(usedLimit);
  const rFuture = roundMoney(futureInstallments);
  const rAvailable =
    card.creditLimit > 0 ? roundMoney(Math.max(0, card.creditLimit - rUsed)) : 0;
  const rOver =
    card.creditLimit > 0 && rUsed > card.creditLimit
      ? roundMoney(rUsed - card.creditLimit)
      : 0;
  const limitPct = card.creditLimit > 0 ? Math.round((rUsed / card.creditLimit) * 100) : 0;

  return {
    usedLimit: rUsed,
    availableLimit: rAvailable,
    overLimitAmount: rOver,
    limitPct,
    futureInstallments: rFuture,
  };
}

export interface CreditCardInvoiceSummary {
  card: CreditCardRecord;
  invoiceMonth: string;
  closingDate: string;
  dueDate: string;
  totalAmount: number;
  installmentAmount: number;
  spotAmount: number;
  spotBatchEntry?: ResolvedEntry;
  pendingAmount: number;
  paidAmount: number;
  entryCount: number;
  usedLimit: number;
  availableLimit: number;
  overLimitAmount: number;
  futureInstallments: number;
  limitPct: number;
  status: 'empty' | 'paid' | 'partial' | 'open';
  entries: ResolvedEntry[];
}

export function computeCardInvoices(
  monthKey: string,
  cards: CreditCardRecord[],
  monthEntries: ResolvedEntry[],
  transactions: TransactionRecord[] = [],
  seriesList: FinancialSeriesRecord[] = [],
  overrides: SeriesOverrideRecord[] = []
): CreditCardInvoiceSummary[] {
  return cards.map((card) => {
    const entries = monthEntries.filter(
      (e) => e.type === 'Despesa' && e.creditCardId === card.id
    );
    let totalAmount = 0;
    let installmentAmount = 0;
    let spotAmount = 0;
    let pendingAmount = 0;
    let paidAmount = 0;
    let spotBatchEntry: ResolvedEntry | undefined;
    for (const e of entries) {
      totalAmount += e.amount;
      if (e.origin === 'installment') {
        installmentAmount += e.amount;
      } else {
        spotAmount += e.amount;
        if (
          e.origin === 'single' &&
          !e.sourcePurchaseId &&
          !spotBatchEntry &&
          e.description.toLowerCase().startsWith('gastos à vista')
        ) {
          spotBatchEntry = e;
        }
      }
      if (e.status === 'Pago') paidAmount += e.amount;
      else pendingAmount += e.amount;
    }
    const rTotal = roundMoney(totalAmount);
    const rInstallment = roundMoney(installmentAmount);
    const rSpot = roundMoney(spotAmount);
    const rPending = roundMoney(pendingAmount);
    const rPaid = roundMoney(paidAmount);

    const limitUsage = computeCardLimitUsage(
      card,
      monthKey,
      transactions,
      seriesList,
      overrides
    );

    let status: CreditCardInvoiceSummary['status'] = 'empty';
    if (entries.length > 0) {
      if (rPending === 0) status = 'paid';
      else if (rPaid > 0) status = 'partial';
      else status = 'open';
    }

    return {
      card,
      invoiceMonth: monthKey,
      closingDate: computeInvoiceClosingDate(monthKey, card.closingDay, card.dueDay),
      dueDate: buildDateForMonth(monthKey, card.dueDay),
      totalAmount: rTotal,
      installmentAmount: rInstallment,
      spotAmount: rSpot,
      spotBatchEntry,
      pendingAmount: rPending,
      paidAmount: rPaid,
      entryCount: entries.length,
      usedLimit: limitUsage.usedLimit,
      availableLimit: limitUsage.availableLimit,
      overLimitAmount: limitUsage.overLimitAmount,
      futureInstallments: limitUsage.futureInstallments,
      limitPct: limitUsage.limitPct,
      status,
      entries,
    };
  });
}

export interface MonthTotals {
  income: number;
  expense: number;
  balance: number;
  grocery: number;
  groceryPct: number;
  creditCardTotal: number;
  incomeCount: number;
  expenseCount: number;
}

export function computeMonthTotals(entries: ResolvedEntry[]): MonthTotals {
  let income = 0;
  let expense = 0;
  let grocery = 0;
  let creditCardTotal = 0;
  let incomeCount = 0;
  let expenseCount = 0;

  for (const e of entries) {
    if (e.type === 'Receita') {
      income += e.amount;
      incomeCount += 1;
    } else {
      expense += e.amount;
      expenseCount += 1;
      if (e.category === 'Supermercado') {
        grocery += e.amount;
      }
      if (e.creditCardId) {
        creditCardTotal += e.amount;
      }
    }
  }

  const rIncome = roundMoney(income);
  const rExpense = roundMoney(expense);
  const rGrocery = roundMoney(grocery);

  return {
    income: rIncome,
    expense: rExpense,
    balance: roundMoney(rIncome - rExpense),
    grocery: rGrocery,
    groceryPct: rExpense > 0 ? Math.round((rGrocery / rExpense) * 100) : 0,
    creditCardTotal: roundMoney(creditCardTotal),
    incomeCount,
    expenseCount,
  };
}

export interface CashflowPoint {
  monthKey: string;
  label: string;
  receitas: number;
  despesas: number;
  saldo: number;
}

export function computeCashflowSeries(
  endMonthKey: string,
  windowSize: 6 | 12,
  transactions: TransactionRecord[],
  seriesList: FinancialSeriesRecord[],
  overrides: SeriesOverrideRecord[]
): CashflowPoint[] {
  const points: CashflowPoint[] = [];
  for (let i = windowSize - 1; i >= 0; i -= 1) {
    const mk = shiftMonthKey(endMonthKey, -i);
    const entries = resolveMonthEntries(mk, transactions, seriesList, overrides);
    const totals = computeMonthTotals(entries);
    points.push({
      monthKey: mk,
      label: formatMonthShort(mk),
      receitas: totals.income,
      despesas: totals.expense,
      saldo: totals.balance,
    });
  }
  return points;
}

export interface CategorySlice {
  category: Category;
  amount: number;
  pct: number;
  budget: number;
  budgetPct: number;
  color: string;
}

export function computeCategoryBreakdown(
  entries: ResolvedEntry[],
  categoryBudgets: Partial<Record<Category, number>>
): CategorySlice[] {
  const totals = new Map<Category, number>();
  let totalExpense = 0;

  for (const e of entries) {
    if (e.type !== 'Despesa') continue;
    totalExpense += e.amount;
    // Consolidate all credit card spending (installments + lump-sum à vista) into Cartão/Parcelamentos
    // so individual card purchases do not fragment the other category slices in charts.
    const bucketCategory: Category =
      e.method === 'Cartão de Crédito' || Boolean(e.creditCardId)
        ? 'Cartão/Parcelamentos'
        : e.category;
    totals.set(bucketCategory, roundMoney((totals.get(bucketCategory) ?? 0) + e.amount));
  }

  const slices: CategorySlice[] = [];
  for (const cat of CATEGORIES) {
    const amount = totals.get(cat) ?? 0;
    const budget = Number(categoryBudgets[cat] ?? 0);
    if (amount <= 0 && budget <= 0) continue;
    slices.push({
      category: cat,
      amount: roundMoney(amount),
      pct: totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0,
      budget: roundMoney(budget),
      budgetPct: budget > 0 ? Math.round((amount / budget) * 100) : 0,
      color: CATEGORY_COLORS[cat],
    });
  }

  slices.sort((a, b) => b.amount - a.amount || b.budget - a.budget);
  return slices;
}

export interface ProjectionPoint {
  monthKey: string;
  label: string;
  fixas: number;
  parcelas: number;
  pendentes: number;
  total: number;
}

export function computeFutureProjection(
  startMonthKey: string,
  windowSize: 6 | 12,
  transactions: TransactionRecord[],
  seriesList: FinancialSeriesRecord[],
  overrides: SeriesOverrideRecord[]
): ProjectionPoint[] {
  const points: ProjectionPoint[] = [];
  for (let i = 0; i < windowSize; i += 1) {
    const mk = shiftMonthKey(startMonthKey, i);
    const entries = resolveMonthEntries(mk, transactions, seriesList, overrides);

    let fixas = 0;
    let parcelas = 0;
    let pendentes = 0;

    for (const e of entries) {
      if (e.type !== 'Despesa') continue;
      if (e.origin === 'fixed') fixas += e.amount;
      else if (e.origin === 'installment') parcelas += e.amount;
      else if (e.status === 'Pendente') pendentes += e.amount;
    }

    const rFixas = roundMoney(fixas);
    const rParcelas = roundMoney(parcelas);
    const rPendentes = roundMoney(pendentes);

    points.push({
      monthKey: mk,
      label: formatMonthShort(mk),
      fixas: rFixas,
      parcelas: rParcelas,
      pendentes: rPendentes,
      total: roundMoney(rFixas + rParcelas + rPendentes),
    });
  }
  return points;
}

export interface InstallmentCommitment {
  seriesId: string;
  description: string;
  category: Category;
  method: PaymentMethod;
  currentIndex: number;
  totalInstallments: number;
  remainingInstallments: number;
  installmentAmount: number;
  remainingTotal: number;
  payoffMonthKey: string;
  payoffLabel: string;
}

export function computeInstallmentCommitments(
  referenceMonthKey: string,
  seriesList: FinancialSeriesRecord[],
  overrides: SeriesOverrideRecord[]
): InstallmentCommitment[] {
  const skippedMap = new Set<string>();
  for (const ov of overrides) {
    if (ov.skipped) skippedMap.add(`${ov.seriesId}__${ov.monthKey}`);
  }

  const list: InstallmentCommitment[] = [];
  for (const s of seriesList) {
    if (s.kind !== 'installment' || s.type !== 'Despesa') continue;
    const total = s.totalInstallments ?? 2;
    const offset = diffMonths(s.startMonth, referenceMonthKey);
    const currentIndex = offset + 1;
    if (currentIndex > total) continue;

    const effectiveCurrent = Math.max(0, currentIndex);
    const startRemaining = Math.max(0, offset);
    let remainingInstallments = 0;
    for (let k = startRemaining; k < total; k += 1) {
      const mk = shiftMonthKey(s.startMonth, k);
      if (!skippedMap.has(`${s.id}__${mk}`)) {
        remainingInstallments += 1;
      }
    }

    if (remainingInstallments <= 0) continue;
    const payoffMonthKey = shiftMonthKey(s.startMonth, total - 1);

    list.push({
      seriesId: s.id,
      description: s.description,
      category: s.category,
      method: s.method,
      currentIndex: effectiveCurrent,
      totalInstallments: total,
      remainingInstallments,
      installmentAmount: roundMoney(s.amount),
      remainingTotal: roundMoney(remainingInstallments * s.amount),
      payoffMonthKey,
      payoffLabel: formatMonthShort(payoffMonthKey),
    });
  }

  list.sort((a, b) => a.payoffMonthKey.localeCompare(b.payoffMonthKey));
  return list;
}

export function findNextDueEntry(entries: ResolvedEntry[]): ResolvedEntry | null {
  const pending = entries
    .filter((e) => e.type === 'Despesa' && e.status === 'Pendente')
    .sort((a, b) => a.date.localeCompare(b.date));
  return pending[0] ?? null;
}

export type NextDueItem =
  | { kind: 'entry'; date: string; entry: ResolvedEntry }
  | { kind: 'invoice'; date: string; invoice: CreditCardInvoiceSummary };

/**
 * Finds the next pending bill without exposing individual credit card purchases:
 * active card charges are represented exclusively by their consolidated invoice.
 */
export function findNextDueItem(
  entries: ResolvedEntry[],
  cardInvoices: CreditCardInvoiceSummary[]
): NextDueItem | null {
  const activeCardIds = new Set(cardInvoices.map((inv) => inv.card.id));
  const candidates: NextDueItem[] = [];

  for (const e of entries) {
    if (e.type !== 'Despesa' || e.status !== 'Pendente') continue;
    if (e.creditCardId && activeCardIds.has(e.creditCardId)) continue;
    candidates.push({ kind: 'entry', date: e.date, entry: e });
  }

  for (const inv of cardInvoices) {
    if (inv.pendingAmount > 0) {
      candidates.push({ kind: 'invoice', date: inv.dueDate, invoice: inv });
    }
  }

  candidates.sort((a, b) => a.date.localeCompare(b.date));
  return candidates[0] ?? null;
}
