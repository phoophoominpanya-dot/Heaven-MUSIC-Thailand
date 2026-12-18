# Heaven Music Security Specification (Payload-First TDD)

## Scope & Ownership Model
All persistent cloud data is strictly user-owned under `/users/{userId}` where `request.auth.uid == userId`.
No cross-user PII exposure is permitted. A benign read-only `/test/connection` health check document is exposed for `getDocFromServer` startup verification.

## Collections & Access Matrix
- `/test/connection`: Read allowed (`allow get`), write denied (`allow write: if false`).
- `/users/{userId}`: Owner-only `get`, `create`, `update`, `delete` (`request.auth.uid == userId`). `list` is denied to prevent enumeration.
- `/users/{userId}/playlists/{playlistId}`: Owner-only `list`, `get`, `create`, `update`, `delete`. Enforces bounded `id`, `name` (`<= 120`), `isPinned` (`bool`), `trackCount` (`0..500`), `tracksJson` (`<= 150000` bytes), `createdAt` (`int`), and server `updatedAt == request.time`.
- `/users/{userId}/favorites/{trackKey}`: Owner-only `list`, `get`, `create`, `update`, `delete`. Enforces bounded `id`, `title`, `artist`, `source`, `fallbackQuery`, optional `album`/`artwork`/`duration`/`explicit`, and server `updatedAt == request.time`.
- `/users/{userId}/searchHistory/{entryId}`: Owner-only `list`, `get`, `create`, `update`, `delete`. Enforces bounded `id == entryId`, `query` (`1..120`), `updatedAtMs` (`> 0`), and server `updatedAt == request.time`.
- `/users/{userId}/devices/{deviceId}`: Owner-only `list`, `get`, `create`, `update`, `delete`. Enforces bounded `deviceId == deviceId` path match, `name`, `platform`, `browser`, and server `lastActiveAt == request.time`.

## Negative Cases Covered
1. Unauthenticated read/write to any `/users/**` document -> DENIED.
2. User B attempting to read or write User A's profile, playlists, favorites, or devices -> DENIED.
3. Listing `/users` root collection -> DENIED.
4. Writing oversized `tracksJson` (> 150,000 chars) or forged `uid` mismatch -> DENIED.
5. Client spoofing past/future `updatedAt` instead of `request.time` -> DENIED.
6. Unexpected extra keys on any write -> DENIED (`hasOnly`).
