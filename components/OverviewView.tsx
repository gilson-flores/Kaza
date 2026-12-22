'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  ShoppingCart,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Settings2,
  CreditCard,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  formatBRL,
  formatDayMonthBR,
  formatMonthLabel,
  shiftMonthKey,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type SeriesOverrideRecord,
  type TransactionRecord,
  type UserProfile,
} from '@/lib/domain';
import {
  computeCardInvoices,
  computeCashflowSeries,
  computeCategoryBreakdown,
  computeFutureProjection,
  computeInstallmentCommitments,
  computeMonthTotals,
  findNextDueItem,
  resolveMonthEntries,
  type CreditCardInvoiceSummary,
  type ResolvedEntry,
} from '@/lib/projection';
import { OverviewCharts } from './OverviewCharts';
import { BudgetModal } from './BudgetModal';

interface OverviewViewProps {
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
  profile: UserProfile;
  creditCards: CreditCardRecord[];
  transactions: TransactionRecord[];
  series: FinancialSeriesRecord[];
  overrides: SeriesOverrideRecord[];
  onGoToCalculator: () => void;
  onGoToFinances: () => void;
  onOpenCardInvoice: (cardId: string) => void;
  onGoToCardSettings: () => void;
  onNewTransaction: () => void;
  onTogglePaid: (entry: ResolvedEntry) => Promise<void>;
  onPayInvoice: (invoice: CreditCardInvoiceSummary) => Promise<void>;
  onSaveBudgets: (payload: {
    monthlyBudget: number;
    categoryBudgets: Partial<Record<Category, number>>;
  }) => Promise<void>;
}

export function OverviewView({
  selectedMonth,
  onChangeMonth,
  profile,
  creditCards,
  transactions,
  series,
  overrides,
  onGoToCalculator,
  onGoToFinances,
  onOpenCardInvoice,
  onGoToCardSettings,
  onNewTransaction,
  onTogglePaid,
  onPayInvoice,
  onSaveBudgets,
}: OverviewViewProps) {
  const [cashflowWindow, setCashflowWindow] = useState<6 | 12>(6);
  const [projectionWindow, setProjectionWindow] = useState<6 | 12>(6);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);

  const monthEntries = useMemo(
    () => resolveMonthEntries(selectedMonth, transactions, series, overrides),
    [selectedMonth, transactions, series, overrides]
  );

  const totals = useMemo(() => computeMonthTotals(monthEntries), [monthEntries]);

  const cardInvoices = useMemo(
    () =>
      computeCardInvoices(
        selectedMonth,
        creditCards,
        monthEntries,
        transactions,
        series,
        overrides
      ),
    [selectedMonth, creditCards, monthEntries, transactions, series, overrides]
  );

  const cashflowData = useMemo(
    () => computeCashflowSeries(selectedMonth, cashflowWindow, transactions, series, overrides),
    [selectedMonth, cashflowWindow, transactions, series, overrides]
  );

  const categorySlices = useMemo(
    () => computeCategoryBreakdown(monthEntries, profile.categoryBudgets),
    [monthEntries, profile.categoryBudgets]
  );

  const projectionData = useMemo(
    () => computeFutureProjection(selectedMonth, projectionWindow, transactions, series, overrides),
    [selectedMonth, projectionWindow, transactions, series, overrides]
  );

  const installments = useMemo(
    () => computeInstallmentCommitments(selectedMonth, series, overrides),
    [selectedMonth, series, overrides]
  );

  const nextDue = useMemo(
    () => findNextDueItem(monthEntries, cardInvoices),
    [monthEntries, cardInvoices]
  );

  const activeCardIds = useMemo(() => new Set(creditCards.map((c) => c.id)), [creditCards]);
  const recentFive = useMemo(
    () =>
      monthEntries
        .filter((e) => !(e.creditCardId && activeCardIds.has(e.creditCardId)))
        .slice(0, 5),
    [monthEntries, activeCardIds]
  );

  const budget = profile.monthlyBudget;
  const budgetPct = budget > 0 ? Math.round((totals.expense / budget) * 100) : 0;
  const isOver = budget > 0 && budgetPct >= 100;
  const isWarn = budget > 0 && budgetPct >= 80 && budgetPct < 100;

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="px-4 lg:px-8 py-5 lg:py-8 pb-24 lg:pb-10"
    >
      <div className="max-w-[1280px] mx-auto flex flex-col gap-6">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-headline text-2xl font-bold text-dark-on-surface tracking-tight">
                Visão Geral
              </h1>
              <p className="text-xs text-dark-on-surface-variant">Resumo financeiro da casa</p>
            </div>

            <div className="inline-flex items-center gap-1 px-1.5 py-1 rounded-full bg-dark-surface-container/80 border border-dark-outline-variant/40">
              <button
                type="button"
                onClick={() => onChangeMonth(shiftMonthKey(selectedMonth, -1))}
                aria-label="Mês anterior"
                className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
              </button>
              <span className="text-xs font-semibold text-dark-on-surface px-2 min-w-[116px] text-center tabular-nums whitespace-nowrap">
                {formatMonthLabel(selectedMonth)}
              </span>
              <button
                type="button"
                onClick={() => onChangeMonth(shiftMonthKey(selectedMonth, 1))}
                aria-label="Próximo mês"
                className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoToCalculator}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>Iniciar Compra no Mercado</span>
          </button>
        </header>

        {/* Top 4 KPI Cards */}
        <section
          aria-label="Indicadores do mês"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4 items-stretch"
        >
          <article className="h-full p-4 lg:p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Saldo do Mês
              </span>
              <Wallet
                className={`w-4 h-4 shrink-0 ${
                  totals.balance >= 0 ? 'text-emerald-accent' : 'text-coral-expense'
                }`}
                strokeWidth={1.75}
              />
            </div>
            <div>
              <p
                className={`font-headline text-lg lg:text-xl font-bold tabular-nums ${
                  totals.balance > 0
                    ? 'text-emerald-accent'
                    : totals.balance < 0
                      ? 'text-coral-expense'
                      : 'text-dark-on-surface'
                }`}
              >
                {formatBRL(totals.balance)}
              </p>
              <p className="text-xs text-dark-on-surface-variant mt-1">
                {totals.balance >= 0 ? 'Disponível' : 'Déficit no mês'}
              </p>
            </div>
          </article>

          <article className="h-full p-4 lg:p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Total de Receitas
              </span>
              <ArrowUpRight className="w-4 h-4 text-emerald-accent shrink-0" strokeWidth={1.75} />
            </div>
            <div>
              <p className="font-headline text-lg lg:text-xl font-bold text-dark-on-surface tabular-nums">
                {formatBRL(totals.income)}
              </p>
              <p className="text-xs text-dark-primary mt-1 tabular-nums">
                {totals.incomeCount}{' '}
                {totals.incomeCount === 1 ? 'entrada no mês' : 'entradas no mês'}
              </p>
            </div>
          </article>

          <article className="h-full p-4 lg:p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Total de Despesas
              </span>
              <ArrowDownRight className="w-4 h-4 text-coral-expense shrink-0" strokeWidth={1.75} />
            </div>
            <div>
              <p className="font-headline text-lg lg:text-xl font-bold text-coral-expense tabular-nums">
                {formatBRL(totals.expense)}
              </p>
              <p className="text-xs text-dark-on-surface-variant mt-1">
                {totals.expenseCount}{' '}
                {totals.expenseCount === 1 ? 'lançamento no mês' : 'lançamentos no mês'}
              </p>
            </div>
          </article>

          <article className="h-full p-4 lg:p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Supermercado
              </span>
              <ShoppingCart className="w-4 h-4 text-dark-primary shrink-0" strokeWidth={1.75} />
            </div>
            <div>
              <p className="font-headline text-lg lg:text-xl font-bold text-dark-on-surface tabular-nums">
                {formatBRL(totals.grocery)}
              </p>
              <p className="text-xs text-dark-on-surface-variant mt-1 tabular-nums">
                {totals.groceryPct}% das despesas
              </p>
            </div>
          </article>
        </section>

        {/* Monthly Household Budget Bar */}
        <section
          aria-label="Orçamento mensal da casa"
          className="p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-headline text-base font-semibold text-dark-on-surface">
                Orçamento Mensal da Casa
              </h2>
              {budget > 0 && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums ${
                    isOver
                      ? 'text-coral-expense'
                      : isWarn
                        ? 'text-amber-alert'
                        : 'text-dark-primary'
                  }`}
                >
                  {isOver || isWarn ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  )}
                  <span>
                    {isOver
                      ? `Estouro: ${budgetPct}%`
                      : isWarn
                        ? `Atenção: ${budgetPct}%`
                        : `Saudável: ${budgetPct}%`}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {budget > 0 && (
                <span className="text-xs text-dark-on-surface-variant font-mono tabular-nums">
                  {formatBRL(totals.expense)} de {formatBRL(budget)}
                </span>
              )}
              <button
                type="button"
                onClick={() => setBudgetModalOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-dark-primary hover:underline whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{budget > 0 ? 'Editar orçamento' : 'Definir orçamento'}</span>
              </button>
            </div>
          </div>

          {budget === 0 ? (
            <p className="text-xs text-dark-on-surface-variant">
              Defina um teto mensal para receber alertas automáticos ao atingir 80% e 100% do limite
              da casa.
            </p>
          ) : (
            <>
              <div
                className="w-full h-2.5 rounded-full bg-dark-surface-container-lowest overflow-hidden border border-dark-outline-variant/30"
                role="progressbar"
                aria-valuenow={Math.min(budgetPct, 100)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    isOver ? 'bg-coral-expense' : isWarn ? 'bg-amber-alert' : 'bg-emerald-accent'
                  }`}
                  style={{ width: `${Math.min(budgetPct, 100)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-dark-on-surface-variant tabular-nums">
                <span>
                  {totals.expense > budget
                    ? `Limite ultrapassado em ${formatBRL(totals.expense - budget)}`
                    : `Restam ${formatBRL(budget - totals.expense)} para o teto mensal`}
                </span>
                <span className="font-mono">Alerta em 80%</span>
              </div>
            </>
          )}
        </section>

        {/* Credit Card Invoices included in this month's cost */}
        {creditCards.length > 0 && (
          <section
            aria-label="Faturas de cartão somadas ao mês"
            className="p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
                <h2 className="font-headline text-base font-semibold text-dark-on-surface">
                  Faturas no Custo do Mês
                </h2>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-sm font-bold text-coral-expense tabular-nums">
                  {formatBRL(totals.creditCardTotal)}
                </span>
                <button
                  type="button"
                  onClick={onGoToCardSettings}
                  className="text-xs font-semibold text-dark-primary hover:underline whitespace-nowrap"
                >
                  Gerenciar cartões
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {cardInvoices.map((inv) => (
                <button
                  key={inv.card.id}
                  type="button"
                  onClick={() => onOpenCardInvoice(inv.card.id)}
                  className="text-left p-3 rounded-xl bg-dark-surface-container-low/80 border border-dark-outline-variant/30 hover:border-emerald-accent/40 transition-colors flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: inv.card.color }}
                      />
                      <span className="text-xs font-semibold text-dark-on-surface truncate">
                        {inv.card.name}
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-dark-primary shrink-0">
                      Ver fatura
                    </span>
                  </div>
                  <p className="font-mono text-sm font-bold text-dark-on-surface tabular-nums">
                    {formatBRL(inv.totalAmount)}
                  </p>
                  {inv.totalAmount > 0 && (
                    <p className="text-[10px] text-dark-on-surface-variant tabular-nums">
                      Parc. {formatBRL(inv.installmentAmount)} · À vista {formatBRL(inv.spotAmount)}
                    </p>
                  )}
                  <p className="text-[11px] text-dark-on-surface-variant tabular-nums">
                    Vence {formatDayMonthBR(inv.dueDate)} ·{' '}
                    {inv.status === 'paid'
                      ? 'Paga'
                      : inv.status === 'empty'
                        ? 'Zerada'
                        : inv.status === 'partial'
                          ? 'Parcial'
                          : 'Aberta'}
                  </p>
                  {inv.card.creditLimit > 0 && (
                    <div className="flex flex-col gap-1 pt-1">
                      <div className="w-full h-1 rounded-full bg-dark-surface-container-lowest overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, inv.limitPct)}%`,
                            backgroundColor:
                              inv.limitPct >= 95
                                ? '#EF4444'
                                : inv.limitPct >= 80
                                  ? '#F59E0B'
                                  : inv.card.color,
                          }}
                        />
                      </div>
                      <p className="text-[10px] text-dark-on-surface-variant tabular-nums">
                        {inv.overLimitAmount > 0
                          ? `Limite estourado em ${formatBRL(inv.overLimitAmount)}`
                          : `Disp. ${formatBRL(inv.availableLimit)} (${inv.limitPct}% usado)`}
                      </p>
                    </div>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Detailed Interactive Charts Suite */}
        <OverviewCharts
          cashflowData={cashflowData}
          cashflowWindow={cashflowWindow}
          onChangeCashflowWindow={setCashflowWindow}
          categorySlices={categorySlices}
          totalExpense={totals.expense}
          projectionData={projectionData}
          projectionWindow={projectionWindow}
          onChangeProjectionWindow={setProjectionWindow}
          installments={installments}
          onNewTransaction={onNewTransaction}
          onEditBudgets={() => setBudgetModalOpen(true)}
        />

        {/* Operational Strip: Next Due + Last 5 Movements */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section
            aria-label="Próximo vencimento"
            className={`lg:col-span-5 p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border ${
              nextDue ? 'border-amber-alert/40' : 'border-dark-outline-variant/40'
            } flex flex-col gap-4`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  nextDue
                    ? 'bg-dark-warning-container/70 text-dark-warning'
                    : 'bg-dark-surface-container-high text-dark-outline'
                }`}
              >
                <Calendar className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs font-semibold ${
                    nextDue ? 'text-dark-warning' : 'text-dark-on-surface-variant'
                  }`}
                >
                  Próximo Vencimento
                </p>
                {nextDue ? (
                  <p className="font-headline text-base font-semibold text-dark-on-surface truncate">
                    {nextDue.kind === 'invoice'
                      ? `Fatura ${nextDue.invoice.card.name}`
                      : nextDue.entry.description}
                  </p>
                ) : (
                  <p className="text-sm text-dark-on-surface-variant">
                    Nenhuma conta pendente neste mês
                  </p>
                )}
              </div>
            </div>

            {nextDue && (
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-dark-outline-variant/30">
                <div className="text-xs text-dark-on-surface-variant tabular-nums">
                  {nextDue.kind === 'invoice' ? (
                    <>
                      {formatDayMonthBR(nextDue.invoice.dueDate)} · Cartão de Crédito ·{' '}
                      {nextDue.invoice.entryCount}{' '}
                      {nextDue.invoice.entryCount === 1 ? 'lançamento' : 'lançamentos'}
                    </>
                  ) : (
                    <>
                      {formatDayMonthBR(nextDue.entry.date)} · {nextDue.entry.category}
                      {nextDue.entry.installmentLabel
                        ? ` · ${nextDue.entry.installmentLabel}`
                        : ''}
                    </>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-headline text-base font-bold text-dark-on-surface tabular-nums">
                    {formatBRL(
                      nextDue.kind === 'invoice'
                        ? nextDue.invoice.pendingAmount
                        : nextDue.entry.amount
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void (nextDue.kind === 'invoice'
                        ? onPayInvoice(nextDue.invoice)
                        : onTogglePaid(nextDue.entry))
                    }
                    className="min-h-[36px] px-3.5 rounded-full bg-dark-secondary-container/80 border border-emerald-accent/30 text-dark-primary text-xs font-semibold hover:bg-emerald-accent hover:text-dark-on-primary transition-colors whitespace-nowrap"
                  >
                    {nextDue.kind === 'invoice' ? 'Pagar fatura' : 'Marcar pago'}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section
            aria-label="Últimas 5 movimentações"
            className="lg:col-span-7 p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-base font-semibold text-dark-on-surface">
                Últimas 5 Movimentações
              </h2>
              <button
                type="button"
                onClick={onGoToFinances}
                className="text-xs font-semibold text-dark-primary hover:underline whitespace-nowrap"
              >
                Ver todas
              </button>
            </div>

            {recentFive.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <p className="text-sm text-dark-on-surface-variant">
                  Nenhum lançamento registrado em {formatMonthLabel(selectedMonth)}.
                </p>
                <button
                  type="button"
                  onClick={onNewTransaction}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-dark-primary hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                  Criar primeiro lançamento
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-dark-outline-variant/25">
                {recentFive.map((entry) => {
                  const isInc = entry.type === 'Receita';
                  return (
                    <li
                      key={entry.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-dark-on-surface truncate">
                          {entry.description}
                        </p>
                        <p className="text-xs text-dark-on-surface-variant mt-0.5 truncate">
                          {entry.category} · {formatDayMonthBR(entry.date)} · {entry.method}
                          {entry.installmentLabel ? ` · ${entry.installmentLabel}` : ''}
                          {entry.origin === 'fixed' ? ' · Fixa' : ''}
                          {` · ${entry.status}`}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                          isInc ? 'text-emerald-accent' : 'text-coral-expense'
                        }`}
                      >
                        {isInc ? '+' : '-'} {formatBRL(entry.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <BudgetModal
        open={budgetModalOpen}
        profile={profile}
        onClose={() => setBudgetModalOpen(false)}
        onSave={onSaveBudgets}
      />
    </motion.main>
  );
}
