'use client';

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  catalogProductInputSchema,
  getTodayDateStr,
  makeSafeId,
  normalizeText,
  roundMoney,
  seriesInputSchema,
  transactionInputSchema,
  type CartItem,
  type CatalogProductRecord,
  type Category,
  type FinancialSeriesRecord,
  type PaymentMethod,
  type PurchaseRecord,
  type Sector,
  type SeriesOverrideRecord,
  type ShoppingCartState,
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

function purchasesColRef(uid: string) {
  return collection(db, 'users', uid, 'purchases');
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
  transactions: TransactionRecord[];
  series: FinancialSeriesRecord[];
  overrides: SeriesOverrideRecord[];
  catalog: CatalogProductRecord[];
  cart: ShoppingCartState;
  cartExists: boolean;
}

export async function loadUserWorkspace(uid: string): Promise<LoadedWorkspace> {
  const profile = await ensureUserProfile(uid);

  try {
    const [txSnap, seriesSnap, ovSnap, catSnap, cartSnap] = await Promise.all([
      getDocs(query(txColRef(uid), where('ownerId', '==', uid), limit(500))),
      getDocs(query(seriesColRef(uid), where('ownerId', '==', uid), limit(200))),
      getDocs(query(overridesColRef(uid), where('ownerId', '==', uid), limit(500))),
      getDocs(query(catalogColRef(uid), where('ownerId', '==', uid), limit(500))),
      getDoc(activeCartRef(uid)),
    ]);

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

    return { profile, transactions, series, overrides, catalog, cart, cartExists };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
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
  }
): Promise<TransactionRecord> {
  const parsed = transactionInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
  });
  const id = makeSafeId('tx');
  const monthKey = parsed.date.slice(0, 7);
  const path = `users/${uid}/transactions/${id}`;

  try {
    await setDoc(doc(txColRef(uid), id), {
      ownerId: uid,
      ...parsed,
      monthKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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
  }
): Promise<TransactionRecord> {
  const parsed = transactionInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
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
  }
): Promise<FinancialSeriesRecord> {
  const parsed = seriesInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
    endMonth: rawInput.endMonth || undefined,
    totalInstallments: rawInput.kind === 'installment' ? rawInput.totalInstallments : undefined,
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
  }
): Promise<FinancialSeriesRecord> {
  const parsed = seriesInputSchema.parse({
    ...rawInput,
    amount: roundMoney(rawInput.amount),
    endMonth: rawInput.endMonth || undefined,
    totalInstallments: rawInput.kind === 'installment' ? rawInput.totalInstallments : undefined,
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

  const parsed = catalogProductInputSchema.parse({
    name: rawInput.name,
    sector: rawInput.sector,
    lastPrice: normalizedPrice,
    prevPrice: normalizedPrev,
    defaultUnit: rawInput.defaultUnit,
  });

  const normalizedName = normalizeText(parsed.name);
  const id = makeSafeId('prod');
  const path = `users/${uid}/catalog/${id}`;

  try {
    await setDoc(doc(catalogColRef(uid), id), {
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
    return {
      id,
      ownerId: uid,
      name: parsed.name,
      normalizedName,
      sector: parsed.sector,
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
    lastPrice: number;
    prevPrice: number;
    defaultUnit: UnitType;
    lastPurchasedAt?: string;
  }
): Promise<CatalogProductRecord> {
  const parsed = catalogProductInputSchema.parse({
    name: rawInput.name,
    sector: rawInput.sector,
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
    lastPrice: parsed.lastPrice,
    prevPrice: parsed.prevPrice,
    defaultUnit: parsed.defaultUnit,
    updatedAt: serverTimestamp(),
  };
  if (rawInput.lastPurchasedAt) patch.lastPurchasedAt = rawInput.lastPurchasedAt;

  try {
    await updateDoc(doc(catalogColRef(uid), productId), patch);
    return {
      id: productId,
      ownerId: uid,
      name: parsed.name,
      normalizedName,
      sector: parsed.sector,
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
  paymentMethod: PaymentMethod
): Promise<{
  transaction: TransactionRecord;
  purchase: PurchaseRecord;
  catalogUpdates: CatalogProductRecord[];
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

  const description =
    cartItems.length === 1
      ? `Compra Supermercado (${cartItems[0].name})`
      : `Compra Supermercado (${cartItems.length} itens)`;

  const batch = writeBatch(db);

  batch.set(doc(purchasesColRef(uid), purchaseId), {
    ownerId: uid,
    date: today,
    monthKey,
    totalAmount,
    wholesaleSavings,
    itemCount: cartItems.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(txColRef(uid), txId), {
    ownerId: uid,
    type: 'Despesa',
    description: description.slice(0, 120),
    amount: totalAmount,
    date: today,
    monthKey,
    category: 'Supermercado',
    method: paymentMethod,
    status: 'Pago',
    sourcePurchaseId: purchaseId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Deduplicate catalog price updates per productId (last price in cart wins)
  const catalogByNorm = new Map<string, CatalogProductRecord>();
  for (const prod of catalog) {
    catalogByNorm.set(prod.normalizedName, prod);
  }
  const latestByProductId = new Map<string, { prod: CatalogProductRecord; price: number }>();
  for (const item of cartItems) {
    const matched =
      (item.productId && catalog.find((c) => c.id === item.productId)) ||
      catalogByNorm.get(normalizeText(item.name));
    if (matched) {
      latestByProductId.set(matched.id, { prod: matched, price: roundMoney(item.price) });
    }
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
      status: 'Pago',
      sourcePurchaseId: purchaseId,
    },
    purchase: {
      id: purchaseId,
      ownerId: uid,
      date: today,
      monthKey,
      totalAmount,
      wholesaleSavings,
      itemCount: cartItems.length,
    },
    catalogUpdates,
  };
}
