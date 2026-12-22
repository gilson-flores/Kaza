'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  X,
  ShoppingCart,
  Check,
  CheckCircle2,
  Loader2,
  ScanBarcode,
  Camera,
  AlertTriangle,
  ClipboardList,
  Pencil,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  buildDateForMonth,
  computeInvoiceMonth,
  formatBRL,
  formatDayMonthBR,
  formatMonthShort,
  getTodayDateStr,
  makeSafeId,
  normalizeText,
  PAYMENT_METHODS,
  roundMoney,
  type CartItem,
  type CatalogProductRecord,
  type CreditCardRecord,
  type PaymentMethod,
  type Sector,
  type ShoppingListRecord,
  type UnitType,
} from '@/lib/domain';
import { findProductByParsedBarcode, type ParsedBarcode } from '@/lib/barcode';
import type { PhotoIdentifyMode } from '@/lib/imageIdentify';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { PhotoIdentifyModal, type AppliedPhotoProduct } from './PhotoIdentifyModal';

interface CalculatorViewProps {
  catalog: CatalogProductRecord[];
  creditCards: CreditCardRecord[];
  shoppingLists: ShoppingListRecord[];
  activeList: { id: string; name: string } | null;
  cartItems: CartItem[];
  cartLimit: number;
  onChangeCart: (nextItems: CartItem[], nextLimit: number) => void;
  onLoadListToCart: (list: ShoppingListRecord) => void;
  onClearActiveList: () => void;
  onQuickRegisterProduct: (
    name: string,
    price: number,
    unit: UnitType,
    extra?: { barcode?: string; isWeighed?: boolean; sector?: Sector }
  ) => Promise<CatalogProductRecord>;
  onCheckout: (
    method: PaymentMethod,
    creditCard?: { id: string; invoiceMonth: string } | null
  ) => Promise<void>;
  onGoToFinances: () => void;
  onGoToHistory: () => void;
}

export function CalculatorView({
  catalog,
  creditCards,
  shoppingLists,
  activeList,
  cartItems,
  cartLimit,
  onChangeCart,
  onLoadListToCart,
  onClearActiveList,
  onQuickRegisterProduct,
  onCheckout,
  onGoToFinances,
  onGoToHistory,
}: CalculatorViewProps) {
  const priceInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string | undefined>(undefined);
  const [scannedBarcode, setScannedBarcode] = useState<string | undefined>(undefined);
  const [scannedIsWeighed, setScannedIsWeighed] = useState<boolean>(false);
  const [scannedSector, setScannedSector] = useState<Sector | undefined>(undefined);
  const [photoIdentified, setPhotoIdentified] = useState<boolean>(false);
  const [scanNotice, setScanNotice] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoMode, setPhotoMode] = useState<PhotoIdentifyMode>('packaging');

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
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [checkingOut, setCheckingOut] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  const effectiveCardId = selectedCardId || creditCards[0]?.id || '';
  const selectedCard =
    paymentMethod === 'Cartão de Crédito'
      ? creditCards.find((c) => c.id === effectiveCardId)
      : undefined;
  const targetInvoiceMonth = selectedCard
    ? computeInvoiceMonth(getTodayDateStr(), selectedCard.closingDay, selectedCard.dueDay)
    : undefined;

  const normalizedQuery = normalizeText(search);
  const matches = useMemo(() => {
    if (!normalizedQuery) return [];
    const digits = search.replace(/\D/g, '');
    return catalog
      .filter(
        (p) =>
          p.normalizedName.includes(normalizedQuery) ||
          (digits.length >= 3 && p.barcode?.includes(digits))
      )
      .slice(0, 8);
  }, [catalog, normalizedQuery, search]);

  const exactExists = useMemo(() => {
    if (!normalizedQuery) return true;
    return catalog.some(
      (p) =>
        p.normalizedName === normalizedQuery ||
        (scannedBarcode && p.barcode === scannedBarcode)
    );
  }, [catalog, normalizedQuery, scannedBarcode]);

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
  const itemsWithoutPrice = useMemo(
    () => cartItems.filter((i) => i.price <= 0).length,
    [cartItems]
  );

  const safeLimit = cartLimit >= 10 ? cartLimit : 10;
  const pct = Math.round((cartTotal / safeLimit) * 100);
  const isOver = cartTotal > safeLimit;
  const isWarn = !isOver && pct >= 80;

  const focusPriceInput = () => {
    setTimeout(() => priceInputRef.current?.focus(), 60);
  };

  const handleBarcodeDetected = (parsed: ParsedBarcode) => {
    const matched = findProductByParsedBarcode(catalog, parsed);
    setScannedBarcode(parsed.lookupCode);
    setScannedIsWeighed(parsed.isWeighed);
    setFormError('');
    setFeedback(null);

    if (parsed.isWeighed) {
      setUnit('Kg');
      if (parsed.suggestedWeightKg) {
        setQtyRaw(String(parsed.suggestedWeightKg));
      } else {
        setQtyRaw('1');
      }
      // Never assume price on weighing labels — user confirms weight and enters valor/kg.
      setPriceRaw('');

      if (matched) {
        setSearch(matched.name);
        setSelectedProductId(matched.id);
        setScanNotice({
          tone: 'warn',
          text: `Etiqueta de balança (PLU ${parsed.lookupCode}) · ${matched.name}. Confira o peso${
            parsed.suggestedWeightKg ? ` (${parsed.suggestedWeightKg} kg sugerido)` : ''
          } e informe o valor por kg.`,
        });
      } else {
        setSearch('');
        setSelectedProductId(undefined);
        setScanNotice({
          tone: 'warn',
          text: `Etiqueta de balança nova (PLU ${parsed.lookupCode}). Digite o nome do produto, confira o peso${
            parsed.suggestedWeightKg ? ` (${parsed.suggestedWeightKg} kg sugerido)` : ''
          } e informe o valor por kg.`,
        });
      }
      focusPriceInput();
      return;
    }

    if (matched) {
      setSearch(matched.name);
      setSelectedProductId(matched.id);
      setUnit(matched.defaultUnit);
      setQtyRaw('1');
      setPriceRaw(matched.lastPrice > 0 ? String(matched.lastPrice) : '');
      setScanNotice({
        tone: 'info',
        text: `Produto encontrado (${matched.barcode}). Confira o preço da prateleira e toque em Adicionar.`,
      });
      focusPriceInput();
    } else {
      setSearch('');
      setSelectedProductId(undefined);
      setPriceRaw('');
      setScanNotice({
        tone: 'warn',
        text: `Código ${parsed.lookupCode} ainda não cadastrado. Digite o nome ou identifique pela foto para salvar localmente.`,
      });
    }
  };

  const openPhotoIdentify = (mode: PhotoIdentifyMode) => {
    setPhotoMode(mode);
    setPhotoOpen(true);
  };

  const handlePhotoApplied = (data: AppliedPhotoProduct) => {
    const effectiveBarcode = scannedBarcode ?? data.pluCode;
    const normName = normalizeText(data.name);
    const existing = catalog.find(
      (p) =>
        (effectiveBarcode && p.barcode === effectiveBarcode) ||
        (normName && p.normalizedName === normName)
    );

    setFormError('');
    setFeedback(null);
    setScannedSector(existing ? existing.sector : data.sector);
    setScannedBarcode(effectiveBarcode ?? existing?.barcode);
    setScannedIsWeighed(data.isWeighed || existing?.isWeighed || false);
    setPhotoIdentified(!existing);
    setSearch(existing ? existing.name : data.name);
    setSelectedProductId(existing?.id);
    setUnit(data.mode === 'scale_label' ? 'Kg' : existing ? existing.defaultUnit : data.unit);

    if (data.mode === 'scale_label') {
      if (data.weightKg) setQtyRaw(String(data.weightKg));
      if (data.pricePerKg) {
        setPriceRaw(String(data.pricePerKg));
      } else {
        setPriceRaw('');
      }
      setScanNotice({
        tone: 'warn',
        text: existing
          ? `Etiqueta lida (${existing.name}). Confira o peso e o valor por kg antes de adicionar.`
          : `Etiqueta lida (${data.name}). Confira o peso e o valor por kg — ao tocar em Adicionar, será salvo no Firestore.`,
      });
      focusPriceInput();
      return;
    }

    if (existing) {
      if (existing.lastPrice > 0) setPriceRaw(String(existing.lastPrice));
      setScanNotice({
        tone: 'info',
        text: `Produto já cadastrado encontrado: ${existing.name}. Confira o preço da prateleira e adicione.`,
      });
      focusPriceInput();
    } else {
      setPriceRaw('');
      setScanNotice({
        tone: 'warn',
        text: effectiveBarcode
          ? `Identificado pela foto (cód. ${effectiveBarcode}). Informe o preço — ao tocar em Adicionar, já salva nos Produtos.`
          : `Identificado pela foto (${data.sector}). Informe o preço — ao tocar em Adicionar, já salva nos Produtos.`,
      });
      focusPriceInput();
    }
  };

  const handlePickProduct = (prod: CatalogProductRecord) => {
    setSearch(prod.name);
    setSelectedProductId(prod.id);
    setScannedBarcode(prod.barcode);
    setScannedIsWeighed(Boolean(prod.isWeighed));
    setScannedSector(prod.sector);
    setUnit(prod.defaultUnit);
    if (prod.lastPrice > 0) setPriceRaw(String(prod.lastPrice));
    setDropdownOpen(false);
    setScanNotice(null);
    setFormError('');
  };

  const handleQuickRegister = async () => {
    const trimmed = search.trim();
    if (!trimmed) return;
    setRegistering(true);
    try {
      const extra =
        scannedBarcode || scannedSector || scannedIsWeighed
          ? {
              barcode: scannedBarcode,
              isWeighed: scannedIsWeighed,
              sector: scannedSector,
            }
          : undefined;
      const created = await onQuickRegisterProduct(
        trimmed,
        Number(priceRaw.replace(',', '.') || 0),
        unit,
        extra
      );
      setSelectedProductId(created.id);
      setDropdownOpen(false);
      setScanNotice({
        tone: 'info',
        text: `"${created.name}" salvo nos Produtos${created.barcode ? ` (cód. ${created.barcode})` : ''}.`,
      });
    } finally {
      setRegistering(false);
    }
  };

  const handleAddItem = async () => {
    const name = search.trim();
    if (!name) {
      setFormError('Busque, escaneie ou digite o nome de um produto.');
      return;
    }
    if (eff.unitPrice <= 0 || qtyNum <= 0) {
      setFormError(
        unit === 'Kg'
          ? 'Confira o peso e informe o valor por kg.'
          : 'Informe preço e quantidade válidos.'
      );
      return;
    }
    if (cartItems.length >= 150) {
      setFormError('Limite de 150 itens por carrinho atingido.');
      return;
    }

    let matchedProd =
      (selectedProductId && catalog.find((c) => c.id === selectedProductId)) ||
      (scannedBarcode ? catalog.find((c) => c.barcode === scannedBarcode) : undefined) ||
      catalog.find((c) => c.normalizedName === normalizeText(name));

    // Automatically persist new barcode or photo-identified products in Firestore so the link is remembered next trip.
    if (!matchedProd && (scannedBarcode || photoIdentified)) {
      setRegistering(true);
      try {
        matchedProd = await onQuickRegisterProduct(name.slice(0, 100), eff.unitPrice, unit, {
          barcode: scannedBarcode,
          isWeighed: scannedIsWeighed || unit === 'Kg',
          sector: scannedSector,
        });
      } finally {
        setRegistering(false);
      }
    }

    const newItem: CartItem = {
      id: makeSafeId('ci'),
      productId: matchedProd?.id,
      barcode: scannedBarcode ?? matchedProd?.barcode,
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
    setScannedBarcode(undefined);
    setScannedIsWeighed(false);
    setScannedSector(undefined);
    setPhotoIdentified(false);
    setScanNotice(null);
    setPriceRaw('');
    setQtyRaw('1');
    setAtacadoEnabled(false);
    setAtacadoPriceRaw('');
    setFormError('');
    setFeedback(null);
  };

  const handleLoadCartItemToEdit = (item: CartItem) => {
    setSearch(item.name);
    setSelectedProductId(item.productId);
    setScannedBarcode(item.barcode);
    setScannedIsWeighed(item.unit === 'Kg');
    setUnit(item.unit);
    setQtyRaw(String(item.qty));
    setPriceRaw(item.price > 0 ? String(item.basePrice ?? item.price) : '');
    setAtacadoEnabled(Boolean(item.wholesaleEnabled));
    setAtacadoMinRaw(item.wholesaleMin ? String(item.wholesaleMin) : '3');
    setAtacadoPriceRaw(item.wholesalePrice ? String(item.wholesalePrice) : '');
    onChangeCart(
      cartItems.filter((i) => i.id !== item.id),
      safeLimit
    );
    focusPriceInput();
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
      const cardRef =
        selectedCard && targetInvoiceMonth
          ? { id: selectedCard.id, invoiceMonth: targetInvoiceMonth }
          : null;
      await onCheckout(paymentMethod, cardRef);
      setCheckoutOpen(false);
      setFeedback(
        activeList
          ? `Compra registrada em Supermercado e no Histórico! A lista "${activeList.name}" foi mantida como modelo.`
          : cardRef && selectedCard
            ? `Compra lançada na fatura de ${formatMonthShort(cardRef.invoiceMonth)} (${selectedCard.name}) e salva no Histórico!`
            : 'Compra registrada em Supermercado e no Histórico de evolução de preços!'
      );
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Compact Sticky Cart Header */}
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
          {/* Active list template banner */}
          {activeList && (
            <div className="lg:col-span-12 px-4 py-3 rounded-2xl bg-dark-surface-container/80 border border-emerald-accent/30 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardList className="w-4 h-4 text-emerald-accent shrink-0" strokeWidth={1.75} />
                <span className="text-dark-on-surface truncate">
                  Usando lista modelo: <strong>{activeList.name}</strong> (será mantida intacta ao finalizar)
                </span>
              </div>
              <button
                type="button"
                onClick={onClearActiveList}
                className="text-dark-on-surface-variant hover:text-dark-on-surface font-semibold shrink-0"
              >
                Desvincular
              </button>
            </div>
          )}

          {/* Feedback banner */}
          {feedback && (
            <div className="lg:col-span-12 p-4 rounded-2xl bg-dark-secondary-container/75 border border-emerald-accent/40 text-dark-primary flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CheckCircle2 className="w-5 h-5 shrink-0" strokeWidth={1.75} />
                <span>{feedback}</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onGoToHistory}
                  className="text-xs font-semibold underline whitespace-nowrap"
                >
                  Ver Histórico
                </button>
                <button
                  type="button"
                  onClick={onGoToFinances}
                  className="text-xs font-semibold underline whitespace-nowrap"
                >
                  Ver em Finanças
                </button>
              </div>
            </div>
          )}

          {/* Add item panel */}
          <section
            aria-label="Adicionar item ao carrinho"
            className="lg:col-span-5 p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-headline text-base font-bold text-dark-on-surface">
                Adicionar Item
              </h1>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openPhotoIdentify(scannedIsWeighed ? 'scale_label' : 'packaging')}
                  className="min-h-[38px] px-3 rounded-full bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface hover:border-emerald-accent transition-colors inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <Camera className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
                  <span>Foto</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[38px] px-3.5 rounded-full bg-dark-secondary-container/80 border border-emerald-accent/35 text-dark-primary hover:bg-emerald-accent hover:text-dark-on-primary transition-colors inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <ScanBarcode className="w-4 h-4" strokeWidth={1.75} />
                  <span>Escanear</span>
                </button>
              </div>
            </div>

            {scanNotice && (
              <div
                className={`p-3 rounded-xl border text-xs flex flex-col gap-2 ${
                  scanNotice.tone === 'warn'
                    ? 'bg-dark-warning-container/40 border-amber-alert/40 text-dark-warning'
                    : 'bg-dark-secondary-container/45 border-emerald-accent/35 text-dark-primary'
                }`}
              >
                <div className="flex items-start gap-2">
                  {scanNotice.tone === 'warn' && (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
                  )}
                  <span className="leading-relaxed">{scanNotice.text}</span>
                </div>
                {scanNotice.tone === 'warn' && (
                  <button
                    type="button"
                    onClick={() =>
                      openPhotoIdentify(scannedIsWeighed ? 'scale_label' : 'packaging')
                    }
                    className="self-start min-h-[34px] px-3 rounded-full bg-dark-surface-container-lowest/80 border border-amber-alert/45 text-dark-on-surface hover:border-emerald-accent text-[11px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5 text-emerald-accent" strokeWidth={1.75} />
                    <span>
                      {scannedIsWeighed
                        ? 'Ler etiqueta pela foto'
                        : 'Identificar pela foto da embalagem'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Search with autocomplete */}
            <div className="relative">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-dark-on-surface-variant">
                  Produto (nome ou código)
                </span>
                <div className="relative flex items-center">
                  <Search
                    className="w-4 h-4 text-dark-outline absolute left-3 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <input
                    type="search"
                    autoComplete="off"
                    placeholder="Buscar, escanear ou digitar produto..."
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

            {scannedBarcode && (
              <div className="flex items-center justify-between text-[11px] font-mono text-dark-outline">
                <span>
                  {scannedIsWeighed ? `PLU balança: ${scannedBarcode}` : `Código: ${scannedBarcode}`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setScannedBarcode(undefined);
                    setScannedIsWeighed(false);
                    setScanNotice(null);
                  }}
                  className="text-dark-on-surface-variant hover:text-coral-expense"
                >
                  Limpar código
                </button>
              </div>
            )}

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
                <span>
                  Salvar &ldquo;{search.trim()}&rdquo;
                  {scannedBarcode ? ` (${scannedBarcode})` : ''} nos Produtos
                </span>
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
                  {unit === 'Kg' ? 'Valor / Kg (R$)' : 'Preço Unit. (R$)'}
                </span>
                <input
                  ref={priceInputRef}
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
                {unit === 'Kg' ? 'Peso (kg) — confira' : 'Quantidade'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Diminuir"
                  onClick={() => {
                    const step = unit === 'Kg' ? 0.1 : 1;
                    const next = Math.max(step, roundMoney((Number(qtyRaw) || step) - step));
                    setQtyRaw(String(Math.round(next * 1000) / 1000));
                  }}
                  className="w-11 h-11 rounded-xl bg-dark-surface-container-high border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface hover:bg-dark-surface-bright active:scale-95 transition-transform"
                >
                  <Minus className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <input
                  type="number"
                  step={unit === 'Kg' ? '0.005' : '1'}
                  min={unit === 'Kg' ? '0.005' : '1'}
                  aria-label="Quantidade"
                  value={qtyRaw}
                  onChange={(e) => setQtyRaw(e.target.value)}
                  className="w-24 min-h-[44px] px-2 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-center font-mono text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
                />
                <button
                  type="button"
                  aria-label="Aumentar"
                  onClick={() => {
                    const step = unit === 'Kg' ? 0.1 : 1;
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
                <p className="text-xs text-dark-on-surface-variant">
                  {unit === 'Kg' ? 'Preço calculado' : 'Subtotal do item'}
                </p>
                <p className="font-headline text-lg font-bold text-emerald-accent tabular-nums">
                  {formatBRL(subtotal)}
                </p>
              </div>
              <button
                type="button"
                disabled={registering}
                onClick={() => void handleAddItem()}
                className="min-h-[44px] px-6 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary active:scale-95 transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {registering && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Adicionar</span>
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
              <div className="p-8 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
                <div className="w-12 h-12 rounded-full bg-dark-surface-container-high flex items-center justify-center text-dark-outline">
                  <ShoppingCart className="w-6 h-6" strokeWidth={1.75} />
                </div>
                <p className="text-sm text-dark-on-surface-variant max-w-xs">
                  Escaneie um produto, busque ao lado ou carregue uma lista modelo salva.
                </p>
                {shoppingLists.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {shoppingLists.slice(0, 4).map((list) => (
                      <button
                        key={list.id}
                        type="button"
                        onClick={() => onLoadListToCart(list)}
                        className="min-h-[36px] px-3.5 rounded-full bg-dark-secondary-container/70 border border-emerald-accent/30 text-dark-primary text-xs font-semibold hover:bg-emerald-accent hover:text-dark-on-primary transition-colors inline-flex items-center gap-1.5"
                      >
                        <ClipboardList className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{list.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <ul className="rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 divide-y divide-dark-outline-variant/25 overflow-hidden">
                {cartItems.map((item) => {
                  const sub = roundMoney(item.price * item.qty);
                  const step = item.unit === 'Kg' ? 0.25 : 1;
                  const missingPrice = item.price <= 0;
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
                            {missingPrice ? (
                              <span className="text-amber-alert font-semibold">
                                Definir preço
                              </span>
                            ) : (
                              formatBRL(item.price)
                            )}
                            {item.wholesaleSaved > 0
                              ? ` · Econ. ${formatBRL(item.wholesaleSaved)}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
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
                        <span className="font-mono text-sm font-semibold text-dark-on-surface tabular-nums min-w-[74px] text-right">
                          {formatBRL(sub)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleLoadCartItemToEdit(item)}
                          aria-label="Editar item e preço"
                          title="Editar preço/quantidade"
                          className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-primary"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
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
            disabled={cartItems.length === 0 || cartTotal <= 0}
            onClick={() => setCheckoutOpen(true)}
            className="w-full min-h-[46px] px-5 rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Check className="w-4 h-4" strokeWidth={2} />
            <span>
              {itemsWithoutPrice > 0
                ? `Finalizar Compra (${itemsWithoutPrice} sem preço)`
                : 'Finalizar Compra e Registrar Histórico'}
            </span>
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
                {activeList && (
                  <p className="text-[11px] text-dark-primary pt-1">
                    A lista &ldquo;{activeList.name}&rdquo; continuará salva como modelo.
                  </p>
                )}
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
              {paymentMethod === 'Cartão de Crédito' && creditCards.length > 0 && (
                <div className="p-3 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/35 flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Qual cartão?
                    </span>
                    <select
                      value={effectiveCardId}
                      onChange={(e) => setSelectedCardId(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm"
                    >
                      {creditCards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.lastFour ? ` ••${c.lastFour}` : ''} (fecha dia {c.closingDay})
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedCard && targetInvoiceMonth && (
                    <p className="text-[11px] text-dark-primary tabular-nums">
                      Entra na fatura de <strong>{formatMonthShort(targetInvoiceMonth)}</strong>{' '}
                      (vence {formatDayMonthBR(buildDateForMonth(targetInvoiceMonth, selectedCard.dueDay))}).
                    </p>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={checkingOut}
                onClick={() => void handleConfirmCheckout()}
                className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {checkingOut && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Lançar e Salvar no Histórico</span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <BarcodeScannerModal
        open={scannerOpen}
        title="Escanear Produto"
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />

      <PhotoIdentifyModal
        open={photoOpen}
        initialMode={photoMode}
        barcodeHint={scannedBarcode}
        onClose={() => setPhotoOpen(false)}
        onApply={handlePhotoApplied}
      />
    </div>
  );
}
