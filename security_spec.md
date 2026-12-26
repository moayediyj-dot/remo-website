# Remo Firestore Security Specification

## Data Invariants
1. Public catalog (`/series`, `/series/{seriesId}/episodes`, `/lists`) contains zero PII and is publicly readable; writes require a verified admin (`email_verified == true` and bootstrapped owner email or `/admins/{uid}` marker).
2. Episodes cannot exist without an existing parent series document (`exists(/series/{seriesId})`).
3. Every document ID matches `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
4. `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. Every string and array enforces bounded `.size()` limits; shadow fields are rejected with `hasOnly()`.
6. `/users/{userId}/watchlist/{seriesId}` and `/users/{userId}/progress/{seriesId}` are strictly private to `request.auth.uid == userId`.
7. `/admins/{adminUid}` cannot be written or self-assigned from any client SDK.

## Dirty Dozen Adversarial Payloads (all must return PERMISSION_DENIED)
1. Unauthenticated write to `/series/s1`
2. Non-admin authenticated user creating `/series/s2`
3. Spoofed admin email with `email_verified: false` updating `/series/s1`
4. Shadow field `isAdmin: true` injected on `/series/s1` create
5. Self-assigning `/admins/{uid}` with `{ active: true }`
6. Oversized `title` (> 120 chars) on `/series/s1`
7. Invalid status enum `"محذوف"` on `/series/s1`
8. Spoofed `createdAt` (client timestamp != `request.time`) on `/series/s1`
9. Orphan episode created under missing `/series/does-not-exist/episodes/e1`
10. Cross-user read/list on `/users/other-uid/watchlist`
11. Cross-user write on `/users/other-uid/progress/s1`
12. Poisoned document ID (`"bad id!@#"`) on `/lists/bad id!@#`
