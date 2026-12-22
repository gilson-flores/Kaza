'use client';

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  BARCODE_REGEX,
  catalogProductInputSchema,
  creditCardInputSchema,
  getTodayDateStr,
  householdInviteInputSchema,
  makeSafeId,
  normalizeText,
  roundMoney,
  seriesInputSchema,
  shoppingListInputSchema,
  tagInputSchema,
  transactionInputSchema,
  type AccentColor,
  type CartItem,
  type CatalogProductRecord,
  type Category,
  type CreditCardRecord,
  type FinancialSeriesRecord,
  type HouseholdInviteRecord,
  type HouseholdInviteStatus,
  type HouseholdMemberRecord,
  type PaymentMethod,
  type PriceHistoryEntry,
  type PurchaseRecord,
  type Sector,
  type SeriesOverrideRecord,
  type ShoppingCartState,
  type ShoppingListItem,
  type ShoppingListRecord,
  type TagRecord,
  type TransactionRecord,
  type TxStatus,
  type TxType,
  type UnitType,
  type UserProfile,
} from './domain';

function userDocRef(uid: string) {
  return doc(db, 'users', uid);
}

function txColRef(uid: string) {
  return collection(db, 'users', uid, 'transactions');
}

function seriesColRef(uid: string) {
  return collection(db, 'users', uid, 'series');
}

function overridesColRef(uid: string) {
  return collection(db, 'users', uid, 'seriesOverrides');
}

function catalogColRef(uid: string) {
  return collection(db, 'users', uid, 'catalog');
}

function activeCartRef(uid: string) {
  return doc(db, 'users', uid, 'carts', 'active');
}

function shoppingListsColRef(uid: string) {
  return collection(db, 'users', uid, 'shoppingLists');
}

function purchasesColRef(uid: string) {
  return collection(db, 'users', uid, 'purchases');
}

function priceHistoryColRef(uid: string) {
  return collection(db, 'users', uid, 'priceHistory');
}

function creditCardsColRef(uid: string) {
  return collection(db, 'users', uid, 'creditCards');
}

function tagsColRef(uid: string) {
  return collection(db, 'users', uid, 'tags');
}

function membersColRef(uid: string) {
  return collection(db, 'users', uid, 'members');
}

function invitesColRef() {
  return collection(db, 'householdInvites');
}

function cleanTagIds(tagIds?: string[]): string[] {
  if (!Array.isArray(tagIds)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tagIds) {
    const id = String(raw).trim();
    if (!id || id.length > 128 || !/^[a-zA-Z0-9_\-]+$/.test(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 10) break;
  }
  return out;
}

function sanitizeCartItems(items: CartItem[]): Record<string, unknown>[] {
  return items.slice(0, 150).map((item) => {
    const clean: Record<string, unknown> = {
      id: String(item.id).slice(0, 64),
      name: String(item.name).trim().slice(0, 100),
      unit: item.unit === 'Kg' ? 'Kg' : 'Unidade',
      price: roundMoney(Math.max(0, Number(item.price) || 0)),
      qty: Math.max(0.01, Math.round((Number(item.qty) || 1) * 1000) / 1000),
      checked: Boolean(item.checked),
      wholesaleSaved: roundMoney(Math.max(0, Number(item.wholesaleSaved) || 0)),
    };
    if (item.productId) clean.productId = String(item.productId).slice(0, 128);
    if (item.barcode && BARCODE_REGEX.test(item.barcode)) clean.barcode = item.barcode;
    if (typeof item.basePrice === 'number' && Number.isFinite(item.basePrice)) {
      clean.basePrice = roundMoney(Math.max(0, item.basePrice));
    }
    if (typeof item.wholesaleEnabled === 'boolean') clean.wholesaleEnabled = item.wholesaleEnabled;
    if (typeof item.wholesaleMin === 'number' && Number.isFinite(item.wholesaleMin)) {
      clean.wholesaleMin = Math.max(2, Math.round(item.wholesaleMin));
    }
    if (typeof item.wholesalePrice === 'number' && Number.isFinite(item.wholesalePrice)) {
      clean.wholesalePrice = roundMoney(Math.max(0, item.wholesalePrice));
    }
    return clean;
  });
}

function sanitizeShoppingListItems(items: ShoppingListItem[]): Record<string, unknown>[] {
  return items.slice(0, 150).map((item) => {
    const clean: Record<string, unknown> = {
      id: String(item.id).slice(0, 64),
      name: String(item.name).trim().slice(0, 100),
      unit: item.unit === 'Kg' ? 'Kg' : 'Unidade',
      qty: Math.max(0.01, Math.round((Number(item.qty) || 1) * 1000) / 1000),
    };
    if (item.productId) clean.productId = String(item.productId).slice(0, 128);
    if (item.barcode && BARCODE_REGEX.test(item.barcode)) clean.barcode = item.barcode;
    if (typeof item.lastPrice === 'number' && Number.isFinite(item.lastPrice) && item.lastPrice >= 0) {
      clean.lastPrice = roundMoney(item.lastPrice);
    }
    return clean;
  });
}

export async function ensureUserProfile(uid: string): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(userDocRef(uid));
    if (snap.exists()) {
      const data = snap.data();
      return {
        ownerId: String(data.ownerId ?? uid),
        monthlyBudget: Number(data.monthlyBudget ?? 0),
        defaultCartLimit: Number(data.defaultCartLimit ?? 350),
        categoryBudgets: (data.categoryBudgets as Partial<Record<Category, number>>) ?? {},
        sheetsSpreadsheetId: data.sheetsSpreadsheetId ? String(data.sheetsSpreadsheetId) : undefined,
        sheetsSpreadsheetUrl: data.sheetsSpreadsheetUrl ? String(data.sheetsSpreadsheetUrl) : undefined,
        activeWorkspaceId: data.activeWorkspaceId ? String(data.activeWorkspaceId) : undefined,
      };
    }

    const initial: UserProfile = {
      ownerId: uid,
      monthlyBudget: 0,
      defaultCartLimit: 350,
      categoryBudgets: {},
    };
    await setDoc(userDocRef(uid), {
      ...initial,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return initial;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface LoadedWorkspace {
  profile: UserProfile;
  creditCards: CreditCardRecord[];
  tags: TagRecord[];
  transactions: TransactionRecord[];
  series: FinancialSeriesRecord[];
  overrides: SeriesOverrideRecord[];
  catalog: CatalogProductRecord[];
  cart: ShoppingCartState;
  cartExists: boolean;
  shoppingLists: ShoppingListRecord[];
  purchases: PurchaseRecord[];
  priceHistory: PriceHistoryEntry[];
}

export async function loadUserWorkspace(uid: string): Promise<LoadedWorkspace> {
  const profile = await ensureUserProfile(uid);

  try {
    const [txSnap, seriesSnap, ovSnap, catSnap, cartSnap, listSnap, purSnap, histSnap, cardSnap, tagSnap] =
      await Promise.all([
        getDocs(query(txColRef(uid), where('ownerId', '==', uid), limit(500))),
        getDocs(query(seriesColRef(uid), where('ownerId', '==', uid), limit(200))),
        getDocs(query(overridesColRef(uid), where('ownerId', '==', uid), limit(500))),
        getDocs(query(catalogColRef(uid), where('ownerId', '==', uid), limit(500))),
        getDoc(activeCartRef(uid)),
        getDocs(query(shoppingListsColRef(uid), where('ownerId', '==', uid), limit(50))),
        getDocs(query(purchasesColRef(uid), where('ownerId', '==', uid), limit(200))),
        getDocs(query(priceHistoryColRef(uid), where('ownerId', '==', uid), limit(1500))),
        getDocs(query(creditCardsColRef(uid), where('ownerId', '==', uid), limit(30))),
        getDocs(query(tagsColRef(uid), where('ownerId', '==', uid), limit(80))),
      ]);

    const creditCards: CreditCardRecord[] = cardSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId),
          name: String(data.name),
          closingDay: Number(data.closingDay ?? 1),
          dueDay: Number(data.dueDay ?? 10),
          creditLimit: roundMoney(Number(data.creditLimit ?? 0)),
          lastFour: data.lastFour ? String(data.lastFour) : undefined,
          color: (data.color as AccentColor) ?? '#10B981',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const tags: TagRecord[] = tagSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId),
          name: String(data.name),
          normalizedName: String(data.normalizedName),
          color: (data.color as AccentColor) ?? '#38BDF8',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const transactions: TransactionRecord[] = txSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        type: data.type as TxType,
        description: String(data.description),
        amount: roundMoney(Number(data.amount)),
        date: String(data.date),
        monthKey: String(data.monthKey),
        category: data.category as Category,
        method: data.method as PaymentMethod,
        status: data.status as TxStatus,
        sourcePurchaseId: data.sourcePurchaseId ? String(data.sourcePurchaseId) : undefined,
        creditCardId: data.creditCardId ? String(data.creditCardId) : undefined,
        invoiceMonth: data.invoiceMonth ? String(data.invoiceMonth) : undefined,
        tagIds: Array.isArray(data.tagIds) ? (data.tagIds as string[]) : undefined,
      };
    });

    const series: FinancialSeriesRecord[] = seriesSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        kind: data.kind as 'fixed' | 'installment',
        type: data.type as TxType,
        description: String(data.description),
        amount: roundMoney(Number(data.amount)),
        category: data.category as Category,
        method: data.method as PaymentMethod,
        startMonth: String(data.startMonth),
        endMonth: data.endMonth ? String(data.endMonth) : undefined,
        totalInstallments:
          typeof data.totalInstallments === 'number' ? data.totalInstallments : undefined,
        dueDay: Number(data.dueDay),
        creditCardId: data.creditCardId ? String(data.creditCardId) : undefined,
        tagIds: Array.isArray(data.tagIds) ? (data.tagIds as string[]) : undefined,
      };
    });

    const overrides: SeriesOverrideRecord[] = ovSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        seriesId: String(data.seriesId),
        monthKey: String(data.monthKey),
        status: data.status ? (data.status as TxStatus) : undefined,
        amountOverride:
          typeof data.amountOverride === 'number' ? roundMoney(data.amountOverride) : undefined,
        descriptionOverride: data.descriptionOverride
          ? String(data.descriptionOverride)
          : undefined,
        skipped: typeof data.skipped === 'boolean' ? data.skipped : undefined,
      };
    });

    const catalog: CatalogProductRecord[] = catSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        name: String(data.name),
        normalizedName: String(data.normalizedName),
        sector: data.sector as Sector,
        barcode: data.barcode ? String(data.barcode) : undefined,
        isWeighed: typeof data.isWeighed === 'boolean' ? data.isWeighed : undefined,
        lastPrice: roundMoney(Number(data.lastPrice ?? 0)),
        prevPrice: roundMoney(Number(data.prevPrice ?? 0)),
        defaultUnit: (data.defaultUnit as UnitType) ?? 'Unidade',
        lastPurchasedAt: data.lastPurchasedAt ? String(data.lastPurchasedAt) : undefined,
      };
    });

    let cart: ShoppingCartState = {
      ownerId: uid,
      limitAmount: profile.defaultCartLimit,
      items: [],
    };
    const cartExists = cartSnap.exists();
    if (cartExists) {
      const cd = cartSnap.data();
      cart = {
        ownerId: uid,
        limitAmount: Number(cd.limitAmount ?? profile.defaultCartLimit),
        items: Array.isArray(cd.items) ? (cd.items as CartItem[]) : [],
      };
    }

    const shoppingLists: ShoppingListRecord[] = listSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        name: String(data.name),
        limitAmount: typeof data.limitAmount === 'number' ? Number(data.limitAmount) : undefined,
        items: Array.isArray(data.items) ? (data.items as ShoppingListItem[]) : [],
        lastUsedAt: data.lastUsedAt ? String(data.lastUsedAt) : undefined,
      };
    });

    const purchases: PurchaseRecord[] = purSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId),
          date: String(data.date),
          monthKey: String(data.monthKey),
          totalAmount: roundMoney(Number(data.totalAmount ?? 0)),
          wholesaleSavings: roundMoney(Number(data.wholesaleSavings ?? 0)),
          itemCount: Number(data.itemCount ?? 0),
          sourceListName: data.sourceListName ? String(data.sourceListName) : undefined,
          paymentMethod: data.paymentMethod ? (data.paymentMethod as PaymentMethod) : undefined,
          creditCardId: data.creditCardId ? String(data.creditCardId) : undefined,
          invoiceMonth: data.invoiceMonth ? String(data.invoiceMonth) : undefined,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const priceHistory: PriceHistoryEntry[] = histSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId),
          purchaseId: String(data.purchaseId),
          productId: data.productId ? String(data.productId) : undefined,
          productName: String(data.productName),
          barcode: data.barcode ? String(data.barcode) : undefined,
          date: String(data.date),
          monthKey: String(data.monthKey),
          unit: (data.unit as UnitType) ?? 'Unidade',
          qty: Number(data.qty ?? 1),
          unitPrice: roundMoney(Number(data.unitPrice ?? 0)),
          basePrice: roundMoney(Number(data.basePrice ?? 0)),
          subtotal: roundMoney(Number(data.subtotal ?? 0)),
          wholesaleSaved: roundMoney(Number(data.wholesaleSaved ?? 0)),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      profile,
      creditCards,
      tags,
      transactions,
      series,
      overrides,
      catalog,
      cart,
      cartExists,
      shoppingLists,
      purchases,
      priceHistory,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }
}

export async function saveSheetsReference(
  uid: string,
  spreadsheetId: string,
  spreadsheetUrl: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(userDocRef(uid), {
      sheetsSpreadsheetId: spreadsheetId.slice(0, 128),
      sheetsSpreadsheetUrl: spreadsheetUrl.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateBudgets(
  uid: string,
  payload: {
    monthlyBudget?: number;
    defaultCartLimit?: number;
    categoryBudgets?: Partial<Record<Category, number>>;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const updateData: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof payload.monthlyBudget === 'number') {
    updateData.monthlyBudget = roundMoney(Math.max(0, Math.min(payload.monthlyBudget, 10_000_000)));
  }
  if (typeof payload.defaultCartLimit === 'number') {
    updateData.defaultCartLimit = roundMoney(
      Math.max(10, Math.min(payload.defaultCartLimit, 1_000_000))
    );
  }
  if (payload.categoryBudgets) {
    const cleanBudgets: Record<string, number> = {};
    for (const [k, v] of Object.entries(payload.categoryBudgets)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        cleanBudgets[k] = roundMoney(Math.min(v, 10_000_000));
      }
    }
    updateData.categoryBudgets = cleanBudgets;
  }

  try {
    await updateDoc(userDocRef(uid), updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createCreditCard(
  uid: string,
  rawInput: {
    name: string;
    closingDay: number;
    dueDay: number;
    creditLimit: number;
    lastFour?: string;
    color: AccentColor;
  }
): Promise<CreditCardRecord> {
  const digitsLastFour = rawInput.lastFour?.replace(/\D/g, '').slice(0, 4) || undefined;
  const parsed = creditCardInputSchema.parse({
    name: rawInput.name,
    closingDay: Math.round(rawInput.closingDay),
    dueDay: Math.round(rawInput.dueDay),
    creditLimit: roundMoney(Math.max(0, rawInput.creditLimit)),
    lastFour: digitsLastFour,
    color: rawInput.color,
  });
  const id = makeSafeId('cc');
  const path = `users/${uid}/creditCards/${id}`;
  const docData: Record<string, unknown> = {
    ownerId: uid,
    name: parsed.name,
    closingDay: parsed.closingDay,
    dueDay: parsed.dueDay,
    creditLimit: parsed.creditLimit,
    color: parsed.color,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (parsed.lastFour) docData.lastFour = parsed.lastFour;

  try {
    await setDoc(doc(creditCardsColRef(uid), id), docData);
    return { id, ownerId: uid, ...parsed };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCreditCard(
  uid: string,
  cardId: string,
  rawInput: {
    name: string;
    closingDay: number;
    dueDay: number;
    creditLimit: number;
    lastFour?: string;
    color: AccentColor;
  }
): Promise<CreditCardRecord> {
  const digitsLastFour = rawInput.lastFour?.replace(/\D/g, '').slice(0, 4) || undefined;
  const parsed = creditCardInputSchema.parse({
    name: rawInput.name,
    closingDay: Math.round(rawInput.closingDay),
    dueDay: Math.round(rawInput.dueDay),
    creditLimit: roundMoney(Math.max(0, rawInput.creditLimit)),
    lastFour: digitsLastFour,
    color: rawInput.color,
  });
  const path = `users/${uid}/creditCards/${cardId}`;

  try {
    await updateDoc(doc(creditCardsColRef(uid), cardId), {
      name: parsed.name,
      closingDay: parsed.closingDay,
      dueDay: parsed.dueDay,
      creditLimit: parsed.creditLimit,
      lastFour: parsed.lastFour ? parsed.lastFour : deleteField(),
      color: parsed.color,
      updatedAt: serverTimestamp(),
    });
    return { id: cardId, ownerId: uid, ...parsed };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCreditCard(uid: string, cardId: string): Promise<void> {
  const path = `users/${uid}/creditCards/${cardId}`;
  try {
    await deleteDoc(doc(creditCardsColRef(uid), cardId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createTag(
  uid: string,
  rawInput: { name: string; color: AccentColor }
): Promise<TagRecord> {
  const parsed = tagInputSchema.parse(rawInput);
  const normalizedName = normalizeText(parsed.name).slice(0, 30) || parsed.name.toLowerCase().slice(0, 30);
  const id = makeSafeId('tag');
  const path = `users/${uid}/tags/${id}`;

  try {
    await setDoc(doc(tagsColRef(uid), id), {
      ownerId: uid,
      name: parsed.name,
      normalizedName,
      color: parsed.color,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ownerId: uid, name: parsed.name, normalizedName, color: parsed.color };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTag(
  uid: string,
  tagId: string,
  rawInput: { name: string; color: AccentColor }
): Promise<TagRecord> {
  const parsed = tagInputSchema.parse(rawInput);
  const normalizedName = normalizeText(parsed.name).slice(0, 30) || parsed.name.toLowerCase().slice(0, 30);
  const path = `users/${uid}/tags/${tagId}`;

  try {
    await updateDoc(doc(tagsColRef(uid), tagId), {
      name: parsed.name,
      normalizedName,
      color: parsed.color,
      updatedAt: serverTimestamp(),
    });
    return { id: tagId, ownerId: uid, name: parsed.name, normalizedName, color: parsed.color };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTag(uid: string, tagId: string): Promise<void> {
  const path = `users/${uid}/tags/${tagId}`;
  try {
    await deleteDoc(doc(tagsColRef(uid), tagId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function payCardInvoiceAtomic(
  uid: string,
  invoiceMonth: string,
  pendingEntries: {
    origin: 'single' | 'fixed' | 'installment';
    id: string;
    seriesId?: string;
    existingOverride?: SeriesOverrideRecord;
  }[]
): Promise<{
  updatedSingleIds: string[];
  upsertedOverrides: SeriesOverrideRecord[];
}> {
  if (pendingEntries.length === 0) {
    return { updatedSingleIds: [], upsertedOverrides: [] };
  }
  const path = `users/${uid}/payInvoice/${invoiceMonth}`;
  const batch = writeBatch(db);
  const updatedSingleIds: string[] = [];
  const upsertedOverrides: SeriesOverrideRecord[] = [];

  for (const item of pendingEntries.slice(0, 400)) {
    if (item.origin === 'single') {
      batch.update(doc(txColRef(uid), item.id), {
        status: 'Pago',
        updatedAt: serverTimestamp(),
      });
      updatedSingleIds.push(item.id);
    } else if (item.seriesId) {
      const ovId = `${item.seriesId}_${invoiceMonth}`;
      if (item.existingOverride) {
        batch.update(doc(overridesColRef(uid), ovId), {
          status: 'Pago',
          updatedAt: serverTimestamp(),
        });
        upsertedOverrides.push({ ...item.existingOverride, status: 'Pago' });
      } else {
        batch.set(doc(overridesColRef(uid), ovId), {
          ownerId: uid,
          seriesId: item.seriesId,
          monthKey: invoiceMonth,
          status: 'Pago',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        upsertedOverrides.push({
          id: ovId,
          ownerId: uid,
          seriesId: item.seriesId,
          monthKey: invoiceMonth,
          status: 'Pago',
        });
      }
    }
  }

  try {
    await batch.commit();
    return { updatedSingleIds, upsertedOverrides };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createTransaction(
  uid: string,
  rawInput: {
    type: TxType;
    description: string;
    amount: number;
    date: string;
    category: Category;
    method: PaymentMethod;
    status: TxStatus;
    creditCardId?: string;
    invoiceMonth?: string;
    tagIds?: string[];
  }
): Promise<TransactionRecord> {
  const tags = cleanTagIds(rawInput.tagIds);
  const hasCard = rawInput.method === 'Cartão de Crédito' && Boolean(rawInput.creditCardId);
  const parsed = transactionInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
    creditCardId: hasCard ? rawInput.creditCardId : undefined,
    invoiceMonth: hasCard ? rawInput.invoiceMonth : undefined,
    tagIds: tags.length > 0 ? tags : undefined,
  });
  const id = makeSafeId('tx');
  const monthKey = parsed.date.slice(0, 7);
  const path = `users/${uid}/transactions/${id}`;

  const docData: Record<string, unknown> = {
    ownerId: uid,
    type: parsed.type,
    description: parsed.description,
    amount: parsed.amount,
    date: parsed.date,
    monthKey,
    category: parsed.category,
    method: parsed.method,
    status: parsed.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (parsed.creditCardId) docData.creditCardId = parsed.creditCardId;
  if (parsed.invoiceMonth) docData.invoiceMonth = parsed.invoiceMonth;
  if (parsed.tagIds && parsed.tagIds.length > 0) docData.tagIds = parsed.tagIds;

  try {
    await setDoc(doc(txColRef(uid), id), docData);
    return {
      id,
      ownerId: uid,
      ...parsed,
      monthKey,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTransaction(
  uid: string,
  id: string,
  rawInput: {
    type: TxType;
    description: string;
    amount: number;
    date: string;
    category: Category;
    method: PaymentMethod;
    status: TxStatus;
    creditCardId?: string;
    invoiceMonth?: string;
    tagIds?: string[];
  }
): Promise<TransactionRecord> {
  const tags = cleanTagIds(rawInput.tagIds);
  const hasCard = rawInput.method === 'Cartão de Crédito' && Boolean(rawInput.creditCardId);
  const parsed = transactionInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
    creditCardId: hasCard ? rawInput.creditCardId : undefined,
    invoiceMonth: hasCard ? rawInput.invoiceMonth : undefined,
    tagIds: tags.length > 0 ? tags : undefined,
  });
  const monthKey = parsed.date.slice(0, 7);
  const path = `users/${uid}/transactions/${id}`;

  try {
    await updateDoc(doc(txColRef(uid), id), {
      type: parsed.type,
      description: parsed.description,
      amount: parsed.amount,
      date: parsed.date,
      monthKey,
      category: parsed.category,
      method: parsed.method,
      status: parsed.status,
      creditCardId: parsed.creditCardId ? parsed.creditCardId : deleteField(),
      invoiceMonth: parsed.invoiceMonth ? parsed.invoiceMonth : deleteField(),
      tagIds: parsed.tagIds && parsed.tagIds.length > 0 ? parsed.tagIds : deleteField(),
      updatedAt: serverTimestamp(),
    });
    return { id, ownerId: uid, ...parsed, monthKey };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleTransactionStatus(
  uid: string,
  id: string,
  nextStatus: TxStatus
): Promise<void> {
  const path = `users/${uid}/transactions/${id}`;
  try {
    await updateDoc(doc(txColRef(uid), id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTransaction(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/transactions/${id}`;
  try {
    await deleteDoc(doc(txColRef(uid), id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createSeries(
  uid: string,
  rawInput: {
    kind: 'fixed' | 'installment';
    type: TxType;
    description: string;
    amount: number;
    category: Category;
    method: PaymentMethod;
    startMonth: string;
    endMonth?: string;
    totalInstallments?: number;
    dueDay: number;
    creditCardId?: string;
    tagIds?: string[];
  }
): Promise<FinancialSeriesRecord> {
  const tags = cleanTagIds(rawInput.tagIds);
  const hasCard = rawInput.method === 'Cartão de Crédito' && Boolean(rawInput.creditCardId);
  const parsed = seriesInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
    endMonth: rawInput.endMonth || undefined,
    totalInstallments: rawInput.kind === 'installment' ? rawInput.totalInstallments : undefined,
    creditCardId: hasCard ? rawInput.creditCardId : undefined,
    tagIds: tags.length > 0 ? tags : undefined,
  });

  const id = makeSafeId(parsed.kind === 'fixed' ? 'fix' : 'par');
  const path = `users/${uid}/series/${id}`;
  const docData: Record<string, unknown> = {
    ownerId: uid,
    kind: parsed.kind,
    type: parsed.type,
    description: parsed.description,
    amount: parsed.amount,
    category: parsed.category,
    method: parsed.method,
    startMonth: parsed.startMonth,
    dueDay: parsed.dueDay,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (parsed.endMonth) docData.endMonth = parsed.endMonth;
  if (parsed.kind === 'installment' && parsed.totalInstallments) {
    docData.totalInstallments = parsed.totalInstallments;
  }
  if (parsed.creditCardId) docData.creditCardId = parsed.creditCardId;
  if (parsed.tagIds && parsed.tagIds.length > 0) docData.tagIds = parsed.tagIds;

  try {
    await setDoc(doc(seriesColRef(uid), id), docData);
    return {
      id,
      ownerId: uid,
      kind: parsed.kind,
      type: parsed.type,
      description: parsed.description,
      amount: parsed.amount,
      category: parsed.category,
      method: parsed.method,
      startMonth: parsed.startMonth,
      endMonth: parsed.endMonth,
      totalInstallments: parsed.totalInstallments,
      dueDay: parsed.dueDay,
      creditCardId: parsed.creditCardId,
      tagIds: parsed.tagIds,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSeries(
  uid: string,
  id: string,
  rawInput: {
    kind: 'fixed' | 'installment';
    type: TxType;
    description: string;
    amount: number;
    category: Category;
    method: PaymentMethod;
    startMonth: string;
    endMonth?: string;
    totalInstallments?: number;
    dueDay: number;
    creditCardId?: string;
    tagIds?: string[];
  }
): Promise<FinancialSeriesRecord> {
  const tags = cleanTagIds(rawInput.tagIds);
  const hasCard = rawInput.method === 'Cartão de Crédito' && Boolean(rawInput.creditCardId);
  const parsed = seriesInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
    endMonth: rawInput.endMonth || undefined,
    totalInstallments: rawInput.kind === 'installment' ? rawInput.totalInstallments : undefined,
    creditCardId: hasCard ? rawInput.creditCardId : undefined,
    tagIds: tags.length > 0 ? tags : undefined,
  });

  const path = `users/${uid}/series/${id}`;
  const patch: Record<string, unknown> = {
    type: parsed.type,
    description: parsed.description,
    amount: parsed.amount,
    category: parsed.category,
    method: parsed.method,
    startMonth: parsed.startMonth,
    dueDay: parsed.dueDay,
    endMonth: parsed.endMonth ? parsed.endMonth : deleteField(),
    creditCardId: parsed.creditCardId ? parsed.creditCardId : deleteField(),
    tagIds: parsed.tagIds && parsed.tagIds.length > 0 ? parsed.tagIds : deleteField(),
    updatedAt: serverTimestamp(),
  };
  if (parsed.kind === 'installment' && parsed.totalInstallments) {
    patch.totalInstallments = parsed.totalInstallments;
  }

  try {
    await updateDoc(doc(seriesColRef(uid), id), patch);
    return {
      id,
      ownerId: uid,
      kind: parsed.kind,
      type: parsed.type,
      description: parsed.description,
      amount: parsed.amount,
      category: parsed.category,
      method: parsed.method,
      startMonth: parsed.startMonth,
      endMonth: parsed.endMonth,
      totalInstallments: parsed.totalInstallments,
      dueDay: parsed.dueDay,
      creditCardId: parsed.creditCardId,
      tagIds: parsed.tagIds,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function endSeriesAtMonth(uid: string, id: string, endMonth: string): Promise<void> {
  const path = `users/${uid}/series/${id}`;
  try {
    await updateDoc(doc(seriesColRef(uid), id), {
      endMonth,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSeriesWithOverrides(
  uid: string,
  seriesId: string,
  overrideIds: string[]
): Promise<void> {
  const path = `users/${uid}/series/${seriesId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(seriesColRef(uid), seriesId));
    for (const ovId of overrideIds) {
      batch.delete(doc(overridesColRef(uid), ovId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertSeriesOverride(
  uid: string,
  seriesId: string,
  monthKey: string,
  existingOverride: SeriesOverrideRecord | undefined,
  patch: {
    status?: TxStatus;
    amountOverride?: number;
    descriptionOverride?: string;
    skipped?: boolean;
  }
): Promise<SeriesOverrideRecord> {
  const id = `${seriesId}_${monthKey}`;
  const path = `users/${uid}/seriesOverrides/${id}`;
  const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.status) cleanPatch.status = patch.status;
  if (typeof patch.amountOverride === 'number') {
    cleanPatch.amountOverride = roundMoney(Math.max(0.01, patch.amountOverride));
  }
  if (patch.descriptionOverride) {
    cleanPatch.descriptionOverride = patch.descriptionOverride.trim().slice(0, 120);
  }
  if (typeof patch.skipped === 'boolean') cleanPatch.skipped = patch.skipped;

  try {
    if (existingOverride) {
      await updateDoc(doc(overridesColRef(uid), id), cleanPatch);
      return { ...existingOverride, ...patch };
    }
    await setDoc(doc(overridesColRef(uid), id), {
      ownerId: uid,
      seriesId,
      monthKey,
      ...cleanPatch,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      ownerId: uid,
      seriesId,
      monthKey,
      ...patch,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createCatalogProduct(
  uid: string,
  rawInput: {
    name: string;
    sector: Sector;
    barcode?: string;
    isWeighed?: boolean;
    lastPrice: number;
    prevPrice?: number;
    defaultUnit: UnitType;
  }
): Promise<CatalogProductRecord> {
  const normalizedPrice = roundMoney(Math.max(0, rawInput.lastPrice));
  const normalizedPrev =
    typeof rawInput.prevPrice === 'number'
      ? roundMoney(Math.max(0, rawInput.prevPrice))
      : normalizedPrice;
  const cleanBarcode = rawInput.barcode?.replace(/\D/g, '') || undefined;

  const parsed = catalogProductInputSchema.parse({
    name: rawInput.name,
    sector: rawInput.sector,
    barcode: cleanBarcode,
    isWeighed: rawInput.isWeighed,
    lastPrice: normalizedPrice,
    prevPrice: normalizedPrev,
    defaultUnit: rawInput.defaultUnit,
  });

  const normalizedName = normalizeText(parsed.name);
  const id = makeSafeId('prod');
  const path = `users/${uid}/catalog/${id}`;
  const docData: Record<string, unknown> = {
    ownerId: uid,
    name: parsed.name,
    normalizedName,
    sector: parsed.sector,
    lastPrice: parsed.lastPrice,
    prevPrice: parsed.prevPrice,
    defaultUnit: parsed.defaultUnit,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (parsed.barcode) docData.barcode = parsed.barcode;
  if (typeof parsed.isWeighed === 'boolean') docData.isWeighed = parsed.isWeighed;

  try {
    await setDoc(doc(catalogColRef(uid), id), docData);
    return {
      id,
      ownerId: uid,
      name: parsed.name,
      normalizedName,
      sector: parsed.sector,
      barcode: parsed.barcode,
      isWeighed: parsed.isWeighed,
      lastPrice: parsed.lastPrice,
      prevPrice: parsed.prevPrice,
      defaultUnit: parsed.defaultUnit,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCatalogProduct(
  uid: string,
  productId: string,
  rawInput: {
    name: string;
    sector: Sector;
    barcode?: string;
    isWeighed?: boolean;
    lastPrice: number;
    prevPrice: number;
    defaultUnit: UnitType;
    lastPurchasedAt?: string;
  }
): Promise<CatalogProductRecord> {
  const cleanBarcode = rawInput.barcode?.replace(/\D/g, '') || undefined;
  const parsed = catalogProductInputSchema.parse({
    name: rawInput.name,
    sector: rawInput.sector,
    barcode: cleanBarcode,
    isWeighed: rawInput.isWeighed,
    lastPrice: roundMoney(Math.max(0, rawInput.lastPrice)),
    prevPrice: roundMoney(Math.max(0, rawInput.prevPrice)),
    defaultUnit: rawInput.defaultUnit,
  });
  const normalizedName = normalizeText(parsed.name);
  const path = `users/${uid}/catalog/${productId}`;

  const patch: Record<string, unknown> = {
    name: parsed.name,
    normalizedName,
    sector: parsed.sector,
    barcode: parsed.barcode ? parsed.barcode : deleteField(),
    lastPrice: parsed.lastPrice,
    prevPrice: parsed.prevPrice,
    defaultUnit: parsed.defaultUnit,
    updatedAt: serverTimestamp(),
  };
  if (typeof parsed.isWeighed === 'boolean') {
    patch.isWeighed = parsed.isWeighed;
  }
  if (rawInput.lastPurchasedAt) patch.lastPurchasedAt = rawInput.lastPurchasedAt;

  try {
    await updateDoc(doc(catalogColRef(uid), productId), patch);
    return {
      id: productId,
      ownerId: uid,
      name: parsed.name,
      normalizedName,
      sector: parsed.sector,
      barcode: parsed.barcode,
      isWeighed: parsed.isWeighed,
      lastPrice: parsed.lastPrice,
      prevPrice: parsed.prevPrice,
      defaultUnit: parsed.defaultUnit,
      lastPurchasedAt: rawInput.lastPurchasedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCatalogProduct(uid: string, productId: string): Promise<void> {
  const path = `users/${uid}/catalog/${productId}`;
  try {
    await deleteDoc(doc(catalogColRef(uid), productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createShoppingList(
  uid: string,
  rawInput: { name: string; limitAmount?: number; items: ShoppingListItem[] }
): Promise<ShoppingListRecord> {
  const parsed = shoppingListInputSchema.parse({
    name: rawInput.name,
    limitAmount: rawInput.limitAmount,
  });
  const id = makeSafeId('lst');
  const path = `users/${uid}/shoppingLists/${id}`;
  const cleanItems = sanitizeShoppingListItems(rawInput.items);
  const docData: Record<string, unknown> = {
    ownerId: uid,
    name: parsed.name,
    items: cleanItems,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof parsed.limitAmount === 'number') {
    docData.limitAmount = roundMoney(parsed.limitAmount);
  }

  try {
    await setDoc(doc(shoppingListsColRef(uid), id), docData);
    return {
      id,
      ownerId: uid,
      name: parsed.name,
      limitAmount: typeof parsed.limitAmount === 'number' ? roundMoney(parsed.limitAmount) : undefined,
      items: rawInput.items.slice(0, 150),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShoppingList(
  uid: string,
  listId: string,
  rawInput: { name: string; limitAmount?: number; items: ShoppingListItem[]; lastUsedAt?: string }
): Promise<ShoppingListRecord> {
  const parsed = shoppingListInputSchema.parse({
    name: rawInput.name,
    limitAmount: rawInput.limitAmount,
  });
  const path = `users/${uid}/shoppingLists/${listId}`;
  const patch: Record<string, unknown> = {
    name: parsed.name,
    limitAmount:
      typeof parsed.limitAmount === 'number' ? roundMoney(parsed.limitAmount) : deleteField(),
    items: sanitizeShoppingListItems(rawInput.items),
    updatedAt: serverTimestamp(),
  };
  if (rawInput.lastUsedAt) patch.lastUsedAt = rawInput.lastUsedAt;

  try {
    await updateDoc(doc(shoppingListsColRef(uid), listId), patch);
    return {
      id: listId,
      ownerId: uid,
      name: parsed.name,
      limitAmount: typeof parsed.limitAmount === 'number' ? roundMoney(parsed.limitAmount) : undefined,
      items: rawInput.items.slice(0, 150),
      lastUsedAt: rawInput.lastUsedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShoppingList(uid: string, listId: string): Promise<void> {
  const path = `users/${uid}/shoppingLists/${listId}`;
  try {
    await deleteDoc(doc(shoppingListsColRef(uid), listId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchImportCatalog(
  uid: string,
  items: { name: string; sector: Sector; lastPrice: number; defaultUnit: UnitType }[]
): Promise<CatalogProductRecord[]> {
  const created: CatalogProductRecord[] = [];
  const path = `users/${uid}/catalog`;

  try {
    const chunkSize = 400;
    for (let i = 0; i < items.length; i += chunkSize) {
      const slice = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const item of slice) {
        const parsed = catalogProductInputSchema.parse({
          name: item.name,
          sector: item.sector,
          lastPrice: roundMoney(Math.max(0, item.lastPrice)),
          prevPrice: roundMoney(Math.max(0, item.lastPrice)),
          defaultUnit: item.defaultUnit,
        });
        const normalizedName = normalizeText(parsed.name);
        const id = makeSafeId('prod');
        batch.set(doc(catalogColRef(uid), id), {
          ownerId: uid,
          name: parsed.name,
          normalizedName,
          sector: parsed.sector,
          lastPrice: parsed.lastPrice,
          prevPrice: parsed.prevPrice,
          defaultUnit: parsed.defaultUnit,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        created.push({
          id,
          ownerId: uid,
          name: parsed.name,
          normalizedName,
          sector: parsed.sector,
          lastPrice: parsed.lastPrice,
          prevPrice: parsed.prevPrice,
          defaultUnit: parsed.defaultUnit,
        });
      }
      await batch.commit();
    }
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveActiveCart(
  uid: string,
  limitAmount: number,
  items: CartItem[],
  cartExists: boolean
): Promise<void> {
  const path = `users/${uid}/carts/active`;
  const cleanLimit = roundMoney(Math.max(10, Math.min(limitAmount, 1_000_000)));
  const cleanItems = sanitizeCartItems(items);

  try {
    if (cartExists) {
      await updateDoc(activeCartRef(uid), {
        limitAmount: cleanLimit,
        items: cleanItems,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(activeCartRef(uid), {
        ownerId: uid,
        limitAmount: cleanLimit,
        items: cleanItems,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkoutCartAtomic(
  uid: string,
  cartItems: CartItem[],
  limitAmount: number,
  cartExists: boolean,
  catalog: CatalogProductRecord[],
  paymentMethod: PaymentMethod,
  sourceList?: { id: string; name: string } | null,
  creditCard?: { id: string; invoiceMonth: string } | null
): Promise<{
  transaction: TransactionRecord;
  purchase: PurchaseRecord;
  priceEntries: PriceHistoryEntry[];
  catalogUpdates: CatalogProductRecord[];
  usedDate?: string;
}> {
  const today = getTodayDateStr();
  const monthKey = today.slice(0, 7);
  const totalAmount = roundMoney(
    cartItems.reduce((sum, item) => sum + item.price * item.qty, 0)
  );
  const wholesaleSavings = roundMoney(
    cartItems.reduce((sum, item) => sum + (item.wholesaleSaved || 0), 0)
  );
  const purchaseId = makeSafeId('pur');
  const txId = makeSafeId('tx');
  const cleanLimit = roundMoney(Math.max(10, Math.min(limitAmount, 1_000_000)));
  const cleanSourceName = sourceList?.name.trim().slice(0, 80) || undefined;
  const hasCard = paymentMethod === 'Cartão de Crédito' && Boolean(creditCard?.id);
  const cardId = hasCard ? creditCard!.id : undefined;
  const invMonth = hasCard ? creditCard!.invoiceMonth : undefined;
  const txStatus: TxStatus = hasCard ? 'Pendente' : 'Pago';

  const description = cleanSourceName
    ? `Supermercado · ${cleanSourceName} (${cartItems.length})`
    : cartItems.length === 1
      ? `Compra Supermercado (${cartItems[0].name})`
      : `Compra Supermercado (${cartItems.length} itens)`;

  const batch = writeBatch(db);

  const purchaseDoc: Record<string, unknown> = {
    ownerId: uid,
    date: today,
    monthKey,
    totalAmount,
    wholesaleSavings,
    itemCount: cartItems.length,
    paymentMethod,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanSourceName) purchaseDoc.sourceListName = cleanSourceName;
  if (cardId) purchaseDoc.creditCardId = cardId;
  if (invMonth) purchaseDoc.invoiceMonth = invMonth;

  batch.set(doc(purchasesColRef(uid), purchaseId), purchaseDoc);

  const txDoc: Record<string, unknown> = {
    ownerId: uid,
    type: 'Despesa',
    description: description.slice(0, 120),
    amount: totalAmount,
    date: today,
    monthKey,
    category: 'Supermercado',
    method: paymentMethod,
    status: txStatus,
    sourcePurchaseId: purchaseId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cardId) txDoc.creditCardId = cardId;
  if (invMonth) txDoc.invoiceMonth = invMonth;

  batch.set(doc(txColRef(uid), txId), txDoc);

  // Lookup helpers for matching products & recording immutable priceHistory entries
  const catalogByNorm = new Map<string, CatalogProductRecord>();
  const catalogByBarcode = new Map<string, CatalogProductRecord>();
  for (const prod of catalog) {
    catalogByNorm.set(prod.normalizedName, prod);
    if (prod.barcode) catalogByBarcode.set(prod.barcode, prod);
  }

  const latestByProductId = new Map<string, { prod: CatalogProductRecord; price: number }>();
  const priceEntries: PriceHistoryEntry[] = [];

  for (const item of cartItems) {
    const matched =
      (item.productId && catalog.find((c) => c.id === item.productId)) ||
      (item.barcode ? catalogByBarcode.get(item.barcode) : undefined) ||
      catalogByNorm.get(normalizeText(item.name));

    if (matched) {
      latestByProductId.set(matched.id, { prod: matched, price: roundMoney(item.price) });
    }

    const entryId = makeSafeId('ph');
    const unitPrice = roundMoney(Math.max(0, item.price));
    const basePrice = roundMoney(Math.max(0, item.basePrice ?? item.price));
    const qty = Math.max(0.01, Math.round(item.qty * 1000) / 1000);
    const subtotal = roundMoney(unitPrice * qty);
    const saved = roundMoney(Math.max(0, item.wholesaleSaved || 0));
    const barcode =
      item.barcode && BARCODE_REGEX.test(item.barcode)
        ? item.barcode
        : matched?.barcode && BARCODE_REGEX.test(matched.barcode)
          ? matched.barcode
          : undefined;

    const entryDoc: Record<string, unknown> = {
      ownerId: uid,
      purchaseId,
      productName: item.name.trim().slice(0, 100),
      date: today,
      monthKey,
      unit: item.unit === 'Kg' ? 'Kg' : 'Unidade',
      qty,
      unitPrice,
      basePrice,
      subtotal,
      wholesaleSaved: saved,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (matched?.id) entryDoc.productId = matched.id;
    if (barcode) entryDoc.barcode = barcode;

    batch.set(doc(priceHistoryColRef(uid), entryId), entryDoc);
    priceEntries.push({
      id: entryId,
      ownerId: uid,
      purchaseId,
      productId: matched?.id,
      productName: item.name.trim().slice(0, 100),
      barcode,
      date: today,
      monthKey,
      unit: item.unit === 'Kg' ? 'Kg' : 'Unidade',
      qty,
      unitPrice,
      basePrice,
      subtotal,
      wholesaleSaved: saved,
    });
  }

  const catalogUpdates: CatalogProductRecord[] = [];
  for (const { prod, price } of latestByProductId.values()) {
    const prevPrice = prod.lastPrice;
    batch.update(doc(catalogColRef(uid), prod.id), {
      prevPrice,
      lastPrice: price,
      lastPurchasedAt: today,
      updatedAt: serverTimestamp(),
    });
    catalogUpdates.push({
      ...prod,
      prevPrice,
      lastPrice: price,
      lastPurchasedAt: today,
    });
  }

  // Keep the source shopping list untouched as a reusable template; only stamp lastUsedAt.
  if (sourceList?.id) {
    batch.update(doc(shoppingListsColRef(uid), sourceList.id), {
      lastUsedAt: today,
      updatedAt: serverTimestamp(),
    });
  }

  if (cartExists) {
    batch.update(activeCartRef(uid), {
      limitAmount: cleanLimit,
      items: [],
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(activeCartRef(uid), {
      ownerId: uid,
      limitAmount: cleanLimit,
      items: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/checkout`);
  }

  return {
    transaction: {
      id: txId,
      ownerId: uid,
      type: 'Despesa',
      description: description.slice(0, 120),
      amount: totalAmount,
      date: today,
      monthKey,
      category: 'Supermercado',
      method: paymentMethod,
      status: txStatus,
      sourcePurchaseId: purchaseId,
      creditCardId: cardId,
      invoiceMonth: invMonth,
    },
    purchase: {
      id: purchaseId,
      ownerId: uid,
      date: today,
      monthKey,
      totalAmount,
      wholesaleSavings,
      itemCount: cartItems.length,
      sourceListName: cleanSourceName,
      paymentMethod,
      creditCardId: cardId,
      invoiceMonth: invMonth,
    },
    priceEntries,
    catalogUpdates,
    usedDate: sourceList?.id ? today : undefined,
  };
}

// --- Shared Household (Casa Compartilhada) & Real-Time Sync ---

function mapProfileData(uid: string, data: Record<string, unknown>): UserProfile {
  return {
    ownerId: String(data.ownerId ?? uid),
    monthlyBudget: Number(data.monthlyBudget ?? 0),
    defaultCartLimit: Number(data.defaultCartLimit ?? 350),
    categoryBudgets: (data.categoryBudgets as Partial<Record<Category, number>>) ?? {},
    sheetsSpreadsheetId: data.sheetsSpreadsheetId ? String(data.sheetsSpreadsheetId) : undefined,
    sheetsSpreadsheetUrl: data.sheetsSpreadsheetUrl ? String(data.sheetsSpreadsheetUrl) : undefined,
    activeWorkspaceId: data.activeWorkspaceId ? String(data.activeWorkspaceId) : undefined,
  };
}

function mapInviteDoc(id: string, data: Record<string, unknown>): HouseholdInviteRecord {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    ownerName: String(data.ownerName ?? 'Titular'),
    ownerEmail: String(data.ownerEmail ?? ''),
    invitedEmail: String(data.invitedEmail ?? ''),
    status: (data.status as HouseholdInviteStatus) ?? 'pending',
    acceptedByUid: data.acceptedByUid ? String(data.acceptedByUid) : undefined,
  };
}

function mapMemberDoc(id: string, data: Record<string, unknown>): HouseholdMemberRecord {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    memberUid: String(data.memberUid ?? id),
    inviteId: String(data.inviteId ?? ''),
    email: String(data.email ?? ''),
    displayName: String(data.displayName ?? 'Membro'),
    role: 'member',
  };
}

export interface ResolvedWorkspaceContext {
  ownProfile: UserProfile;
  workspaceId: string;
  isSharedMember: boolean;
  accessRevoked: boolean;
}

export async function resolveActiveWorkspace(myUid: string): Promise<ResolvedWorkspaceContext> {
  const ownProfile = await ensureUserProfile(myUid);
  const candidate = ownProfile.activeWorkspaceId;

  if (!candidate || candidate === myUid) {
    return {
      ownProfile,
      workspaceId: myUid,
      isSharedMember: false,
      accessRevoked: false,
    };
  }

  try {
    const memberSnap = await getDoc(doc(membersColRef(candidate), myUid));
    if (memberSnap.exists()) {
      return {
        ownProfile,
        workspaceId: candidate,
        isSharedMember: true,
        accessRevoked: false,
      };
    }
  } catch {
    // Access was revoked or workspace no longer exists; fall back gracefully to own workspace.
  }

  try {
    await updateDoc(userDocRef(myUid), {
      activeWorkspaceId: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal fallback cleanup.
  }

  return {
    ownProfile: { ...ownProfile, activeWorkspaceId: undefined },
    workspaceId: myUid,
    isSharedMember: false,
    accessRevoked: true,
  };
}

export async function createHouseholdInvite(
  ownerUid: string,
  ownerName: string,
  ownerEmail: string,
  rawInvitedEmail: string
): Promise<HouseholdInviteRecord> {
  const parsed = householdInviteInputSchema.parse({ invitedEmail: rawInvitedEmail });
  const normalizedOwnerEmail = ownerEmail.trim().toLowerCase();
  if (parsed.invitedEmail === normalizedOwnerEmail) {
    throw new Error('Você não pode convidar o seu próprio e-mail.');
  }

  const cleanOwnerName = ownerName.trim().slice(0, 80) || normalizedOwnerEmail.split('@')[0] || 'Titular';
  const id = makeSafeId('inv');
  const path = `householdInvites/${id}`;

  try {
    await setDoc(doc(invitesColRef(), id), {
      ownerId: ownerUid,
      ownerName: cleanOwnerName,
      ownerEmail: normalizedOwnerEmail,
      invitedEmail: parsed.invitedEmail,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      ownerId: ownerUid,
      ownerName: cleanOwnerName,
      ownerEmail: normalizedOwnerEmail,
      invitedEmail: parsed.invitedEmail,
      status: 'pending',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function acceptHouseholdInviteAtomic(
  myUid: string,
  myEmail: string,
  myDisplayName: string,
  invite: HouseholdInviteRecord
): Promise<void> {
  const normalizedEmail = myEmail.trim().toLowerCase();
  const cleanName = myDisplayName.trim().slice(0, 80) || normalizedEmail.split('@')[0] || 'Membro';
  const path = `householdInvites/${invite.id}`;

  // Ensure the joining user's own profile document exists before updating activeWorkspaceId.
  await ensureUserProfile(myUid);

  const batch = writeBatch(db);
  batch.update(doc(invitesColRef(), invite.id), {
    status: 'accepted',
    acceptedByUid: myUid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(membersColRef(invite.ownerId), myUid), {
    ownerId: invite.ownerId,
    memberUid: myUid,
    inviteId: invite.id,
    email: normalizedEmail,
    displayName: cleanName,
    role: 'member',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef(myUid), {
    activeWorkspaceId: invite.ownerId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokeHouseholdInvite(inviteId: string): Promise<void> {
  const path = `householdInvites/${inviteId}`;
  try {
    await updateDoc(doc(invitesColRef(), inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeHouseholdMember(
  ownerUid: string,
  memberUid: string,
  inviteId?: string
): Promise<void> {
  const path = `users/${ownerUid}/members/${memberUid}`;
  const batch = writeBatch(db);
  batch.delete(doc(membersColRef(ownerUid), memberUid));
  if (inviteId) {
    batch.update(doc(invitesColRef(), inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function leaveHouseholdWorkspace(
  myUid: string,
  ownerUid: string,
  inviteId?: string
): Promise<void> {
  const path = `users/${ownerUid}/members/${myUid}`;
  const batch = writeBatch(db);
  batch.delete(doc(membersColRef(ownerUid), myUid));
  batch.update(userDocRef(myUid), {
    activeWorkspaceId: deleteField(),
    updatedAt: serverTimestamp(),
  });
  if (inviteId) {
    batch.update(doc(invitesColRef(), inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function switchActiveWorkspace(
  myUid: string,
  targetWorkspaceId: string | null
): Promise<void> {
  const path = `users/${myUid}`;
  try {
    await updateDoc(userDocRef(myUid), {
      activeWorkspaceId:
        targetWorkspaceId && targetWorkspaceId !== myUid ? targetWorkspaceId : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeHouseholdInvites(
  myUid: string,
  myEmail: string | null,
  callbacks: {
    onSentInvites: (invites: HouseholdInviteRecord[]) => void;
    onReceivedInvites: (invites: HouseholdInviteRecord[]) => void;
  }
): Unsubscribe {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(invitesColRef(), where('ownerId', '==', myUid), limit(20)),
      (snap) => {
        const list = snap.docs
          .map((d) => mapInviteDoc(d.id, d.data()))
          .filter((inv) => inv.status !== 'revoked');
        callbacks.onSentInvites(list);
      },
      () => {
        // Non-fatal: keep existing invite list if offline/transient.
      }
    )
  );

  const normalizedEmail = myEmail?.trim().toLowerCase();
  if (normalizedEmail) {
    unsubs.push(
      onSnapshot(
        query(invitesColRef(), where('invitedEmail', '==', normalizedEmail), limit(20)),
        (snap) => {
          const list = snap.docs
            .map((d) => mapInviteDoc(d.id, d.data()))
            .filter((inv) => inv.status !== 'revoked');
          callbacks.onReceivedInvites(list);
        },
        () => {
          // Non-fatal: keep existing invite list if offline/transient.
        }
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export interface LiveWorkspaceCallbacks {
  onProfile: (profile: UserProfile) => void;
  onMembers: (members: HouseholdMemberRecord[]) => void;
  onCreditCards: (cards: CreditCardRecord[]) => void;
  onTags: (tags: TagRecord[]) => void;
  onTransactions: (txs: TransactionRecord[]) => void;
  onSeries: (series: FinancialSeriesRecord[]) => void;
  onOverrides: (overrides: SeriesOverrideRecord[]) => void;
  onCatalog: (catalog: CatalogProductRecord[]) => void;
  onCart: (cart: ShoppingCartState, exists: boolean) => void;
  onShoppingLists: (lists: ShoppingListRecord[]) => void;
  onPurchases: (purchases: PurchaseRecord[]) => void;
  onPriceHistory: (history: PriceHistoryEntry[]) => void;
  onPermissionDenied?: () => void;
}

export function subscribeWorkspaceLive(
  workspaceId: string,
  callbacks: LiveWorkspaceCallbacks
): Unsubscribe {
  let deniedNotified = false;
  const handleError = (err: { code?: string }) => {
    if (err?.code === 'permission-denied' && !deniedNotified) {
      deniedNotified = true;
      callbacks.onPermissionDenied?.();
    }
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      userDocRef(workspaceId),
      (snap) => {
        if (snap.exists()) {
          callbacks.onProfile(mapProfileData(workspaceId, snap.data()));
        }
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(membersColRef(workspaceId), where('ownerId', '==', workspaceId), limit(20)),
      (snap) => {
        callbacks.onMembers(snap.docs.map((d) => mapMemberDoc(d.id, d.data())));
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(creditCardsColRef(workspaceId), where('ownerId', '==', workspaceId), limit(30)),
      (snap) => {
        const cards: CreditCardRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              name: String(data.name),
              closingDay: Number(data.closingDay ?? 1),
              dueDay: Number(data.dueDay ?? 10),
              creditLimit: roundMoney(Number(data.creditLimit ?? 0)),
              lastFour: data.lastFour ? String(data.lastFour) : undefined,
              color: (data.color as AccentColor) ?? '#10B981',
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        callbacks.onCreditCards(cards);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(tagsColRef(workspaceId), where('ownerId', '==', workspaceId), limit(80)),
      (snap) => {
        const list: TagRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              name: String(data.name),
              normalizedName: String(data.normalizedName),
              color: (data.color as AccentColor) ?? '#38BDF8',
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        callbacks.onTags(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(txColRef(workspaceId), where('ownerId', '==', workspaceId), limit(500)),
      (snap) => {
        const list: TransactionRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            type: data.type as TxType,
            description: String(data.description),
            amount: roundMoney(Number(data.amount)),
            date: String(data.date),
            monthKey: String(data.monthKey),
            category: data.category as Category,
            method: data.method as PaymentMethod,
            status: data.status as TxStatus,
            sourcePurchaseId: data.sourcePurchaseId ? String(data.sourcePurchaseId) : undefined,
            creditCardId: data.creditCardId ? String(data.creditCardId) : undefined,
            invoiceMonth: data.invoiceMonth ? String(data.invoiceMonth) : undefined,
            tagIds: Array.isArray(data.tagIds) ? (data.tagIds as string[]) : undefined,
          };
        });
        callbacks.onTransactions(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(seriesColRef(workspaceId), where('ownerId', '==', workspaceId), limit(200)),
      (snap) => {
        const list: FinancialSeriesRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            kind: data.kind as 'fixed' | 'installment',
            type: data.type as TxType,
            description: String(data.description),
            amount: roundMoney(Number(data.amount)),
            category: data.category as Category,
            method: data.method as PaymentMethod,
            startMonth: String(data.startMonth),
            endMonth: data.endMonth ? String(data.endMonth) : undefined,
            totalInstallments:
              typeof data.totalInstallments === 'number' ? data.totalInstallments : undefined,
            dueDay: Number(data.dueDay),
            creditCardId: data.creditCardId ? String(data.creditCardId) : undefined,
            tagIds: Array.isArray(data.tagIds) ? (data.tagIds as string[]) : undefined,
          };
        });
        callbacks.onSeries(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(overridesColRef(workspaceId), where('ownerId', '==', workspaceId), limit(500)),
      (snap) => {
        const list: SeriesOverrideRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            seriesId: String(data.seriesId),
            monthKey: String(data.monthKey),
            status: data.status ? (data.status as TxStatus) : undefined,
            amountOverride:
              typeof data.amountOverride === 'number'
                ? roundMoney(data.amountOverride)
                : undefined,
            descriptionOverride: data.descriptionOverride
              ? String(data.descriptionOverride)
              : undefined,
            skipped: typeof data.skipped === 'boolean' ? data.skipped : undefined,
          };
        });
        callbacks.onOverrides(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(catalogColRef(workspaceId), where('ownerId', '==', workspaceId), limit(500)),
      (snap) => {
        const list: CatalogProductRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            name: String(data.name),
            normalizedName: String(data.normalizedName),
            sector: data.sector as Sector,
            barcode: data.barcode ? String(data.barcode) : undefined,
            isWeighed: typeof data.isWeighed === 'boolean' ? data.isWeighed : undefined,
            lastPrice: roundMoney(Number(data.lastPrice ?? 0)),
            prevPrice: roundMoney(Number(data.prevPrice ?? 0)),
            defaultUnit: (data.defaultUnit as UnitType) ?? 'Unidade',
            lastPurchasedAt: data.lastPurchasedAt ? String(data.lastPurchasedAt) : undefined,
          };
        });
        callbacks.onCatalog(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      activeCartRef(workspaceId),
      (snap) => {
        if (snap.exists()) {
          const cd = snap.data();
          callbacks.onCart(
            {
              ownerId: workspaceId,
              limitAmount: Number(cd.limitAmount ?? 350),
              items: Array.isArray(cd.items) ? (cd.items as CartItem[]) : [],
            },
            true
          );
        } else {
          callbacks.onCart(
            {
              ownerId: workspaceId,
              limitAmount: 350,
              items: [],
            },
            false
          );
        }
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(shoppingListsColRef(workspaceId), where('ownerId', '==', workspaceId), limit(50)),
      (snap) => {
        const list: ShoppingListRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            name: String(data.name),
            limitAmount:
              typeof data.limitAmount === 'number' ? Number(data.limitAmount) : undefined,
            items: Array.isArray(data.items) ? (data.items as ShoppingListItem[]) : [],
            lastUsedAt: data.lastUsedAt ? String(data.lastUsedAt) : undefined,
          };
        });
        callbacks.onShoppingLists(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(purchasesColRef(workspaceId), where('ownerId', '==', workspaceId), limit(200)),
      (snap) => {
        const list: PurchaseRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              date: String(data.date),
              monthKey: String(data.monthKey),
              totalAmount: roundMoney(Number(data.totalAmount ?? 0)),
              wholesaleSavings: roundMoney(Number(data.wholesaleSavings ?? 0)),
              itemCount: Number(data.itemCount ?? 0),
              sourceListName: data.sourceListName ? String(data.sourceListName) : undefined,
              paymentMethod: data.paymentMethod
                ? (data.paymentMethod as PaymentMethod)
                : undefined,
              creditCardId: data.creditCardId ? String(data.creditCardId) : undefined,
              invoiceMonth: data.invoiceMonth ? String(data.invoiceMonth) : undefined,
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date));
        callbacks.onPurchases(list);
      },
      handleError
    )
  );

  unsubs.push(
    onSnapshot(
      query(priceHistoryColRef(workspaceId), where('ownerId', '==', workspaceId), limit(1500)),
      (snap) => {
        const list: PriceHistoryEntry[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId),
              purchaseId: String(data.purchaseId),
              productId: data.productId ? String(data.productId) : undefined,
              productName: String(data.productName),
              barcode: data.barcode ? String(data.barcode) : undefined,
              date: String(data.date),
              monthKey: String(data.monthKey),
              unit: (data.unit as UnitType) ?? 'Unidade',
              qty: Number(data.qty ?? 1),
              unitPrice: roundMoney(Number(data.unitPrice ?? 0)),
              basePrice: roundMoney(Number(data.basePrice ?? 0)),
              subtotal: roundMoney(Number(data.subtotal ?? 0)),
              wholesaleSaved: roundMoney(Number(data.wholesaleSaved ?? 0)),
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date));
        callbacks.onPriceHistory(list);
      },
      handleError
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}
