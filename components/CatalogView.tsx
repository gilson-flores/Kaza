'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Info,
  Pencil,
  Trash2,
  X,
  Loader2,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  formatBRL,
  formatDateBR,
  normalizeText,
  SECTORS,
  UNITS,
  type CatalogProductRecord,
  type Sector,
  type UnitType,
} from '@/lib/domain';

interface CatalogViewProps {
  catalog: CatalogProductRecord[];
  onCreateProduct: (input: {
    name: string;
    sector: Sector;
    lastPrice: number;
    defaultUnit: UnitType;
  }) => Promise<void>;
  onUpdateProduct: (
    id: string,
    input: {
      name: string;
      sector: Sector;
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

  if (fileName.toLowerCase().endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{')) {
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

export function CatalogView({
  catalog,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
  onImportProducts,
}: CatalogViewProps) {
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState<'Todos' | Sector>('Todos');
  const [sortBy, setSortBy] = useState<'name' | 'price-desc' | 'delta-up' | 'delta-down'>('name');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogProductRecord | null>(null);
  const [name, setName] = useState('');
  const [sector, setSector] = useState<Sector>('Mercearia Básica');
  const [unit, setUnit] = useState<UnitType>('Unidade');
  const [priceRaw, setPriceRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importSummary, setImportSummary] = useState<{
    fileName: string;
    toAdd: ParsedImportItem[];
    duplicates: number;
    invalid: number;
  } | null>(null);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    const list = catalog.filter((p) => {
      if (sectorFilter !== 'Todos' && p.sector !== sectorFilter) return false;
      if (q && !p.normalizedName.includes(q)) return false;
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

  const openNewModal = () => {
    setEditing(null);
    setName('');
    setSector('Mercearia Básica');
    setUnit('Unidade');
    setPriceRaw('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (prod: CatalogProductRecord) => {
    setEditing(prod);
    setName(prod.name);
    setSector(prod.sector);
    setUnit(prod.defaultUnit);
    setPriceRaw(String(prod.lastPrice));
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const norm = normalizeText(trimmed);
    if (!trimmed || !norm) {
      setFormError('Informe um nome genérico válido.');
      return;
    }

    const dup = catalog.some((p) => p.normalizedName === norm && p.id !== editing?.id);
    if (dup) {
      setFormError('Este produto já existe no catálogo canônico.');
      return;
    }

    const priceNum = Number(priceRaw.replace(',', '.') || 0);
    if (!Number.isFinite(priceNum) || priceNum < 0 || priceNum > 100_000) {
      setFormError('Informe um preço válido.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      if (editing) {
        await onUpdateProduct(editing.id, {
          name: trimmed,
          sector,
          lastPrice: priceNum,
          prevPrice: editing.lastPrice !== priceNum ? editing.lastPrice : editing.prevPrice,
          defaultUnit: unit,
          lastPurchasedAt: editing.lastPurchasedAt,
        });
      } else {
        await onCreateProduct({
          name: trimmed,
          sector,
          lastPrice: priceNum,
          defaultUnit: unit,
        });
      }
      setModalOpen(false);
    } catch {
      setFormError('Não foi possível salvar no catálogo.');
    } finally {
      setSaving(false);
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

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      className="px-4 lg:px-8 py-5 lg:py-8 pb-24 lg:pb-10"
    >
      <div className="max-w-[1280px] mx-auto flex flex-col gap-5">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-2xl font-bold text-dark-on-surface tracking-tight">
              Catálogo Canônico
            </h1>
            <p className="text-xs text-dark-on-surface-variant">
              Lista mestre de produtos sem marca e histórico de preços ({catalog.length})
            </p>
          </div>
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
              onClick={openNewModal}
              className="min-h-[42px] px-4 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
              <span>Novo Produto Genérico</span>
            </button>
          </div>
        </header>

        {/* Golden Rule Banner */}
        <section
          aria-label="Regra de ouro do catálogo"
          className="p-4 rounded-2xl bg-dark-secondary-container/35 border border-emerald-accent/30 flex items-center gap-3"
        >
          <Info className="w-5 h-5 text-emerald-accent shrink-0" strokeWidth={1.75} />
          <p className="text-xs text-dark-on-surface leading-relaxed">
            Regra de ouro: um produto genérico por item, sem nomes de marcas e sem duplicatas (ex.:
            apenas <strong>Linguiça calabresa</strong> ou <strong>Arroz branco</strong>).
          </p>
        </section>

        {importError && (
          <p role="alert" className="text-xs text-coral-expense">
            {importError}
          </p>
        )}

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5 relative flex items-center">
            <Search
              className="w-4 h-4 text-dark-outline absolute left-3 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="search"
              placeholder="Pesquisar produto genérico..."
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
            aria-label="Ordenar catálogo"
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

        {/* Catalog List */}
        {filtered.length === 0 ? (
          <div className="p-10 rounded-2xl bg-dark-surface-container/60 border border-dashed border-dark-outline-variant/40 flex flex-col items-center text-center gap-3">
            <p className="text-sm font-semibold text-dark-on-surface">
              {catalog.length === 0
                ? 'Seu catálogo está vazio'
                : 'Nenhum produto encontrado para os filtros'}
            </p>
            <p className="text-xs text-dark-on-surface-variant max-w-sm">
              {catalog.length === 0
                ? 'Cadastre seus produtos genéricos ou importe uma lista JSON/CSV para agilizar o autocomplete da Calculadora.'
                : 'Tente outro termo de busca ou setor.'}
            </p>
            {catalog.length === 0 && (
              <button
                type="button"
                onClick={openNewModal}
                className="mt-1 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-emerald-accent text-dark-on-primary text-xs font-semibold hover:bg-dark-primary"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                Cadastrar Primeiro Produto
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((p) => {
              const diff =
                p.prevPrice > 0 ? Math.round(((p.lastPrice - p.prevPrice) / p.prevPrice) * 100) : 0;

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
                      {p.lastPurchasedAt ? ` · Compra ${formatDateBR(p.lastPurchasedAt)}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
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
                            Subiu {diff}%
                          </>
                        ) : diff < 0 ? (
                          <>
                            <TrendingDown className="w-3 h-3" strokeWidth={2} />
                            Caiu {Math.abs(diff)}%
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
                        onClick={() => openEditModal(p)}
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
      </div>

      {/* Create / Edit Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-scrim/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setModalOpen(false)}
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
                  {editing ? 'Editar Produto Genérico' : 'Novo Produto Genérico'}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-dark-on-surface-variant hover:bg-dark-surface-bright"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSave} className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-dark-on-surface-variant">
                    Nome Genérico (sem marca)
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="Ex.: Azeite de oliva"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setFormError('');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm focus:outline-none focus:border-emerald-accent"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-dark-on-surface-variant">
                      Setor
                    </span>
                    <select
                      value={sector}
                      onChange={(e) => setSector(e.target.value as Sector)}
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
                      value={unit}
                      onChange={(e) => setUnit(e.target.value as UnitType)}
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
                    Último Preço Pago (R$)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0,00"
                    value={priceRaw}
                    onChange={(e) => setPriceRaw(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-dark-surface-container-lowest border border-dark-outline-variant/50 text-dark-on-surface text-sm tabular-nums focus:outline-none focus:border-emerald-accent"
                  />
                </label>

                {formError && (
                  <p role="alert" className="text-xs text-coral-expense">
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full min-h-[46px] rounded-full bg-emerald-accent text-dark-on-primary text-sm font-semibold hover:bg-dark-primary flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editing ? 'Salvar Alterações' : 'Salvar no Catálogo'}</span>
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Import Preview Modal */}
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
    </motion.main>
  );
}
