'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Check, Users } from 'lucide-react';
import { auth, clearSheetsAccessToken, logOut, requestSheetsAccessToken } from '@/lib/firebase';
import {
  getCurrentMonthKey,
  makeSafeId,
  normalizeText,
  shiftMonthKey,
  type AccentColor,
  type CartItem,
  type CatalogProductRecord,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type HouseholdInviteRecord,
  type HouseholdMemberRecord,
  type PaymentMethod,
  type PriceHistoryEntry,
  type PurchaseRecord,
  type Sector,
  type SeriesOverrideRecord,
  type ShoppingListItem,
  type ShoppingListRecord,
  type TagRecord,
  type TransactionRecord,
  type UnitType,
  type UserProfile,
} from '@/lib/domain';
import {
  acceptHouseholdInviteAtomic,
  batchImportCatalog,
  checkoutCartAtomic,
  createCatalogProduct,
  createCreditCard,
  createHouseholdInvite,
  createSeries,
  createShoppingList,
  createTag,
  createTransaction,
  deleteCatalogProduct,
  deleteCreditCard,
  deleteSeriesWithOverrides,
  deleteShoppingList,
  deleteTag,
  deleteTransaction,
  endSeriesAtMonth,
  leaveHouseholdWorkspace,
  loadUserWorkspace,
  payCardInvoiceAtomic,
  removeHouseholdMember,
  resolveActiveWorkspace,
  revokeHouseholdInvite,
  saveActiveCart,
  saveSheetsReference,
  subscribeHouseholdInvites,
  subscribeWorkspaceLive,
  switchActiveWorkspace,
  toggleTransactionStatus,
  updateBudgets,
  updateCatalogProduct,
  updateCreditCard,
  updateSeries,
  updateShoppingList,
  updateTag,
  updateTransaction,
  upsertSeriesOverride,
} from '@/lib/firestoreService';
import { syncMasterGoogleSheet } from '@/lib/sheetsExport';
import type { CreditCardInvoiceSummary, ResolvedEntry } from '@/lib/projection';
import { ErrorBoundary } from './ErrorBoundary';
import { AuthGate } from './AuthGate';
import { AppShell, type NavTab } from './AppShell';
import { OverviewView } from './OverviewView';
import { FinancesView } from './FinancesView';
import { CalculatorView } from './CalculatorView';
import { ShoppingListsView, type ListsSubTab } from './ShoppingListsView';
import { SettingsView, type SettingsSubTab } from './SettingsView';
import {
  TransactionModal,
  type TransactionFormPayload,
  type TransactionFormPreset,
} from './TransactionModal';

function WorkspaceSkeleton() {
  return (
    <div className="min-h-screen bg-dark-surface flex">
      <div className="hidden lg:block w-60 border-r border-dark-outline-variant/30 bg-dark-surface-container-low/60 p-4 space-y-4">
        <div className="h-9 rounded-xl bg-dark-surface-container-high/50 animate-pulse" />
        <div className="space-y-2 pt-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 rounded-xl bg-dark-surface-container/60 animate-pulse" />
          ))}
        </div>
      </div>
      <div className="flex-1 p-4 lg:p-8 max-w-[1280px] mx-auto space-y-6">
        <div className="h-10 w-56 rounded-xl bg-dark-surface-container/70 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-dark-surface-container/70 animate-pulse" />
          ))}
        </div>
        <div className="h-24 rounded-2xl bg-dark-surface-container/70 animate-pulse" />
        <div className="h-72 rounded-2xl bg-dark-surface-container/70 animate-pulse" />
      </div>
    </div>
  );
}

function WorkspaceContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [listsSubTab, setListsSubTab] = useState<ListsSubTab>('lists');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('cards');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());

  const [profile, setProfile] = useState<UserProfile>({
    ownerId: '',
    monthlyBudget: 0,
    defaultCartLimit: 350,
    categoryBudgets: {},
  });
  const [creditCards, setCreditCards] = useState<CreditCardRecord[]>([]);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [series, setSeries] = useState<FinancialSeriesRecord[]>([]);
  const [overrides, setOverrides] = useState<SeriesOverrideRecord[]>([]);
  const [catalog, setCatalog] = useState<CatalogProductRecord[]>([]);
  const [shoppingLists, setShoppingLists] = useState<ShoppingListRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [activeList, setActiveList] = useState<{ id: string; name: string } | null>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartLimit, setCartLimit] = useState<number>(350);
  const [cartDocExists, setCartDocExists] = useState<boolean>(false);
  const [syncingSheets, setSyncingSheets] = useState(false);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ResolvedEntry | null>(null);
  const [txPreset, setTxPreset] = useState<TransactionFormPreset | null>(null);
  const [openInvoiceCardId, setOpenInvoiceCardId] = useState<string | null>(null);

  // Shared household & workspace context
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [isSharedMember, setIsSharedMember] = useState(false);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMemberRecord[]>([]);
  const [sentInvites, setSentInvites] = useState<HouseholdInviteRecord[]>([]);
  const [receivedInvites, setReceivedInvites] = useState<HouseholdInviteRecord[]>([]);
  const [busyInviteBannerId, setBusyInviteBannerId] = useState<string | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartSavePendingRef = useRef<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setActiveWorkspaceId(null);
        setIsSharedMember(false);
        setHouseholdMembers([]);
        setSentInvites([]);
        setReceivedInvites([]);
        setActiveList(null);
      }
    });
    return unsubscribe;
  }, []);

  const authUid = user?.uid ?? null;
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(null);
  const uid = activeWorkspaceId;
  const loadingData = Boolean(authUid && (!uid || loadedWorkspaceId !== uid));

  // Resolve whether this user operates their own workspace or an accepted shared household
  useEffect(() => {
    if (!authReady || !authUid) return;
    let active = true;
    resolveActiveWorkspace(authUid)
      .then((ctx) => {
        if (!active) return;
        setActiveWorkspaceId(ctx.workspaceId);
        setIsSharedMember(ctx.isSharedMember);
        if (ctx.accessRevoked) {
          showToast('Seu acesso à casa compartilhada foi encerrado. Você voltou à sua conta.');
        }
      })
      .catch(() => {
        if (!active) return;
        setActiveWorkspaceId(authUid);
        setIsSharedMember(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, authUid, showToast]);

  // Live listener for sent & received household invitations
  useEffect(() => {
    if (!authReady || !authUid) return;
    return subscribeHouseholdInvites(authUid, user?.email ?? null, {
      onSentInvites: setSentInvites,
      onReceivedInvites: setReceivedInvites,
    });
  }, [authReady, authUid, user?.email]);

  // Initial load + live real-time subscription for the active workspace
  useEffect(() => {
    if (!authReady || !authUid || !uid) return;
    let active = true;
    loadUserWorkspace(uid)
      .then((ws) => {
        if (!active) return;
        setProfile(ws.profile);
        setCreditCards(ws.creditCards);
        setTags(ws.tags);
        setTransactions(ws.transactions);
        setSeries(ws.series);
        setOverrides(ws.overrides);
        setCatalog(ws.catalog);
        setShoppingLists(ws.shoppingLists);
        setPurchases(ws.purchases);
        setPriceHistory(ws.priceHistory);
        setCartItems(ws.cart.items);
        setCartLimit(ws.cart.limitAmount);
        setCartDocExists(ws.cartExists);
        setLoadedWorkspaceId(uid);
      })
      .catch(() => {
        if (active) setLoadedWorkspaceId(uid);
      });

    const unsubLive = subscribeWorkspaceLive(uid, {
      onProfile: (p) => {
        if (active) setProfile(p);
      },
      onMembers: (members) => {
        if (active) setHouseholdMembers(members);
      },
      onCreditCards: (cards) => {
        if (active) setCreditCards(cards);
      },
      onTags: (list) => {
        if (active) setTags(list);
      },
      onTransactions: (list) => {
        if (active) setTransactions(list);
      },
      onSeries: (list) => {
        if (active) setSeries(list);
      },
      onOverrides: (list) => {
        if (active) setOverrides(list);
      },
      onCatalog: (list) => {
        if (active) setCatalog(list);
      },
      onCart: (cart, exists) => {
        if (!active || cartSavePendingRef.current) return;
        setCartItems(cart.items);
        setCartLimit(cart.limitAmount);
        setCartDocExists(exists);
      },
      onShoppingLists: (list) => {
        if (active) setShoppingLists(list);
      },
      onPurchases: (list) => {
        if (active) setPurchases(list);
      },
      onPriceHistory: (list) => {
        if (active) setPriceHistory(list);
      },
      onPermissionDenied: () => {
        if (!active || uid === authUid) return;
        setIsSharedMember(false);
        setActiveWorkspaceId(authUid);
        setLoadedWorkspaceId(null);
        void switchActiveWorkspace(authUid, null).catch(() => {});
        showToast('Seu acesso à casa compartilhada foi encerrado.');
      },
    });

    return () => {
      active = false;
      unsubLive();
    };
  }, [authReady, authUid, uid, showToast]);

  const handleRefresh = useCallback(async () => {
    if (!uid) return;
    setRefreshing(true);
    try {
      const ws = await loadUserWorkspace(uid);
      setProfile(ws.profile);
      setCreditCards(ws.creditCards);
      setTags(ws.tags);
      setTransactions(ws.transactions);
      setSeries(ws.series);
      setOverrides(ws.overrides);
      setCatalog(ws.catalog);
      setShoppingLists(ws.shoppingLists);
      setPurchases(ws.purchases);
      setPriceHistory(ws.priceHistory);
      setCartItems(ws.cart.items);
      setCartLimit(ws.cart.limitAmount);
      setCartDocExists(ws.cartExists);
      showToast('Dados sincronizados.');
    } finally {
      setRefreshing(false);
    }
  }, [uid, showToast]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (cartSaveTimerRef.current) clearTimeout(cartSaveTimerRef.current);
    };
  }, []);

  const handleChangeCart = useCallback(
    (nextItems: CartItem[], nextLimit: number) => {
      setCartItems(nextItems);
      setCartLimit(nextLimit);
      if (!uid) return;
      if (cartSaveTimerRef.current) clearTimeout(cartSaveTimerRef.current);
      cartSavePendingRef.current = true;
      cartSaveTimerRef.current = setTimeout(() => {
        void saveActiveCart(uid, nextLimit, nextItems, cartDocExists)
          .then(() => {
            setCartDocExists(true);
          })
          .finally(() => {
            cartSavePendingRef.current = false;
          });
      }, 1200);
    },
    [uid, cartDocExists]
  );

  const handleSaveBudgets = useCallback(
    async (payload: {
      monthlyBudget: number;
      categoryBudgets: Partial<Record<Category, number>>;
    }) => {
      if (!uid) return;
      await updateBudgets(uid, payload);
      setProfile((prev) => ({
        ...prev,
        monthlyBudget: payload.monthlyBudget,
        categoryBudgets: payload.categoryBudgets,
      }));
      showToast('Orçamento atualizado.');
    },
    [uid, showToast]
  );

  const handleOpenNewTx = useCallback(() => {
    setEditingEntry(null);
    setTxPreset(null);
    setTxModalOpen(true);
  }, []);

  const handleOpenEditTx = useCallback((entry: ResolvedEntry) => {
    setEditingEntry(entry);
    setTxPreset(null);
    setTxModalOpen(true);
  }, []);

  const handleNewCardInstallment = useCallback(
    (cardId: string) => {
      setEditingEntry(null);
      setTxPreset({
        mode: 'installment',
        type: 'Despesa',
        method: 'Cartão de Crédito',
        creditCardId: cardId,
        category: 'Cartão/Parcelamentos',
        startMonth: selectedMonth,
      });
      setTxModalOpen(true);
    },
    [selectedMonth]
  );

  const handleSaveCardSpotBatch = useCallback(
    async (payload: {
      card: CreditCardRecord;
      invoiceMonth: string;
      closingDate: string;
      amount: number;
      existingEntry?: ResolvedEntry;
    }) => {
      if (!uid) return;
      if (payload.existingEntry && payload.existingEntry.origin === 'single') {
        const updated = await updateTransaction(uid, payload.existingEntry.id, {
          type: 'Despesa',
          description: payload.existingEntry.description,
          amount: payload.amount,
          date: payload.existingEntry.date,
          category: 'Cartão/Parcelamentos',
          method: 'Cartão de Crédito',
          status: payload.existingEntry.status,
          creditCardId: payload.card.id,
          invoiceMonth: payload.invoiceMonth,
          tagIds: payload.existingEntry.tagIds,
        });
        setTransactions((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        showToast('Gastos à vista da fatura atualizados.');
      } else {
        const created = await createTransaction(uid, {
          type: 'Despesa',
          description: `Gastos à vista · ${payload.card.name}`.slice(0, 120),
          amount: payload.amount,
          date: payload.closingDate,
          category: 'Cartão/Parcelamentos',
          method: 'Cartão de Crédito',
          status: 'Pendente',
          creditCardId: payload.card.id,
          invoiceMonth: payload.invoiceMonth,
        });
        setTransactions((prev) => [created, ...prev]);
        showToast('Lote de gastos à vista lançado na fatura!');
      }
    },
    [uid, showToast]
  );

  const handleSendHouseholdInvite = useCallback(
    async (invitedEmail: string) => {
      if (!authUid || !user?.email) return;
      const created = await createHouseholdInvite(
        authUid,
        user.displayName || user.email.split('@')[0] || 'Titular',
        user.email,
        invitedEmail
      );
      setSentInvites((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
      showToast(`Convite enviado para ${created.invitedEmail}!`);
    },
    [authUid, user, showToast]
  );

  const handleRevokeHouseholdInvite = useCallback(
    async (inviteId: string) => {
      await revokeHouseholdInvite(inviteId);
      setSentInvites((prev) => prev.filter((i) => i.id !== inviteId));
      setReceivedInvites((prev) => prev.filter((i) => i.id !== inviteId));
      showToast('Convite cancelado.');
    },
    [showToast]
  );

  const handleAcceptHouseholdInvite = useCallback(
    async (invite: HouseholdInviteRecord) => {
      if (!authUid || !user?.email) return;
      await acceptHouseholdInviteAtomic(
        authUid,
        user.email,
        user.displayName || user.email.split('@')[0] || 'Membro',
        invite
      );
      setActiveList(null);
      setIsSharedMember(true);
      setActiveWorkspaceId(invite.ownerId);
      setLoadedWorkspaceId(null);
      showToast(`Você entrou na casa compartilhada de ${invite.ownerName}!`);
    },
    [authUid, user, showToast]
  );

  const handleRemoveHouseholdMember = useCallback(
    async (member: HouseholdMemberRecord) => {
      if (!authUid) return;
      await removeHouseholdMember(authUid, member.memberUid, member.inviteId);
      setHouseholdMembers((prev) => prev.filter((m) => m.id !== member.id));
      showToast(`Acesso de ${member.displayName} removido.`);
    },
    [authUid, showToast]
  );

  const handleLeaveHousehold = useCallback(async () => {
    if (!authUid || !activeWorkspaceId || activeWorkspaceId === authUid) return;
    const acceptedInv = receivedInvites.find(
      (inv) => inv.ownerId === activeWorkspaceId && inv.status === 'accepted'
    );
    await leaveHouseholdWorkspace(authUid, activeWorkspaceId, acceptedInv?.id);
    setActiveList(null);
    setIsSharedMember(false);
    setActiveWorkspaceId(authUid);
    setLoadedWorkspaceId(null);
    showToast('Você saiu da casa compartilhada.');
  }, [authUid, activeWorkspaceId, receivedInvites, showToast]);

  const handleSwitchWorkspace = useCallback(
    async (targetWorkspaceId: string | null) => {
      if (!authUid) return;
      await switchActiveWorkspace(authUid, targetWorkspaceId);
      const nextId = targetWorkspaceId && targetWorkspaceId !== authUid ? targetWorkspaceId : authUid;
      setActiveList(null);
      setIsSharedMember(nextId !== authUid);
      setActiveWorkspaceId(nextId);
      setLoadedWorkspaceId(null);
      showToast(
        nextId === authUid
          ? 'Alternado para sua conta individual.'
          : 'Alternado para a casa compartilhada.'
      );
    },
    [authUid, showToast]
  );

  const handleSubmitTx = useCallback(
    async (payload: TransactionFormPayload) => {
      if (!uid) return;

      if (!editingEntry) {
        if (payload.mode === 'single') {
          const created = await createTransaction(uid, {
            type: payload.type,
            description: payload.description,
            amount: payload.amount,
            date: payload.date,
            category: payload.category,
            method: payload.method,
            status: payload.status,
            creditCardId: payload.creditCardId,
            invoiceMonth: payload.invoiceMonth,
            tagIds: payload.tagIds,
          });
          setTransactions((prev) => [created, ...prev]);
          showToast(
            created.invoiceMonth
              ? 'Compra lançada na fatura do cartão!'
              : 'Lançamento salvo.'
          );
        } else {
          const createdSeries = await createSeries(uid, {
            kind: payload.mode,
            type: payload.type,
            description: payload.description,
            amount: payload.amount,
            category: payload.category,
            method: payload.method,
            startMonth: payload.monthKey,
            endMonth: payload.endMonth,
            totalInstallments: payload.totalInstallments,
            dueDay: payload.dueDay,
            creditCardId: payload.creditCardId,
            tagIds: payload.tagIds,
          });
          setSeries((prev) => [createdSeries, ...prev]);
          showToast(
            payload.mode === 'fixed'
              ? 'Lançamento fixo recorrente criado.'
              : `Parcelamento (${payload.totalInstallments}x) criado.`
          );
        }
        return;
      }

      if (editingEntry.origin === 'single') {
        const updated = await updateTransaction(uid, editingEntry.id, {
          type: payload.type,
          description: payload.description,
          amount: payload.amount,
          date: payload.date,
          category: payload.category,
          method: payload.method,
          status: payload.status,
          creditCardId: payload.creditCardId,
          invoiceMonth: payload.invoiceMonth,
          tagIds: payload.tagIds,
        });
        setTransactions((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        showToast('Lançamento atualizado.');
        return;
      }

      // Editing a fixed or installment series occurrence
      if (!editingEntry.seriesId) return;
      if (payload.editScope === 'month') {
        const existingOv = overrides.find(
          (o) => o.seriesId === editingEntry.seriesId && o.monthKey === editingEntry.monthKey
        );
        const savedOv = await upsertSeriesOverride(
          uid,
          editingEntry.seriesId,
          editingEntry.monthKey,
          existingOv,
          {
            status: payload.status,
            amountOverride: payload.amount,
            descriptionOverride: payload.description,
          }
        );
        setOverrides((prev) => {
          const exists = prev.some((o) => o.id === savedOv.id);
          return exists ? prev.map((o) => (o.id === savedOv.id ? savedOv : o)) : [...prev, savedOv];
        });
        showToast('Ajuste salvo apenas para este mês.');
      } else {
        const existingSeries = series.find((s) => s.id === editingEntry.seriesId);
        if (!existingSeries) return;
        const updated = await updateSeries(uid, existingSeries.id, {
          kind: existingSeries.kind,
          type: payload.type,
          description: payload.description,
          amount: payload.amount,
          category: payload.category,
          method: payload.method,
          startMonth: payload.monthKey,
          endMonth: payload.endMonth,
          totalInstallments: payload.totalInstallments,
          dueDay: payload.dueDay,
          creditCardId: payload.creditCardId,
          tagIds: payload.tagIds,
        });
        setSeries((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        showToast('Série atualizada.');
      }
    },
    [uid, editingEntry, overrides, series, showToast]
  );

  const handleCreateCard = useCallback(
    async (payload: {
      name: string;
      closingDay: number;
      dueDay: number;
      creditLimit: number;
      lastFour?: string;
      color: AccentColor;
    }) => {
      if (!uid) return;
      const created = await createCreditCard(uid, payload);
      setCreditCards((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      );
      showToast(`Cartão "${created.name}" cadastrado.`);
    },
    [uid, showToast]
  );

  const handleUpdateCard = useCallback(
    async (
      id: string,
      payload: {
        name: string;
        closingDay: number;
        dueDay: number;
        creditLimit: number;
        lastFour?: string;
        color: AccentColor;
      }
    ) => {
      if (!uid) return;
      const updated = await updateCreditCard(uid, id, payload);
      setCreditCards((prev) =>
        prev
          .map((c) => (c.id === updated.id ? updated : c))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      );
      showToast('Cartão atualizado.');
    },
    [uid, showToast]
  );

  const handleDeleteCard = useCallback(
    async (id: string) => {
      if (!uid) return;
      await deleteCreditCard(uid, id);
      setCreditCards((prev) => prev.filter((c) => c.id !== id));
      showToast('Cartão removido.');
    },
    [uid, showToast]
  );

  const handleCreateTag = useCallback(
    async (payload: { name: string; color: AccentColor }) => {
      if (!uid) return;
      const created = await createTag(uid, payload);
      setTags((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      );
      showToast(`Tag "${created.name}" criada.`);
    },
    [uid, showToast]
  );

  const handleUpdateTag = useCallback(
    async (id: string, payload: { name: string; color: AccentColor }) => {
      if (!uid) return;
      const updated = await updateTag(uid, id, payload);
      setTags((prev) =>
        prev
          .map((t) => (t.id === updated.id ? updated : t))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      );
      showToast('Tag atualizada.');
    },
    [uid, showToast]
  );

  const handleDeleteTag = useCallback(
    async (id: string) => {
      if (!uid) return;
      await deleteTag(uid, id);
      setTags((prev) => prev.filter((t) => t.id !== id));
      showToast('Tag removida.');
    },
    [uid, showToast]
  );

  const handlePayInvoice = useCallback(
    async (invoice: CreditCardInvoiceSummary) => {
      if (!uid) return;
      const pending = invoice.entries
        .filter((e) => e.status === 'Pendente')
        .map((e) => ({
          origin: e.origin,
          id: e.id,
          seriesId: e.seriesId,
          existingOverride: e.seriesId
            ? overrides.find(
                (o) => o.seriesId === e.seriesId && o.monthKey === invoice.invoiceMonth
              )
            : undefined,
        }));
      if (pending.length === 0) return;

      const res = await payCardInvoiceAtomic(uid, invoice.invoiceMonth, pending);
      if (res.updatedSingleIds.length > 0) {
        const paidSet = new Set(res.updatedSingleIds);
        setTransactions((prev) =>
          prev.map((t) => (paidSet.has(t.id) ? { ...t, status: 'Pago' } : t))
        );
      }
      if (res.upsertedOverrides.length > 0) {
        setOverrides((prev) => {
          const map = new Map(prev.map((o) => [o.id, o]));
          for (const ov of res.upsertedOverrides) map.set(ov.id, ov);
          return Array.from(map.values());
        });
      }
      showToast(`Fatura de ${invoice.card.name} marcada como paga!`);
    },
    [uid, overrides, showToast]
  );

  const handleTogglePaid = useCallback(
    async (entry: ResolvedEntry) => {
      if (!uid) return;
      const nextStatus = entry.status === 'Pago' ? 'Pendente' : 'Pago';

      if (entry.origin === 'single') {
        await toggleTransactionStatus(uid, entry.id, nextStatus);
        setTransactions((prev) =>
          prev.map((t) => (t.id === entry.id ? { ...t, status: nextStatus } : t))
        );
      } else if (entry.seriesId) {
        const existingOv = overrides.find(
          (o) => o.seriesId === entry.seriesId && o.monthKey === entry.monthKey
        );
        const savedOv = await upsertSeriesOverride(
          uid,
          entry.seriesId,
          entry.monthKey,
          existingOv,
          { status: nextStatus }
        );
        setOverrides((prev) => {
          const exists = prev.some((o) => o.id === savedOv.id);
          return exists ? prev.map((o) => (o.id === savedOv.id ? savedOv : o)) : [...prev, savedOv];
        });
      }
      showToast(nextStatus === 'Pago' ? 'Marcado como Pago.' : 'Marcado como Pendente.');
    },
    [uid, overrides, showToast]
  );

  const handleDeleteSingle = useCallback(
    async (id: string) => {
      if (!uid) return;
      await deleteTransaction(uid, id);
      setTransactions((prev) => prev.filter((t) => t.id !== id));
      showToast('Lançamento excluído.');
    },
    [uid, showToast]
  );

  const handleDeleteSeriesOccurrence = useCallback(
    async (entry: ResolvedEntry, action: 'skip-month' | 'end-series' | 'delete-all') => {
      if (!uid || !entry.seriesId) return;

      if (action === 'skip-month') {
        const existingOv = overrides.find(
          (o) => o.seriesId === entry.seriesId && o.monthKey === entry.monthKey
        );
        const savedOv = await upsertSeriesOverride(
          uid,
          entry.seriesId,
          entry.monthKey,
          existingOv,
          { skipped: true }
        );
        setOverrides((prev) => {
          const exists = prev.some((o) => o.id === savedOv.id);
          return exists ? prev.map((o) => (o.id === savedOv.id ? savedOv : o)) : [...prev, savedOv];
        });
        showToast('Removido apenas deste mês.');
      } else if (action === 'end-series') {
        const prevMonth = shiftMonthKey(entry.monthKey, -1);
        const target = series.find((s) => s.id === entry.seriesId);
        if (target && prevMonth < target.startMonth) {
          const relatedIds = overrides
            .filter((o) => o.seriesId === entry.seriesId)
            .map((o) => o.id);
          await deleteSeriesWithOverrides(uid, entry.seriesId, relatedIds);
          setSeries((prev) => prev.filter((s) => s.id !== entry.seriesId));
          setOverrides((prev) => prev.filter((o) => o.seriesId !== entry.seriesId));
          showToast('Série excluída.');
        } else {
          await endSeriesAtMonth(uid, entry.seriesId, prevMonth);
          setSeries((prev) =>
            prev.map((s) => (s.id === entry.seriesId ? { ...s, endMonth: prevMonth } : s))
          );
          showToast('Série encerrada a partir deste mês.');
        }
      } else {
        const relatedIds = overrides
          .filter((o) => o.seriesId === entry.seriesId)
          .map((o) => o.id);
        await deleteSeriesWithOverrides(uid, entry.seriesId, relatedIds);
        setSeries((prev) => prev.filter((s) => s.id !== entry.seriesId));
        setOverrides((prev) => prev.filter((o) => o.seriesId !== entry.seriesId));
        showToast('Série excluída permanentemente.');
      }
    },
    [uid, overrides, series, showToast]
  );

  const handleCreateProduct = useCallback(
    async (input: {
      name: string;
      sector: Sector;
      barcode?: string;
      isWeighed?: boolean;
      lastPrice: number;
      defaultUnit: UnitType;
    }) => {
      if (!uid) return;
      const created = await createCatalogProduct(uid, input);
      setCatalog((prev) => [created, ...prev]);
      showToast('Produto salvo.');
    },
    [uid, showToast]
  );

  const handleQuickRegisterProduct = useCallback(
    async (
      name: string,
      price: number,
      unit: UnitType,
      extra?: { barcode?: string; isWeighed?: boolean; sector?: Sector }
    ): Promise<CatalogProductRecord> => {
      if (!uid) throw new Error('Usuário não autenticado');
      const norm = normalizeText(name);
      const existing = catalog.find(
        (p) =>
          (extra?.barcode && p.barcode === extra.barcode) || p.normalizedName === norm
      );
      if (existing) return existing;
      const created = await createCatalogProduct(uid, {
        name,
        sector: extra?.sector ?? 'Mercearia Básica',
        barcode: extra?.barcode,
        isWeighed: extra?.isWeighed,
        lastPrice: price,
        defaultUnit: unit,
      });
      setCatalog((prev) => [created, ...prev]);
      showToast(`"${created.name}" salvo nos Produtos.`);
      return created;
    },
    [uid, catalog, showToast]
  );

  const handleUpdateProduct = useCallback(
    async (
      id: string,
      input: {
        name: string;
        sector: Sector;
        barcode?: string;
        isWeighed?: boolean;
        lastPrice: number;
        prevPrice: number;
        defaultUnit: UnitType;
        lastPurchasedAt?: string;
      }
    ) => {
      if (!uid) return;
      const updated = await updateCatalogProduct(uid, id, input);
      setCatalog((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast('Produto atualizado.');
    },
    [uid, showToast]
  );

  const handleDeleteProduct = useCallback(
    async (id: string) => {
      if (!uid) return;
      await deleteCatalogProduct(uid, id);
      setCatalog((prev) => prev.filter((p) => p.id !== id));
      showToast('Produto removido.');
    },
    [uid, showToast]
  );

  const handleImportProducts = useCallback(
    async (items: { name: string; sector: Sector; lastPrice: number; defaultUnit: UnitType }[]) => {
      if (!uid || items.length === 0) return;
      const created = await batchImportCatalog(uid, items);
      setCatalog((prev) => [...created, ...prev]);
      showToast(`${created.length} produtos importados.`);
    },
    [uid, showToast]
  );

  const handleCreateList = useCallback(
    async (input: { name: string; limitAmount?: number; items: ShoppingListItem[] }) => {
      if (!uid) return;
      const created = await createShoppingList(uid, input);
      setShoppingLists((prev) => [created, ...prev]);
      showToast(`Lista "${created.name}" criada.`);
    },
    [uid, showToast]
  );

  const handleUpdateList = useCallback(
    async (
      id: string,
      input: {
        name: string;
        limitAmount?: number;
        items: ShoppingListItem[];
        lastUsedAt?: string;
      }
    ) => {
      if (!uid) return;
      const updated = await updateShoppingList(uid, id, input);
      setShoppingLists((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      showToast('Lista modelo atualizada.');
    },
    [uid, showToast]
  );

  const handleDeleteList = useCallback(
    async (id: string) => {
      if (!uid) return;
      await deleteShoppingList(uid, id);
      setShoppingLists((prev) => prev.filter((l) => l.id !== id));
      if (activeList?.id === id) setActiveList(null);
      showToast('Lista excluída.');
    },
    [uid, activeList, showToast]
  );

  const handleLoadListToCart = useCallback(
    (list: ShoppingListRecord) => {
      const nextItems: CartItem[] = list.items.map((item) => {
        const prod = item.productId ? catalog.find((c) => c.id === item.productId) : undefined;
        const unitPrice = prod && prod.lastPrice > 0 ? prod.lastPrice : item.lastPrice ?? 0;
        return {
          id: makeSafeId('ci'),
          productId: item.productId,
          barcode: item.barcode ?? prod?.barcode,
          name: item.name,
          unit: item.unit,
          price: unitPrice,
          basePrice: unitPrice,
          qty: item.qty,
          checked: false,
          wholesaleSaved: 0,
        };
      });
      const nextLimit = list.limitAmount ?? cartLimit;
      setActiveList({ id: list.id, name: list.name });
      handleChangeCart(nextItems, nextLimit);
      setActiveTab('calculator');
      showToast(`Lista "${list.name}" carregada em Compras.`);
    },
    [catalog, cartLimit, handleChangeCart, showToast]
  );

  const handleCheckout = useCallback(
    async (
      method: PaymentMethod,
      creditCard?: { id: string; invoiceMonth: string } | null
    ) => {
      if (!uid || cartItems.length === 0) return;
      if (cartSaveTimerRef.current) clearTimeout(cartSaveTimerRef.current);
      cartSavePendingRef.current = true;
      try {
        const res = await checkoutCartAtomic(
          uid,
          cartItems,
          cartLimit,
          cartDocExists,
          catalog,
          method,
          activeList,
          creditCard
        );
        setCartDocExists(true);
        setCartItems([]);
        setTransactions((prev) => [res.transaction, ...prev]);
        setPurchases((prev) => [res.purchase, ...prev]);
        setPriceHistory((prev) => [...res.priceEntries, ...prev]);
        if (res.catalogUpdates.length > 0) {
          const map = new Map(res.catalogUpdates.map((u) => [u.id, u]));
          setCatalog((prev) => prev.map((c) => map.get(c.id) ?? c));
        }
        if (activeList && res.usedDate) {
          const usedId = activeList.id;
          setShoppingLists((prev) =>
            prev.map((l) => (l.id === usedId ? { ...l, lastUsedAt: res.usedDate } : l))
          );
        }
        setActiveList(null);
        setSelectedMonth(res.transaction.invoiceMonth ?? res.transaction.monthKey);
        showToast(
          res.transaction.invoiceMonth
            ? 'Compra lançada na fatura do cartão e no Histórico!'
            : 'Compra registrada no Histórico e em Supermercado!'
        );
      } finally {
        cartSavePendingRef.current = false;
      }
    },
    [uid, cartItems, cartLimit, cartDocExists, catalog, activeList, showToast]
  );

  const handleSyncGoogleSheets = useCallback(async () => {
    if (!uid) return;
    setSyncingSheets(true);
    try {
      let token = await requestSheetsAccessToken(false);
      let result;
      try {
        result = await syncMasterGoogleSheet({
          token,
          existingSpreadsheetId: profile.sheetsSpreadsheetId,
          purchases,
          priceHistory,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'AUTH_EXPIRED') {
          clearSheetsAccessToken();
          token = await requestSheetsAccessToken(true);
          result = await syncMasterGoogleSheet({
            token,
            existingSpreadsheetId: profile.sheetsSpreadsheetId,
            purchases,
            priceHistory,
          });
        } else {
          throw err;
        }
      }

      if (
        result.spreadsheetId !== profile.sheetsSpreadsheetId ||
        result.spreadsheetUrl !== profile.sheetsSpreadsheetUrl
      ) {
        await saveSheetsReference(uid, result.spreadsheetId, result.spreadsheetUrl);
        setProfile((prev) => ({
          ...prev,
          sheetsSpreadsheetId: result.spreadsheetId,
          sheetsSpreadsheetUrl: result.spreadsheetUrl,
        }));
      }

      showToast(
        result.createdNew
          ? 'Planilha mestre criada e sincronizada no Google Sheets!'
          : 'Planilha mestre atualizada no Google Sheets!'
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível sincronizar com o Google Sheets.';
      showToast(msg.slice(0, 120));
    } finally {
      setSyncingSheets(false);
    }
  }, [uid, profile.sheetsSpreadsheetId, profile.sheetsSpreadsheetUrl, purchases, priceHistory, showToast]);

  const pendingReceivedInvites = useMemo(
    () => receivedInvites.filter((inv) => inv.status === 'pending'),
    [receivedInvites]
  );

  const sharedOwnerName = useMemo(() => {
    if (!isSharedMember || !activeWorkspaceId) return undefined;
    const match = receivedInvites.find((inv) => inv.ownerId === activeWorkspaceId);
    return match?.ownerName;
  }, [isSharedMember, activeWorkspaceId, receivedInvites]);

  const sharedLabel = useMemo(() => {
    if (isSharedMember) {
      return sharedOwnerName ? `Casa de ${sharedOwnerName}` : 'Casa compartilhada';
    }
    if (householdMembers.length > 0) {
      return `Casa · ${householdMembers.length + 1} pessoas`;
    }
    return undefined;
  }, [isSharedMember, sharedOwnerName, householdMembers.length]);

  if (!authReady) return <WorkspaceSkeleton />;
  if (!user) return <AuthGate />;
  if (loadingData) return <WorkspaceSkeleton />;

  const editingSeries = editingEntry?.seriesId
    ? series.find((s) => s.id === editingEntry.seriesId) ?? null
    : null;

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      user={user}
      onLogout={() => void logOut()}
      onRefresh={() => void handleRefresh()}
      refreshing={refreshing}
      cartItemCount={cartItems.length}
      sharedLabel={sharedLabel}
      onOpenHousehold={() => {
        setSettingsSubTab('household');
        setActiveTab('settings');
      }}
    >
      {pendingReceivedInvites.length > 0 && (
        <div className="px-4 lg:px-8 pt-4">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-2">
            {pendingReceivedInvites.map((inv) => (
              <div
                key={inv.id}
                className="p-3.5 rounded-2xl bg-emerald-accent/12 border border-emerald-accent/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-accent/20 text-dark-primary flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-dark-on-surface">
                      Convite para Casa Compartilhada de {inv.ownerName}
                    </p>
                    <p className="text-[11px] text-dark-on-surface-variant truncate">
                      {inv.ownerEmail} convidou você para operar finanças e listas juntos em tempo real.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyInviteBannerId === inv.id}
                    onClick={async () => {
                      setBusyInviteBannerId(inv.id);
                      try {
                        await handleAcceptHouseholdInvite(inv);
                      } finally {
                        setBusyInviteBannerId(null);
                      }
                    }}
                    className="min-h-[36px] px-3.5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2} />
                    <span>Aceitar e entrar</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyInviteBannerId === inv.id}
                    onClick={async () => {
                      setBusyInviteBannerId(inv.id);
                      try {
                        await handleRevokeHouseholdInvite(inv.id);
                      } finally {
                        setBusyInviteBannerId(null);
                      }
                    }}
                    className="min-h-[36px] px-3 rounded-full bg-dark-surface-container-high border border-dark-outline-variant/40 text-xs font-semibold text-dark-on-surface-variant hover:text-coral-expense disabled:opacity-50"
                  >
                    Recusar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'overview' && (
        <OverviewView
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
          profile={profile}
          creditCards={creditCards}
          transactions={transactions}
          series={series}
          overrides={overrides}
          onGoToCalculator={() => setActiveTab('calculator')}
          onGoToFinances={() => {
            setOpenInvoiceCardId(null);
            setActiveTab('finances');
          }}
          onOpenCardInvoice={(cardId) => {
            setOpenInvoiceCardId(cardId);
            setActiveTab('finances');
          }}
          onGoToCardSettings={() => {
            setSettingsSubTab('cards');
            setActiveTab('settings');
          }}
          onNewTransaction={handleOpenNewTx}
          onTogglePaid={handleTogglePaid}
          onPayInvoice={handlePayInvoice}
          onSaveBudgets={handleSaveBudgets}
        />
      )}

      {activeTab === 'finances' && (
        <FinancesView
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
          creditCards={creditCards}
          tags={tags}
          transactions={transactions}
          series={series}
          overrides={overrides}
          openInvoiceCardId={openInvoiceCardId}
          onChangeOpenInvoiceCardId={setOpenInvoiceCardId}
          onNewTransaction={handleOpenNewTx}
          onNewCardInstallment={handleNewCardInstallment}
          onSaveCardSpotBatch={handleSaveCardSpotBatch}
          onEditEntry={handleOpenEditTx}
          onTogglePaid={handleTogglePaid}
          onPayInvoice={handlePayInvoice}
          onGoToCardSettings={() => {
            setSettingsSubTab('cards');
            setActiveTab('settings');
          }}
          onDeleteSingle={handleDeleteSingle}
          onDeleteSeriesOccurrence={handleDeleteSeriesOccurrence}
        />
      )}

      {activeTab === 'calculator' && (
        <CalculatorView
          catalog={catalog}
          creditCards={creditCards}
          shoppingLists={shoppingLists}
          activeList={activeList}
          cartItems={cartItems}
          cartLimit={cartLimit}
          onChangeCart={handleChangeCart}
          onLoadListToCart={handleLoadListToCart}
          onClearActiveList={() => setActiveList(null)}
          onQuickRegisterProduct={handleQuickRegisterProduct}
          onCheckout={handleCheckout}
          onGoToFinances={() => setActiveTab('finances')}
          onGoToHistory={() => {
            setListsSubTab('history');
            setActiveTab('catalog');
          }}
        />
      )}

      {activeTab === 'catalog' && (
        <ShoppingListsView
          catalog={catalog}
          shoppingLists={shoppingLists}
          purchases={purchases}
          priceHistory={priceHistory}
          sheetsSpreadsheetUrl={profile.sheetsSpreadsheetUrl}
          syncingSheets={syncingSheets}
          subTab={listsSubTab}
          onChangeSubTab={setListsSubTab}
          onCreateProduct={handleCreateProduct}
          onUpdateProduct={handleUpdateProduct}
          onDeleteProduct={handleDeleteProduct}
          onImportProducts={handleImportProducts}
          onCreateList={handleCreateList}
          onUpdateList={handleUpdateList}
          onDeleteList={handleDeleteList}
          onLoadListToCart={handleLoadListToCart}
          onSyncGoogleSheets={handleSyncGoogleSheets}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          profile={profile}
          creditCards={creditCards}
          tags={tags}
          transactions={transactions}
          series={series}
          overrides={overrides}
          currentUserEmail={user.email ?? ''}
          currentUserName={user.displayName ?? ''}
          isSharedMember={isSharedMember}
          sharedOwnerName={sharedOwnerName}
          householdMembers={householdMembers}
          sentInvites={sentInvites}
          receivedInvites={receivedInvites}
          subTab={settingsSubTab}
          onChangeSubTab={setSettingsSubTab}
          onCreateCard={handleCreateCard}
          onUpdateCard={handleUpdateCard}
          onDeleteCard={handleDeleteCard}
          onCreateTag={handleCreateTag}
          onUpdateTag={handleUpdateTag}
          onDeleteTag={handleDeleteTag}
          onSaveBudgets={handleSaveBudgets}
          onSendHouseholdInvite={handleSendHouseholdInvite}
          onRevokeHouseholdInvite={handleRevokeHouseholdInvite}
          onAcceptHouseholdInvite={handleAcceptHouseholdInvite}
          onRemoveHouseholdMember={handleRemoveHouseholdMember}
          onLeaveHousehold={handleLeaveHousehold}
          onSwitchWorkspace={handleSwitchWorkspace}
        />
      )}

      <TransactionModal
        open={txModalOpen}
        defaultMonth={selectedMonth}
        creditCards={creditCards}
        tags={tags}
        editingEntry={editingEntry}
        editingSeries={editingSeries}
        preset={txPreset}
        onClose={() => {
          setTxModalOpen(false);
          setTxPreset(null);
        }}
        onSubmit={handleSubmitTx}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-full bg-dark-surface-container-highest/95 backdrop-blur-md border border-emerald-accent/40 text-xs font-semibold text-dark-primary shadow-lg whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </AppShell>
  );
}

export function WorkspaceApp() {
  return (
    <ErrorBoundary>
      <WorkspaceContent />
    </ErrorBoundary>
  );
}
