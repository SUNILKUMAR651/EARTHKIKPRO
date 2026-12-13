# Earthpuls Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path under `/databases/{database}/documents` is unconditionally denied (`allow read, write: if false`).
2. **Verified Identity Only**: All client reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Strict Ownership**: Every document in `userPreferences`, `workspaceSync`, and `exportHistory` must carry `ownerId == request.auth.uid` on create, and `ownerId` is immutable on update.
4. **No Privilege Escalation**: Clients can never write to `/admins/{uid}` (except bootstrapped super admins), and users cannot inject arbitrary role/admin shadow fields into any collection.
5. **Server Timestamps**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update.
6. **Terminal State Locking**: Once a `workspaceSync` document enters terminal status `'archived'`, standard owners cannot mutate it (only admins may override).
7. **Bounded Sizes & ID Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string field enforces explicit `.size()` boundaries matching `firebase-blueprint.json`.
8. **Secure List Queries**: Every `allow list` rule evaluates `resource.data.ownerId == request.auth.uid || isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Read** on `/userPreferences/uid_1` -> Denied (`request.auth == null`).
2. **Unverified Email Admin Spoof**: `email == 'sunilkumar8433256@gmail.com'` with `email_verified: false` reading `/admins/uid_1` -> Denied.
3. **Cross-User Preferences Read**: `uid_2` reading `/userPreferences/uid_1` -> Denied.
4. **Shadow Field Injection**: Create `/userPreferences/uid_1` including extra field `isAdmin: true` -> Denied by `keys().hasOnly(...)`.
5. **Owner Spoofing**: `uid_2` creating `/workspaceSync/sync_1` with `ownerId: 'uid_1'` -> Denied by `data.ownerId == request.auth.uid`.
6. **Client-Forged Timestamp**: Create `/exportHistory/exp_1` with `createdAt` != `request.time` -> Denied.
7. **Immutable Field Tampering**: Update `/workspaceSync/sync_1` changing `batchId` or `createdAt` -> Denied by `affectedKeys().hasOnly(...)` + immutability check.
8. **Terminal State Bypass**: Owner updating `/workspaceSync/sync_1` after `existing().status == 'archived'` -> Denied.
9. **ID Poisoning**: Creating `/workspaceSync/bad$id/../../../x` or a 200-char ID -> Denied by `isValidId(docId)`.
10. **Denial-of-Wallet Oversized String**: Creating `/workspaceSync/sync_2` with `title` of 5,000 characters -> Denied by `title.size() <= 160`.
11. **Value Poisoning on Allowed Key**: Updating `/userPreferences/uid_1` with `theme: 'neon_hack'` -> Denied by `isValidUserPreferences(incoming())`.
12. **Blanket List Scrape**: `uid_2` listing `/workspaceSync` without scoping to `ownerId == 'uid_2'` -> Denied by `resource.data.ownerId == request.auth.uid`.
