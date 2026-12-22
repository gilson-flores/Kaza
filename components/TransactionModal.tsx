'use client';

import React, { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  buildDateForMonth,
  CATEGORIES,
  computeInvoiceMonth,
  formatBRL,
  formatDayMonthBR,
  formatMonthShort,
  getTodayDateStr,
  PAYMENT_METHODS,
  roundMoney,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type PaymentMethod,
  type TagRecord,
  type TxStatus,
  type TxType,
} from '@/lib/domain';
import type { ResolvedEntry } from '@/lib/projection';

export type RecurrenceMode = 'single' | 'fixed' | 'installment';
export type EditScope = 'month' | 'series';

export interface TransactionFormPayload {
  mode: RecurrenceMode;
  editScope: EditScope;
  type: TxType;
  description: string;
  amount: number;
  date: string;
  monthKey: string;
  endMonth?: string;
  totalInstallments?: number;
  dueDay: number;
  category: Category;
  method: PaymentMethod;
  status: TxStatus;
  creditCardId?: string;
  invoiceMonth?: string;
  tagIds?: string[];
}

export interface TransactionFormPreset {
  mode?: RecurrenceMode;
  type?: TxType;
  method?: PaymentMethod;
  creditCardId?: string;
  category?: Category;
  startMonth?: string;
}

interface TransactionModalProps {
  open: boolean;
  defaultMonth: string;
  creditCards: CreditCardRecord[];
  tags: TagRecord[];
  editingEntry: ResolvedEntry | null;
  editingSeries: FinancialSeriesRecord | null;
  preset?: TransactionFormPreset | null;
  onClose: () => void;
  onSubmit: (payload: TransactionFormPayload) => Promise<void>;
}

function TransactionModalForm({
  defaultMonth,
  creditCards,
  tags,
  editingEntry,
  editingSeries,
  preset,
  onClose,
  onSubmit,
}: Omit<TransactionModalProps, 'open'>) {
  const initialDate = (() => {
    if (editingEntry) return editingEntry.date;
    const today = getTodayDateStr();
    return today.startsWith(defaultMonth) ? today : buildDateForMonth(defaultMonth, 10);
  })();

  const presetCard = preset?.creditCardId
    ? creditCards.find((c) => c.id === preset.creditCardId)
    : undefined;

  const [mode, setMode] = useState<RecurrenceMode>(
    editingEntry ? editingEntry.origin : (preset?.mode ?? 'single')
  );
  const [editScope, setEditScope] = useState<EditScope>('month');
  const [type, setType] = useState<TxType>(editingEntry?.type ?? preset?.type ?? 'Despesa');
  const [description, setDescription] = useState(editingEntry?.description ?? '');
  const [amountRaw, setAmountRaw] = useState(editingEntry ? String(editingEntry.amount) : '');
  const [installmentInputKind, setInstallmentInputKind] = useState<'installment' | 'total'>(
    'installment'
  );
  const [totalInstallments, setTotalInstallments] = useState(
    String(editingSeries?.totalInstallments ?? 6)
  );
  const [date, setDate] = useState(initialDate);
  const [startMonth, setStartMonth] = useState(
    editingSeries?.startMonth ?? editingEntry?.monthKey ?? preset?.startMonth ?? defaultMonth
  );
  const [endMonth, setEndMonth] = useState(editingSeries?.endMonth ?? '');
  const [dueDay, setDueDay] = useState(
    String(
      editingSeries?.dueDay ?? presetCard?.dueDay ?? Number(initialDate.slice(8, 10) || 10)
    )
  );
  const [category, setCategory] = useState<Category>(
    editingEntry?.category ?? preset?.category ?? 'Supermercado'
  );
  const [method, setMethod] = useState<PaymentMethod>(
    editingEntry?.method ?? preset?.method ?? 'Pix'
  );
  const [creditCardId, setCreditCardId] = useState<string>(
    editingEntry?.creditCardId ??
      editingSeries?.creditCardId ??
      preset?.creditCardId ??
      creditCards[0]?.id ??
      ''
  );
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(
    editingEntry?.tagIds ?? editingSeries?.tagIds ?? []
  );
  const [paid, setPaid] = useState(
    editingEntry ? editingEntry.status === 'Pago' : preset?.method !== 'Cartão de Crédito'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedCard =
    method === 'Cartão de Crédito' && type === 'Despesa'
      ? creditCards.find((c) => c.id === creditCardId)
      : undefined;

  const computedInvoiceMonth =
    mode === 'single' && selectedCard
      ? computeInvoiceMonth(date, selectedCard.closingDay, selectedCard.dueDay)
      : undefined;

  const toggleTag = (id: string) => {
    setSelectedTagIds((prev) => {
      if (prev.includes(id)) return prev.filter((t) => t !== id);
      if (prev.length >= 10) return prev;
      return [...prev, id];
    });
  };

  const isEditingSeries = Boolean(editingEntry && editingEntry.origin !== 'single');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const descTrim = description.trim();
    if (!descTrim) {
      setError('Informe uma descrição para o lançamento.');
      return;
    }

    const rawNum = Number(amountRaw.replace(',', '.'));
    if (!Number.isFinite(rawNum) || rawNum <= 0 || rawNum > 10_000_000) {
      setError('Informe um valor válido maior que zero.');
      return;
    }

    let finalAmount = roundMoney(rawNum);
    let instCount: number | undefined;
    if (mode === 'installment') {
      const parsedN = Number(totalInstallments);
      if (!Number.isInteger(parsedN) || parsedN < 2 || parsedN > 120) {
        setError('Informe um número de parcelas entre 2 e 120.');
        return;
      }
      instCount = parsedN;
      if (!editingEntry && installmentInputKind === 'total') {
        finalAmount = roundMoney(rawNum / parsedN);
        if (finalAmount <= 0) {
          setError('O valor de cada parcela ficou muito pequeno.');
          return;
        }
      }
    }

    const parsedDueDay = Math.max(1, Math.min(31, Math.round(Number(dueDay) || 10)));
    if (mode === 'single' && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Selecione uma data válida.');
      return;
    }
    if (mode !== 'single' && !/^\d{4}-\d{2}$/.test(startMonth)) {
      setError('Selecione um mês inicial válido.');
      return;
    }
    if (endMonth && !/^\d{4}-\d{2}$/.test(endMonth)) {
      setError('Mês final inválido.');
      return;
    }

    setSaving(true);
    setError('');
    const effectiveDueDay = selectedCard && mode !== 'single' ? selectedCard.dueDay : parsedDueDay;
    try {
      await onSubmit({
        mode,
        editScope,
        type,
        description: descTrim,
        amount: finalAmount,
        date: mode === 'single' ? date : buildDateForMonth(startMonth, effectiveDueDay),
        monthKey: editingEntry?.monthKey ?? (mode === 'single' ? date.slice(0, 7) : startMonth),
        endMonth: endMonth || undefined,
        totalInstallments: instCount,
        dueDay: effectiveDueDay,
        category,
        method,
        status: paid ? 'Pago' : 'Pendente',
        creditCardId: selectedCard?.id,
        invoiceMonth: computedInvoiceMonth,
        tagIds: selectedTagIds.length > 0 ? selectedTagIds : undefined,
      });
      onClose();
    } catch {
      setError('Não foi possível salvar o lançamento. Verifique os dados e tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const previewInstallmentValue =
    mode === 'installment' && !editingEntry && installmentInputKind === 'total'
      ? roundMoney(
          (Number(amountRaw.replace(',', '.')) || 0) / Math.max(2, Number(totalInstallments) || 2)
        )
      : null;

  const previewInstallmentTotalCommitted =
    mode === 'installment'
      ? (() => {
          const val = Number(amountRaw.replace(',', '.')) || 0;
          const n = Math.max(2, Number(totalInstallments) || 2);
          if (val <= 0) return 0;
          return !editingEntry && installmentInputKind === 'total'
            ? roundMoney(val)
            : roundMoney(val * n);
        })()
      : 0;

  return (
    <motion.div
      initial={{ y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 24, opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      onClick={(e) => e.stopPropagation()}
      className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 max-h-[90vh] overflow-y-auto flex flex-col gap-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-headline text-lg font-bold text-dark-on-surface">
          {editingEntry ? 'Editar Lançamento' : 'Novo Lançamento'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="w-9 h-9 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2">
          {(['Despesa', 'Receita'] as const).map((t) => {
            const active = type === t;
            const activeClass =
              t === 'Receita'
                ? 'bg-dark-secondary-container/75 border-emerald-accent/50 text-dark-primary'
                : 'bg-dark-error-container/75 border-coral-expense/50 text-dark-on-error-container';
            return (
              <button
                key={t}
                type="button"
                disabled={isEditingSeries && editScope === 'month'}
                onClick={() => {
                  setType(t);
                  if (t === 'Receita') setCategory('Salário/Renda');
                  else if (category === 'Salário/Renda') setCategory('Supermercado');
                }}
                className={`min-h-[42px] rounded-xl border text-sm font-semibold transition-colors disabled:opacity-50 ${
                  active
                    ? activeClass
                    : 'bg-dark-surface-container-lowest border-dark-outline-variant/40 text-dark-on-surface-variant'
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>

        {isEditingSeries && (
          <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30 flex flex-col gap-2">
            <span className="text-xs font-semibold text-dark-on-surface-variant">
              Aplicar alteração em:
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditScope('month')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                  editScope === 'month'
                    ? 'bg-dark-secondary-container text-dark-primary'
                    : 'bg-dark-surface-container-lowest text-dark-on-surface-variant'
                }`}
              >
                Somente este mês
              </button>
              <button
                type="button"
                onClick={() => setEditScope('series')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                  editScope === 'series'
                    ? 'bg-dark-secondary-container text-dark-primary'
                    : 'bg-dark-surface-container-lowest text-dark-on-surface-variant'
                }`}
              >
                Toda a série
              </button>
            </div>
          </div>
        )}

        {!editingEntry && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-dark-on-surface-variant">Frequência</span>
            <div className="grid grid-cols-3 p-1 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/40 gap-1">
              {(
                [
                  { id: 'single', label: 'Único' },
                  { id: 'fixed', label: 'Fixo mensal' },
                  { id: 'installment', label: 'Parcelado' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMode(opt.id);
                    if (opt.id === 'installment' && type === 'Despesa') {
                      setCategory('Cartão/Parcelamentos');
                      setMethod('Cartão de Crédito');
                      setPaid(false);
                    }
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === opt.id
                      ? 'bg-dark-secondary-container text-dark-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-dark-on-surface-variant">Descrição</span>
          <input
            type="text"
            required
            maxLength={120}
            placeholder="Ex.: Conta de Água, Aluguel, Geladeira"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-dark-on-surface-variant">
              {mode === 'installment' && !editingEntry && installmentInputKind === 'total'
                ? 'Valor Total (R$)'
                : mode === 'installment'
                  ? 'Valor da Parcela (R$)'
                  : 'Valor (R$)'}
            </span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="0,00"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
            />
          </label>

          {mode === 'single' ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">Data</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Mês Inicial
              </span>
              <input
                type="month"
                required
                disabled={isEditingSeries && editScope === 'month'}
                value={startMonth}
                onChange={(e) => setStartMonth(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent disabled:opacity-50"
              />
            </label>
          )}
        </div>

        {mode !== 'single' && (!isEditingSeries || editScope === 'series') && (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Dia de vencimento
              </span>
              <input
                type="number"
                min="1"
                max="31"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
              />
            </label>

            {mode === 'installment' ? (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">
                  Nº de parcelas
                </span>
                <input
                  type="number"
                  min="2"
                  max="120"
                  value={totalInstallments}
                  onChange={(e) => setTotalInstallments(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
                />
              </label>
            ) : (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">
                  Mês final (opcional)
                </span>
                <input
                  type="month"
                  value={endMonth}
                  onChange={(e) => setEndMonth(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
                />
              </label>
            )}
          </div>
        )}

        {mode === 'installment' && !editingEntry && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30">
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setInstallmentInputKind('installment')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  installmentInputKind === 'installment'
                    ? 'bg-dark-secondary-container text-dark-primary'
                    : 'text-dark-on-surface-variant'
                }`}
              >
                Valor da parcela
              </button>
              <button
                type="button"
                onClick={() => setInstallmentInputKind('total')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  installmentInputKind === 'total'
                    ? 'bg-dark-secondary-container text-dark-primary'
                    : 'text-dark-on-surface-variant'
                }`}
              >
                Valor total
              </button>
            </div>
            {previewInstallmentValue !== null && previewInstallmentValue > 0 && (
              <span className="text-xs font-mono text-dark-primary tabular-nums whitespace-nowrap">
                {totalInstallments}x R$ {previewInstallmentValue.toFixed(2).replace('.', ',')}
              </span>
            )}
          </div>
        )}

        {(!isEditingSeries || editScope === 'series') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">Categoria</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as Category)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Forma de Pagamento
              </span>
              <select
                value={method}
                onChange={(e) => {
                  const next = e.target.value as PaymentMethod;
                  setMethod(next);
                  if (next === 'Cartão de Crédito' && type === 'Despesa' && !editingEntry) {
                    setPaid(false);
                    setCategory('Cartão/Parcelamentos');
                    if (!creditCardId && creditCards[0]) {
                      setCreditCardId(creditCards[0].id);
                    }
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {(!isEditingSeries || editScope === 'series') &&
          method === 'Cartão de Crédito' &&
          type === 'Despesa' && (
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/35 flex flex-col gap-2">
              {creditCards.length === 0 ? (
                <p className="text-xs text-dark-on-surface-variant">
                  Nenhum cartão cadastrado ainda. Cadastre seus cartões em{' '}
                  <strong className="text-dark-on-surface">Configurações → Cartões</strong> para
                  somar as faturas automaticamente no mês de vencimento.
                </p>
              ) : (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Cartão de Crédito
                    </span>
                    <select
                      value={creditCardId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCreditCardId(nextId);
                        const card = creditCards.find((c) => c.id === nextId);
                        if (card && mode !== 'single') {
                          setDueDay(String(card.dueDay));
                        }
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
                    >
                      <option value="">Sem cartão vinculado</option>
                      {creditCards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.lastFour ? ` ••${c.lastFour}` : ''} (fecha dia {c.closingDay}, vence{' '}
                          {c.dueDay})
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedCard && mode === 'single' && computedInvoiceMonth && (
                    <p className="text-[11px] text-dark-primary tabular-nums">
                      Entra na fatura de{' '}
                      <strong>{formatMonthShort(computedInvoiceMonth)}</strong> (vence em{' '}
                      {formatDayMonthBR(
                        buildDateForMonth(computedInvoiceMonth, selectedCard.dueDay)
                      )}
                      ) e soma no custo desse mês.
                    </p>
                  )}
                  {selectedCard && mode !== 'single' && (
                    <p className="text-[11px] text-dark-primary tabular-nums">
                      A 1ª cobrança entra na fatura de{' '}
                      <strong>{formatMonthShort(startMonth)}</strong> (vencimento dia{' '}
                      {selectedCard.dueDay})
                      {mode === 'installment' && previewInstallmentTotalCommitted > 0
                        ? ` · Consome ${formatBRL(previewInstallmentTotalCommitted)} do limite total do cartão.`
                        : '.'}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

        {(!isEditingSeries || editScope === 'series') && tags.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-dark-on-surface-variant">
              Tags (opcional · máx. 10)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const active = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.id)}
                    className={`min-h-[32px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'text-dark-on-surface bg-dark-surface-bright'
                        : 'border-dark-outline-variant/40 text-dark-on-surface-variant bg-dark-surface-container-lowest hover:text-dark-on-surface'
                    }`}
                    style={active ? { borderColor: tag.color } : undefined}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span>{tag.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(mode === 'single' || (isEditingSeries && editScope === 'month')) && (
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-dark-surface-container-lowest/80 border border-dark-outline-variant/30 cursor-pointer min-h-[44px]">
            <span className="text-xs font-semibold text-dark-on-surface">Marcar como Pago</span>
            <input
              type="checkbox"
              checked={paid}
              onChange={(e) => setPaid(e.target.checked)}
              className="w-5 h-5 rounded accent-emerald-accent"
            />
          </label>
        )}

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
          <span>{editingEntry ? 'Salvar alterações' : 'Salvar Lançamento'}</span>
        </button>
      </form>
    </motion.div>
  );
}

export function TransactionModal({
  open,
  defaultMonth,
  creditCards,
  tags,
  editingEntry,
  editingSeries,
  preset,
  onClose,
  onSubmit,
}: TransactionModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <TransactionModalForm
            key={
              editingEntry
                ? `${editingEntry.id}-${editingEntry.amount}`
                : `new-${defaultMonth}-${preset?.mode ?? 'single'}-${preset?.creditCardId ?? 'none'}`
            }
            defaultMonth={defaultMonth}
            creditCards={creditCards}
            tags={tags}
            editingEntry={editingEntry}
            editingSeries={editingSeries}
            preset={preset}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
