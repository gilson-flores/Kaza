# Security Specification — Kaza

## 1. Data Invariants
1. **Strict Ownership Isolation:** Every document under `/users/{userId}` and its subcollections (`transactions`, `series`, `seriesOverrides`, `catalog`, `carts`, `shoppingLists`, `purchases`, `priceHistory`) MUST belong to `request.auth.uid == userId` AND have `ownerId == request.auth.uid`.
2. **Email Verification Gate:** All write operations (`create`, `update`, `delete`) require `request.auth.token.email_verified == true`.
3. **No PII Storage:** Email, phone, and address are never persisted in Firestore; authentication profile data stays exclusively in Firebase Auth.
4. **Master Gate Parent Sync:** Subcollection writes (`create`, `update`, `delete`) verify that the parent `/users/{userId}` document exists (`exists(...)`) and belongs to `request.auth.uid`. `seriesOverrides` creation additionally verifies the referenced `seriesId` exists under `/users/{userId}/series/{seriesId}`.
5. **Temporal Integrity:** `createdAt` MUST equal `request.time` on `create` and remain immutable on `update`; `updatedAt` MUST equal `request.time` on every `create` and `update`.
6. **Immutable Ownership & Source References:** `ownerId`, `createdAt`, `seriesId` (on overrides), `kind` (on series), and `sourcePurchaseId` (on transactions) cannot be mutated after creation.
7. **Zero Shadow Fields:** Every `create` verifies both `hasAll([...])` and `hasOnly([...])`; every `update` uses action-branched `affectedKeys().hasOnly([...])` wrapped by the entity's `isValid[Entity]()` validator.
8. **Bounded Sizes & Numeric Safety:** All strings enforce explicit `.size()` bounds; IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars); barcodes match `^[0-9]{4,20}$`; `sheetsSpreadsheetUrl` is restricted to `https://docs.google.com/spreadsheets/...`; amounts are finite positive/non-negative numbers with safe ceilings; `carts.items` and `shoppingLists.items` are bounded to `<= 150` items; `categoryBudgets` map is bounded to `<= 12` entries.
9. **Immutable Ledgers:** `purchases/{purchaseId}` and `priceHistory/{entryId}` entries are append-only (`update` denied) so finalized market checkouts and price evolution points cannot be forged after the fact.
10. **Secure List Queries:** Every `allow list` explicitly checks `resource.data.ownerId == request.auth.uid` on the bound path owner (`isOwner(userId)`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Read:** User `B` attempts `get /users/A/transactions/tx1`. Expected: `PERMISSION_DENIED`.
2. **Owner Spoofing on Create:** User `A` creates `/users/A/transactions/tx2` with `{ ownerId: "userB", ... }`. Expected: `PERMISSION_DENIED`.
3. **Ghost/Shadow Field Injection:** User `A` creates a transaction including `isAdmin: true`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Write:** User `A` with `email_verified: false` attempts to update `/users/A/carts/active`. Expected: `PERMISSION_DENIED`.
5. **ID Poisoning:** User `A` attempts to create `/users/A/catalog/${"x".repeat(200)}`. Expected: `PERMISSION_DENIED`.
6. **Client Timestamp Tampering:** User `A` creates a transaction with `createdAt: "2020-01-01T00:00:00Z"`. Expected: `PERMISSION_DENIED`.
7. **Barcode Injection:** User `A` creates a catalog product with `barcode: "javascript:alert(1)"`. Expected: `PERMISSION_DENIED`.
8. **Orphaned Override:** User `A` creates `/users/A/seriesOverrides/ghost_2026-12` pointing to a nonexistent `seriesId: "ghost"`. Expected: `PERMISSION_DENIED`.
9. **Mutable CreatedAt / OwnerId Update:** User `A` updates an existing shopping list trying to alter `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
10. **Value Poisoning on Spreadsheet URL:** User `A` updates `sheetsSpreadsheetUrl: "https://evil.example/steal"`. Expected: `PERMISSION_DENIED`.
11. **Unbounded List Array Attack:** User `A` writes `shoppingLists/l1` with `items` containing 500 elements. Expected: `PERMISSION_DENIED`.
12. **Price History Ledger Tampering:** User `A` attempts `update` on `/users/A/priceHistory/ph1`. Expected: `PERMISSION_DENIED`.

## 3. Red Team Audit Summary
- **Identity Spoofing:** Blocked by `isVerifiedOwner(userId)` + `data.ownerId == request.auth.uid` + immutability check on update.
- **State Shortcutting / Enum Poisoning:** Blocked by strict enum allowlists for `type`, `category`, `method`, `status`, `kind`, `sector`, `defaultUnit`, `unit`, `paymentMethod`.
- **Resource Poisoning:** Blocked by `isValidId()`, `.size()` checks on every string, map size cap on `categoryBudgets`, and list size cap on `carts.items` & `shoppingLists.items`.
- **Query Trust:** All `allow list` rules check `isOwner(userId) && resource.data.ownerId == request.auth.uid`.
- **Immutable Price Evolution:** Completed `purchases` and `priceHistory` records enforce `ownerId` + strict schema + `request.time` and deny subsequent mutation.
