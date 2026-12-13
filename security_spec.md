# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`holdings`, `watchlist`, `alerts`, `alertEvents`) can only be read, created, updated, or deleted by the authenticated, email-verified user whose `request.auth.uid == userId` and `data.ownerId == request.auth.uid` (or `data.uid == request.auth.uid`).
2. **No Shadow Fields**: All document creates and updates enforce `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)` to block arbitrary extra properties.
3. **Immutable Ownership & Timestamps**: `ownerId`, `uid`, `createdAt`, `addedAt`, and `triggeredAt` cannot change after creation, and creation/update timestamps must equal `request.time`.
4. **Numeric & String Bounds**: All strings have explicit `.size()` caps; `shares` and `avgCost` must be strictly positive numbers; `symbol` must match `^[A-Z0-9.\\-^=]+$`.
5. **No Blanket Reads or User Enumeration**: `/users` cannot be listed (`allow list: if false`); subcollection `allow list` rules explicitly validate `isOwner(userId)` and `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read/write to `/users/u1/holdings/h1` -> `PERMISSION_DENIED`
2. Unverified email user creating holding -> `PERMISSION_DENIED`
3. Cross-user access (`uid: u2` reading `/users/u1/holdings/h1`) -> `PERMISSION_DENIED`
4. Identity spoofing (`uid: u1` creating holding with `ownerId: u2`) -> `PERMISSION_DENIED`
5. Shadow field injection (`isAdmin: true` on `UserProfile` create) -> `PERMISSION_DENIED`
6. Negative shares (`shares: -10` on `PortfolioHolding`) -> `PERMISSION_DENIED`
7. Oversized ID / resource poisoning (`holdingId` > 128 chars or invalid chars) -> `PERMISSION_DENIED`
8. Spoofed `createdAt` timestamp (client timestamp instead of `request.time`) -> `PERMISSION_DENIED`
9. Mutating immutable `ownerId` on `PortfolioHolding` update -> `PERMISSION_DENIED`
10. Invalid alert condition enum (`condition: 'DROP_ALL'`) -> `PERMISSION_DENIED`
11. Unbounded notes string (`notes.size() > 240`) -> `PERMISSION_DENIED`
12. Listing `/users` collection -> `PERMISSION_DENIED`
