'use client';

import {
  formatBRL,
  formatDateBR,
  roundMoney,
  type PriceHistoryEntry,
  type PurchaseRecord,
} from './domain';

/** Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on untrusted strings. */
export function sanitizeSheetCell(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(value: unknown): string {
  const safe = sanitizeSheetCell(value).replace(/"/g, '""');
  if (safe.includes(';') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe}"`;
  }
  return safe;
}

export function buildPurchasesCsv(
  purchases: PurchaseRecord[],
  priceHistory: PriceHistoryEntry[]
): string {
  const purchaseMap = new Map(purchases.map((p) => [p.id, p]));
  const header = [
    'Data',
    'Mês',
    'ID Compra',
    'Lista Origem',
    'Pagamento',
    'Produto',
    'Código de Barras',
    'Unidade',
    'Quantidade/Peso',
    'Preço Unitário (R$)',
    'Preço Base (R$)',
    'Subtotal (R$)',
    'Economia Atacado (R$)',
  ];

  const rows: string[] = [header.map(escapeCsvCell).join(';')];
  const sorted = [...priceHistory].sort((a, b) => b.date.localeCompare(a.date));

  for (const item of sorted) {
    const pur = purchaseMap.get(item.purchaseId);
    rows.push(
      [
        formatDateBR(item.date),
        item.monthKey,
        item.purchaseId,
        pur?.sourceListName ?? '',
        pur?.paymentMethod ?? '',
        item.productName,
        item.barcode ?? '',
        item.unit,
        String(item.qty).replace('.', ','),
        item.unitPrice.toFixed(2).replace('.', ','),
        item.basePrice.toFixed(2).replace('.', ','),
        item.subtotal.toFixed(2).replace('.', ','),
        item.wholesaleSaved.toFixed(2).replace('.', ','),
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }

  // UTF-8 BOM ensures Excel/Sheets in pt-BR preserves accents and semicolons.
  return `\uFEFF${rows.join('\r\n')}`;
}

export function downloadCsvFile(csvContent: string, fileName: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ProductEvolutionSummary {
  key: string;
  productName: string;
  barcode: string;
  unit: string;
  count: number;
  minPrice: number;
  maxPrice: number;
  avgPrice: number;
  firstPrice: number;
  lastPrice: number;
  variationPct: number;
  lastDate: string;
}

export function computeProductEvolution(
  priceHistory: PriceHistoryEntry[]
): ProductEvolutionSummary[] {
  const grouped = new Map<string, PriceHistoryEntry[]>();
  for (const entry of priceHistory) {
    const key = entry.productId || entry.barcode || entry.productName.toLowerCase();
    const list = grouped.get(key) ?? [];
    list.push(entry);
    grouped.set(key, list);
  }

  const summaries: ProductEvolutionSummary[] = [];
  for (const [key, list] of grouped.entries()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const prices = sorted.map((s) => s.unitPrice);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const avgPrice = roundMoney(prices.reduce((acc, p) => acc + p, 0) / prices.length);
    const firstPrice = sorted[0].unitPrice;
    const last = sorted[sorted.length - 1];
    const variationPct =
      firstPrice > 0 ? Math.round(((last.unitPrice - firstPrice) / firstPrice) * 1000) / 10 : 0;

    summaries.push({
      key,
      productName: last.productName,
      barcode: last.barcode ?? '',
      unit: last.unit,
      count: sorted.length,
      minPrice,
      maxPrice,
      avgPrice,
      firstPrice,
      lastPrice: last.unitPrice,
      variationPct,
      lastDate: last.date,
    });
  }

  return summaries.sort((a, b) => b.lastDate.localeCompare(a.lastDate));
}

const TAB_SUMMARY = 'Resumo das Compras';
const TAB_ITEMS = 'Itens e Precos';
const TAB_EVOLUTION = 'Evolucao por Produto';

interface SheetTabInfo {
  properties: { sheetId: number; title: string };
}

interface SpreadsheetMeta {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheets?: SheetTabInfo[];
}

export interface SyncSheetsResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  createdNew: boolean;
  purchasesCount: number;
  itemsCount: number;
}

async function sheetsFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
}

async function ensureRequiredTabs(
  spreadsheetId: string,
  existingTitles: Set<string>,
  token: string
): Promise<void> {
  const needed = [TAB_SUMMARY, TAB_ITEMS, TAB_EVOLUTION].filter((t) => !existingTitles.has(t));
  if (needed.length === 0) return;

  const res = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: needed.map((title) => ({
          addSheet: { properties: { title } },
        })),
      }),
    }
  );
  if (res.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!res.ok) {
    throw new Error(`Falha ao preparar abas da planilha (HTTP ${res.status}).`);
  }
}

/**
 * Syncs purchases, item-level price history, and product evolution summaries
 * to the SAME master Google Sheets spreadsheet (creating it only once).
 */
export async function syncMasterGoogleSheet(params: {
  token: string;
  existingSpreadsheetId?: string;
  purchases: PurchaseRecord[];
  priceHistory: PriceHistoryEntry[];
}): Promise<SyncSheetsResult> {
  const { token, purchases, priceHistory } = params;
  let spreadsheetId = params.existingSpreadsheetId;
  let spreadsheetUrl = '';
  let createdNew = false;
  let existingTitles = new Set<string>();

  if (spreadsheetId) {
    const metaRes = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,sheets.properties(sheetId,title)`,
      token
    );
    if (metaRes.status === 401) {
      const err = new Error('AUTH_EXPIRED');
      throw err;
    }
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as SpreadsheetMeta;
      spreadsheetUrl = meta.spreadsheetUrl;
      existingTitles = new Set((meta.sheets ?? []).map((s) => s.properties.title));
    } else if (metaRes.status === 404) {
      spreadsheetId = undefined;
    } else {
      throw new Error(`Erro ao acessar a planilha existente (HTTP ${metaRes.status}).`);
    }
  }

  if (!spreadsheetId) {
    const createRes = await sheetsFetch('https://sheets.googleapis.com/v4/spreadsheets', token, {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: 'Kaza — Histórico de Compras e Preços' },
        sheets: [
          { properties: { title: TAB_SUMMARY } },
          { properties: { title: TAB_ITEMS } },
          { properties: { title: TAB_EVOLUTION } },
        ],
      }),
    });
    if (createRes.status === 401) {
      throw new Error('AUTH_EXPIRED');
    }
    if (!createRes.ok) {
      throw new Error(`Não foi possível criar a planilha no Google Sheets (HTTP ${createRes.status}).`);
    }
    const created = (await createRes.json()) as SpreadsheetMeta;
    spreadsheetId = created.spreadsheetId;
    spreadsheetUrl = created.spreadsheetUrl;
    existingTitles = new Set([TAB_SUMMARY, TAB_ITEMS, TAB_EVOLUTION]);
    createdNew = true;
  } else {
    await ensureRequiredTabs(spreadsheetId, existingTitles, token);
  }

  const purchaseMap = new Map(purchases.map((p) => [p.id, p]));
  const sortedPurchases = [...purchases].sort((a, b) => b.date.localeCompare(a.date));
  const sortedItems = [...priceHistory].sort((a, b) => b.date.localeCompare(a.date));
  const evolution = computeProductEvolution(priceHistory);

  const summaryValues: (string | number)[][] = [
    ['Data', 'Mês', 'ID Compra', 'Lista Origem', 'Pagamento', 'Itens', 'Total (R$)', 'Economia Atacado (R$)'],
    ...sortedPurchases.map((p) => [
      formatDateBR(p.date),
      p.monthKey,
      p.id,
      sanitizeSheetCell(p.sourceListName ?? ''),
      sanitizeSheetCell(p.paymentMethod ?? ''),
      p.itemCount,
      p.totalAmount,
      p.wholesaleSavings,
    ]),
  ];

  const itemsValues: (string | number)[][] = [
    [
      'Data',
      'Mês',
      'ID Compra',
      'Lista Origem',
      'Produto',
      'Código de Barras',
      'Unidade',
      'Qtd/Peso',
      'Preço Unit. (R$)',
      'Preço Base (R$)',
      'Subtotal (R$)',
      'Economia Atacado (R$)',
    ],
    ...sortedItems.map((i) => {
      const pur = purchaseMap.get(i.purchaseId);
      return [
        formatDateBR(i.date),
        i.monthKey,
        i.purchaseId,
        sanitizeSheetCell(pur?.sourceListName ?? ''),
        sanitizeSheetCell(i.productName),
        i.barcode ? `'${sanitizeSheetCell(i.barcode).replace(/^'/, '')}` : '',
        i.unit,
        i.qty,
        i.unitPrice,
        i.basePrice,
        i.subtotal,
        i.wholesaleSaved,
      ];
    }),
  ];

  const evolutionValues: (string | number)[][] = [
    [
      'Produto',
      'Código de Barras',
      'Unidade',
      'Compras',
      'Menor Preço (R$)',
      'Maior Preço (R$)',
      'Média (R$)',
      'Primeiro Preço (R$)',
      'Último Preço (R$)',
      'Variação (%)',
      'Última Compra',
    ],
    ...evolution.map((e) => [
      sanitizeSheetCell(e.productName),
      e.barcode ? `'${sanitizeSheetCell(e.barcode).replace(/^'/, '')}` : '',
      e.unit,
      e.count,
      e.minPrice,
      e.maxPrice,
      e.avgPrice,
      e.firstPrice,
      e.lastPrice,
      e.variationPct,
      formatDateBR(e.lastDate),
    ]),
  ];

  // Clear tabs before writing fresh snapshot so deleted/reordered items never leave stale rows.
  const clearRes = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: [`'${TAB_SUMMARY}'!A:Z`, `'${TAB_ITEMS}'!A:Z`, `'${TAB_EVOLUTION}'!A:Z`],
      }),
    }
  );
  if (clearRes.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!clearRes.ok) {
    throw new Error(`Falha ao limpar abas antes da sincronização (HTTP ${clearRes.status}).`);
  }

  const updateRes = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${TAB_SUMMARY}'!A1`, values: summaryValues },
          { range: `'${TAB_ITEMS}'!A1`, values: itemsValues },
          { range: `'${TAB_EVOLUTION}'!A1`, values: evolutionValues },
        ],
      }),
    }
  );
  if (updateRes.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!updateRes.ok) {
    throw new Error(`Falha ao gravar dados no Google Sheets (HTTP ${updateRes.status}).`);
  }

  return {
    spreadsheetId,
    spreadsheetUrl:
      spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    createdNew,
    purchasesCount: purchases.length,
    itemsCount: priceHistory.length,
  };
}

export function formatEvolutionDeltaLabel(pct: number): string {
  if (pct > 0) return `Subiu ${pct.toFixed(1).replace('.', ',')}%`;
  if (pct < 0) return `Caiu ${Math.abs(pct).toFixed(1).replace('.', ',')}%`;
  return 'Estável';
}

export function summarizeTotalSpent(purchases: PurchaseRecord[]): string {
  return formatBRL(roundMoney(purchases.reduce((acc, p) => acc + p.totalAmount, 0)));
}
