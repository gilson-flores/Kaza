'use client';

import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  X,
  ShoppingCart,
  Check,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  formatBRL,
  makeSafeId,
  normalizeText,
  PAYMENT_METHODS,
  roundMoney,
  type CartItem,
  type CatalogProductRecord,
  type PaymentMethod,
  type UnitType,
} from '@/lib/domain';

interface CalculatorViewProps {
  catalog: CatalogProductRecord[];
  cartItems: CartItem[];
  cartLimit: number;
  onChangeCart: (nextItems: CartItem[], nextLimit: number) => void;
  onQuickRegisterProduct: (name: string, price: number, unit: UnitType) => Promise<CatalogProductRecord>;
  onCheckout: (method: PaymentMethod) => Promise<void>;
  onGoToFinances: () => void;
}

export function CalculatorView({
  catalog,
  cartItems,
  cartLimit,
  onChangeCart,
  onQuickRegisterProduct,
  onCheckout,
  onGoToFinances,
}: CalculatorViewProps) {
  const [search, setSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string | undefined>(undefined);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [unit, setUnit] = useState<UnitType>('Unidade');
  const [priceRaw, setPriceRaw] = useState('');
  const [qtyRaw, setQtyRaw] = useState('1');
  const [atacadoEnabled, setAtacadoEnabled] = useState(false);
  const [atacadoMinRaw, setAtacadoMinRaw] = useState('3');
  const [atacadoPriceRaw, setAtacadoPriceRaw] = useState('');
  const [registering, setRegistering] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Débito');
  const [checkingOut, setCheckingOut] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  const normalizedQuery = normalizeText(search);
  const matches = useMemo(() => {
    if (!normalizedQuery) return [];
    return catalog
      .filter((p) => p.normalizedName.includes(normalizedQuery))
      .slice(0, 8);
  }, [catalog, normalizedQuery]);

  const exactExists = useMemo(() => {
    if (!normalizedQuery) return true;
    return catalog.some((p) => p.normalizedName === normalizedQuery);
  }, [catalog, normalizedQuery]);

  const getEffective = () => {
    const base = Number(priceRaw.replace(',', '.') || 0);
    const qty = Number(qtyRaw.replace(',', '.') || 0);
    if (atacadoEnabled) {
      const min = Math.max(2, Number(atacadoMinRaw || 3));
      const ap = Number(atacadoPriceRaw.replace(',', '.') || 0);
      if (qty >= min && ap > 0 && ap < base) {
        return {
          unitPrice: roundMoney(ap),
          basePrice: roundMoney(base),
          saved: roundMoney((base - ap) * qty),
          applied: true,
        };
      }
    }
    return {
      unitPrice: roundMoney(base),
      basePrice: roundMoney(base),
      saved: 0,
      applied: false,
    };
  };

  const eff = getEffective();
  const qtyNum = Number(qtyRaw.replace(',', '.') || 0);
  const subtotal = roundMoney(Math.max(0, eff.unitPrice * qtyNum));

  const cartTotal = useMemo(
    () => roundMoney(cartItems.reduce((sum, i) => sum + i.price * i.qty, 0)),
    [cartItems]
  );
  const totalSavings = useMemo(
    () => roundMoney(cartItems.reduce((sum, i) => sum + (i.wholesaleSaved || 0), 0)),
    [cartItems]
  );

  const safeLimit = cartLimit >= 10 ? cartLimit : 10;
  const pct = Math.round((cartTotal / safeLimit) * 100);
  const isOver = cartTotal > safeLimit;
  const isWarn = !isOver && pct >= 80;

  const handlePickProduct = (prod: CatalogProductRecord) => {
    setSearch(prod.name);
    setSelectedProductId(prod.id);
    setUnit(prod.defaultUnit);
    if (prod.lastPrice > 0) setPriceRaw(String(prod.lastPrice));
    setDropdownOpen(false);
    setFormError('');
  };

  const handleQuickRegister = async () => {
    const trimmed = search.trim();
    if (!trimmed) return;
    setRegistering(true);
    try {
      const created = await onQuickRegisterProduct(
        trimmed,
        Number(priceRaw.replace(',', '.') || 0),
        unit
      );
      setSelectedProductId(created.id);
      setDropdownOpen(false);
    } finally {
      setRegistering(false);
    }
  };

  const handleAddItem = () => {
    const name = search.trim();
    if (!name) {
      setFormError('Busque ou digite o nome de um produto.');
      return;
    }
    if (eff.unitPrice <= 0 || qtyNum <= 0) {
      setFormError('Informe preço e quantidade válidos.');
      return;
    }
    if (cartItems.length >= 150) {
      setFormError('Limite de 150 itens por carrinho atingido.');
      return;
    }

    const newItem: CartItem = {
      id: makeSafeId('ci'),
      productId:
        selectedProductId ??
        catalog.find((c) => c.normalizedName === normalizeText(name))?.id,
      name: name.slice(0, 100),
      unit,
      price: eff.unitPrice,
      basePrice: eff.basePrice,
      qty: Math.round(qtyNum * 1000) / 1000,
      checked: true,
      wholesaleEnabled: atacadoEnabled,
      wholesaleMin: atacadoEnabled ? Math.max(2, Number(atacadoMinRaw || 3)) : undefined,
      wholesalePrice:
        atacadoEnabled && Number(atacadoPriceRaw) > 0
          ? roundMoney(Number(atacadoPriceRaw.replace(',', '.')))
          : undefined,
      wholesaleSaved: eff.saved,
    };

    onChangeCart([newItem, ...cartItems], safeLimit);
    setSearch('');
    setSelectedProductId(undefined);
    setPriceRaw('');
    setQtyRaw('1');
    setAtacadoEnabled(false);
    setAtacadoPriceRaw('');
    setFormError('');
    setFeedback(null);
  };

  const handleToggleItem = (id: string) => {
    onChangeCart(
      cartItems.map((i) => (i.id === id ? { ...i, checked: !i.checked } : i)),
      safeLimit
    );
  };

  const handleRemoveItem = (id: string) => {
    onChangeCart(
      cartItems.filter((i) => i.id !== id),
      safeLimit
    );
  };

  const handleAdjustItemQty = (id: string, delta: number) => {
    onChangeCart(
      cartItems.map((item) => {
        if (item.id !== id) return item;
        const step = item.unit === 'Kg' ? 0.25 : 1;
        const nextQty = Math.max(step, Math.round((item.qty + delta) * 1000) / 1000);
        let nextPrice = item.basePrice ?? item.price;
        let nextSaved = 0;
        if (item.wholesaleEnabled && item.wholesaleMin && item.wholesalePrice) {
          if (nextQty >= item.wholesaleMin && item.wholesalePrice < nextPrice) {
            nextSaved = roundMoney((nextPrice - item.wholesalePrice) * nextQty);
            nextPrice = item.wholesalePrice;
          }
        }
        return { ...item, qty: nextQty, price: nextPrice, wholesaleSaved: nextSaved };
      }),
      safeLimit
    );
  };

  const handleConfirmCheckout = async () => {
    if (!cartItems.length) return;
    setCheckingOut(true);
    try {
      await onCheckout(paymentMethod);
      setCheckoutOpen(false);
      setFeedback(
        'Compra registrada em Supermercado e histórico de preços atualizado no Catálogo!'
      );
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Compact Sticky Cart Header (designed for <= 15% mobile height together with bottom nav) */}
      <header className="sticky top-0 z-30 bg-dark-surface-container-high/95 backdrop-blur-xl border-b border-dark-outline-variant/40 px-4 lg:px-8 py-2.5 lg:py-3.5">
        <div className="max-w-[1280px] mx-auto flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <p className="font-headline text-xl lg:text-3xl font-bold text-dark-on-surface tabular-nums truncate">
                {formatBRL(cartTotal)}
              </p>
              <span className="text-xs font-mono text-dark-on-surface-variant tabular-nums shrink-0">
                {cartItems.length} {cartItems.length === 1 ? 'item' : 'itens'}
              </span>
            </div>

            <label className="flex items-center gap-1.5 text-xs text-dark-on-surface-variant shrink-0">
              <span className="hidden sm:inline">Teto desta compra</span>
              <span>R$</span>
              <input
                type="number"
                step="10"
                min="10"
                aria-label="Teto desta compra"
                value={cartLimit}
                onChange={(e) => {
                  const val = Math.max(10, Number(e.target.value || 10));
                  onChangeCart(cartItems, val);
                }}
                className="w-20 px-2 py-1 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface font-mono text-xs tabular-nums text-right focus:outline-none focus:border-emerald-accent"
              />
            </label>
          </div>

          <div className="w-full h-1.5 rounded-full bg-dark-surface-container-lowest overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                isOver ? 'bg-coral-expense' : isWarn ? 'bg-amber-alert' : 'bg-emerald-accent'
              }`}
              style={{ width: `${Math.min(pct, 100)}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] leading-tight">
            <span
              className={`tabular-nums truncate ${
                isOver
                  ? 'text-coral-expense font-semibold'
                  : isWarn
                    ? 'text-amber-alert'
                    : 'text-dark-primary'
              }`}
            >
              {isOver
                ? `Limite ultrapassado em ${formatBRL(cartTotal - safeLimit)}`
                : isWarn
                  ? `Atenção: restam ${formatBRL(safeLimit - cartTotal)}`
                  : `Faltam ${formatBRL(safeLimit - cartTotal)} para o teto`}
            </span>
            {totalSavings > 0 && (
              <span className="font-mono text-emerald-accent tabular-nums shrink-0">
                Economia: {formatBRL(totalSavings)}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Scrollable Body */}
      <motion.main
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
        className="flex-1 px-4 lg:px-8 py-5 pb-40 lg:pb-28"
      >
        <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Feedback toast banner */}
          {feedback && (
            <div className="lg:col-span-12 p-4 rounded-2xl bg-dark-secondary-container/75 border border-emerald-accent/40 text-dark-primary flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CheckCircle2 className="w-5 h-5 shrink-0" strokeWidth={1.75} />
                <span>{feedback}</span>
              </div>
              <button
                type="button"
                onClick={onGoToFinances}
                className="text-xs font-semibold underline whitespace-nowrap"
              >
                Ver em Finanças
              </button>
            </div>
          )}

          {/* Add item panel */}
          <section
            aria-label="Adicionar item ao carrinho"
            className="lg:col-span-5 p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-4"
          >
            <h1 className="font-headline text-base font-bold text-dark-on-surface">
              Adicionar Item
            </h1>

            {/* Search with autocomplete */}
            <div className="relative">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">
                  Produto genérico (sem marca)
                </span>
                <div className="relative flex items-center">
                  <Search
                    className="w-4 h-4 text-dark-outline absolute left-3 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <input
                    type="search"
                    autoComplete="off"
                    placeholder="Buscar ou digitar: Arroz, Café, Frango..."
                    value={search}
                    onFocus={() => setDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setDropdownOpen(false), 150)}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setSelectedProductId(undefined);
                      setDropdownOpen(true);
                      setFormError('');
                    }}
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface placeholder:text-dark-outline text-sm focus:outline-none focus:border-emerald-accent"
                  />
                </div>
              </label>

              {dropdownOpen && matches.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 z-20 rounded-xl bg-dark-surface-container-highest border border-dark-outline-variant/60 max-h-52 overflow-y-auto shadow-lg">
                  {matches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePickProduct(m);
                      }}
                      className="w-full px-3 py-2.5 text-left hover:bg-dark-surface-container flex items-center justify-between gap-2 text-sm text-dark-on-surface border-b border-dark-outline-variant/20 last:border-b-0"
                    >
                      <span className="truncate">{m.name}</span>
                      <span className="font-mono text-xs text-dark-on-surface-variant tabular-nums shrink-0">
                        {m.lastPrice > 0 ? formatBRL(m.lastPrice) : 'Sem preço'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {normalizedQuery.length > 0 && !exactExists && (
              <button
                type="button"
                disabled={registering}
                onClick={() => void handleQuickRegister()}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-dark-warning-container/50 border border-amber-alert/40 text-dark-warning text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-dark-warning-container/75 transition-colors"
              >
                {registering ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                )}
                <span>Cadastrar &ldquo;{search.trim()}&rdquo; no Catálogo</span>
              </button>
            )}

            {/* Unit & Price */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">Cobrança</span>
                <div className="grid grid-cols-2 p-1 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/40 min-h-[44px]">
                  {(['Unidade', 'Kg'] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        setUnit(u);
                        setQtyRaw('1');
                      }}
                      className={`rounded-lg text-xs font-semibold transition-colors ${
                        unit === u
                          ? 'bg-dark-secondary-container text-dark-primary'
                          : 'text-dark-on-surface-variant'
                      }`}
                    >
                      {u === 'Unidade' ? 'Unid.' : 'Kg'}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">
                  {unit === 'Kg' ? 'Preço / Kg (R$)' : 'Preço Unit. (R$)'}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={priceRaw}
                  onChange={(e) => setPriceRaw(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
                />
              </label>
            </div>

            {/* Qty Stepper */}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-dark-on-surface-variant">
                {unit === 'Kg' ? 'Peso (kg)' : 'Quantidade'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Diminuir"
                  onClick={() => {
                    const step = unit === 'Kg' ? 0.25 : 1;
                    const next = Math.max(step, roundMoney((Number(qtyRaw) || step) - step));
                    setQtyRaw(String(next));
                  }}
                  className="w-11 h-11 rounded-xl bg-dark-surface-container-high border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface hover:bg-dark-surface-bright active:scale-95 transition-transform"
                >
                  <Minus className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <input
                  type="number"
                  step={unit === 'Kg' ? '0.05' : '1'}
                  min={unit === 'Kg' ? '0.05' : '1'}
                  aria-label="Quantidade"
                  value={qtyRaw}
                  onChange={(e) => setQtyRaw(e.target.value)}
                  className="w-20 min-h-[44px] px-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-center font-mono text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
                />
                <button
                  type="button"
                  aria-label="Aumentar"
                  onClick={() => {
                    const step = unit === 'Kg' ? 0.25 : 1;
                    const next = Math.round(((Number(qtyRaw) || 0) + step) * 1000) / 1000;
                    setQtyRaw(String(next));
                  }}
                  className="w-11 h-11 rounded-xl bg-dark-surface-container-high border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface hover:bg-dark-surface-bright active:scale-95 transition-transform"
                >
                  <Plus className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Optional Atacado Rule */}
            <div className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-dark-outline-variant/30 flex flex-col gap-3">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-xs font-semibold text-dark-on-surface">
                  Preço Atacado (a partir de X un.)
                </span>
                <input
                  type="checkbox"
                  checked={atacadoEnabled}
                  onChange={(e) => setAtacadoEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-accent"
                />
              </label>
              {atacadoEnabled && (
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-dark-on-surface-variant">Mínimo</span>
                    <input
                      type="number"
                      min="2"
                      value={atacadoMinRaw}
                      onChange={(e) => setAtacadoMinRaw(e.target.value)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-xs text-dark-on-surface tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-dark-on-surface-variant">
                      Preço Atacado (R$)
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0,00"
                      value={atacadoPriceRaw}
                      onChange={(e) => setAtacadoPriceRaw(e.target.value)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-xs text-emerald-accent tabular-nums"
                    />
                  </label>
                </div>
              )}
              {eff.applied && eff.saved > 0 && (
                <p className="text-xs text-emerald-accent font-mono tabular-nums">
                  Atacado aplicado · economia de {formatBRL(eff.saved)}
                </p>
              )}
            </div>

            {formError && (
              <p role="alert" className="text-xs text-coral-expense">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <p className="text-xs text-dark-on-surface-variant">Subtotal do item</p>
                <p className="font-headline text-lg font-bold text-emerald-accent tabular-nums">
                  {formatBRL(subtotal)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddItem}
                className="min-h-[44px] px-6 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary active:scale-95 transition-all whitespace-nowrap"
              >
                Adicionar
              </button>
            </div>
          </section>

          {/* Cart Items List */}
          <section
            aria-label="Lista do carrinho atual"
            className="lg:col-span-7 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-base font-bold text-dark-on-surface">
                Itens no Carrinho
              </h2>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeCart([], safeLimit)}
                  className="text-xs font-semibold text-dark-on-surface-variant hover:text-coral-expense transition-colors"
                >
                  Limpar carrinho
                </button>
              )}
            </div>

            {cartItems.length === 0 ? (
              <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
                <div className="w-12 h-12 rounded-full bg-dark-surface-container-high flex items-center justify-center text-dark-outline">
                  <ShoppingCart className="w-6 h-6" strokeWidth={1.75} />
                </div>
                <p className="text-sm text-dark-on-surface-variant max-w-xs">
                  Sua compra ainda está vazia — busque ou digite um item ao lado para começar.
                </p>
              </div>
            ) : (
              <ul className="rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 divide-y divide-dark-outline-variant/25 overflow-hidden">
                {cartItems.map((item) => {
                  const sub = roundMoney(item.price * item.qty);
                  const step = item.unit === 'Kg' ? 0.25 : 1;
                  return (
                    <li
                      key={item.id}
                      className="p-3.5 lg:p-4 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleItem(item.id)}
                          aria-label={item.checked ? 'Desmarcar item' : 'Marcar item'}
                          className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            item.checked
                              ? 'bg-emerald-accent border-emerald-accent text-dark-on-primary'
                              : 'bg-dark-surface-container-lowest border-dark-outline-variant text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                        </button>
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-semibold truncate ${
                              item.checked
                                ? 'text-dark-on-surface'
                                : 'text-dark-on-surface-variant line-through'
                            }`}
                          >
                            {item.name}
                          </p>
                          <p className="text-xs text-dark-on-surface-variant tabular-nums">
                            {item.qty} {item.unit === 'Kg' ? 'kg' : 'un.'} ×{' '}
                            {formatBRL(item.price)}
                            {item.wholesaleSaved > 0
                              ? ` · Econ. ${formatBRL(item.wholesaleSaved)}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="hidden sm:flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleAdjustItemQty(item.id, -step)}
                            aria-label="Diminuir item"
                            className="w-7 h-7 rounded-lg bg-dark-surface-container-high border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustItemQty(item.id, step)}
                            aria-label="Aumentar item"
                            className="w-7 h-7 rounded-lg bg-dark-surface-container-high border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="font-mono text-sm font-semibold text-dark-on-surface tabular-nums min-w-[78px] text-right">
                          {formatBRL(sub)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label="Remover item"
                          className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense"
                        >
                          <X className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </motion.main>

      {/* Bottom Checkout CTA Bar */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 lg:left-60 z-20 bg-dark-surface-container-high/95 backdrop-blur-xl border-t border-dark-outline-variant/40 px-4 lg:px-8 py-3">
        <div className="max-w-[1280px] mx-auto">
          <button
            type="button"
            disabled={cartItems.length === 0}
            onClick={() => setCheckoutOpen(true)}
            className="w-full min-h-[46px] px-5 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Check className="w-4 h-4" strokeWidth={2} />
            <span>Finalizar Compra e Lançar nas Despesas</span>
          </button>
        </div>
      </div>

      {/* Checkout confirmation modal */}
      <AnimatePresence>
        {checkoutOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setCheckoutOpen(false)}
          >
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-lg font-bold text-dark-on-surface">
                  Confirmar Compra
                </h2>
                <button
                  type="button"
                  onClick={() => setCheckoutOpen(false)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30 space-y-1">
                <p className="text-xs text-dark-on-surface-variant">Total em Supermercado</p>
                <p className="font-headline text-2xl font-bold text-emerald-accent tabular-nums">
                  {formatBRL(cartTotal)}
                </p>
                <p className="text-xs text-dark-on-surface-variant tabular-nums">
                  {cartItems.length} {cartItems.length === 1 ? 'item' : 'itens'}
                  {totalSavings > 0 ? ` · Economia de ${formatBRL(totalSavings)}` : ''}
                </p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">
                  Forma de pagamento
                </span>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={checkingOut}
                onClick={() => void handleConfirmCheckout()}
                className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {checkingOut && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Lançar nas Despesas</span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
