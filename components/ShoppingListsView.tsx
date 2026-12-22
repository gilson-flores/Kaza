'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Pencil,
  Trash2,
  X,
  Loader2,
  TrendingUp,
  TrendingDown,
  Minus,
  ClipboardList,
  Package,
  History,
  ShoppingCart,
  ScanBarcode,
  Camera,
  LineChart as LineChartIcon,
  Download,
  FileSpreadsheet,
  ExternalLink,
  Copy,
  ChevronDown,
  ChevronUp,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  formatBRL,
  formatDateBR,
  makeSafeId,
  normalizeText,
  SECTORS,
  UNITS,
  type CatalogProductRecord,
  type PriceHistoryEntry,
  type PurchaseRecord,
  type Sector,
  type ShoppingListItem,
  type ShoppingListRecord,
  type UnitType,
} from '@/lib/domain';
import { cleanBarcodeDigits, isValidBarcodeDigits, type ParsedBarcode } from '@/lib/barcode';
import {
  buildPurchasesCsv,
  downloadCsvFile,
  summarizeTotalSpent,
} from '@/lib/sheetsExport';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { PhotoIdentifyModal, type AppliedPhotoProduct } from './PhotoIdentifyModal';
import { PriceEvolutionModal } from './PriceEvolutionModal';

export type ListsSubTab = 'lists' | 'products' | 'history';

interface ShoppingListsViewProps {
  catalog: CatalogProductRecord[];
  shoppingLists: ShoppingListRecord[];
  purchases: PurchaseRecord[];
  priceHistory: PriceHistoryEntry[];
  sheetsSpreadsheetUrl?: string;
  syncingSheets: boolean;
  subTab: ListsSubTab;
  onChangeSubTab: (next: ListsSubTab) => void;
  onCreateProduct: (input: {
    name: string;
    sector: Sector;
    barcode?: string;
    isWeighed?: boolean;
    lastPrice: number;
    defaultUnit: UnitType;
  }) => Promise<void>;
  onUpdateProduct: (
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
  ) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onImportProducts: (
    items: { name: string; sector: Sector; lastPrice: number; defaultUnit: UnitType }[]
  ) => Promise<void>;
  onCreateList: (input: {
    name: string;
    limitAmount?: number;
    items: ShoppingListItem[];
  }) => Promise<void>;
  onUpdateList: (
    id: string,
    input: {
      name: string;
      limitAmount?: number;
      items: ShoppingListItem[];
      lastUsedAt?: string;
    }
  ) => Promise<void>;
  onDeleteList: (id: string) => Promise<void>;
  onLoadListToCart: (list: ShoppingListRecord) => void;
  onSyncGoogleSheets: () => Promise<void>;
}

interface ParsedImportItem {
  name: string;
  sector: Sector;
  lastPrice: number;
  defaultUnit: UnitType;
}

function coerceSector(raw: unknown): Sector {
  const norm = normalizeText(String(raw ?? ''));
  const found = SECTORS.find((s) => normalizeText(s) === norm);
  return found ?? 'Mercearia Básica';
}

function coerceUnit(raw: unknown): UnitType {
  const norm = normalizeText(String(raw ?? ''));
  if (norm === 'kg' || norm === 'quilo' || norm === 'kilo') return 'Kg';
  return 'Unidade';
}

function parseImportContent(
  text: string,
  fileName: string,
  existingNorms: Set<string>
): { toAdd: ParsedImportItem[]; duplicates: number; invalid: number } {
  const rawRows: { name?: unknown; sector?: unknown; price?: unknown; unit?: unknown }[] = [];

  if (
    fileName.toLowerCase().endsWith('.json') ||
    text.trim().startsWith('[') ||
    text.trim().startsWith('{')
  ) {
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.items)
        ? parsed.items
        : Array.isArray(parsed?.products)
          ? parsed.products
          : [];
    for (const row of arr) {
      if (row && typeof row === 'object') {
        const r = row as Record<string, unknown>;
        rawRows.push({
          name: r.name ?? r.nome ?? r.produto ?? r.product,
          sector: r.sector ?? r.setor ?? r.categoria,
          price: r.lastPrice ?? r.preco ?? r.price ?? r.valor,
          unit: r.defaultUnit ?? r.unidade ?? r.unit,
        });
      }
    }
  } else {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return { toAdd: [], duplicates: 0, invalid: 0 };
    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(sep).map((h) => normalizeText(h));
    const hasHeader = headers.some((h) => ['name', 'nome', 'produto'].includes(h));
    const startIdx = hasHeader ? 1 : 0;

    for (let i = startIdx; i < lines.length; i += 1) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (hasHeader) {
        const nameIdx = headers.findIndex((h) => ['name', 'nome', 'produto'].includes(h));
        const secIdx = headers.findIndex((h) => ['sector', 'setor', 'categoria'].includes(h));
        const priceIdx = headers.findIndex((h) =>
          ['lastprice', 'last price', 'preco', 'price', 'valor'].includes(h)
        );
        const unitIdx = headers.findIndex((h) =>
          ['defaultunit', 'default unit', 'unidade', 'unit'].includes(h)
        );
        rawRows.push({
          name: nameIdx >= 0 ? cols[nameIdx] : cols[0],
          sector: secIdx >= 0 ? cols[secIdx] : undefined,
          price: priceIdx >= 0 ? cols[priceIdx] : 0,
          unit: unitIdx >= 0 ? cols[unitIdx] : 'Unidade',
        });
      } else {
        rawRows.push({
          name: cols[0],
          sector: cols[1],
          price: cols[2] ?? 0,
          unit: cols[3] ?? 'Unidade',
        });
      }
    }
  }

  const seen = new Set<string>(existingNorms);
  const toAdd: ParsedImportItem[] = [];
  let duplicates = 0;
  let invalid = 0;

  for (const r of rawRows) {
    const name = String(r.name ?? '').trim().slice(0, 100);
    const norm = normalizeText(name);
    if (!name || !norm) {
      invalid += 1;
      continue;
    }
    if (seen.has(norm)) {
      duplicates += 1;
      continue;
    }
    const priceNum = Number(String(r.price ?? 0).replace(',', '.'));
    const lastPrice = Number.isFinite(priceNum) && priceNum >= 0 ? Math.min(priceNum, 100_000) : 0;

    seen.add(norm);
    toAdd.push({
      name,
      sector: coerceSector(r.sector),
      lastPrice,
      defaultUnit: coerceUnit(r.unit),
    });
  }

  return { toAdd, duplicates, invalid };
}

export function ShoppingListsView({
  catalog,
  shoppingLists,
  purchases,
  priceHistory,
  sheetsSpreadsheetUrl,
  syncingSheets,
  subTab,
  onChangeSubTab: setSubTab,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
  onImportProducts,
  onCreateList,
  onUpdateList,
  onDeleteList,
  onLoadListToCart,
  onSyncGoogleSheets,
}: ShoppingListsViewProps) {
  // --- Product Registry State ---
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState<'Todos' | Sector>('Todos');
  const [sortBy, setSortBy] = useState<'name' | 'price-desc' | 'delta-up' | 'delta-down'>('name');

  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<CatalogProductRecord | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodSector, setProdSector] = useState<Sector>('Mercearia Básica');
  const [prodUnit, setProdUnit] = useState<UnitType>('Unidade');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodIsWeighed, setProdIsWeighed] = useState(false);
  const [prodPriceRaw, setProdPriceRaw] = useState('');
  const [savingProd, setSavingProd] = useState(false);
  const [prodError, setProdError] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [evolutionProduct, setEvolutionProduct] = useState<CatalogProductRecord | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importSummary, setImportSummary] = useState<{
    fileName: string;
    toAdd: ParsedImportItem[];
    duplicates: number;
    invalid: number;
  } | null>(null);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);

  // --- Shopping List Builder State ---
  const [listModalOpen, setListModalOpen] = useState(false);
  const [editingList, setEditingList] = useState<ShoppingListRecord | null>(null);
  const [listName, setListName] = useState('');
  const [listLimitRaw, setListLimitRaw] = useState('');
  const [listItems, setListItems] = useState<ShoppingListItem[]>([]);
  const [listItemQuery, setListItemQuery] = useState('');
  const [savingList, setSavingList] = useState(false);
  const [listError, setListError] = useState('');

  // --- History & Export State ---
  const [historyFilter, setHistoryFilter] = useState('');
  const [expandedPurchaseId, setExpandedPurchaseId] = useState<string | null>(null);
  const [confirmSheetsOpen, setConfirmSheetsOpen] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = normalizeText(search);
    const digits = cleanBarcodeDigits(search);
    const list = catalog.filter((p) => {
      if (sectorFilter !== 'Todos' && p.sector !== sectorFilter) return false;
      if (q) {
        const matchName = p.normalizedName.includes(q);
        const matchCode = digits.length >= 3 && p.barcode?.includes(digits);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });

    const getDeltaPct = (p: CatalogProductRecord) =>
      p.prevPrice > 0 ? ((p.lastPrice - p.prevPrice) / p.prevPrice) * 100 : 0;

    list.sort((a, b) => {
      if (sortBy === 'price-desc') return b.lastPrice - a.lastPrice;
      if (sortBy === 'delta-up') return getDeltaPct(b) - getDeltaPct(a);
      if (sortBy === 'delta-down') return getDeltaPct(a) - getDeltaPct(b);
      return a.name.localeCompare(b.name, 'pt-BR');
    });
    return list;
  }, [catalog, search, sectorFilter, sortBy]);

  const listProductSuggestions = useMemo(() => {
    const q = normalizeText(listItemQuery);
    const pool = q
      ? catalog.filter((p) => p.normalizedName.includes(q))
      : catalog;
    return pool.slice(0, 8);
  }, [catalog, listItemQuery]);

  const itemsByPurchase = useMemo(() => {
    const map = new Map<string, PriceHistoryEntry[]>();
    for (const entry of priceHistory) {
      const arr = map.get(entry.purchaseId) ?? [];
      arr.push(entry);
      map.set(entry.purchaseId, arr);
    }
    return map;
  }, [priceHistory]);

  const filteredPurchases = useMemo(() => {
    const q = normalizeText(historyFilter);
    if (!q) return purchases;
    return purchases.filter((p) => {
      if (p.sourceListName && normalizeText(p.sourceListName).includes(q)) return true;
      if (p.date.includes(q) || formatDateBR(p.date).includes(q)) return true;
      const items = itemsByPurchase.get(p.id) ?? [];
      return items.some((i) => normalizeText(i.productName).includes(q));
    });
  }, [purchases, historyFilter, itemsByPurchase]);

  const countHistoryForProduct = (prod: CatalogProductRecord) =>
    priceHistory.filter(
      (e) =>
        e.productId === prod.id ||
        (prod.barcode && e.barcode === prod.barcode) ||
        e.productName.toLowerCase() === prod.name.toLowerCase()
    ).length;

  // --- Product Handlers ---
  const openNewProdModal = () => {
    setEditingProd(null);
    setProdName('');
    setProdSector('Mercearia Básica');
    setProdUnit('Unidade');
    setProdBarcode('');
    setProdIsWeighed(false);
    setProdPriceRaw('');
    setProdError('');
    setProdModalOpen(true);
  };

  const openEditProdModal = (prod: CatalogProductRecord) => {
    setEditingProd(prod);
    setProdName(prod.name);
    setProdSector(prod.sector);
    setProdUnit(prod.defaultUnit);
    setProdBarcode(prod.barcode ?? '');
    setProdIsWeighed(Boolean(prod.isWeighed));
    setProdPriceRaw(String(prod.lastPrice));
    setProdError('');
    setProdModalOpen(true);
  };

  const handleBarcodeScannedForProduct = (parsed: ParsedBarcode) => {
    setProdBarcode(parsed.lookupCode);
    if (parsed.isWeighed) {
      setProdIsWeighed(true);
      setProdUnit('Kg');
    }
    setProdError('');
  };

  const handlePhotoAppliedForProduct = (data: AppliedPhotoProduct) => {
    setProdName(data.name);
    setProdSector(data.sector);
    setProdUnit(data.unit);
    setProdIsWeighed(data.isWeighed);
    if (!prodBarcode && data.pluCode) {
      setProdBarcode(data.pluCode);
    }
    if (data.mode === 'scale_label' && data.pricePerKg) {
      setProdPriceRaw(String(data.pricePerKg));
    }
    setProdError('');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prodName.trim();
    const norm = normalizeText(trimmed);
    if (!trimmed || !norm) {
      setProdError('Informe um nome válido.');
      return;
    }

    const cleanCode = cleanBarcodeDigits(prodBarcode) || undefined;
    if (cleanCode && !isValidBarcodeDigits(cleanCode)) {
      setProdError('O código de barras deve ter entre 4 e 20 dígitos.');
      return;
    }

    if (cleanCode) {
      const codeDup = catalog.find((p) => p.barcode === cleanCode && p.id !== editingProd?.id);
      if (codeDup) {
        setProdError(`Este código já está vinculado a "${codeDup.name}".`);
        return;
      }
    }

    const nameDup = catalog.some((p) => p.normalizedName === norm && p.id !== editingProd?.id);
    if (nameDup) {
      setProdError('Já existe um produto com esse nome.');
      return;
    }

    const priceNum = Number(prodPriceRaw.replace(',', '.') || 0);
    if (!Number.isFinite(priceNum) || priceNum < 0 || priceNum > 100_000) {
      setProdError('Informe um preço válido.');
      return;
    }

    setSavingProd(true);
    setProdError('');
    try {
      if (editingProd) {
        await onUpdateProduct(editingProd.id, {
          name: trimmed,
          sector: prodSector,
          barcode: cleanCode,
          isWeighed: prodIsWeighed,
          lastPrice: priceNum,
          prevPrice: editingProd.lastPrice !== priceNum ? editingProd.lastPrice : editingProd.prevPrice,
          defaultUnit: prodUnit,
          lastPurchasedAt: editingProd.lastPurchasedAt,
        });
      } else {
        await onCreateProduct({
          name: trimmed,
          sector: prodSector,
          barcode: cleanCode,
          isWeighed: prodIsWeighed,
          lastPrice: priceNum,
          defaultUnit: prodUnit,
        });
      }
      setProdModalOpen(false);
    } catch {
      setProdError('Não foi possível salvar o produto.');
    } finally {
      setSavingProd(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const existingNorms = new Set(catalog.map((c) => c.normalizedName));
      const parsed = parseImportContent(text, file.name, existingNorms);
      setImportSummary({ fileName: file.name, ...parsed });
    } catch {
      setImportError('Não foi possível ler o arquivo. Use formato JSON ou CSV válido.');
    }
  };

  const handleConfirmImport = async () => {
    if (!importSummary || importSummary.toAdd.length === 0) return;
    setImporting(true);
    try {
      await onImportProducts(importSummary.toAdd);
      setImportSummary(null);
    } finally {
      setImporting(false);
    }
  };

  // --- Shopping List Handlers ---
  const openNewListModal = () => {
    setEditingList(null);
    setListName('');
    setListLimitRaw('');
    setListItems([]);
    setListItemQuery('');
    setListError('');
    setListModalOpen(true);
  };

  const openEditListModal = (list: ShoppingListRecord) => {
    setEditingList(list);
    setListName(list.name);
    setListLimitRaw(list.limitAmount ? String(list.limitAmount) : '');
    setListItems([...list.items]);
    setListItemQuery('');
    setListError('');
    setListModalOpen(true);
  };

  const handleDuplicateList = async (list: ShoppingListRecord) => {
    await onCreateList({
      name: `${list.name} (cópia)`.slice(0, 80),
      limitAmount: list.limitAmount,
      items: list.items.map((item) => ({ ...item, id: makeSafeId('li') })),
    });
  };

  const addProductToListDraft = (prod: CatalogProductRecord) => {
    if (listItems.some((i) => i.productId === prod.id)) {
      setListItemQuery('');
      return;
    }
    if (listItems.length >= 150) {
      setListError('Limite de 150 itens por lista.');
      return;
    }
    setListItems((prev) => [
      ...prev,
      {
        id: makeSafeId('li'),
        productId: prod.id,
        name: prod.name,
        barcode: prod.barcode,
        unit: prod.defaultUnit,
        qty: 1,
        lastPrice: prod.lastPrice > 0 ? prod.lastPrice : undefined,
      },
    ]);
    setListItemQuery('');
    setListError('');
  };

  const addCustomItemToListDraft = () => {
    const trimmed = listItemQuery.trim();
    if (!trimmed) return;
    const norm = normalizeText(trimmed);
    const matched = catalog.find((p) => p.normalizedName === norm);
    if (matched) {
      addProductToListDraft(matched);
      return;
    }
    if (listItems.length >= 150) {
      setListError('Limite de 150 itens por lista.');
      return;
    }
    setListItems((prev) => [
      ...prev,
      {
        id: makeSafeId('li'),
        name: trimmed.slice(0, 100),
        unit: 'Unidade',
        qty: 1,
      },
    ]);
    setListItemQuery('');
    setListError('');
  };

  const handleSaveList = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = listName.trim();
    if (!trimmed) {
      setListError('Dê um nome para sua lista (ex.: Compra do Mês).');
      return;
    }
    const parsedLimit = listLimitRaw.trim()
      ? Number(listLimitRaw.replace(',', '.'))
      : undefined;
    if (parsedLimit !== undefined && (!Number.isFinite(parsedLimit) || parsedLimit < 10)) {
      setListError('O teto opcional deve ser de pelo menos R$ 10.');
      return;
    }

    setSavingList(true);
    setListError('');
    try {
      if (editingList) {
        await onUpdateList(editingList.id, {
          name: trimmed,
          limitAmount: parsedLimit,
          items: listItems,
          lastUsedAt: editingList.lastUsedAt,
        });
      } else {
        await onCreateList({
          name: trimmed,
          limitAmount: parsedLimit,
          items: listItems,
        });
      }
      setListModalOpen(false);
    } catch {
      setListError('Não foi possível salvar a lista.');
    } finally {
      setSavingList(false);
    }
  };

  // --- Export Handlers ---
  const handleDownloadCsv = () => {
    if (priceHistory.length === 0) return;
    const csv = buildPurchasesCsv(purchases, priceHistory);
    const today = new Date().toISOString().slice(0, 10);
    downloadCsvFile(csv, `kaza-compras-${today}.csv`);
  };

  const handleConfirmSheetsSync = async () => {
    setConfirmSheetsOpen(false);
    await onSyncGoogleSheets();
  };

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="px-4 lg:px-8 py-5 lg:py-8 pb-24 lg:pb-10"
    >
      <div className="max-w-[1280px] mx-auto flex flex-col gap-5">
        {/* Header + Sub-tab Switcher */}
        <header className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-headline text-2xl font-bold text-dark-on-surface tracking-tight">
                Listas e Histórico
              </h1>
              <p className="text-xs text-dark-on-surface-variant">
                Organize modelos reutilizáveis, acompanhe a evolução de preços e exporte relatórios
              </p>
            </div>

            {subTab === 'lists' && (
              <button
                type="button"
                onClick={openNewListModal}
                className="min-h-[42px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span>Nova Lista</span>
              </button>
            )}

            {subTab === 'products' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[42px] px-4 rounded-full bg-dark-surface-container-high border border-dark-outline-variant/40 text-dark-on-surface text-xs font-semibold hover:bg-dark-surface-bright inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Importar JSON/CSV</span>
                </button>
                <button
                  type="button"
                  onClick={openNewProdModal}
                  className="min-h-[42px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" strokeWidth={2} />
                  <span>Novo Produto</span>
                </button>
              </div>
            )}

            {subTab === 'history' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={priceHistory.length === 0}
                  onClick={handleDownloadCsv}
                  className="min-h-[42px] px-4 rounded-full bg-dark-surface-container-high border border-dark-outline-variant/40 text-dark-on-surface text-xs font-semibold hover:bg-dark-surface-bright inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Baixar CSV</span>
                </button>
                <button
                  type="button"
                  disabled={syncingSheets || (purchases.length === 0 && priceHistory.length === 0)}
                  onClick={() => setConfirmSheetsOpen(true)}
                  className="min-h-[42px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
                >
                  {syncingSheets ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5" strokeWidth={1.75} />
                  )}
                  <span>{sheetsSpreadsheetUrl ? 'Atualizar Google Sheets' : 'Sincronizar Google Sheets'}</span>
                </button>
              </div>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Seções de listas e histórico"
            className="grid grid-cols-3 p-1 rounded-2xl bg-dark-surface-container-low/90 border border-dark-outline-variant/40 max-w-lg"
          >
            {(
              [
                { id: 'lists', label: `Listas (${shoppingLists.length})`, icon: ClipboardList },
                { id: 'products', label: `Produtos (${catalog.length})`, icon: Package },
                { id: 'history', label: `Histórico (${purchases.length})`, icon: History },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = subTab === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setSubTab(id)}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-dark-secondary-container/85 text-dark-primary border border-emerald-accent/30'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* --- SUB-TAB 1: REUSABLE SHOPPING LISTS --- */}
        {subTab === 'lists' && (
          <section aria-label="Modelos de listas de compras" className="flex flex-col gap-4">
            {shoppingLists.length === 0 ? (
              <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
                <div className="w-12 h-12 rounded-full bg-dark-surface-container-high flex items-center justify-center text-dark-outline">
                  <ClipboardList className="w-6 h-6" strokeWidth={1.75} />
                </div>
                <p className="text-sm font-semibold text-dark-on-surface">
                  Nenhuma lista criada ainda
                </p>
                <p className="text-xs text-dark-on-surface-variant max-w-sm">
                  Monte modelos reutilizáveis (ex.: Compra do Mês, Feira, Churrasco). Ao finalizar
                  uma compra, a lista permanece salva para você reutilizar sempre.
                </p>
                <button
                  type="button"
                  onClick={openNewListModal}
                  className="mt-1 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary"
                >
                  <Plus className="w-4 h-4" strokeWidth={2} />
                  Criar Primeira Lista
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {shoppingLists.map((list) => {
                  const estimated = list.items.reduce(
                    (sum, item) => sum + (item.lastPrice ?? 0) * item.qty,
                    0
                  );
                  return (
                    <article
                      key={list.id}
                      className="p-5 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex flex-col gap-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="font-headline text-base font-bold text-dark-on-surface truncate">
                            {list.name}
                          </h2>
                          <p className="text-xs text-dark-on-surface-variant mt-0.5 tabular-nums">
                            {list.items.length} {list.items.length === 1 ? 'item' : 'itens'}
                            {estimated > 0 ? ` · Est. ${formatBRL(estimated)}` : ''}
                            {list.limitAmount ? ` · Teto ${formatBRL(list.limitAmount)}` : ''}
                          </p>
                          {list.lastUsedAt && (
                            <p className="text-[11px] text-dark-outline mt-0.5">
                              Último uso em {formatDateBR(list.lastUsedAt)}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleDuplicateList(list)}
                            aria-label="Duplicar lista"
                            title="Duplicar lista"
                            className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                          >
                            <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditListModal(list)}
                            aria-label="Editar lista"
                            className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                          >
                            <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteList(list.id)}
                            aria-label="Excluir lista"
                            className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>

                      {list.items.length > 0 && (
                        <ul className="text-xs text-dark-on-surface-variant space-y-1 border-t border-dark-outline-variant/25 pt-3">
                          {list.items.slice(0, 4).map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-2">
                              <span className="truncate">{item.name}</span>
                              <span className="font-mono tabular-nums shrink-0">
                                {item.qty} {item.unit === 'Kg' ? 'kg' : 'un.'}
                              </span>
                            </li>
                          ))}
                          {list.items.length > 4 && (
                            <li className="text-[11px] text-dark-outline">
                              +{list.items.length - 4} item(ns) na lista modelo
                            </li>
                          )}
                        </ul>
                      )}

                      <button
                        type="button"
                        disabled={list.items.length === 0}
                        onClick={() => onLoadListToCart(list)}
                        className="mt-auto w-full min-h-[42px] px-4 rounded-full bg-dark-secondary-container/80 border border-emerald-accent/35 text-dark-primary text-xs font-semibold hover:bg-emerald-accent hover:text-dark-on-primary transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Levar para Compras</span>
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* --- SUB-TAB 2: INDIVIDUAL PRODUCTS REGISTRY --- */}
        {subTab === 'products' && (
          <section aria-label="Produtos cadastrados" className="flex flex-col gap-4">
            {importError && (
              <p role="alert" className="text-xs text-coral-expense">
                {importError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5 relative flex items-center">
                <Search
                  className="w-4 h-4 text-dark-outline absolute left-3 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  type="search"
                  placeholder="Pesquisar por nome ou código..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface placeholder:text-dark-outline text-sm focus:outline-none focus:border-emerald-accent"
                />
              </div>
              <select
                aria-label="Filtrar por setor"
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value as 'Todos' | Sector)}
                className="sm:col-span-4 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
              >
                <option value="Todos">Todos os setores ({SECTORS.length})</option>
                {SECTORS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Ordenar produtos"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'name' | 'price-desc' | 'delta-up' | 'delta-down')
                }
                className="sm:col-span-3 min-h-[42px] px-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
              >
                <option value="name">Ordem alfabética</option>
                <option value="price-desc">Maior preço</option>
                <option value="delta-up">Maior alta (%)</option>
                <option value="delta-down">Maior queda (%)</option>
              </select>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
                <p className="text-sm font-semibold text-dark-on-surface">
                  {catalog.length === 0
                    ? 'Nenhum produto cadastrado'
                    : 'Nenhum produto encontrado para os filtros'}
                </p>
                <p className="text-xs text-dark-on-surface-variant max-w-sm">
                  {catalog.length === 0
                    ? 'Cada item cadastrado fica salvo individualmente com código de barras opcional para acompanhar a evolução de preço.'
                    : 'Tente outro termo de busca ou setor.'}
                </p>
                {catalog.length === 0 && (
                  <button
                    type="button"
                    onClick={openNewProdModal}
                    className="mt-1 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2} />
                    Cadastrar Primeiro Produto
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredProducts.map((p) => {
                  const diff =
                    p.prevPrice > 0
                      ? Math.round(((p.lastPrice - p.prevPrice) / p.prevPrice) * 100)
                      : 0;
                  const histCount = countHistoryForProduct(p);

                  return (
                    <article
                      key={p.id}
                      className="p-4 rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <h3 className="font-headline text-sm lg:text-base font-semibold text-dark-on-surface truncate">
                          {p.name}
                        </h3>
                        <p className="text-xs text-dark-on-surface-variant mt-0.5 truncate">
                          {p.sector} · {p.defaultUnit}
                          {p.isWeighed ? ' · Balança' : ''}
                          {p.lastPurchasedAt ? ` · Compra ${formatDateBR(p.lastPurchasedAt)}` : ''}
                        </p>
                        {p.barcode && (
                          <p className="font-mono text-[11px] text-dark-outline mt-0.5 truncate">
                            {p.isWeighed ? `PLU ${p.barcode}` : p.barcode}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <p className="font-mono text-sm font-semibold text-dark-on-surface tabular-nums">
                            {p.lastPrice > 0 ? formatBRL(p.lastPrice) : '—'}
                          </p>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums ${
                              diff > 0
                                ? 'text-coral-expense'
                                : diff < 0
                                  ? 'text-emerald-accent'
                                  : 'text-dark-on-surface-variant'
                            }`}
                          >
                            {diff > 0 ? (
                              <>
                                <TrendingUp className="w-3 h-3" strokeWidth={2} />
                                +{diff}%
                              </>
                            ) : diff < 0 ? (
                              <>
                                <TrendingDown className="w-3 h-3" strokeWidth={2} />
                                {diff}%
                              </>
                            ) : (
                              <>
                                <Minus className="w-3 h-3" strokeWidth={2} />
                                Manteve
                              </>
                            )}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEvolutionProduct(p)}
                            aria-label="Ver evolução de preço"
                            title={
                              histCount > 0
                                ? `Ver evolução (${histCount} compras)`
                                : 'Sem histórico ainda'
                            }
                            className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-primary hover:bg-dark-secondary-container/70"
                          >
                            <LineChartIcon className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProdModal(p)}
                            aria-label="Editar produto"
                            className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-dark-on-surface"
                          >
                            <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteProduct(p.id)}
                            aria-label="Excluir produto"
                            className="w-8 h-8 rounded-lg bg-dark-surface-container-high/80 border border-dark-outline-variant/40 flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* --- SUB-TAB 3: HISTORY & REPORTS --- */}
        {subTab === 'history' && (
          <section aria-label="Histórico de compras e relatórios" className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40">
                <p className="text-xs text-dark-on-surface-variant">Compras registradas</p>
                <p className="font-headline text-xl font-bold text-dark-on-surface tabular-nums mt-0.5">
                  {purchases.length}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40">
                <p className="text-xs text-dark-on-surface-variant">Total acumulado</p>
                <p className="font-headline text-xl font-bold text-emerald-accent tabular-nums mt-0.5">
                  {summarizeTotalSpent(purchases)}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-dark-surface-container/75 border border-dark-outline-variant/40">
                <p className="text-xs text-dark-on-surface-variant">Registros de preço</p>
                <p className="font-headline text-xl font-bold text-dark-on-surface tabular-nums mt-0.5">
                  {priceHistory.length}
                </p>
              </div>
            </div>

            {sheetsSpreadsheetUrl && (
              <div className="p-3.5 rounded-2xl bg-dark-secondary-container/40 border border-emerald-accent/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-dark-on-surface">
                  Planilha mestre conectada ao Google Sheets (atualizada sempre no mesmo arquivo).
                </span>
                <a
                  href={sheetsSpreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-dark-primary hover:underline whitespace-nowrap"
                >
                  <span>Abrir planilha</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            <div className="relative flex items-center max-w-md">
              <Search
                className="w-4 h-4 text-dark-outline absolute left-3 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="search"
                placeholder="Filtrar por data, lista ou produto..."
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-dark-surface-container/80 border border-dark-outline-variant/40 text-dark-on-surface placeholder:text-dark-outline text-sm focus:outline-none focus:border-emerald-accent"
              />
            </div>

            {filteredPurchases.length === 0 ? (
              <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 text-center space-y-2">
                <p className="text-sm font-semibold text-dark-on-surface">
                  {purchases.length === 0
                    ? 'Nenhuma compra finalizada ainda'
                    : 'Nenhuma compra encontrada para o filtro'}
                </p>
                <p className="text-xs text-dark-on-surface-variant">
                  Ao finalizar um carrinho na aba <strong>Compras</strong>, ele aparece aqui com
                  todos os itens, pesos e preços pagos.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {filteredPurchases.map((pur) => {
                  const items = itemsByPurchase.get(pur.id) ?? [];
                  const expanded = expandedPurchaseId === pur.id;
                  return (
                    <article
                      key={pur.id}
                      className="rounded-2xl bg-dark-surface-container/75 backdrop-blur-md border border-dark-outline-variant/40 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedPurchaseId(expanded ? null : pur.id)}
                        className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-dark-surface-container-high/40 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-headline text-sm lg:text-base font-bold text-dark-on-surface truncate">
                            {pur.sourceListName || 'Compra avulsa'}
                          </p>
                          <p className="text-xs text-dark-on-surface-variant tabular-nums mt-0.5">
                            {formatDateBR(pur.date)} · {pur.itemCount}{' '}
                            {pur.itemCount === 1 ? 'item' : 'itens'}
                            {pur.paymentMethod ? ` · ${pur.paymentMethod}` : ''}
                            {pur.wholesaleSavings > 0
                              ? ` · Econ. ${formatBRL(pur.wholesaleSavings)}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-sm lg:text-base font-bold text-emerald-accent tabular-nums">
                            {formatBRL(pur.totalAmount)}
                          </span>
                          {expanded ? (
                            <ChevronUp className="w-4 h-4 text-dark-on-surface-variant" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-dark-on-surface-variant" />
                          )}
                        </div>
                      </button>

                      {expanded && (
                        <div className="border-t border-dark-outline-variant/25 px-4 py-3 bg-dark-surface-container-low/50">
                          {items.length === 0 ? (
                            <p className="text-xs text-dark-on-surface-variant">
                              Compra antiga registrada antes do histórico detalhado por item.
                            </p>
                          ) : (
                            <ul className="divide-y divide-dark-outline-variant/20 text-xs">
                              {items.map((item) => (
                                <li
                                  key={item.id}
                                  className="py-2 flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <p className="font-semibold text-dark-on-surface truncate">
                                      {item.productName}
                                    </p>
                                    <p className="text-dark-on-surface-variant tabular-nums">
                                      {item.qty} {item.unit === 'Kg' ? 'kg' : 'un.'} ×{' '}
                                      {formatBRL(item.unitPrice)}
                                      {item.barcode ? ` · ${item.barcode}` : ''}
                                      {item.wholesaleSaved > 0
                                        ? ` · Econ. ${formatBRL(item.wholesaleSaved)}`
                                        : ''}
                                    </p>
                                  </div>
                                  <span className="font-mono text-dark-on-surface font-semibold tabular-nums shrink-0">
                                    {formatBRL(item.subtotal)}
                                  </span>
                                </li>
                              ))}
                            </ul>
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
      </div>

      {/* --- PRODUCT CREATE/EDIT MODAL --- */}
      <AnimatePresence>
        {prodModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setProdModalOpen(false)}
          >
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-lg font-bold text-dark-on-surface">
                  {editingProd ? 'Editar Produto' : 'Novo Produto'}
                </h2>
                <button
                  type="button"
                  onClick={() => setProdModalOpen(false)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPhotoOpen(true)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 hover:border-emerald-accent text-dark-on-surface text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Camera className="w-4 h-4 text-emerald-accent" strokeWidth={1.75} />
                <span>Preencher pela foto (embalagem ou etiqueta)</span>
              </button>

              <form onSubmit={handleSaveProduct} className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">
                    Nome do produto
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="Ex.: Arroz branco 5kg ou Patinho moído"
                    value={prodName}
                    onChange={(e) => {
                      setProdName(e.target.value);
                      setProdError('');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
                  />
                </label>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">
                    Código de barras ou PLU de balança (opcional)
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Ex.: 7891000100103"
                      value={prodBarcode}
                      onChange={(e) => {
                        setProdBarcode(cleanBarcodeDigits(e.target.value));
                        setProdError('');
                      }}
                      className="flex-1 min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      aria-label="Escanear código de barras"
                      className="min-h-[44px] px-3.5 rounded-xl bg-dark-secondary-container/80 border border-emerald-accent/35 text-dark-primary hover:bg-emerald-accent hover:text-dark-on-primary transition-colors inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap"
                    >
                      <ScanBarcode className="w-4 h-4" strokeWidth={1.75} />
                      <span>Ler</span>
                    </button>
                  </div>
                  <label className="flex items-center gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prodIsWeighed}
                      onChange={(e) => {
                        setProdIsWeighed(e.target.checked);
                        if (e.target.checked) setProdUnit('Kg');
                      }}
                      className="w-4 h-4 rounded accent-emerald-accent"
                    />
                    <span className="text-xs text-dark-on-surface-variant">
                      Item de balança (etiqueta prefixo 2 · peso variável)
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Setor
                    </span>
                    <select
                      value={prodSector}
                      onChange={(e) => setProdSector(e.target.value as Sector)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm"
                    >
                      {SECTORS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Unidade padrão
                    </span>
                    <select
                      value={prodUnit}
                      onChange={(e) => setProdUnit(e.target.value as UnitType)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm"
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">
                    {prodUnit === 'Kg' ? 'Último Preço / Kg (R$)' : 'Último Preço Pago (R$)'}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0,00"
                    value={prodPriceRaw}
                    onChange={(e) => setProdPriceRaw(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
                  />
                </label>

                {prodError && (
                  <p role="alert" className="text-xs text-coral-expense">
                    {prodError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingProd}
                  className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {savingProd && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingProd ? 'Salvar Alterações' : 'Salvar Produto'}</span>
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* --- SHOPPING LIST CREATE/EDIT MODAL --- */}
      <AnimatePresence>
        {listModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setListModalOpen(false)}
          >
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-lg font-bold text-dark-on-surface">
                  {editingList ? 'Editar Lista Modelo' : 'Nova Lista de Compras'}
                </h2>
                <button
                  type="button"
                  onClick={() => setListModalOpen(false)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveList} className="flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="sm:col-span-2 flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Nome da lista
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      placeholder="Ex.: Compra do Mês"
                      value={listName}
                      onChange={(e) => {
                        setListName(e.target.value);
                        setListError('');
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Teto (opcional)
                    </span>
                    <input
                      type="number"
                      min="10"
                      step="10"
                      placeholder="R$ 0"
                      value={listLimitRaw}
                      onChange={(e) => setListLimitRaw(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 font-mono text-sm text-dark-on-surface tabular-nums focus:outline-none focus:border-emerald-accent"
                    />
                  </label>
                </div>

                {/* Add items from catalog or ad-hoc */}
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">
                    Adicionar itens à lista
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Buscar produto cadastrado ou digitar novo..."
                      value={listItemQuery}
                      onChange={(e) => setListItemQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomItemToListDraft();
                        }
                      }}
                      className="flex-1 min-h-[42px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-emerald-accent"
                    />
                    <button
                      type="button"
                      onClick={addCustomItemToListDraft}
                      className="min-h-[42px] px-3.5 rounded-xl bg-dark-surface-container border border-dark-outline-variant/50 text-dark-primary text-xs font-semibold hover:bg-dark-secondary-container/60"
                    >
                      Incluir
                    </button>
                  </div>

                  {listProductSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {listProductSuggestions.map((p) => {
                        const already = listItems.some((i) => i.productId === p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={already}
                            onClick={() => addProductToListDraft(p)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors ${
                              already
                                ? 'bg-dark-secondary-container/40 border-emerald-accent/30 text-dark-primary opacity-75'
                                : 'bg-dark-surface-container-lowest border-dark-outline-variant/40 text-dark-on-surface-variant hover:text-dark-on-surface hover:border-emerald-accent/40'
                            }`}
                          >
                            {already ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                            <span>{p.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Items in draft */}
                <div className="rounded-xl bg-dark-surface-container-low/80 border border-dark-outline-variant/30 max-h-56 overflow-y-auto divide-y divide-dark-outline-variant/20">
                  {listItems.length === 0 ? (
                    <p className="p-4 text-xs text-dark-on-surface-variant text-center">
                      Nenhum item na lista ainda.
                    </p>
                  ) : (
                    listItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-dark-on-surface font-semibold truncate flex-1">
                          {item.name}
                        </span>
                        <input
                          type="number"
                          min={item.unit === 'Kg' ? '0.05' : '1'}
                          step={item.unit === 'Kg' ? '0.05' : '1'}
                          aria-label="Quantidade"
                          value={item.qty}
                          onChange={(e) => {
                            const val = Math.max(0.05, Number(e.target.value || 1));
                            setListItems((prev) =>
                              prev.map((x) => (x.id === item.id ? { ...x, qty: val } : x))
                            );
                          }}
                          className="w-16 px-2 py-1 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/40 text-right font-mono text-dark-on-surface tabular-nums"
                        />
                        <select
                          aria-label="Unidade"
                          value={item.unit}
                          onChange={(e) => {
                            const u = e.target.value as UnitType;
                            setListItems((prev) =>
                              prev.map((x) => (x.id === item.id ? { ...x, unit: u } : x))
                            );
                          }}
                          className="px-2 py-1 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant/40 text-dark-on-surface"
                        >
                          <option value="Unidade">un.</option>
                          <option value="Kg">kg</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setListItems((prev) => prev.filter((x) => x.id !== item.id))
                          }
                          aria-label="Remover item da lista"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-dark-on-surface-variant hover:text-coral-expense"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {listError && (
                  <p role="alert" className="text-xs text-coral-expense">
                    {listError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingList}
                  className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {savingList && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingList ? 'Salvar Lista Modelo' : 'Criar Lista Modelo'}</span>
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* --- IMPORT PREVIEW MODAL --- */}
      <AnimatePresence>
        {importSummary && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setImportSummary(null)}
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
                  Prévia da Importação
                </h2>
                <button
                  type="button"
                  onClick={() => setImportSummary(null)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-xl bg-dark-surface-container-low border border-dark-outline-variant/30 space-y-1.5 text-xs">
                <p className="font-semibold text-dark-on-surface truncate">
                  {importSummary.fileName}
                </p>
                <p className="text-emerald-accent font-mono tabular-nums">
                  {importSummary.toAdd.length} novos produtos para importar
                </p>
                <p className="text-dark-on-surface-variant font-mono tabular-nums">
                  {importSummary.duplicates} duplicados ignorados · {importSummary.invalid} inválidos
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setImportSummary(null)}
                  className="flex-1 min-h-[44px] rounded-full bg-dark-surface-container border border-dark-outline-variant/40 text-dark-on-surface text-sm font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={importing || importSummary.toAdd.length === 0}
                  onClick={() => void handleConfirmImport()}
                  className="flex-1 min-h-[44px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Importar</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* --- CONFIRM GOOGLE SHEETS OVERWRITE/SYNC MODAL --- */}
      <AnimatePresence>
        {confirmSheetsOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setConfirmSheetsOpen(false)}
          >
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-dark-surface-container-high border border-dark-outline-variant/50 p-6 flex flex-col gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-alert shrink-0 mt-0.5" strokeWidth={1.75} />
                <div className="space-y-1">
                  <h2 className="font-headline text-base font-bold text-dark-on-surface">
                    {sheetsSpreadsheetUrl
                      ? 'Atualizar planilha mestre no Google Sheets?'
                      : 'Criar planilha mestre no Google Sheets?'}
                  </h2>
                  <p className="text-xs text-dark-on-surface-variant leading-relaxed">
                    {sheetsSpreadsheetUrl
                      ? `Os dados das abas "Resumo das Compras", "Itens e Precos" e "Evolucao por Produto" serão substituídos pelo retrato atualizado (${purchases.length} compra(s) e ${priceHistory.length} item(ns)).`
                      : `Será criada uma única planilha mestre ("Kaza — Histórico de Compras e Preços") com ${purchases.length} compra(s) e ${priceHistory.length} item(ns). Próximas sincronizações atualizarão essa mesma planilha.`}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSheetsOpen(false)}
                  className="flex-1 min-h-[44px] rounded-full bg-dark-surface-container border border-dark-outline-variant/40 text-dark-on-surface text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmSheetsSync()}
                  className="flex-1 min-h-[44px] rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary"
                >
                  Confirmar e sincronizar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <BarcodeScannerModal
        open={scannerOpen}
        title="Ler Código do Produto"
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeScannedForProduct}
      />

      <PhotoIdentifyModal
        open={photoOpen}
        initialMode={prodIsWeighed ? 'scale_label' : 'packaging'}
        barcodeHint={cleanBarcodeDigits(prodBarcode) || undefined}
        onClose={() => setPhotoOpen(false)}
        onApply={handlePhotoAppliedForProduct}
      />

      <PriceEvolutionModal
        product={evolutionProduct}
        priceHistory={priceHistory}
        onClose={() => setEvolutionProduct(null)}
      />
    </motion.main>
  );
}
