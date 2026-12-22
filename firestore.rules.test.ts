// Security Rules Verification Specification for Kaza
// Execute against the Firestore Emulator with @firebase/rules-unit-testing when configured locally.

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Cross-tenant read', path: '/users/userA/transactions/tx1', actor: 'userB', op: 'get', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Owner spoofing on create', path: '/users/userA/transactions/tx2', actor: 'userA', op: 'create', payload: { ownerId: 'userB' }, expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Shadow field injection', path: '/users/userA/transactions/tx3', actor: 'userA', op: 'create', payload: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified email write', path: '/users/userA/carts/active', actor: 'userA_unverified', op: 'update', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'ID poisoning (>128 chars)', path: `/users/userA/catalog/${'x'.repeat(200)}`, actor: 'userA', op: 'create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Client timestamp tampering', path: '/users/userA/transactions/tx4', actor: 'userA', op: 'create', payload: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Barcode injection', path: '/users/userA/catalog/prod1', actor: 'userA', op: 'create', payload: { barcode: 'javascript:alert(1)' }, expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Orphaned override reference', path: '/users/userA/seriesOverrides/ghost_2026-12', actor: 'userA', op: 'create', payload: { seriesId: 'ghost' }, expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Mutable ownerId/createdAt on update', path: '/users/userA/shoppingLists/l1', actor: 'userA', op: 'update', payload: { ownerId: 'userB' }, expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Value poisoning on spreadsheet URL', path: '/users/userA', actor: 'userA', op: 'update', payload: { sheetsSpreadsheetUrl: 'https://evil.example/steal' }, expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Unbounded shopping list items array', path: '/users/userA/shoppingLists/l1', actor: 'userA', op: 'create', payload: { itemsCount: 500 }, expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Price history ledger tampering', path: '/users/userA/priceHistory/ph1', actor: 'userA', op: 'update', payload: { unitPrice: 0.01 }, expected: 'PERMISSION_DENIED' },
] as const;
