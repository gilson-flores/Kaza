'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, logOut } from '@/lib/firebase';
import {
  getCurrentMonthKey,
  normalizeText,
  shiftMonthKey,
  type CartItem,
  type CatalogProductRecord,
  type Category,
  type FinancialSeriesRecord,
  type PaymentMethod,
  type Sector,
  type SeriesOverrideRecord,
  type TransactionRecord,
  type UnitType,
  type UserProfile,
} from '@/lib/domain';
import {
  batchImportCatalog,
  checkoutCartAtomic,
  createCatalogProduct,
  createSeries,
  createTransaction,
  deleteCatalogProduct,
  deleteSeriesWithOverrides,
  deleteTransaction,
  endSeriesAtMonth,
  loadUserWorkspace,
  saveActiveCart,
  toggleTransactionStatus,
  updateBudgets,
  updateCatalogProduct,
  updateSeries,
  updateTransaction,
  upsertSeriesOverride,
} from '@/lib/firestoreService';
import type { ResolvedEntry } from '@/lib/projection';
import { ErrorBoundary } from './ErrorBoundary';
import { AuthGate } from './AuthGate';
import { AppShell, type NavTab } from './AppShell';
import { OverviewView } from './OverviewView';
import { FinancesView } from './FinancesView';
import { CalculatorView } from './CalculatorView';
import { CatalogView } from './CatalogView';
import { TransactionModal, type TransactionFormPayload } from './TransactionModal';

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
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());

  const [profile, setProfile] = useState<UserProfile>({
    ownerId: '',
    monthlyBudget: 0,
    defaultCartLimit: 350,
    categoryBudgets: {},
  });
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [series, setSeries] = useState<FinancialSeriesRecord[]>([]);
  const [overrides, setOverrides] = useState<SeriesOverrideRecord[]>([]);
  const [catalog, setCatalog] = useState<CatalogProductRecord[]>([]);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartLimit, setCartLimit] = useState<number>(350);
  const [cartDocExists, setCartDocExists] = useState<boolean>(false);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ResolvedEntry | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const uid = user?.uid ?? null;
  const loadingData = Boolean(uid && loadedUid !== uid);

  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;
    loadUserWorkspace(uid)
      .then((ws) => {
        if (!active) return;
        setProfile(ws.profile);
        setTransactions(ws.transactions);
        setSeries(ws.series);
        setOverrides(ws.overrides);
        setCatalog(ws.catalog);
        setCartItems(ws.cart.items);
        setCartLimit(ws.cart.limitAmount);
        setCartDocExists(ws.cartExists);
        setLoadedUid(uid);
      })
      .catch(() => {
        if (active) setLoadedUid(uid);
      });
    return () => {
      active = false;
    };
  }, [authReady, uid]);

  const handleRefresh = useCallback(async () => {
    if (!uid) return;
    setRefreshing(true);
    try {
      const ws = await loadUserWorkspace(uid);
      setProfile(ws.profile);
      setTransactions(ws.transactions);
      setSeries(ws.series);
      setOverrides(ws.overrides);
      setCatalog(ws.catalog);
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
      cartSaveTimerRef.current = setTimeout(() => {
        void saveActiveCart(uid, nextLimit, nextItems, cartDocExists).then(() => {
          setCartDocExists(true);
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
    setTxModalOpen(true);
  }, []);

  const handleOpenEditTx = useCallback((entry: ResolvedEntry) => {
    setEditingEntry(entry);
    setTxModalOpen(true);
  }, []);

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
          });
          setTransactions((prev) => [created, ...prev]);
          showToast('Lançamento salvo.');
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
        });
        setSeries((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        showToast('Série atualizada.');
      }
    },
    [uid, editingEntry, overrides, series, showToast]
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
    async (input: { name: string; sector: Sector; lastPrice: number; defaultUnit: UnitType }) => {
      if (!uid) return;
      const created = await createCatalogProduct(uid, input);
      setCatalog((prev) => [created, ...prev]);
      showToast('Produto adicionado ao catálogo.');
    },
    [uid, showToast]
  );

  const handleQuickRegisterProduct = useCallback(
    async (name: string, price: number, unit: UnitType): Promise<CatalogProductRecord> => {
      if (!uid) throw new Error('Usuário não autenticado');
      const norm = normalizeText(name);
      const existing = catalog.find((p) => p.normalizedName === norm);
      if (existing) return existing;
      const created = await createCatalogProduct(uid, {
        name,
        sector: 'Mercearia Básica',
        lastPrice: price,
        defaultUnit: unit,
      });
      setCatalog((prev) => [created, ...prev]);
      showToast(`"${created.name}" cadastrado no Catálogo.`);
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
      showToast(`${created.length} produtos importados para o Catálogo.`);
    },
    [uid, showToast]
  );

  const handleCheckout = useCallback(
    async (method: PaymentMethod) => {
      if (!uid || cartItems.length === 0) return;
      if (cartSaveTimerRef.current) clearTimeout(cartSaveTimerRef.current);
      const res = await checkoutCartAtomic(
        uid,
        cartItems,
        cartLimit,
        cartDocExists,
        catalog,
        method
      );
      setCartDocExists(true);
      setCartItems([]);
      setTransactions((prev) => [res.transaction, ...prev]);
      if (res.catalogUpdates.length > 0) {
        const map = new Map(res.catalogUpdates.map((u) => [u.id, u]));
        setCatalog((prev) => prev.map((c) => map.get(c.id) ?? c));
      }
      setSelectedMonth(res.transaction.monthKey);
      showToast('Compra lançada em Supermercado!');
    },
    [uid, cartItems, cartLimit, cartDocExists, catalog, showToast]
  );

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
    >
      {activeTab === 'overview' && (
        <OverviewView
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
          profile={profile}
          transactions={transactions}
          series={series}
          overrides={overrides}
          onGoToCalculator={() => setActiveTab('calculator')}
          onGoToFinances={() => setActiveTab('finances')}
          onNewTransaction={handleOpenNewTx}
          onTogglePaid={handleTogglePaid}
          onSaveBudgets={handleSaveBudgets}
        />
      )}

      {activeTab === 'finances' && (
        <FinancesView
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
          transactions={transactions}
          series={series}
          overrides={overrides}
          onNewTransaction={handleOpenNewTx}
          onEditEntry={handleOpenEditTx}
          onTogglePaid={handleTogglePaid}
          onDeleteSingle={handleDeleteSingle}
          onDeleteSeriesOccurrence={handleDeleteSeriesOccurrence}
        />
      )}

      {activeTab === 'calculator' && (
        <CalculatorView
          catalog={catalog}
          cartItems={cartItems}
          cartLimit={cartLimit}
          onChangeCart={handleChangeCart}
          onQuickRegisterProduct={handleQuickRegisterProduct}
          onCheckout={handleCheckout}
          onGoToFinances={() => setActiveTab('finances')}
        />
      )}

      {activeTab === 'catalog' && (
        <CatalogView
          catalog={catalog}
          onCreateProduct={handleCreateProduct}
          onUpdateProduct={handleUpdateProduct}
          onDeleteProduct={handleDeleteProduct}
          onImportProducts={handleImportProducts}
        />
      )}

      <TransactionModal
        open={txModalOpen}
        defaultMonth={selectedMonth}
        editingEntry={editingEntry}
        editingSeries={editingSeries}
        onClose={() => setTxModalOpen(false)}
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
