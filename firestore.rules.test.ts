// Security Rules Verification Specification for Kaza (Shared Household)
// Execute against the Firestore Emulator with @firebase/rules-unit-testing when configured locally.

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Cross-tenant read', path: '/users/userA/transactions/tx1', actor: 'userB', op: 'get', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Owner spoofing on create', path: '/users/userA/transactions/tx2', actor: 'userA', op: 'create', payload: { ownerId: 'userB' }, expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Shadow field injection', path: '/users/userA/transactions/tx3', actor: 'userA', op: 'create', payload: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified email invite spoof', path: '/householdInvites/inv1', actor: 'userB_unverified', op: 'update', payload: { status: 'accepted' }, expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'ID poisoning (>128 chars)', path: `/users/userA/catalog/${'x'.repeat(200)}`, actor: 'userA', op: 'create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Client timestamp tampering', path: '/users/userA/transactions/tx4', actor: 'userA', op: 'create', payload: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Forged membership without pending invite', path: '/users/userA/members/userB', actor: 'userB', op: 'create', payload: { ownerId: 'userA', memberUid: 'userB', role: 'member' }, expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Orphaned override reference', path: '/users/userA/seriesOverrides/ghost_2026-12', actor: 'userA', op: 'create', payload: { seriesId: 'ghost' }, expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Member modifying owner activeWorkspaceId or deleting owner', path: '/users/userA', actor: 'userB_member', op: 'delete', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Terminal revoked invite resurrection', path: '/householdInvites/inv_revoked', actor: 'userA', op: 'update', payload: { status: 'pending' }, expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'PII blanket list on householdInvites', path: '/householdInvites', actor: 'userC', op: 'list', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Price history ledger tampering', path: '/users/userA/priceHistory/ph1', actor: 'userA', op: 'update', payload: { unitPrice: 0.01 }, expected: 'PERMISSION_DENIED' },
  { id: 13, name: 'Revoked member access to cart', path: '/users/userA/carts/active', actor: 'userB_revoked', op: 'update', expected: 'PERMISSION_DENIED' },
  { id: 14, name: 'Self-invite creation', path: '/householdInvites/inv_self', actor: 'userA', op: 'create', payload: { invitedEmail: 'usera@example.com' }, expected: 'PERMISSION_DENIED' },
] as const;
