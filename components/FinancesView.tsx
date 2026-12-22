'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Check,
  Pencil,
  Trash2,
  X,
  CreditCard,
  Settings2,
  Loader2,
  Layers,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CATEGORIES,
  formatBRL,
  formatDayMonthBR,
  formatMonthLabel,
  roundMoney,
  shiftMonthKey,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type SeriesOverrideRecord,
  type TagRecord,
  type TransactionRecord,
} from '@/lib/domain';
import {
  computeCardInvoices,
  computeMonthTotals,
  resolveMonthEntries,
  type CreditCardInvoiceSummary,
  type ResolvedEntry,
} from '@/lib/projection';

interface FinancesViewProps {
  selectedMonth: string;
  onChangeMonth: (mk: string) => void;
  creditCards: CreditCardRecord[];
  tags: TagRecord[];
  transactions: TransactionRecord[];
  series: FinancialSeriesRecord[];
  overrides: SeriesOverrideRecord[];
  openInvoiceCardId?: string | null;
  onChangeOpenInvoiceCardId?: (cardId: string | null) => void;
  onNewTransaction: () => void;
  onNewCardInstallment: (cardId: string) => void;
  onSaveCardSpotBatch: (payload: {
    card: CreditCardRecord;
    invoiceMonth: string;
    closingDate: string;
    amount: number;
    existingEntry?: ResolvedEntry;
  }) => Promise<void>;
  onEditEntry: (entry: ResolvedEntry) => void;
  onTogglePaid: (entry: ResolvedEntry) => Promise<void>;
  onPayInvoice: (invoice: CreditCardInvoiceSummary) => Promise<void>;
  onGoToCardSettings: () => void;
  onDeleteSingle: (id: string) => Promise<void>;
  onDeleteSeriesOccurrence: (
    entry: ResolvedEntry,
    action: 'skip-month' | 'end-series' | 'delete-all'
  ) => Promise<void>;
}

function CardSpotBatchModal({
  invoice,
  onClose,
  onSave,
}: {
  invoice: CreditCardInvoiceSummary;
  onClose: () => void;
  onSave: (amount: number) => Promise<void>;
}) {
  const otherSpotAmount = roundMoney(
    Math.max(0, invoice.spotAmount - (invoice.spotBatchEntry?.amount ?? 0))
  );
  const baseCommitted = roundMoney(invoice.installmentAmount + otherSpotAmount);
  const [inputMode, setInputMode] = useState<'spot' | 'invoiceTotal'>('spot');
  const [rawValue, setRawValue] = useState(
    invoice.spotBatchEntry ? String(invoice.spotBatchEntry.amount) : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsedNum = Number(rawValue.replace(',', '.'));
  const computedSpotAmount =
    Number.isFinite(parsedNum) && parsedNum > 0
      ? inputMode === 'spot'
        ? roundMoney(parsedNum)
        : roundMoney(parsedNum - baseCommitted)
      : 0;
  const computedFinalInvoice =
    computedSpotAmount > 0 ? roundMoney(baseCommitted + computedSpotAmount) : baseCommitted;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    if (computedSpotAmount <= 0 || computedSpotAmount > 10_000_000) {
      setError(
        `O total da fatura precisa ser maior que os parcelamentos já lançados (${formatBRL(baseCommitted)}).`
      );
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(computedSpotAmount);
      onClose();
    } catch {
      setError('Não foi possível salvar o lote à vista.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-dark-scrim/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 20, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-base font-bold text-dark-on-surface">
              {invoice.spotBatchEntry ? 'Atualizar gastos à vista' : 'Lançar gastos à vista (lote)'}
            </h2>
            <p className="text-xs text-dark-on-surface-variant">
              {invoice.card.name} · Fatura de {formatMonthLabel(invoice.invoiceMonth)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30 flex items-center justify-between text-xs tabular-nums">
          <span className="text-dark-on-surface-variant">Parcelamentos nesta fatura</span>
          <strong className="font-mono text-dark-on-surface">
            {formatBRL(invoice.installmentAmount)}
          </strong>
        </div>

        <div className="grid grid-cols-2 p-1 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/40 text-xs">
          <button
            type="button"
            onClick={() => {
              setInputMode('spot');
              setError('');
            }}
            className={`py-2 rounded-lg font-semibold transition-colors ${
              inputMode === 'spot'
                ? 'bg-dark-secondary-container text-dark-primary'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            Valor à vista
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('invoiceTotal');
              setError('');
            }}
            className={`py-2 rounded-lg font-semibold transition-colors ${
              inputMode === 'invoiceTotal'
                ? 'bg-dark-secondary-container text-dark-primary'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            Total da fatura
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-dark-on-surface-variant">
              {inputMode === 'spot'
                ? 'Total dos gastos à vista no mês (R$)'
                : 'Valor total fechado na fatura (R$)'}
            </span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              autoFocus
              placeholder={inputMode === 'spot' ? 'Ex.: 2000,00' : 'Ex.: 2349,00'}
              value={rawValue}
              onChange={(e) => {
                setRawValue(e.target.value);
                setError('');
              }}
              className="w-full min-h-[46px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-base font-mono text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
            />
          </label>

          <div className="p-3 rounded-xl bg-dark-surface-container-low/80 border border-dark-outline-variant/30 text-xs space-y-1 tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-dark-on-surface-variant">Lote à vista que será lançado:</span>
              <strong className="font-mono text-dark-primary">
                {computedSpotAmount > 0 ? formatBRL(computedSpotAmount) : '—'}
              </strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-dark-on-surface-variant">Fatura total resultante:</span>
              <strong className="font-mono text-dark-on-surface">
                {formatBRL(computedFinalInvoice)}
              </strong>
            </div>
            <p className="text-[11px] text-dark-on-surface-variant pt-1">
              Entra agrupado na categoria <strong className="text-dark-on-surface">Cartão/Parcelamentos</strong> nos gráficos.
            </p>
          </div>

          {error && (
            <p role="alert" className="text-xs text-coral-expense">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{invoice.spotBatchEntry ? 'Atualizar lote à vista' : 'Salvar lote à vista'}</span>
          </button>
        </form>
      </motion.div>
    </motion.div>
  );
}

export function FinancesView({
  selectedMonth,
  onChangeMonth,
  creditCards,
  tags,
  transactions,
  series,
  overrides,
  openInvoiceCardId,
  onChangeOpenInvoiceCardId,
  onNewTransaction,
  onNewCardInstallment,
  onSaveCardSpotBatch,
  onEditEntry,
  onTogglePaid,
  onPayInvoice,
  onGoToCardSettings,
  onDeleteSingle,
  onDeleteSeriesOccurrence,
}: FinancesViewProps) {
  const [typeFilter, setTypeFilter] = useState<'Todas' | 'Receita' | 'Despesa'>('Todas');
  const [categoryFilter, setCategoryFilter] = useState<'Todas' | Category>('Todas');
  const [statusFilter, setStatusFilter] = useState<
    'Todos' | 'Pago' | 'Pendente' | 'Parcelamentos' | 'Fixo'
  >('Todos');
  const [localInvoiceCardId, setLocalInvoiceCardId] = useState<string | null>(null);
  const [spotBatchInvoice, setSpotBatchInvoice] = useState<CreditCardInvoiceSummary | null>(null);
  const [tagFilter, setTagFilter] = useState<string>('Todas');
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ResolvedEntry | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payingCardId, setPayingCardId] = useState<string | null>(null);

  const activeInvoiceCardId =
    openInvoiceCardId !== undefined ? openInvoiceCardId : localInvoiceCardId;
  const setActiveInvoiceCardId = (next: string | null) => {
    if (onChangeOpenInvoiceCardId) onChangeOpenInvoiceCardId(next);
    else setLocalInvoiceCardId(next);
  };

  const monthEntries = useMemo(
    () => resolveMonthEntries(selectedMonth, transactions, series, overrides),
    [selectedMonth, transactions, series, overrides]
  );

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

  const cardMap = useMemo(() => new Map(creditCards.map((c) => [c.id, c])), [creditCards]);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const effectiveInvoiceCardId =
    activeInvoiceCardId && cardMap.has(activeInvoiceCardId) ? activeInvoiceCardId : null;
  const activeInvoice = effectiveInvoiceCardId
    ? cardInvoices.find((inv) => inv.card.id === effectiveInvoiceCardId) ?? null
    : null;

  const monthInvoicesTotal = useMemo(
    () => roundMoney(cardInvoices.reduce((sum, inv) => sum + inv.totalAmount, 0)),
    [cardInvoices]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthEntries.filter((entry) => {
      // Credit card entries belonging to active cards ONLY appear when the user opens that card's invoice.
      const belongsToActiveCard = Boolean(entry.creditCardId && cardMap.has(entry.creditCardId));
      if (effectiveInvoiceCardId) {
        if (entry.creditCardId !== effectiveInvoiceCardId) return false;
      } else {
        if (belongsToActiveCard) return false;
      }

      if (!effectiveInvoiceCardId && typeFilter !== 'Todas' && entry.type !== typeFilter) {
        return false;
      }
      if (categoryFilter !== 'Todas' && entry.category !== categoryFilter) return false;
      if (statusFilter === 'Pago' || statusFilter === 'Pendente') {
        if (entry.status !== statusFilter) return false;
      } else if (statusFilter === 'Parcelamentos') {
        if (entry.origin !== 'installment') return false;
      } else if (statusFilter === 'Fixo') {
        if (entry.origin !== 'fixed') return false;
      }
      if (tagFilter !== 'Todas' && !(entry.tagIds ?? []).includes(tagFilter)) return false;
      if (
        q &&
        !entry.description.toLowerCase().includes(q) &&
        !entry.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    monthEntries,
    cardMap,
    effectiveInvoiceCardId,
    typeFilter,
    categoryFilter,
    statusFilter,
    tagFilter,
    searchQuery,
  ]);

  const summary = useMemo(() => computeMonthTotals(filtered), [filtered]);
  const hasNarrowFilter =
    categoryFilter !== 'Todas' ||
    tagFilter !== 'Todas' ||
    statusFilter !== 'Todos' ||
    searchQuery.trim().length > 0;
  const includeInvoicesInStrip =
    !effectiveInvoiceCardId && !hasNarrowFilter && typeFilter !== 'Receita';
  const stripExpense = includeInvoicesInStrip
    ? roundMoney(summary.expense + monthInvoicesTotal)
    : summary.expense;
  const stripBalance = includeInvoicesInStrip
    ? roundMoney(summary.income - stripExpense)
    : summary.balance;
  const invoiceFilteredPaid = useMemo(
    () =>
      roundMoney(
        filtered.filter((e) => e.status === 'Pago').reduce((sum, e) => sum + e.amount, 0)
      ),
    [filtered]
  );
  const invoiceFilteredPending = useMemo(
    () =>
      roundMoney(
        filtered.filter((e) => e.status !== 'Pago').reduce((sum, e) => sum + e.amount, 0)
      ),
    [filtered]
  );

  const handlePayInvoiceClick = async (inv: CreditCardInvoiceSummary) => {
    setPayingCardId(inv.card.id);
    try {
      await onPayInvoice(inv);
    } finally {
      setPayingCardId(null);
    }
  };

  const handleToggle = async (entry: ResolvedEntry) => {
    setBusyId(entry.id);
    try {
      await onTogglePaid(entry);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteClick = async (entry: ResolvedEntry) => {
    if (entry.origin === 'single') {
      setBusyId(entry.id);
      try {
        await onDeleteSingle(entry.id);
      } finally {
        setBusyId(null);
      }
    } else {
      setDeleteTarget(entry);
    }
  };

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="px-4 lg:px-8 py-5 lg:py-8 pb-36 lg:pb-24"
    >
      <div className="max-w-[1280px] mx-auto flex flex-col gap-5">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-headline text-2xl font-bold text-dark-on-surface tracking-tight">
                Finanças
              </h1>
              <p className="text-xs text-dark-on-surface-variant">
                Receitas, despesas fixas e parcelamentos
              </p>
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

          <div
            className="inline-grid grid-cols-3 p-1 rounded-full bg-dark-surface-container/80 border border-dark-outline-variant/40 self-start md:self-auto"
            role="tablist"
            aria-label="Filtrar por tipo"
          >
            {(['Todas', 'Receita', 'Despesa'] as const).map((t) => {
              const active = typeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTypeFilter(t)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-dark-secondary-container text-dark-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {t === 'Todas' ? 'Todas' : t === 'Receita' ? 'Receitas' : 'Despesas'}
                </button>
              );
            })}
          </div>
        </header>

        {/* Faturas dos Cartões de Crédito */}
        {creditCards.length > 0 && (
          <section aria-label="Faturas dos cartões de crédito" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
                <h2 className="font-headline text-sm font-bold text-dark-on-surface">
                  Faturas de {formatMonthLabel(selectedMonth)}
                </h2>
              </div>
              <button
                type="button"
                onClick={onGoToCardSettings}
                className="inline-flex items-center gap-1 text-xs font-semibold text-dark-primary hover:underline whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Gerenciar cartões</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {cardInvoices.map((inv) => {
                const isSelected = effectiveInvoiceCardId === inv.card.id;
                const pctClamped = Math.min(100, inv.limitPct);
                return (
                  <article
                    key={inv.card.id}
                    className={`p-4 rounded-2xl bg-dark-surface-container/75 border transition-colors flex flex-col gap-3 relative overflow-hidden ${
                      isSelected ? 'border-emerald-accent' : 'border-dark-outline-variant/40'
                    }`}
                  >
                    <div
                      className="absolute top-0 inset-x-0 h-1"
                      style={{ backgroundColor: inv.card.color }}
                    />
                    <div className="flex items-start justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveInvoiceCardId(isSelected ? null : inv.card.id)
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="font-headline text-sm font-bold text-dark-on-surface truncate">
                          {inv.card.name}
                          {inv.card.lastFour ? (
                            <span className="ml-1.5 font-mono text-[11px] font-normal text-dark-on-surface-variant">
                              ••{inv.card.lastFour}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-dark-on-surface-variant tabular-nums">
                          Fecha {formatDayMonthBR(inv.closingDate)} · Vence{' '}
                          {formatDayMonthBR(inv.dueDate)}
                        </p>
                      </button>
                      <span
                        className={`text-[11px] font-semibold whitespace-nowrap ${
                          inv.status === 'paid'
                            ? 'text-dark-primary'
                            : inv.status === 'empty'
                              ? 'text-dark-outline'
                              : 'text-dark-warning'
                        }`}
                      >
                        {inv.status === 'paid'
                          ? 'Paga'
                          : inv.status === 'partial'
                            ? 'Parcial'
                            : inv.status === 'open'
                              ? 'Aberta'
                              : 'Zerada'}
                      </span>
                    </div>

                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <p className="text-[11px] text-dark-on-surface-variant">Fatura do mês</p>
                          <p className="font-mono text-base font-bold text-dark-on-surface tabular-nums">
                            {formatBRL(inv.totalAmount)}
                          </p>
                          <p className="text-[11px] text-dark-on-surface-variant tabular-nums">
                            Parc. {formatBRL(inv.installmentAmount)} · À vista{' '}
                            {formatBRL(inv.spotAmount)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveInvoiceCardId(isSelected ? null : inv.card.id)
                            }
                            className={`min-h-[34px] px-3 rounded-full border text-xs font-semibold transition-colors whitespace-nowrap ${
                              isSelected
                                ? 'bg-emerald-accent border-emerald-accent text-dark-on-primary'
                                : 'bg-dark-surface-container-lowest border-dark-outline-variant/50 text-dark-on-surface hover:border-emerald-accent'
                            }`}
                          >
                            {isSelected ? 'Ocultar fatura' : 'Ver fatura'}
                          </button>
                          {inv.pendingAmount > 0 && (
                            <button
                              type="button"
                              disabled={payingCardId === inv.card.id}
                              onClick={() => void handlePayInvoiceClick(inv)}
                              className="min-h-[34px] px-3 rounded-full bg-dark-secondary-container/80 border border-emerald-accent/35 text-dark-primary text-xs font-semibold hover:bg-emerald-accent hover:text-dark-on-primary transition-colors disabled:opacity-50 whitespace-nowrap"
                            >
                              {payingCardId === inv.card.id ? 'Pagando...' : 'Pagar fatura'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSpotBatchInvoice(inv)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-dark-surface-container-lowest/90 border border-dark-outline-variant/40 text-[11px] font-semibold text-dark-on-surface hover:border-emerald-accent transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5 text-emerald-accent shrink-0" strokeWidth={1.75} />
                          <span>{inv.spotBatchEntry ? 'Editar à vista' : 'Lote à vista'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNewCardInstallment(inv.card.id)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-dark-surface-container-lowest/90 border border-dark-outline-variant/40 text-[11px] font-semibold text-dark-on-surface hover:border-emerald-accent transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 text-emerald-accent shrink-0" strokeWidth={2} />
                          <span>Parcelamento</span>
                        </button>
                      </div>
                    </div>

                    {inv.card.creditLimit > 0 && (
                      <div className="flex flex-col gap-1.5 pt-2 border-t border-dark-outline-variant/25">
                        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                          <span className="text-dark-on-surface-variant">
                            Limite usado:{' '}
                            <strong className="text-dark-on-surface font-mono">
                              {formatBRL(inv.usedLimit)}
                            </strong>{' '}
                            ({inv.limitPct}%)
                          </span>
                          <span
                            className={`font-mono font-semibold ${
                              inv.overLimitAmount > 0 ? 'text-coral-expense' : 'text-dark-primary'
                            }`}
                          >
                            {inv.overLimitAmount > 0
                              ? `Estouro ${formatBRL(inv.overLimitAmount)}`
                              : `Disp. ${formatBRL(inv.availableLimit)}`}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-dark-surface-container-lowest overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{
                              width: `${pctClamped}%`,
                              backgroundColor:
                                inv.limitPct >= 95
                                  ? '#EF4444'
                                  : inv.limitPct >= 80
                                    ? '#F59E0B'
                                    : inv.card.color,
                            }}
                          />
                        </div>
                        {inv.futureInstallments > 0 && (
                          <p className="text-[10px] text-dark-on-surface-variant tabular-nums">
                            Inclui {formatBRL(inv.futureInstallments)} em parcelas futuras
                            consumindo limite.
                          </p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Filter bar */}
        <section
          aria-label="Filtros de categoria, status, tags e busca"
          className="grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <div className="sm:col-span-4 relative flex items-center">
            <Search
              className="w-4 h-4 text-dark-outline absolute left-3 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="search"
              placeholder="Buscar lançamento..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface placeholder:text-dark-outline text-sm focus:outline-none focus:border-emerald-accent"
            />
          </div>
          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'Todas' | Category)}
            className="sm:col-span-3 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
          >
            <option value="Todas">Todas as categorias</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por tag"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="sm:col-span-3 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
          >
            <option value="Todas">Todas as tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por status ou recorrência"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'Todos' | 'Pago' | 'Pendente' | 'Parcelamentos' | 'Fixo'
              )
            }
            className="sm:col-span-2 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
          >
            <option value="Todos">Todos status</option>
            <option value="Pago">Pago</option>
            <option value="Pendente">Pendente</option>
            <option value="Parcelamentos">Parcelamentos</option>
            <option value="Fixo">Fixo</option>
          </select>
        </section>

        {activeInvoice ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-dark-surface-container/75 border border-emerald-accent/40 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activeInvoice.card.color }}
              />
              <span className="text-dark-on-surface">
                Exibindo fatura de <strong>{activeInvoice.card.name}</strong> ·{' '}
                {formatMonthLabel(selectedMonth)} (vence{' '}
                {formatDayMonthBR(activeInvoice.dueDate)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveInvoiceCardId(null)}
              className="text-dark-primary font-semibold hover:underline whitespace-nowrap"
            >
              Fechar fatura
            </button>
          </div>
        ) : (
          creditCards.length > 0 && (
            <p className="text-[11px] text-dark-on-surface-variant px-1">
              Lançamentos de cartão ficam agrupados nas faturas acima — toque em{' '}
              <strong className="text-dark-on-surface">Ver fatura</strong> para abri-los.
            </p>
          )
        )}

        {/* Filtered Totals Strip */}
        {activeInvoice ? (
          <section className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-dark-surface-container/60 border border-dark-outline-variant/30 text-xs">
            <div>
              <p className="text-dark-on-surface-variant">Total da fatura</p>
              <p className="font-mono text-sm font-semibold text-coral-expense tabular-nums mt-0.5">
                {formatBRL(summary.expense)}
              </p>
            </div>
            <div>
              <p className="text-dark-on-surface-variant">Pago</p>
              <p className="font-mono text-sm font-semibold text-emerald-accent tabular-nums mt-0.5">
                {formatBRL(invoiceFilteredPaid)}
              </p>
            </div>
            <div>
              <p className="text-dark-on-surface-variant">Em aberto</p>
              <p className="font-mono text-sm font-semibold text-dark-warning tabular-nums mt-0.5">
                {formatBRL(invoiceFilteredPending)}
              </p>
            </div>
          </section>
        ) : (
          <section className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-dark-surface-container/60 border border-dark-outline-variant/30 text-xs">
            <div>
              <p className="text-dark-on-surface-variant">Receitas</p>
              <p className="font-mono text-sm font-semibold text-emerald-accent tabular-nums mt-0.5">
                {formatBRL(summary.income)}
              </p>
            </div>
            <div>
              <p className="text-dark-on-surface-variant">
                {includeInvoicesInStrip ? 'Despesas (c/ faturas)' : 'Despesas diretas'}
              </p>
              <p className="font-mono text-sm font-semibold text-coral-expense tabular-nums mt-0.5">
                {formatBRL(stripExpense)}
              </p>
              {includeInvoicesInStrip && monthInvoicesTotal > 0 && (
                <p className="text-[10px] text-dark-on-surface-variant tabular-nums mt-0.5">
                  Inclui {formatBRL(monthInvoicesTotal)} em faturas
                </p>
              )}
            </div>
            <div>
              <p className="text-dark-on-surface-variant">
                {includeInvoicesInStrip ? 'Saldo do mês' : 'Saldo filtrado'}
              </p>
              <p
                className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${
                  stripBalance >= 0 ? 'text-dark-on-surface' : 'text-coral-expense'
                }`}
              >
                {formatBRL(stripBalance)}
              </p>
            </div>
          </section>
        )}

        {/* Transaction list */}
        <section aria-label="Lista de lançamentos">
          {filtered.length === 0 ? (
            <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
              <p className="text-sm font-semibold text-dark-on-surface">
                {activeInvoice
                  ? `Nenhum lançamento na fatura de ${activeInvoice.card.name} em ${formatMonthLabel(selectedMonth)}`
                  : monthEntries.length === 0
                    ? `Nenhum lançamento em ${formatMonthLabel(selectedMonth)}`
                    : !hasNarrowFilter && monthInvoicesTotal > 0
                      ? 'Nenhum lançamento fora do cartão neste mês'
                      : 'Nenhum lançamento corresponde aos filtros atuais'}
              </p>
              <p className="text-xs text-dark-on-surface-variant max-w-sm">
                {activeInvoice
                  ? 'As compras lançadas neste cartão que vencerem neste mês aparecerão aqui.'
                  : !hasNarrowFilter && monthInvoicesTotal > 0
                    ? 'As compras no cartão estão reunidas nas faturas acima. Toque em "Ver fatura" para consultar os detalhes.'
                    : monthEntries.length === 0
                      ? 'Cadastre receitas, despesas únicas, contas fixas mensais ou parcelamentos para começar.'
                      : 'Ajuste os filtros de tipo, categoria, status ou busca.'}
              </p>
              {!activeInvoice && monthEntries.length === 0 && (
                <button
                  type="button"
                  onClick={onNewTransaction}
                  className="mt-1 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary transition-colors"
                >
                  <Plus className="w-4 h-4" strokeWidth={2} />
                  Novo Lançamento
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 divide-y divide-dark-outline-variant/25 overflow-hidden">
              {filtered.map((entry) => {
                const isInc = entry.type === 'Receita';
                const isPaid = entry.status === 'Pago';
                const meta: string[] = [entry.category, formatDayMonthBR(entry.date), entry.method];
                const entryCard = entry.creditCardId ? cardMap.get(entry.creditCardId) : undefined;
                if (entryCard) meta.push(entryCard.name);
                else if (entry.creditCardId) meta.push('Cartão removido');
                if (entry.origin === 'fixed') meta.push('Fixa');
                if (entry.installmentLabel) meta.push(`Parcela ${entry.installmentLabel}`);
                if (entry.hasOverride) meta.push('Ajustado no mês');
                const entryTags = (entry.tagIds ?? [])
                  .map((tid) => tagMap.get(tid))
                  .filter((t): t is TagRecord => Boolean(t));

                return (
                  <article
                    key={entry.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-dark-surface-container-high/35 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <h3 className="font-headline text-sm lg:text-base font-semibold text-dark-on-surface truncate">
                          {entry.description}
                        </h3>
                        <span
                          className={`text-xs font-semibold ${
                            isPaid ? 'text-dark-primary' : 'text-dark-warning'
                          }`}
                        >
                          · {entry.status}
                        </span>
                      </div>
                      <p className="text-xs text-dark-on-surface-variant mt-0.5">
                        {meta.join(' · ')}
                      </p>
                      {entryTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1">
                          {entryTags.map((t) => (
                            <span
                              key={t.id}
                              className="inline-flex items-center gap-1 text-[11px] text-dark-on-surface-variant"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: t.color }}
                              />
                              <span>{t.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span
                        className={`font-mono text-sm lg:text-base font-semibold tabular-nums ${
                          isInc ? 'text-emerald-accent' : 'text-coral-expense'
                        }`}
                      >
                        {isInc ? '+' : '-'} {formatBRL(entry.amount)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === entry.id}
                          onClick={() => void handleToggle(entry)}
                          title={isPaid ? 'Marcar como Pendente' : 'Marcar como Pago'}
                          aria-label={isPaid ? 'Marcar como Pendente' : 'Marcar como Pago'}
                          className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors disabled:opacity-50 ${
                            isPaid
                              ? 'bg-dark-secondary-container/60 border-emerald-accent/40 text-dark-primary'
                              : 'bg-dark-surface-container-high/80 border-dark-outline-variant/40 text-dark-on-surface-variant hover:text-emerald-accent'
                          }`}
                        >
                          <Check className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditEntry(entry)}
                          title="Editar"
                          aria-label="Editar lançamento"
                          className="w-9 h-9 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface transition-colors"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === entry.id}
                          onClick={() => void handleDeleteClick(entry)}
                          title="Excluir"
                          aria-label="Excluir lançamento"
                          className="w-9 h-9 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Floating Action Button */}
      <button
        type="button"
        onClick={onNewTransaction}
        className="fixed bottom-20 right-4 lg:bottom-8 lg:right-8 z-30 min-h-[48px] px-5 py-3 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary active:scale-95 transition-all inline-flex items-center gap-2 shadow-lg whitespace-nowrap"
      >
        <Plus className="w-5 h-5" strokeWidth={2} />
        <span>Novo Lançamento</span>
      </button>

      {/* Series Delete Scope Dialog */}
      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setDeleteTarget(null)}
          >
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-base font-bold text-dark-on-surface">
                  Remover {deleteTarget.origin === 'fixed' ? 'lançamento fixo' : 'parcelamento'}
                </h2>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
              <p className="text-sm text-dark-on-surface-variant">
                Como você deseja remover <strong className="text-dark-on-surface">{deleteTarget.description}</strong>?
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    await onDeleteSeriesOccurrence(target, 'skip-month');
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-dark-surface-container border border-dark-outline-variant/40 text-dark-on-surface text-sm font-semibold hover:bg-dark-surface-bright text-left"
                >
                  Remover apenas de {formatMonthLabel(selectedMonth)}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    await onDeleteSeriesOccurrence(target, 'end-series');
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-dark-warning-container/50 border border-amber-alert/40 text-dark-warning text-sm font-semibold hover:bg-dark-warning-container/80 text-left"
                >
                  Encerrar a partir deste mês (manter anteriores)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    await onDeleteSeriesOccurrence(target, 'delete-all');
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-dark-error-container/60 border border-coral-expense/40 text-dark-error text-sm font-semibold hover:bg-dark-error-container text-left"
                >
                  Excluir toda a série permanentemente
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card Spot Lump-Sum Modal */}
      <AnimatePresence>
        {spotBatchInvoice && (
          <CardSpotBatchModal
            invoice={spotBatchInvoice}
            onClose={() => setSpotBatchInvoice(null)}
            onSave={async (amount) => {
              await onSaveCardSpotBatch({
                card: spotBatchInvoice.card,
                invoiceMonth: spotBatchInvoice.invoiceMonth,
                closingDate: spotBatchInvoice.closingDate,
                amount,
                existingEntry: spotBatchInvoice.spotBatchEntry,
              });
            }}
          />
        )}
      </AnimatePresence>
    </motion.main>
  );
}
