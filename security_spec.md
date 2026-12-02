# Firestore Security Specification — LedgerCart

## 1. Data Invariants
1. **Store Ownership & Membership Integrity**: Every sub-resource under `/stores/{storeId}` (`branches`, `products`, `sales`, `movements`, `alerts`, `staff`, `invites`) MUST reference an existing parent `/stores/{storeId}` document and mirror the parent's `ownerId`.
2. **PII Isolation & Zero-PII Staff Lookup**: User emails, TOTP MFA secrets, and backup recovery codes live strictly inside `/users/{userId}/private/{docId}` and are readable/writable ONLY by `userId`. `/staffDirectory/{emailHash}` stores only SHA-256 digests (`emailHash`, `nameHash`), never plaintext PII, and strictly forbids `list` queries.
3. **Owner-Only Staff Creation & RBAC Non-Escalation**: ONLY a verified store owner (`ownerId == request.auth.uid`) can create, appoint, or modify `staff`, `invites`, or `staffDirectory` entries. Neither managers nor cashiers can create staff/user accounts or elevate roles. Cashiers can only record `sale_out` checkouts and view receipts; managers can manage inventory, stock history, branches, and void sales, but cannot create/modify staff or store ownership.
4. **Immutable Audit Trail**: `movements` (Goods In / Goods Out) are append-only (`update` and `delete` forbidden for non-admins). Completed `sales` cannot be altered except via manager/owner `voided` status transition.
5. **Temporal & Identity Integrity**: Every `create` MUST bind `createdAt == request.time`, and every `update` MUST bind `updatedAt == request.time` with `createdAt` and `ownerId` immutable.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: Signed-in user with `email_verified: false` attempts to create a store. -> `PERMISSION_DENIED`
2. **Owner Hijacking on Create**: User A attempts to create a store with `ownerId: "userB"`. -> `PERMISSION_DENIED`
3. **Shadow Field Injection (Ghost Field)**: User creates a product including an unexpected `"isVerified": true` field. -> `PERMISSION_DENIED`
4. **Oversized ID Poisoning**: User attempts to write `/stores/{storeId}/products/{1500_char_id}`. -> `PERMISSION_DENIED`
5. **PII Cross-User Read**: User A attempts `get` on `/users/userB/private/security`. -> `PERMISSION_DENIED`
6. **Blanket List Scraping**: User A attempts `list` on `/stores/{storeB}/products` or `/staffDirectory`. -> `PERMISSION_DENIED`
7. **Manager / Cashier Account Creation Attempt**: Manager or Cashier attempts to create `/stores/{storeId}/invites/{id}` or `/stores/{storeId}/staff/{uid}` or `/staffDirectory/{hash}`. -> `PERMISSION_DENIED`
8. **Client Timestamp Forgery**: User attempts to create a `Sale` with a backdated client timestamp instead of `request.time`. -> `PERMISSION_DENIED`
9. **Immutable Field Mutation**: Manager attempts to update `ownerId` or `storeId` on an existing `Product`. -> `PERMISSION_DENIED`
10. **Cashier Product Deletion / Price Tampering**: Cashier attempts to `delete` a `Product`, record `goods_in`, or update `costPrice` / `sellingPrice`. -> `PERMISSION_DENIED`
11. **Terminal State Bypass on Voided Sale**: Manager attempts to update `totalAmount` on a `voided` sale. -> `PERMISSION_DENIED`
12. **Unbounded Array / Invalid Type**: User submits `items: []` (empty) or `memberUids` with 25 elements or string `stockQty`. -> `PERMISSION_DENIED`
