# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants

1. **Ownership & Authentication Invariant**:
   - Every document in `/channels/{channelId}` and `/schedules/{scheduleId}` belongs strictly to the authenticated user (`userId == request.auth.uid`) whose email is verified (`request.auth.token.email_verified == true`).
2. **Schema & Key Strictness Invariant**:
   - No shadow or undocumented fields may be injected into `/channels/{channelId}` or `/schedules/{scheduleId}` during creation or update.
   - All strings must adhere to strict `.size()` boundaries matching `firebase-blueprint.json`.
3. **Immutable & Temporal Fields Invariant**:
   - `userId` and `createdAt` are strictly immutable after creation.
   - `createdAt` must equal `request.time` on creation; `updatedAt` must equal `request.time` on creation and update.
4. **Terminal State Locking Invariant**:
   - Once a scheduled slot in `/schedules/{scheduleId}` reaches `status == 'watched'`, it is locked in a terminal state and cannot be mutated further (it can only be read or deleted by its owner).
5. **Query Enforcer Invariant**:
   - All `list` operations on `/channels` and `/schedules` must verify `resource.data.userId == request.auth.uid` so unauthorized users cannot scrape other users' channel lineups or viewing schedules.

## 2. The "Dirty Dozen" Payloads

1. **Unauthenticated Write**: Creating a schedule with `request.auth == null`.
2. **Unverified Email Spoof**: Creating a channel with `email_verified == false`.
3. **Identity Spoofing (Cross-User Write)**: Creating a schedule where `userId` is set to another user's UID (`"victim_uid_999"`).
4. **Shadow Field Injection on Create**: Creating a schedule with an extra field `"isAdmin": true`.
5. **Shadow Field Injection on Update**: Updating a schedule with an unlisted key `"hacked": "yes"`.
6. **Path ID Poisoning**: Creating a document with an invalid or oversized ID containing forbidden characters.
7. **Denial-of-Wallet String Overflow**: Creating a schedule where `notes` exceeds 280 characters (e.g., 5,000-character string).
8. **Enum Violation**: Creating a channel with `category: "IllegalCategory"`.
9. **Timestamp Forgery**: Creating a schedule where `createdAt` is a client-forged past/future timestamp instead of `request.time`.
10. **Immutable Field Mutation**: Updating `userId` or `createdAt` on an existing `/schedules/{scheduleId}` document.
11. **Terminal State Bypass**: Updating `notes` or `scheduledTimeSlot` on a schedule whose existing `status` is already `'watched'`.
12. **Blanket List Scraping**: Listing `/schedules` without filtering by `resource.data.userId == request.auth.uid`.
