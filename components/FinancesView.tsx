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
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CATEGORIES,
  formatBRL,
  formatDayMonthBR,
  formatMonthLabel,
  shiftMonthKey,
  type Category,
  type FinancialSeriesRecord,
  type SeriesOverrideRecord,
  type TransactionRecord,
} from '@/lib/domain';
import { computeMonthTotals, resolveMonthEntries, type ResolvedEntry } from '@/lib/projection';

interface FinancesViewProps {
  selectedMonth: string;
  onChangeMonth: (mk: string) => void;
  transactions: TransactionRecord[];
  series: FinancialSeriesRecord[];
  overrides: SeriesOverrideRecord[];
  onNewTransaction: () => void;
  onEditEntry: (entry: ResolvedEntry) => void;
  onTogglePaid: (entry: ResolvedEntry) => Promise<void>;
  onDeleteSingle: (id: string) => Promise<void>;
  onDeleteSeriesOccurrence: (
    entry: ResolvedEntry,
    action: 'skip-month' | 'end-series' | 'delete-all'
  ) => Promise<void>;
}

export function FinancesView({
  selectedMonth,
  onChangeMonth,
  transactions,
  series,
  overrides,
  onNewTransaction,
  onEditEntry,
  onTogglePaid,
  onDeleteSingle,
  onDeleteSeriesOccurrence,
}: FinancesViewProps) {
  const [typeFilter, setTypeFilter] = useState<'Todas' | 'Receita' | 'Despesa'>('Todas');
  const [categoryFilter, setCategoryFilter] = useState<'Todas' | Category>('Todas');
  const [statusFilter, setStatusFilter] = useState<'Todos' | 'Pago' | 'Pendente'>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ResolvedEntry | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const monthEntries = useMemo(
    () => resolveMonthEntries(selectedMonth, transactions, series, overrides),
    [selectedMonth, transactions, series, overrides]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthEntries.filter((entry) => {
      if (typeFilter !== 'Todas' && entry.type !== typeFilter) return false;
      if (categoryFilter !== 'Todas' && entry.category !== categoryFilter) return false;
      if (statusFilter !== 'Todos' && entry.status !== statusFilter) return false;
      if (q && !entry.description.toLowerCase().includes(q) && !entry.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [monthEntries, typeFilter, categoryFilter, statusFilter, searchQuery]);

  const summary = useMemo(() => computeMonthTotals(filtered), [filtered]);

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

        {/* Filter bar */}
        <section
          aria-label="Filtros de categoria, status e busca"
          className="grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <div className="sm:col-span-5 relative flex items-center">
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
            className="sm:col-span-4 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
          >
            <option value="Todas">Todas as categorias</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'Todos' | 'Pago' | 'Pendente')}
            className="sm:col-span-3 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
          >
            <option value="Todos">Todos os status</option>
            <option value="Pago">Pago</option>
            <option value="Pendente">Pendente</option>
          </select>
        </section>

        {/* Filtered Totals Strip */}
        <section className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-dark-surface-container/60 border border-dark-outline-variant/30 text-xs">
          <div>
            <p className="text-dark-on-surface-variant">Receitas filtradas</p>
            <p className="font-mono text-sm font-semibold text-emerald-accent tabular-nums mt-0.5">
              {formatBRL(summary.income)}
            </p>
          </div>
          <div>
            <p className="text-dark-on-surface-variant">Despesas filtradas</p>
            <p className="font-mono text-sm font-semibold text-coral-expense tabular-nums mt-0.5">
              {formatBRL(summary.expense)}
            </p>
          </div>
          <div>
            <p className="text-dark-on-surface-variant">Saldo filtrado</p>
            <p
              className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${
                summary.balance >= 0 ? 'text-dark-on-surface' : 'text-coral-expense'
              }`}
            >
              {formatBRL(summary.balance)}
            </p>
          </div>
        </section>

        {/* Transaction list */}
        <section aria-label="Lista de lançamentos">
          {filtered.length === 0 ? (
            <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
              <p className="text-sm font-semibold text-dark-on-surface">
                {monthEntries.length === 0
                  ? `Nenhum lançamento em ${formatMonthLabel(selectedMonth)}`
                  : 'Nenhum lançamento corresponde aos filtros atuais'}
              </p>
              <p className="text-xs text-dark-on-surface-variant max-w-sm">
                {monthEntries.length === 0
                  ? 'Cadastre receitas, despesas únicas, contas fixas mensais ou parcelamentos para começar.'
                  : 'Ajuste os filtros de tipo, categoria, status ou busca.'}
              </p>
              {monthEntries.length === 0 && (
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
                if (entry.origin === 'fixed') meta.push('Fixa');
                if (entry.installmentLabel) meta.push(`Parcela ${entry.installmentLabel}`);
                if (entry.hasOverride) meta.push('Ajustado no mês');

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
    </motion.main>
  );
}
