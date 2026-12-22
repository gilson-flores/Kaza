# Security Specification — Kaza (Shared Household Edition)

## 1. Data Invariants
1. **Household Workspace Isolation (Master Gate):** Every document under `/users/{userId}` and its subcollections (`creditCards`, `tags`, `transactions`, `series`, `seriesOverrides`, `catalog`, `carts`, `shoppingLists`, `purchases`, `priceHistory`) belongs to workspace `userId` (`ownerId == userId`). Access is strictly limited to the workspace owner (`request.auth.uid == userId`) OR an active verified member with a live membership doc at `/users/{userId}/members/{request.auth.uid}`. Deleting `/users/{userId}/members/{memberUid}` causes instant, synchronous revocation across all subcollections.
2. **Email Verification Gate:** All write operations (`create`, `update`, `delete`), all household membership checks, and all invite reads/writes require `request.auth.token.email_verified == true`.
3. **PII Isolation:** `/users/{userId}` stores zero PII. Member emails in `/users/{userId}/members/{memberUid}` are readable only by the workspace owner or active verified members. Invite emails in `/householdInvites/{inviteId}` are readable only by the invite's `ownerId` or the exact verified `invitedEmail`.
4. **Atomic Invite Acceptance (`get` / `getAfter` / `existsAfter`):** A user can only create `/users/{userId}/members/{request.auth.uid}` if a `pending` invite in `/householdInvites/{inviteId}` matches `ownerId == userId` and `invitedEmail == request.auth.token.email.lower()`, AND the same batch transitions that invite to `status: 'accepted'` with `acceptedByUid == request.auth.uid`.
5. **Terminal State Locking:** Once a `/householdInvites/{inviteId}` document reaches `status == 'revoked'`, no further updates are permitted.
6. **Tiered Identity Logic:** Only the workspace owner can delete `/users/{userId}`, update their own `activeWorkspaceId`, create/delete invites for their household, or remove other members. Active members can operate all shared finances, cards, tags, budgets, lists, catalog, and cart, or delete their own membership document to leave.
7. **Temporal Integrity & Immutability:** `createdAt == request.time` on create (immutable on update); `updatedAt == request.time` on every write; `ownerId`, `seriesId`, `kind`, `sourcePurchaseId`, `memberUid`, `inviteId`, `invitedEmail` are immutable.
8. **Zero Shadow Fields & Bounded Sizes:** Every `create` enforces `hasAll` + `hasOnly`; every `update` is wrapped by `isValid[Entity]()` and action-branched `affectedKeys().hasOnly(...)`; all strings have `.size()` bounds; IDs match `^[a-zA-Z0-9_\-]+$`.
9. **Immutable Ledgers:** `purchases`, `priceHistory`, and `members` deny `update`.
10. **Secure List Queries:** Every `allow list` explicitly evaluates `resource.data` (`existing().ownerId == userId` on workspace subcollections; `existing().ownerId == request.auth.uid || existing().invitedEmail == request.auth.token.email.lower()` on `householdInvites`).

## 2. The "Dirty Dozen+" Adversarial Payloads
1. **Cross-Tenant Read:** Uninvited User `B` attempts `get /users/A/transactions/tx1`. Expected: `PERMISSION_DENIED`.
2. **Owner Spoofing on Create:** User `A` creates `/users/A/transactions/tx2` with `{ ownerId: "userB", ... }`. Expected: `PERMISSION_DENIED`.
3. **Ghost/Shadow Field Injection:** User `A` creates a transaction including `isAdmin: true`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Write / Spoofing:** User `B` with `email_verified: false` matching `invitedEmail` attempts to read or accept `/householdInvites/inv1`. Expected: `PERMISSION_DENIED`.
5. **ID Poisoning:** User `A` attempts to create `/users/A/catalog/${"x".repeat(200)}`. Expected: `PERMISSION_DENIED`.
6. **Client Timestamp Tampering:** User `A` creates a transaction with `createdAt: "2020-01-01T00:00:00Z"`. Expected: `PERMISSION_DENIED`.
7. **Forged Membership Without Invite:** User `B` attempts to directly create `/users/A/members/userB` without a valid pending invite transitioning atomically. Expected: `PERMISSION_DENIED`.
8. **Orphaned Override:** User `A` creates `/users/A/seriesOverrides/ghost_2026-12` pointing to a nonexistent `seriesId: "ghost"`. Expected: `PERMISSION_DENIED`.
9. **Member Escalation on Owner Profile:** Active member `B` attempts to modify `activeWorkspaceId` or `delete` `/users/A`. Expected: `PERMISSION_DENIED`.
10. **Terminal Revoked Invite Resurrection:** User `A` or `B` attempts to update a `revoked` invite back to `pending` or `accepted`. Expected: `PERMISSION_DENIED`.
11. **PII Blanket Scrape on Invites:** User `C` runs `list /householdInvites` without matching `ownerId` or verified `invitedEmail`. Expected: `PERMISSION_DENIED`.
12. **Price History Ledger Tampering:** User `A` or `B` attempts `update` on `/users/A/priceHistory/ph1`. Expected: `PERMISSION_DENIED`.
13. **Revoked Member Write:** After User `A` deletes `/users/A/members/userB`, User `B` attempts to write `/users/A/carts/active`. Expected: `PERMISSION_DENIED`.
14. **Self-Invite Abuse:** User `A` attempts to create a `householdInvite` where `invitedEmail == ownerEmail`. Expected: `PERMISSION_DENIED`.
