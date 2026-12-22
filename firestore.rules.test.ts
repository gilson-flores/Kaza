// Security Rules Verification Specification for Casa & Atacarejo
// Run with @firebase/rules-unit-testing when a local Firestore emulator is available.

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Cross-tenant read', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Owner spoofing on create', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Ghost field injection (isAdmin)', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified email write', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Document ID poisoning (>128 chars)', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Client timestamp tampering (createdAt)', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Negative amount injection', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Orphaned seriesOverride creation', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Mutating immutable ownerId or createdAt', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Value poisoning on allowed update field', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Unbounded cart items array (>150)', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Immutable purchase ledger update', expected: 'PERMISSION_DENIED' },
] as const;

export function buildInvalidPayloads(uid: string) {
  return {
    spoofedOwner: {
      ownerId: `${uid}_other`,
      type: 'Despesa',
      description: 'Teste',
      amount: 10,
      date: '2026-12-21',
      monthKey: '2026-12',
      category: 'Outros',
      method: 'Pix',
      status: 'Pago',
    },
    ghostField: {
      ownerId: uid,
      type: 'Despesa',
      description: 'Teste',
      amount: 10,
      date: '2026-12-21',
      monthKey: '2026-12',
      category: 'Outros',
      method: 'Pix',
      status: 'Pago',
      isAdmin: true,
    },
    negativeAmount: {
      ownerId: uid,
      type: 'Despesa',
      description: 'Teste',
      amount: -50,
      date: '2026-12-21',
      monthKey: '2026-12',
      category: 'Outros',
      method: 'Pix',
      status: 'Pago',
    },
    unboundedCart: {
      ownerId: uid,
      limitAmount: 350,
      items: Array.from({ length: 151 }, (_, i) => ({ id: String(i), name: 'Item', price: 1, qty: 1, unit: 'Unidade', checked: true, wholesaleSaved: 0 })),
    },
  };
}
