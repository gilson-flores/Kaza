'use client';

import React, { useState } from 'react';
import {
  CreditCard,
  Tag,
  Plus,
  Pencil,
  Trash2,
  X,
  Loader2,
  Wallet,
  CalendarClock,
  Users,
  UserPlus,
  Mail,
  Check,
  ArrowLeftRight,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ACCENT_COLORS,
  ACCENT_COLOR_LABELS,
  EMAIL_REGEX,
  formatBRL,
  getCurrentMonthKey,
  normalizeText,
  roundMoney,
  type AccentColor,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type HouseholdInviteRecord,
  type HouseholdMemberRecord,
  type SeriesOverrideRecord,
  type TagRecord,
  type TransactionRecord,
  type UserProfile,
} from '@/lib/domain';
import { computeCardLimitUsage } from '@/lib/projection';
import { BudgetModal } from './BudgetModal';

export type SettingsSubTab = 'cards' | 'tags' | 'budget' | 'household';

interface SettingsViewProps {
  profile: UserProfile;
  creditCards: CreditCardRecord[];
  tags: TagRecord[];
  transactions: TransactionRecord[];
  series: FinancialSeriesRecord[];
  overrides: SeriesOverrideRecord[];
  currentUserEmail: string;
  currentUserName: string;
  isSharedMember: boolean;
  sharedOwnerName?: string;
  householdMembers: HouseholdMemberRecord[];
  sentInvites: HouseholdInviteRecord[];
  receivedInvites: HouseholdInviteRecord[];
  subTab: SettingsSubTab;
  onChangeSubTab: (tab: SettingsSubTab) => void;
  onCreateCard: (payload: {
    name: string;
    closingDay: number;
    dueDay: number;
    creditLimit: number;
    lastFour?: string;
    color: AccentColor;
  }) => Promise<void>;
  onUpdateCard: (
    id: string,
    payload: {
      name: string;
      closingDay: number;
      dueDay: number;
      creditLimit: number;
      lastFour?: string;
      color: AccentColor;
    }
  ) => Promise<void>;
  onDeleteCard: (id: string) => Promise<void>;
  onCreateTag: (payload: { name: string; color: AccentColor }) => Promise<void>;
  onUpdateTag: (id: string, payload: { name: string; color: AccentColor }) => Promise<void>;
  onDeleteTag: (id: string) => Promise<void>;
  onSaveBudgets: (payload: {
    monthlyBudget: number;
    categoryBudgets: Partial<Record<Category, number>>;
  }) => Promise<void>;
  onSendHouseholdInvite: (email: string) => Promise<void>;
  onRevokeHouseholdInvite: (inviteId: string) => Promise<void>;
  onAcceptHouseholdInvite: (invite: HouseholdInviteRecord) => Promise<void>;
  onRemoveHouseholdMember: (member: HouseholdMemberRecord) => Promise<void>;
  onLeaveHousehold: () => Promise<void>;
  onSwitchWorkspace: (targetWorkspaceId: string | null) => Promise<void>;
}

function CardFormModal({
  editing,
  onClose,
  onSave,
}: {
  editing: CreditCardRecord | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    closingDay: number;
    dueDay: number;
    creditLimit: number;
    lastFour?: string;
    color: AccentColor;
  }) => Promise<void>;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [closingDay, setClosingDay] = useState(String(editing?.closingDay ?? 25));
  const [dueDay, setDueDay] = useState(String(editing?.dueDay ?? 3));
  const [creditLimit, setCreditLimit] = useState(
    editing && editing.creditLimit > 0 ? String(editing.creditLimit) : ''
  );
  const [lastFour, setLastFour] = useState(editing?.lastFour ?? '');
  const [color, setColor] = useState<AccentColor>(editing?.color ?? '#A78BFA');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const cDay = Math.max(1, Math.min(31, Math.round(Number(closingDay) || 25)));
  const dDay = Math.max(1, Math.min(31, Math.round(Number(dueDay) || 3)));
  const cycleHint =
    dDay <= cDay
      ? `Compras até dia ${cDay} entram na fatura que vence dia ${dDay} do mês seguinte.`
      : `Compras até dia ${cDay} entram na fatura que vence dia ${dDay} do mesmo mês.`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Informe o nome do cartão.');
      return;
    }
    const digits = lastFour.replace(/\D/g, '');
    if (digits && digits.length !== 4) {
      setError('Os últimos dígitos devem ter exatamente 4 números (ou deixe em branco).');
      return;
    }
    const limitNum = Number(creditLimit.replace(',', '.') || 0);
    if (!Number.isFinite(limitNum) || limitNum < 0 || limitNum > 10_000_000) {
      setError('Informe um limite válido.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave({
        name: trimmed.slice(0, 50),
        closingDay: cDay,
        dueDay: dDay,
        creditLimit: roundMoney(limitNum),
        lastFour: digits || undefined,
        color,
      });
      onClose();
    } catch {
      setError('Não foi possível salvar o cartão. Verifique os dados.');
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
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-lg font-bold text-dark-on-surface">
            {editing ? 'Editar Cartão' : 'Novo Cartão de Crédito'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-9 h-9 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-dark-on-surface-variant">
              Nome do cartão
            </span>
            <input
              type="text"
              required
              maxLength={50}
              placeholder="Ex.: Nubank, Itaú Platinum, Mercado Pago"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface focus:outline-none focus:border-emerald-accent"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Dia de fechamento
              </span>
              <input
                type="number"
                min="1"
                max="31"
                required
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Dia de vencimento
              </span>
              <input
                type="number"
                min="1"
                max="31"
                required
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
              />
            </label>
          </div>

          <p className="text-[11px] text-dark-primary bg-dark-surface-container-low border border-dark-outline-variant/30 rounded-xl px-3 py-2 flex items-start gap-2">
            <CalendarClock className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.75} />
            <span>{cycleHint}</span>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Limite (R$, opcional)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Ex.: 5000,00"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                Final (4 dígitos, opc.)
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                placeholder="Ex.: 4821"
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
              />
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-dark-on-surface-variant">
              Cor de identificação
            </span>
            <div className="grid grid-cols-8 gap-2">
              {ACCENT_COLORS.map((hex) => {
                const active = color === hex;
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={ACCENT_COLOR_LABELS[hex]}
                    title={ACCENT_COLOR_LABELS[hex]}
                    onClick={() => setColor(hex)}
                    className={`h-9 rounded-lg border-2 transition-transform ${
                      active ? 'border-dark-on-surface scale-105' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>
          </div>

          <p className="text-[11px] text-dark-on-surface-variant">
            Por segurança, nunca informe número completo do cartão, validade ou CVV.
          </p>

          {error && (
            <p role="alert" className="text-xs text-coral-expense">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{editing ? 'Salvar cartão' : 'Cadastrar cartão'}</span>
          </button>
        </form>
      </motion.div>
    </motion.div>
  );
}

export function SettingsView({
  profile,
  creditCards,
  tags,
  transactions,
  series,
  overrides,
  currentUserEmail,
  currentUserName,
  isSharedMember,
  sharedOwnerName,
  householdMembers,
  sentInvites,
  receivedInvites,
  subTab,
  onChangeSubTab,
  onCreateCard,
  onUpdateCard,
  onDeleteCard,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  onSaveBudgets,
  onSendHouseholdInvite,
  onRevokeHouseholdInvite,
  onAcceptHouseholdInvite,
  onRemoveHouseholdMember,
  onLeaveHousehold,
  onSwitchWorkspace,
}: SettingsViewProps) {
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardRecord | null>(null);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);

  const [tagName, setTagName] = useState('');
  const [tagColor, setTagColor] = useState<AccentColor>('#38BDF8');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagError, setTagError] = useState('');
  const [savingTag, setSavingTag] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [busyHouseholdId, setBusyHouseholdId] = useState<string | null>(null);

  const handleOpenNewCard = () => {
    setEditingCard(null);
    setCardModalOpen(true);
  };

  const handleOpenEditCard = (card: CreditCardRecord) => {
    setEditingCard(card);
    setCardModalOpen(true);
  };

  const handleSaveCard = async (payload: {
    name: string;
    closingDay: number;
    dueDay: number;
    creditLimit: number;
    lastFour?: string;
    color: AccentColor;
  }) => {
    if (editingCard) await onUpdateCard(editingCard.id, payload);
    else await onCreateCard(payload);
  };

  const handleDeleteCard = async (id: string) => {
    setDeletingCardId(id);
    try {
      await onDeleteCard(id);
    } finally {
      setDeletingCardId(null);
    }
  };

  const handleTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tagName.trim();
    if (!trimmed) {
      setTagError('Digite um nome para a tag.');
      return;
    }
    const norm = normalizeText(trimmed);
    const duplicate = tags.some(
      (t) => t.normalizedName === norm && t.id !== editingTagId
    );
    if (duplicate) {
      setTagError('Já existe uma tag com este nome.');
      return;
    }

    setSavingTag(true);
    setTagError('');
    try {
      if (editingTagId) {
        await onUpdateTag(editingTagId, { name: trimmed.slice(0, 30), color: tagColor });
      } else {
        await onCreateTag({ name: trimmed.slice(0, 30), color: tagColor });
      }
      setTagName('');
      setEditingTagId(null);
      setTagColor('#38BDF8');
    } catch {
      setTagError('Não foi possível salvar a tag.');
    } finally {
      setSavingTag(false);
    }
  };

  const configuredBudgetCount = Object.values(profile.categoryBudgets).filter(
    (v) => typeof v === 'number' && v > 0
  ).length;

  const pendingSentInvites = sentInvites.filter((inv) => inv.status === 'pending');
  const pendingReceivedInvites = receivedInvites.filter((inv) => inv.status === 'pending');
  const acceptedReceivedInvites = receivedInvites.filter((inv) => inv.status === 'accepted');

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleaned)) {
      setInviteError('Informe um e-mail Google válido.');
      return;
    }
    if (cleaned === currentUserEmail.trim().toLowerCase()) {
      setInviteError('Informe o e-mail da outra pessoa, não o seu próprio.');
      return;
    }
    if (householdMembers.some((m) => m.email.toLowerCase() === cleaned)) {
      setInviteError('Este e-mail já tem acesso à sua casa.');
      return;
    }
    if (pendingSentInvites.some((i) => i.invitedEmail.toLowerCase() === cleaned)) {
      setInviteError('Já existe um convite pendente para este e-mail.');
      return;
    }

    setSendingInvite(true);
    setInviteError('');
    try {
      await onSendHouseholdInvite(cleaned);
      setInviteEmail('');
    } catch (err) {
      setInviteError(
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível enviar o convite.'
      );
    } finally {
      setSendingInvite(false);
    }
  };

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="px-4 lg:px-8 py-5 lg:py-8 pb-24 lg:pb-12"
    >
      <div className="max-w-[1040px] mx-auto flex flex-col gap-5">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-2xl font-bold text-dark-on-surface tracking-tight">
              Configurações
            </h1>
            <p className="text-xs text-dark-on-surface-variant">
              Cartões de crédito, tags, orçamento e casa compartilhada
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Seções de configurações"
            className="inline-grid grid-cols-4 p-1 rounded-full bg-dark-surface-container/80 border border-dark-outline-variant/40 self-start sm:self-auto"
          >
            {(
              [
                { id: 'cards', label: 'Cartões' },
                { id: 'tags', label: 'Tags' },
                { id: 'budget', label: 'Orçamento' },
                { id: 'household', label: 'Casa' },
              ] as const
            ).map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeSubTab(t.id)}
                  className={`px-3 sm:px-4 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-dark-secondary-container text-dark-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Cartões de Crédito */}
        {subTab === 'cards' && (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-dark-on-surface-variant max-w-xl">
                Cada compra lançada no cartão entra automaticamente na fatura correspondente ao
                dia de fechamento e soma no custo do mês de vencimento — sem duplicidade.
              </p>
              <button
                type="button"
                onClick={handleOpenNewCard}
                className="min-h-[44px] px-5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span>Novo Cartão</span>
              </button>
            </div>

            {creditCards.length === 0 ? (
              <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
                <CreditCard className="w-8 h-8 text-dark-outline" strokeWidth={1.5} />
                <p className="text-sm font-semibold text-dark-on-surface">
                  Nenhum cartão cadastrado ainda
                </p>
                <p className="text-xs text-dark-on-surface-variant max-w-sm">
                  Adicione seus cartões com dia de fechamento, vencimento e limite para acompanhar
                  as faturas mensais automaticamente.
                </p>
                <button
                  type="button"
                  onClick={handleOpenNewCard}
                  className="mt-1 min-h-[42px] px-5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Cadastrar primeiro cartão</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {creditCards.map((card) => {
                  const usage = computeCardLimitUsage(
                    card,
                    getCurrentMonthKey(),
                    transactions,
                    series,
                    overrides
                  );
                  return (
                    <article
                      key={card.id}
                      className="p-5 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 flex flex-col gap-4 relative overflow-hidden"
                    >
                      <div
                        className="absolute top-0 inset-x-0 h-1"
                        style={{ backgroundColor: card.color }}
                      />
                      <div className="flex items-start justify-between gap-3 pt-1">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${card.color}22`, color: card.color }}
                          >
                            <CreditCard className="w-5 h-5" strokeWidth={1.75} />
                          </div>
                          <div className="min-w-0">
                            <h2 className="font-headline text-base font-bold text-dark-on-surface truncate">
                              {card.name}
                            </h2>
                            <p className="text-xs text-dark-on-surface-variant font-mono tabular-nums">
                              {card.lastFour ? `Final •••• ${card.lastFour}` : 'Sem final informado'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenEditCard(card)}
                            aria-label={`Editar ${card.name}`}
                            className="w-9 h-9 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                          >
                            <Pencil className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            disabled={deletingCardId === card.id}
                            onClick={() => void handleDeleteCard(card.id)}
                            aria-label={`Excluir ${card.name}`}
                            className="w-9 h-9 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense disabled:opacity-50"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-dark-outline-variant/25 text-xs">
                        <div>
                          <p className="text-dark-on-surface-variant">Fecha dia</p>
                          <p className="font-mono text-sm font-semibold text-dark-on-surface tabular-nums">
                            {String(card.closingDay).padStart(2, '0')}
                          </p>
                        </div>
                        <div>
                          <p className="text-dark-on-surface-variant">Vence dia</p>
                          <p className="font-mono text-sm font-semibold text-dark-on-surface tabular-nums">
                            {String(card.dueDay).padStart(2, '0')}
                          </p>
                        </div>
                        <div>
                          <p className="text-dark-on-surface-variant">Limite</p>
                          <p className="font-mono text-sm font-semibold text-dark-primary tabular-nums truncate">
                            {card.creditLimit > 0 ? formatBRL(card.creditLimit) : '—'}
                          </p>
                        </div>
                      </div>

                      {card.creditLimit > 0 && (
                        <div className="flex flex-col gap-1.5 pt-2 border-t border-dark-outline-variant/25">
                          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                            <span className="text-dark-on-surface-variant">
                              Usado:{' '}
                              <strong className="font-mono text-dark-on-surface">
                                {formatBRL(usage.usedLimit)}
                              </strong>{' '}
                              ({usage.limitPct}%)
                            </span>
                            <span
                              className={`font-mono font-semibold ${
                                usage.overLimitAmount > 0
                                  ? 'text-coral-expense'
                                  : 'text-dark-primary'
                              }`}
                            >
                              {usage.overLimitAmount > 0
                                ? `Estouro ${formatBRL(usage.overLimitAmount)}`
                                : `Disp. ${formatBRL(usage.availableLimit)}`}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-dark-surface-container-lowest overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-200"
                              style={{
                                width: `${Math.min(100, usage.limitPct)}%`,
                                backgroundColor:
                                  usage.limitPct >= 95
                                    ? '#EF4444'
                                    : usage.limitPct >= 80
                                      ? '#F59E0B'
                                      : card.color,
                              }}
                            />
                          </div>
                          {usage.futureInstallments > 0 && (
                            <p className="text-[10px] text-dark-on-surface-variant tabular-nums">
                              Inclui {formatBRL(usage.futureInstallments)} em parcelas futuras.
                            </p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tags */}
        {subTab === 'tags' && (
          <section className="flex flex-col gap-5">
            <form
              onSubmit={handleTagSubmit}
              className="p-5 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 flex flex-col gap-4"
            >
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
                <h2 className="font-headline text-base font-bold text-dark-on-surface">
                  {editingTagId ? 'Editar Tag' : 'Nova Tag'}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <label className="sm:col-span-6 flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">
                    Nome da tag
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    placeholder="Ex.: Reembolso, Viagem SP, Trabalho, Casa"
                    value={tagName}
                    onChange={(e) => {
                      setTagName(e.target.value);
                      setTagError('');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface focus:outline-none focus:border-emerald-accent"
                  />
                </label>

                <div className="sm:col-span-4 flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">Cor</span>
                  <div className="grid grid-cols-8 gap-1.5 h-[44px] items-center">
                    {ACCENT_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={ACCENT_COLOR_LABELS[hex]}
                        onClick={() => setTagColor(hex)}
                        className={`h-7 rounded-md border-2 transition-transform ${
                          tagColor === hex ? 'border-dark-on-surface scale-110' : 'border-transparent opacity-70'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className="sm:col-span-2 flex gap-2">
                  <button
                    type="submit"
                    disabled={savingTag}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingTag && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{editingTagId ? 'Salvar' : 'Criar'}</span>
                  </button>
                  {editingTagId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTagId(null);
                        setTagName('');
                        setTagError('');
                      }}
                      aria-label="Cancelar edição"
                      className="min-h-[44px] px-3 rounded-xl bg-dark-surface-container-high border border-dark-outline-variant/40 text-dark-on-surface-variant"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {tagError && (
                <p role="alert" className="text-xs text-coral-expense">
                  {tagError}
                </p>
              )}
            </form>

            {tags.length === 0 ? (
              <div className="p-8 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 text-center space-y-1">
                <p className="text-sm font-semibold text-dark-on-surface">
                  Nenhuma tag cadastrada ainda
                </p>
                <p className="text-xs text-dark-on-surface-variant">
                  Use tags para agrupar despesas transversais (ex.: Reembolso, Reforma, Viagem) e
                  filtrá-las em Finanças.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 divide-y divide-dark-outline-variant/25 overflow-hidden">
                {tags.map((tag) => (
                  <div
                    key={tag.id}
                    className="p-4 flex items-center justify-between gap-3 hover:bg-dark-surface-container-high/35"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span className="text-sm font-semibold text-dark-on-surface truncate">
                        {tag.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTagId(tag.id);
                          setTagName(tag.name);
                          setTagColor(tag.color);
                          setTagError('');
                        }}
                        aria-label={`Editar tag ${tag.name}`}
                        className="w-9 h-9 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                      >
                        <Pencil className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteTag(tag.id)}
                        aria-label={`Excluir tag ${tag.name}`}
                        className="w-9 h-9 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Orçamento */}
        {subTab === 'budget' && (
          <section className="p-6 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-accent/15 text-emerald-accent flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="font-headline text-base font-bold text-dark-on-surface">
                  Orçamento Mensal da Casa
                </h2>
                <p className="text-xs text-dark-on-surface-variant mt-0.5 tabular-nums">
                  Teto global:{' '}
                  <strong className="text-dark-on-surface">
                    {profile.monthlyBudget > 0 ? formatBRL(profile.monthlyBudget) : 'Não definido'}
                  </strong>{' '}
                  · {configuredBudgetCount}{' '}
                  {configuredBudgetCount === 1 ? 'categoria com limite' : 'categorias com limite'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBudgetModalOpen(true)}
              className="min-h-[44px] px-5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary whitespace-nowrap"
            >
              Editar Orçamento e Categorias
            </button>
          </section>
        )}

        {/* Casa Compartilhada */}
        {subTab === 'household' && (
          <section className="flex flex-col gap-5">
            {/* Pending Received Invites */}
            {pendingReceivedInvites.length > 0 && (
              <div className="p-5 rounded-2xl bg-dark-secondary-container/40 border border-emerald-accent/45 flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
                  <h2 className="font-headline text-base font-bold text-dark-on-surface">
                    Convites recebidos
                  </h2>
                </div>
                <div className="flex flex-col gap-2.5">
                  {pendingReceivedInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="p-3.5 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-dark-on-surface">
                          Casa de {inv.ownerName}
                        </p>
                        <p className="text-xs text-dark-on-surface-variant truncate">
                          Convite enviado por {inv.ownerEmail}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyHouseholdId === inv.id}
                          onClick={async () => {
                            setBusyHouseholdId(inv.id);
                            try {
                              await onAcceptHouseholdInvite(inv);
                            } finally {
                              setBusyHouseholdId(null);
                            }
                          }}
                          className="min-h-[38px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={2} />
                          <span>Aceitar e entrar</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyHouseholdId === inv.id}
                          onClick={async () => {
                            setBusyHouseholdId(inv.id);
                            try {
                              await onRevokeHouseholdInvite(inv.id);
                            } finally {
                              setBusyHouseholdId(null);
                            }
                          }}
                          className="min-h-[38px] px-3.5 rounded-full bg-dark-surface-container-high border border-dark-outline-variant/40 text-xs font-semibold text-dark-on-surface-variant hover:text-coral-expense disabled:opacity-50"
                        >
                          Recusar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isSharedMember ? (
              <div className="p-6 rounded-2xl bg-dark-surface-container/75 border border-emerald-accent/40 flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-accent/15 text-emerald-accent flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-headline text-base font-bold text-dark-on-surface">
                      Você está operando na Casa Compartilhada
                      {sharedOwnerName ? ` de ${sharedOwnerName}` : ''}
                    </h2>
                    <p className="text-xs text-dark-on-surface-variant mt-1">
                      Todos os lançamentos, faturas de cartão, catálogo, listas de compras e
                      carrinho sincronizam em tempo real com os demais membros desta casa.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-dark-outline-variant/25">
                  <button
                    type="button"
                    disabled={busyHouseholdId === 'switch'}
                    onClick={async () => {
                      setBusyHouseholdId('switch');
                      try {
                        await onSwitchWorkspace(null);
                      } finally {
                        setBusyHouseholdId(null);
                      }
                    }}
                    className="min-h-[42px] px-4 rounded-full bg-dark-surface-container-high border border-dark-outline-variant/50 text-xs font-semibold text-dark-on-surface hover:border-emerald-accent inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Alternar para minha conta individual</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyHouseholdId === 'leave'}
                    onClick={async () => {
                      setBusyHouseholdId('leave');
                      try {
                        await onLeaveHousehold();
                      } finally {
                        setBusyHouseholdId(null);
                      }
                    }}
                    className="min-h-[42px] px-4 rounded-full bg-dark-error-container/60 border border-coral-expense/40 text-xs font-semibold text-dark-error hover:bg-dark-error-container inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Sair da casa compartilhada</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Switch back into accepted shared household if currently viewing own account */}
                {acceptedReceivedInvites.length > 0 && (
                  <div className="p-4 rounded-2xl bg-dark-surface-container/75 border border-emerald-accent/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-dark-on-surface">
                        Você também faz parte da casa de {acceptedReceivedInvites[0].ownerName}
                      </p>
                      <p className="text-xs text-dark-on-surface-variant">
                        No momento você está visualizando sua conta individual.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyHouseholdId === 'switch-shared'}
                      onClick={async () => {
                        setBusyHouseholdId('switch-shared');
                        try {
                          await onSwitchWorkspace(acceptedReceivedInvites[0].ownerId);
                        } finally {
                          setBusyHouseholdId(null);
                        }
                      }}
                      className="min-h-[40px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Entrar na casa compartilhada</span>
                    </button>
                  </div>
                )}

                {/* Invite form */}
                <form
                  onSubmit={handleInviteSubmit}
                  className="p-5 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 flex flex-col gap-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-accent/15 text-emerald-accent flex items-center justify-center shrink-0">
                      <UserPlus className="w-5 h-5" strokeWidth={1.75} />
                    </div>
                    <div>
                      <h2 className="font-headline text-base font-bold text-dark-on-surface">
                        Compartilhar sua casa no Kaza
                      </h2>
                      <p className="text-xs text-dark-on-surface-variant mt-0.5">
                        Adicione o e-mail Google da sua esposa ou familiar para operarem juntos os
                        mesmos lançamentos, cartões, listas de compras e carrinho em tempo real.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="email"
                      required
                      maxLength={160}
                      placeholder="E-mail da conta Google (ex.: esposa@gmail.com)"
                      value={inviteEmail}
                      onChange={(e) => {
                        setInviteEmail(e.target.value);
                        setInviteError('');
                      }}
                      className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-emerald-accent"
                    />
                    <button
                      type="submit"
                      disabled={sendingInvite}
                      className="min-h-[44px] px-5 rounded-xl bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                    >
                      {sendingInvite && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Enviar convite</span>
                    </button>
                  </div>

                  {inviteError && (
                    <p role="alert" className="text-xs text-coral-expense">
                      {inviteError}
                    </p>
                  )}

                  <p className="text-[11px] text-dark-on-surface-variant flex items-start gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-dark-primary shrink-0 mt-0.5" strokeWidth={1.75} />
                    <span>
                      Depois de enviar, basta a pessoa abrir o mesmo link do Kaza e entrar com a
                      conta Google informada acima — o convite aparece automaticamente na tela dela.
                    </span>
                  </p>
                </form>

                {/* Active Members */}
                <div className="rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-dark-outline-variant/25 flex items-center justify-between gap-2">
                    <h3 className="font-headline text-sm font-bold text-dark-on-surface">
                      Pessoas com acesso à sua casa
                    </h3>
                    <span className="text-xs text-dark-on-surface-variant tabular-nums">
                      {householdMembers.length + 1}{' '}
                      {householdMembers.length === 0 ? 'pessoa' : 'pessoas'}
                    </span>
                  </div>
                  <div className="divide-y divide-dark-outline-variant/25">
                    <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-dark-on-surface truncate">
                          {currentUserName || 'Você'}
                        </p>
                        <p className="text-xs text-dark-on-surface-variant truncate">
                          {currentUserEmail}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold text-dark-primary whitespace-nowrap">
                        Titular
                      </span>
                    </div>
                    {householdMembers.map((member) => (
                      <div
                        key={member.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-dark-on-surface truncate">
                            {member.displayName}
                          </p>
                          <p className="text-xs text-dark-on-surface-variant truncate">
                            {member.email}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyHouseholdId === member.id}
                          onClick={async () => {
                            setBusyHouseholdId(member.id);
                            try {
                              await onRemoveHouseholdMember(member);
                            } finally {
                              setBusyHouseholdId(null);
                            }
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-dark-surface-container-high border border-dark-outline-variant/40 text-xs font-semibold text-dark-on-surface-variant hover:text-coral-expense hover:border-coral-expense/40 disabled:opacity-50 whitespace-nowrap"
                        >
                          Remover acesso
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pending Sent Invites */}
                {pendingSentInvites.length > 0 && (
                  <div className="rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-dark-outline-variant/25">
                      <h3 className="font-headline text-sm font-bold text-dark-on-surface">
                        Convites aguardando aceite
                      </h3>
                    </div>
                    <div className="divide-y divide-dark-outline-variant/25">
                      {pendingSentInvites.map((inv) => (
                        <div
                          key={inv.id}
                          className="px-5 py-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-dark-on-surface truncate">
                              {inv.invitedEmail}
                            </p>
                            <p className="text-[11px] text-dark-warning">
                              Aguardando login com Google
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busyHouseholdId === inv.id}
                            onClick={async () => {
                              setBusyHouseholdId(inv.id);
                              try {
                                await onRevokeHouseholdInvite(inv.id);
                              } finally {
                                setBusyHouseholdId(null);
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-dark-surface-container-high border border-dark-outline-variant/40 text-xs font-semibold text-dark-on-surface-variant hover:text-coral-expense disabled:opacity-50 whitespace-nowrap"
                          >
                            Cancelar
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>

      <AnimatePresence>
        {cardModalOpen && (
          <CardFormModal
            key={editingCard ? editingCard.id : 'new-card'}
            editing={editingCard}
            onClose={() => setCardModalOpen(false)}
            onSave={handleSaveCard}
          />
        )}
      </AnimatePresence>

      <BudgetModal
        open={budgetModalOpen}
        profile={profile}
        onClose={() => setBudgetModalOpen(false)}
        onSave={onSaveBudgets}
      />
    </motion.main>
  );
}
