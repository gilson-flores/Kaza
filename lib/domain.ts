import { z } from 'zod';

export const TX_TYPES = ['Receita', 'Despesa'] as const;
export type TxType = (typeof TX_TYPES)[number];

export const CATEGORIES = [
  'Supermercado',
  'Moradia',
  'Contas Fixas',
  'Transporte',
  'Saúde',
  'Lazer',
  'Cartão/Parcelamentos',
  'Salário/Renda',
  'Outros',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const EXPENSE_CATEGORIES = CATEGORIES.filter((c) => c !== 'Salário/Renda') as Exclude<
  Category,
  'Salário/Renda'
>[];

export const PAYMENT_METHODS = ['Pix', 'Débito', 'Dinheiro', 'Cartão de Crédito'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const TX_STATUSES = ['Pago', 'Pendente'] as const;
export type TxStatus = (typeof TX_STATUSES)[number];

export const SERIES_KINDS = ['fixed', 'installment'] as const;
export type SeriesKind = (typeof SERIES_KINDS)[number];

export const UNITS = ['Unidade', 'Kg'] as const;
export type UnitType = (typeof UNITS)[number];

export const SECTORS = [
  'Açougue e Aves',
  'Frios e Laticínios',
  'Mercearia Básica',
  'Massas e Molhos',
  'Padaria e Matinais',
  'Hortifruti',
  'Congelados',
  'Bebidas',
  'Limpeza',
  'Higiene Pessoal',
  'Utilidades',
  'Pet',
] as const;
export type Sector = (typeof SECTORS)[number];

export const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;
export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

// Validated Zod schemas strictly synchronized with firebase-blueprint.json & firestore.rules
export const transactionInputSchema = z.object({
  type: z.enum(TX_TYPES),
  description: z.string().trim().min(1, 'Informe uma descrição').max(120, 'Máximo de 120 caracteres'),
  amount: z.number().finite().positive('Valor deve ser maior que zero').max(10_000_000, 'Valor acima do limite'),
  date: z.string().regex(DATE_REGEX, 'Data inválida'),
  category: z.enum(CATEGORIES),
  method: z.enum(PAYMENT_METHODS),
  status: z.enum(TX_STATUSES),
});

export const seriesInputSchema = z
  .object({
    kind: z.enum(SERIES_KINDS),
    type: z.enum(TX_TYPES),
    description: z.string().trim().min(1, 'Informe uma descrição').max(120, 'Máximo de 120 caracteres'),
    amount: z.number().finite().positive('Valor deve ser maior que zero').max(10_000_000, 'Valor acima do limite'),
    category: z.enum(CATEGORIES),
    method: z.enum(PAYMENT_METHODS),
    startMonth: z.string().regex(MONTH_KEY_REGEX, 'Mês inicial inválido'),
    endMonth: z.string().regex(MONTH_KEY_REGEX, 'Mês final inválido').optional(),
    totalInstallments: z.number().int().min(2, 'Mínimo de 2 parcelas').max(120, 'Máximo de 120 parcelas').optional(),
    dueDay: z.number().int().min(1).max(31),
  })
  .refine(
    (data) => (data.kind === 'installment' ? typeof data.totalInstallments === 'number' : data.totalInstallments === undefined),
    { message: 'Parcelamento exige número de parcelas entre 2 e 120', path: ['totalInstallments'] }
  );

export const catalogProductInputSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome genérico').max(100, 'Máximo de 100 caracteres'),
  sector: z.enum(SECTORS),
  lastPrice: z.number().finite().min(0, 'Preço não pode ser negativo').max(100_000),
  prevPrice: z.number().finite().min(0, 'Preço não pode ser negativo').max(100_000),
  defaultUnit: z.enum(UNITS),
});

export interface UserProfile {
  ownerId: string;
  monthlyBudget: number;
  defaultCartLimit: number;
  categoryBudgets: Partial<Record<Category, number>>;
}

export interface TransactionRecord {
  id: string;
  ownerId: string;
  type: TxType;
  description: string;
  amount: number;
  date: string;
  monthKey: string;
  category: Category;
  method: PaymentMethod;
  status: TxStatus;
  sourcePurchaseId?: string;
}

export interface FinancialSeriesRecord {
  id: string;
  ownerId: string;
  kind: SeriesKind;
  type: TxType;
  description: string;
  amount: number;
  category: Category;
  method: PaymentMethod;
  startMonth: string;
  endMonth?: string;
  totalInstallments?: number;
  dueDay: number;
}

export interface SeriesOverrideRecord {
  id: string;
  ownerId: string;
  seriesId: string;
  monthKey: string;
  status?: TxStatus;
  amountOverride?: number;
  descriptionOverride?: string;
  skipped?: boolean;
}

export interface CatalogProductRecord {
  id: string;
  ownerId: string;
  name: string;
  normalizedName: string;
  sector: Sector;
  lastPrice: number;
  prevPrice: number;
  defaultUnit: UnitType;
  lastPurchasedAt?: string;
}

export interface CartItem {
  id: string;
  productId?: string;
  name: string;
  unit: UnitType;
  price: number;
  basePrice?: number;
  qty: number;
  checked: boolean;
  wholesaleEnabled?: boolean;
  wholesaleMin?: number;
  wholesalePrice?: number;
  wholesaleSaved: number;
}

export interface ShoppingCartState {
  ownerId: string;
  limitAmount: number;
  items: CartItem[];
}

export interface PurchaseRecord {
  id: string;
  ownerId: string;
  date: string;
  monthKey: string;
  totalAmount: number;
  wholesaleSavings: number;
  itemCount: number;
}

// --- Pure Formatting & Math Utilities ---
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toFixed(1).replace('.', ',')}k`;
  return `${sign}R$ ${Math.round(abs)}`;
}

export function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function getTodayDateStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const [y, m] = monthKey.split('-').map(Number);
  return { year: y || new Date().getFullYear(), month: m || 1 };
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const d = new Date(year, month - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function diffMonths(fromMonthKey: string, toMonthKey: string): number {
  const a = parseMonthKey(fromMonthKey);
  const b = parseMonthKey(toMonthKey);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function formatMonthLabel(monthKey: string): string {
  const { year, month } = parseMonthKey(monthKey);
  return `${MONTH_NAMES[month - 1] ?? 'Mês'} ${year}`;
}

export function formatMonthShort(monthKey: string): string {
  const { year, month } = parseMonthKey(monthKey);
  return `${MONTH_SHORT[month - 1] ?? ''}/${String(year).slice(-2)}`;
}

export function formatDateBR(dateStr: string): string {
  if (!DATE_REGEX.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDayMonthBR(dateStr: string): string {
  if (!DATE_REGEX.test(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

export function buildDateForMonth(monthKey: string, desiredDay: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const maxDay = new Date(year, month, 0).getDate();
  const clamped = Math.max(1, Math.min(desiredDay, maxDay));
  return `${year}-${String(month).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

export const CATEGORY_COLORS: Record<Category, string> = {
  Supermercado: '#4EDEA3',
  Moradia: '#10B981',
  'Contas Fixas': '#9ED2B5',
  Transporte: '#86948A',
  Saúde: '#38BDF8',
  Lazer: '#A78BFA',
  'Cartão/Parcelamentos': '#F59E0B',
  'Salário/Renda': '#34D399',
  Outros: '#64748B',
};

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '_');
}
