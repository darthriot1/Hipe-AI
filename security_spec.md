# Hipe AI Memory System — Security Specification

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read, created, or updated by the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. A `MemoryItem` at `/users/{userId}/memories/{memoryId}` must always belong to the owner (`ownerId == request.auth.uid`), have valid category enum (`preference`, `identity`, `project`, `goal`, `fact`), non-empty `content` (`<= 500` chars), and valid server timestamps.
3. A `ChatSession` at `/users/{userId}/sessions/{sessionId}` must always belong to the owner (`ownerId == request.auth.uid`), enforce valid vibe mode and title length (`1..120` chars), and lock `ownerId` and `createdAt` against mutation.
4. A `ChatMessage` at `/users/{userId}/sessions/{sessionId}/messages/{messageId}` cannot exist without an existing parent `ChatSession` at `/users/{userId}/sessions/{sessionId}`, must belong to the owner (`ownerId == request.auth.uid`), and enforces a `50000` char cap on `content` and `<= 20` item cap on `citations`.

## 2. Adversarial Payloads Tested ("Dirty Dozen")
1. **Cross-Tenant Profile Read**: User B attempts `get` on `/users/userA`. Must fail (`isOwner` check).
2. **Unverified Email Write**: User A with `email_verified: false` attempts `create` on `/users/userA`. Must fail (`isVerified()` check).
3. **Shadow Field Injection on Profile**: User A sends `{ ..., isAdmin: true }` in `create` on `/users/userA`. Must fail (`keys().hasOnly(...)`).
4. **Identity Spoofing on Memory**: User A sends `{ ownerId: "userB", ... }` to `/users/userA/memories/mem1`. Must fail (`data.ownerId == request.auth.uid`).
5. **Oversized Memory Content (DoW)**: User A sends a 10,000-character `content` string to `/users/userA/memories/mem1`. Must fail (`content.size() <= 500`).
6. **Invalid Memory Category**: User A sends `category: "system_override"` to `/users/userA/memories/mem1`. Must fail (enum check).
7. **ID Poisoning**: User A writes to `/users/userA/memories/${'a'.repeat(300)}`. Must fail (`isValidId` check `size() <= 128`).
8. **Backdated Timestamp Forgery**: User A sends `createdAt: Timestamp(2020-01-01)` instead of `request.time`. Must fail (`createdAt == request.time`).
9. **Immutable Owner Mutation**: User A attempts `update` changing `ownerId` on `/users/userA/sessions/s1`. Must fail (`affectedKeys().hasOnly(...)` + `incoming().ownerId == existing().ownerId`).
10. **Orphaned Message Write**: User A creates `/users/userA/sessions/nonexistent/messages/m1`. Must fail (`exists(...)` parent session check).
11. **Unbounded Citations Array**: User A writes `citations` with 50 items on a message. Must fail (`citations.size() <= 20`).
12. **Blanket Collection Scraping**: User B attempts `list` on `/users/userA/memories`. Must fail (`isOwner(userId) && resource.data.ownerId == request.auth.uid`).
