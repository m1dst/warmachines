# Feature Specification: Player Identity, Credentials and Sessions

**Feature Branch**: `004-player-identity-credentials-and-sessions`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "First-upload callsign registration (open/allowlist/closed), one-time high-entropy access key shown once, sign-in on other devices with callsign + key (never silently issue a new key), secure sessions with expiry, logout and logout-all, key rotation, organiser-approved recovery, organiser-managed aliases, rate limits, cross-site request protection, security headers, no secret logging, and privacy (export, deletion, retention). Source: WAR_MACHINES_SPEC.md §8, §10, §14."

## Clarifications

### Session 2026-11-27

- Q: How is the access key verifier computed — slow KDF, pepper, or plain hash? → A: SHA-256 with a domain-separation prefix, no pepper and no slow KDF: 130-bit random keys make offline guessing infeasible, a slow KDF would break the 10 ms CPU limit, and a pepper would make backup restore into a new environment fragile (ADR-0004). (C-11)
- Q: How long does a session last and how are sessions revoked? → A: 30 days absolute; logout-all is available; key rotation revokes all other sessions. (C-12)
- Q: How long is a recovery code valid and who issues it? → A: 72 hours, single use; issued only by the organiser tooling; issuing revokes all of the player's sessions. (C-13)
- Q: What does processing a deletion request remove? → A: The organiser processes it; credentials, sessions, QSOs, imports and aliases are deleted; the player record is anonymised (callsign replaced by `DELETED-<id>`, which frees the callsign); completed games' final standings are retained and shown as "Deleted player". (C-14)
- Q: Who can see leaderboards? → A: A club setting: `public` (default) or `members` (any signed-in player). Enforcement is owned by 006-leaderboards-history-and-game-lifecycle; this feature stores the setting and discloses it in the privacy notice. (C-16)
- Q: What is the default registration mode? → A: `open`; the organiser can switch to `allowlist` or `closed` with organiser tooling. (C-17)
- Q: Does key rotation require the current key? → A: Yes. A signed-in player must re-enter the current access key to rotate it, so a stolen session alone cannot lock the owner out; a player who has lost the key uses organiser recovery.
- Q: Does issuing a recovery code invalidate the existing access key immediately? → A: No. Issuing revokes sessions and supersedes earlier unused codes; the existing key stays valid until the code is redeemed, so a mistaken issuance never locks out a player who still has the key. Redemption revokes the old key.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Claim my callsign on first upload (Priority: P1)

A club member who has never played enters their callsign, (optionally) passes a human-verification challenge, and is registered. The system issues a private access key exactly once, asks the member to save it, and signs them in so their first log upload can continue straight away.

**Why this priority**: Nothing else in the game works without an identity; this is the entry point for every player.

**Independent Test**: Against an empty installation in `open` mode, register `G4ABC`; confirm a key in the documented format is returned once, a signed-in session exists, the principal query reports `G4ABC`, and the stored data contains no plaintext key.

**Acceptance Scenarios**:

1. **Given** registration mode `open` and no player `G4ABC`, **When** a visitor registers `g4abc`, **Then** a player `G4ABC` is created, a one-time access key is returned, the visitor is signed in, and a later principal query never returns the key again.
2. **Given** player `G4ABC` exists, **When** anyone registers `G4ABC` (or `EA8/G4ABC/P`, which normalises to `G4ABC`), **Then** registration is refused as "callsign taken" and no key or session is issued.
3. **Given** 50 simultaneous registrations of the same unused callsign, **When** they complete, **Then** exactly one succeeds and 49 are refused as "callsign taken".
4. **Given** mode `allowlist` and `M0XYZ` not on the list, **When** `M0XYZ` registers, **Then** registration is refused as "not on the allowlist"; **Given** `M0XYZ` is added, **Then** registration succeeds.
5. **Given** mode `closed`, **When** anyone registers, **Then** registration is refused as "registration closed".
6. **Given** human verification is configured, **When** registration is submitted with a missing or failed challenge, **Then** no account is created and the failure is reported.
7. **Given** a just-registered player whose first upload failed, **When** they return to the upload page in the same browser, **Then** they are still signed in and can resume without re-registering.

---

### User Story 2 - Sign in on another device with callsign and key (Priority: P1)

A returning player on a new phone or computer signs in with their callsign and saved access key and continues uploading.

**Why this priority**: Members upload from home and portable stations; without multi-device sign-in, every second device would be locked out.

**Independent Test**: Register `G4ABC`, discard the session, sign in with the key in several formats (lower case, spaces, no hyphens), and confirm each creates a session; confirm a wrong key or unknown callsign returns the same generic failure and never issues a key.

**Acceptance Scenarios**:

1. **Given** `G4ABC` with key K, **When** signing in with `g4abc` and K typed in lower case with spaces, **Then** sign-in succeeds and a new session starts; existing sessions on other devices remain valid.
2. **Given** an unknown callsign or a wrong key, **When** signing in, **Then** the same "invalid callsign or key" failure is returned and no account, key or session is created.
3. **Given** `G4ABC` is suspended, **When** signing in with the correct key, **Then** sign-in is refused as "account suspended".
4. **Given** 10 failed sign-in attempts from one network address within 15 minutes, **When** an 11th attempt is made, **Then** it is refused as rate-limited with a retry time, even if the key is correct.

---

### User Story 3 - Manage my sessions and key (Priority: P2)

A signed-in player signs out of this device, signs out everywhere (e.g. after using a club PC), or rotates their key because it may have been seen.

**Why this priority**: Protects accounts after shared-device use or key exposure; not needed for first play.

**Independent Test**: Create three sessions for one player; sign out one, then sign out all, then rotate the key; after each step confirm exactly the expected sessions are rejected on their next request and the old key no longer signs in.

**Acceptance Scenarios**:

1. **Given** sessions A and B, **When** the player signs out on A, **Then** A is rejected on its next request and B still works.
2. **Given** sessions A, B and C, **When** the player chooses "sign out everywhere" on A, **Then** A, B and C are all rejected on their next request.
3. **Given** sessions A and B and key K1, **When** the player rotates the key on A by re-entering K1, **Then** a new key K2 is shown once, K1 no longer signs in, B is revoked, and A stays signed in.
4. **Given** a session older than 30 days, **When** it is used, **Then** it is treated as signed out with reason "expired".

---

### User Story 4 - Recover a lost key with organiser approval (Priority: P2)

A player who lost their key contacts the club organiser, who issues a one-time recovery code. The player redeems it with their callsign and receives a new key. Their QSOs, scores and callsign are untouched, and the callsign is never opened for anyone else to claim.

**Why this priority**: Lost keys are inevitable; recovery must not create an account-takeover path.

**Independent Test**: Give `G4ABC` QSOs and a score; issue a recovery code; confirm all sessions are revoked; redeem it; confirm a new key works, the old key fails, the code cannot be reused, and QSOs/scores are identical before and after.

**Acceptance Scenarios**:

1. **Given** `G4ABC` with sessions, **When** the organiser issues a recovery code, **Then** all `G4ABC` sessions are revoked, the code is shown to the organiser once, and it expires 72 hours later.
2. **Given** a valid code, **When** the player redeems it with callsign `G4ABC`, **Then** a new key is shown once, the old key is revoked, the player is signed in, and QSOs, results and aliases are unchanged.
3. **Given** a used, expired, superseded or wrong code, **When** redeemed, **Then** a generic "recovery code invalid" failure is returned without saying which.
4. **Given** the organiser revokes a player's credentials, **When** anyone tries to register that callsign, **Then** registration is refused as "callsign taken".

---

### User Story 5 - Control my personal data (Priority: P3)

A player downloads all data held about them, or asks for their account to be deleted. The organiser processes deletion; the callsign is freed and past final standings stay intact as "Deleted player".

**Why this priority**: Required for privacy obligations, but rarely used during a trial.

**Independent Test**: Export `G4ABC`'s data and compare it with stored records; request deletion; run the organiser's deletion processing; confirm credentials, sessions, QSOs, imports and aliases are gone, the callsign can be registered again, and a completed game's standings are unchanged except for the display name.

**Acceptance Scenarios**:

1. **Given** a signed-in player, **When** they request an export, **Then** they receive a machine-readable file with their profile, aliases, session metadata, imports, QSOs and game results, and no verifiers, hashes or other players' data.
2. **Given** a signed-in player, **When** they request deletion and confirm by typing their callsign, **Then** the request is recorded and shown as pending; nothing is deleted until the organiser processes it.
3. **Given** a pending deletion processed by the organiser, **When** a completed game's leaderboard is viewed, **Then** the player's final row is shown as "Deleted player" with unchanged rank and points, and non-completed games no longer list them.

---

### User Story 6 - Organiser controls registration and aliases (Priority: P3)

The organiser switches registration between open, allowlist and closed, maintains the allowlist, approves or revokes a player's alias callsigns (e.g. contest calls), and suspends abusive accounts — all with organiser tooling, without any public admin page.

**Why this priority**: Needed to run a trusted club trial; defaults work without it.

**Independent Test**: Using organiser tooling, set mode `allowlist`, add a callsign, approve alias `GB4WM` for `G4ABC`, try approving `GB4WM` for another player (refused), and suspend a player (sessions revoked, sign-in refused).

**Acceptance Scenarios**:

1. **Given** alias `GB4WM` approved for `G4ABC`, **When** the organiser approves `GB4WM` for `M0XYZ`, **Then** it is refused because aliases are unique across all players and primary callsigns.
2. **Given** alias `GB4WM` approved for `G4ABC`, **When** someone registers `GB4WM`, **Then** registration is refused as "callsign taken".
3. **Given** a player is suspended, **Then** all their sessions are revoked immediately and sign-in is refused until reinstated; their data is preserved.

---

### Edge Cases

- Callsign entered with prefix/suffix designators (`EA8/G4ABC`, `G4ABC/P`, `/M`, `/QRP`) normalises to the base callsign; registration of a string with no valid base callsign is a validation failure.
- Access key typed with confusable characters (`O`/`0`, `I`/`L`/`1`), lower case, spaces, missing hyphens or missing `WM-` prefix is accepted; a key of the wrong length is an invalid credential, not a validation error that reveals format details beyond "invalid callsign or key".
- A registration succeeds but the browser closes before the player saves the key: the session in that browser remains usable for up to 30 days; rotation requires the current key, so the player must use organiser recovery to obtain a new key.
- Registration request retried after a network error: the retry is refused as "callsign taken"; the player recovers via the still-valid session in the original browser or via organiser recovery — never by being issued a second key.
- Recovery issued twice: the earlier unused code is superseded and stops working.
- Recovery issued for a suspended player: redemption is refused as "account suspended" until reinstated.
- A deleted player's former callsign is registered by a new person: the new player starts with no history; completed standings of the deleted player still show "Deleted player", never the new owner.
- Two tabs submit sign-out-everywhere and key rotation simultaneously: both complete; the end state has no sessions other than possibly the rotating session, and exactly one live key.
- Requests from another web origin, or without a JSON body declaration, that try to change state are rejected even with a valid session.
- The salt used to hash network addresses is missing in an environment: rate-limited operations fail closed with an internal error instead of storing unsalted addresses.
- Rate-limit windows: counters reset at fixed window boundaries; a burst straddling a boundary may admit up to twice the limit (accepted trade-off).

## Requirements *(mandatory)*

### Functional Requirements

**Registration**

- **FR-401**: The system MUST let a visitor register by submitting a callsign (and an optional display name of at most 40 printable characters); the callsign MUST be normalised to its upper-case base callsign (prefix/suffix designators removed) and rejected as a validation failure if no valid base callsign remains or it exceeds 20 characters.
- **FR-402**: The system MUST support registration modes `open` (any valid unclaimed callsign), `allowlist` (only callsigns on the organiser's allowlist) and `closed` (no registrations), defaulting to `open`; refusals MUST state "registration closed" or "not on the allowlist" respectively. Only organiser tooling can change the mode or the allowlist.
- **FR-403**: Callsign claims MUST be atomic: under any concurrency at most one player owns a base callsign, and a callsign equal to any existing player's callsign or any approved alias MUST be refused as "callsign taken". Exception (ADR-0032): an active player created by the organiser who has never had any credential MAY be claimed by registering, under the same checks; the claim attaches the first access key to that player and keeps their contacts.
- **FR-404**: When human verification is configured for the installation, registration and recovery redemption MUST verify the challenge server-side before any account or credential is created or changed; a missing or failed challenge, or an unreachable verification service, MUST be refused as "verification failed" (fail closed). When it is not configured, no challenge is required.
- **FR-405**: Successful registration MUST return a server-generated access key containing at least 128 bits of cryptographic randomness (130 bits, 26 symbols from an unambiguous 32-symbol alphabet, displayed as `WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX`), exactly once; no later operation may return it.
- **FR-406**: The system MUST store only a one-way, domain-separated verifier of each access key and recovery code; plaintext keys and codes MUST NOT be persisted anywhere.
- **FR-407**: Successful registration MUST start a signed-in session immediately so the first upload proceeds without a separate sign-in; if the first upload fails, the player MUST be able to resume it with that session.
- **FR-408**: The registration journey MUST present the key once with copy and save-to-file options, warn that it will not be shown again, and require the player's explicit acknowledgement that it is saved before continuing to the upload. *(Implemented by 005-game-board-and-member-experience; verified end-to-end here.)*

**Sign-in**

- **FR-409**: A player MUST be able to sign in on any browser with their callsign (or an approved alias) and access key; key entry MUST tolerate case, spaces, hyphens, a missing `WM-` prefix and the confusable characters O→0, I/L→1.
- **FR-410**: Unknown callsign, deleted player and wrong key MUST produce one identical "invalid callsign or key" failure with indistinguishable response content; a failed sign-in or a registration attempt for an existing callsign MUST NEVER create an account, issue a key or start a session.
- **FR-411**: A suspended player presenting a correct key MUST be refused as "account suspended" without a session.

**Sessions**

- **FR-412**: Each session MUST be identified by a secret of at least 256 random bits that is held only in a browser credential inaccessible to page scripts, sent only over HTTPS, not sent with cross-site sub-requests, scoped to this installation's origin, and never placed in response bodies, URLs or browser storage; only a one-way hash of it is stored.
- **FR-412a** (2026-11-27, product owner decision): A player MAY opt in, per device, to remembering their access key in that browser's local storage (unticked by default, with a warning that anyone using that browser can sign in as them). With a remembered key the site signs in automatically when no session exists or a session ends; the key MUST be forgotten on sign-out, on request from the profile page, and as soon as the server rejects it. The server never returns an issued key again, and session tokens remain cookie-only (FR-412). Constitution VI governs the server's storage (one-way verifiers); this is the player's own copy, like a password manager.
- **FR-413**: Sessions MUST expire 30 days after creation (absolute; activity does not extend them).
- **FR-414**: A player MUST be able to sign out the current session and to sign out all of their sessions; revocation MUST take effect on the very next request of every affected session.
- **FR-415**: The system MUST answer "who am I" for any visitor: either signed out, or the signed-in player's id, callsign, display name, status, approved aliases and session expiry — never keys, verifiers or session secrets.
- **FR-416**: A request carrying an expired or revoked session MUST be treated as signed out and MUST report the reason (`expired`, `revoked` or `missing`) so the interface can explain it.

**Key rotation**

- **FR-417**: A signed-in player MUST be able to rotate their access key by re-entering the current key; the new key is shown once, the old key stops working immediately, all of the player's other sessions are revoked and the current session continues.

**Recovery**

- **FR-418**: Only the organiser (via organiser tooling, owned by 007-organiser-operations-and-data-recovery) MUST be able to issue a recovery code for a callsign; the code MUST have at least 128 bits of randomness, be shown to the organiser once, expire 72 hours after issue, be single-use, supersede any earlier unused code, and its issuance MUST revoke all of the player's sessions.
- **FR-419**: Redeeming a valid recovery code with the matching callsign MUST issue a new access key shown once, revoke the previous key and the code, start a session, and leave QSOs, game results, aliases and callsign unchanged.
- **FR-420**: An invalid, expired, used or superseded recovery code, or a callsign mismatch, MUST produce one generic "recovery code invalid" failure.
- **FR-421**: No credential deletion, revocation, recovery, suspension or alias change MAY make an existing player's callsign claimable (a player who has never had a credential is claimable under FR-403); a callsign becomes claimable again only when a deletion request has been fully processed (FR-430).

**Aliases and organiser account controls**

- **FR-422**: Aliases MUST be created, approved and revoked only by the organiser; an alias MUST be unique across all players' callsigns and all aliases; players MUST see their approved aliases but cannot add them. Revoked aliases stop matching station identity for subsequent imports (matching rules owned by 003-adif-parsing-and-chronological-imports).
- **FR-423**: The organiser MUST be able to suspend and reinstate a player; suspension MUST revoke all the player's sessions, block sign-in and recovery redemption, and preserve all data.

**Abuse protection**

- **FR-424**: The system MUST enforce fixed-window rate limits and refuse excess requests as "rate limited" with a retry-after time: registrations 5 per hour per network address; failed sign-ins 10 per 15 minutes per network address and 5 per 15 minutes per callsign; recovery redemptions 5 per hour per network address and 5 per hour per callsign; key rotations 5 per hour per player; import batches 60 per 10 minutes per player. Network addresses MUST be stored only as salted one-way hashes, and rate-limited operations MUST fail closed if the salt is unavailable.
- **FR-425**: Every state-changing request MUST be accepted only if it declares a JSON body and originates from this installation's own web origin (or an explicitly configured development origin); otherwise it MUST be refused as a cross-site request, even with a valid session. Cross-origin read access MUST NOT be granted.
- **FR-426**: Every response MUST carry security headers: a content security policy forbidding inline and third-party scripts (except the human-verification provider when configured) and framing by other sites, strict HTTPS transport, no content-type sniffing, a minimal referrer policy and a restrictive permissions policy. Personal and authentication responses MUST NOT be cached.
- **FR-427**: Authentication request bodies larger than 4 KB MUST be refused as too large; all fields MUST be validated for type and length before use (callsign ≤ 20 characters, display name ≤ 40, access keys and recovery codes exactly 26 symbols after the FR-409 normalisation, human-verification token ≤ 2,048 characters).
- **FR-428**: Access keys, recovery codes, session secrets, cookies, verifiers and raw network addresses MUST NEVER appear in logs, error messages, audit entries, exports or backups' human-readable output.
- **FR-429**: Security-relevant events (registration, failed sign-in, key rotation, sign-out-everywhere, recovery issue and redemption, suspension, reinstatement, alias changes, allowlist and mode changes, deletion request and processing) MUST be recorded in an audit trail containing event type, time, actor kind and player id only — no secrets and no callsigns in free text.

**Privacy**

- **FR-430**: A signed-in player MUST be able to request deletion of their account, confirming by typing their callsign; the request MUST be recorded and visible as pending. When the organiser processes it, credentials, sessions, QSOs, imports and aliases MUST be deleted, the player record anonymised (callsign replaced by `DELETED-<id>`, display name removed, status deleted), results for non-completed games removed, and completed games' final standings retained and displayed as "Deleted player".
- **FR-431**: A signed-in player MUST be able to export all personal data held about them in a machine-readable format (profile, aliases, session metadata, imports, QSOs, game results), excluding verifiers, hashes and other players' data.
- **FR-432**: The system MUST store only the personal data needed for play and audit: callsign, optional display name, aliases, minimal QSO fields, import counters, session timestamps; it MUST NOT require or store e-mail addresses, real names, raw network addresses or browser fingerprints.
- **FR-433**: Retention MUST be configurable and documented: expired or revoked sessions purged after 30 days, audit entries after 180 days (except `game.set_modes` and `game.set_locator_rule`, a month's public rule history, which names no player; ADR-0031), expired rate-limit windows after they end; QSOs retained indefinitely by default (configurable number of months), with final standings of completed games always retained.
- **FR-434**: The club's leaderboard visibility setting (`public` default, or `members`) and the retention policy MUST be disclosed in a privacy notice available without signing in.

### Key Entities

- **Player**: a participant identified by a unique base callsign; optional display name; status active, suspended or deleted; timestamps for creation, suspension, deletion request and deletion.
- **Alias**: an additional callsign belonging to one player (e.g. a contest call); organiser-approved or revoked; unique across all players and aliases.
- **Allowlist entry**: a callsign permitted to register while the mode is `allowlist`.
- **Credential**: an access key or recovery code verifier for a player; at most one live access key and one live recovery code per player; issue, expiry, use and revocation times.
- **Session**: a signed-in browser for a player; creation, expiry, last-seen and revocation times; stored only as a hash of its secret.
- **Rate-limit window**: a counter for one hashed subject (network address, callsign or player) and operation over a fixed time window.
- **Audit event**: a security-relevant event with time, actor kind, event type and player id.
- **Club settings**: registration mode, leaderboard visibility, retention, club name, privacy contact.
- The complete persistent model for the whole project (including games, machines, QSOs, imports and results) is defined in this feature's `data-model.md`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-401**: In 100% of runs of 50 simultaneous registrations for the same unused callsign, exactly one account is created.
- **SC-402**: A new player goes from entering their callsign to holding a saved key and being signed in within 2 minutes (excluding log selection and preview).
- **SC-403**: An automated scan of all stored data, logs, audit entries and exports produced by the full test suite finds 0 plaintext access keys, recovery codes, session secrets or raw network addresses.
- **SC-404**: 100% of sign-ins with a correct key succeed for every tolerated formatting variant, and 100% of wrong-key, unknown-callsign and deleted-player attempts receive identical responses.
- **SC-405**: After sign-out, sign-out-everywhere, key rotation, recovery issuance or suspension, 100% of the affected sessions are refused on their next request and 100% of unaffected sessions continue to work.
- **SC-406**: Recovery leaves 100% of the player's QSOs, results and aliases byte-identical before and after.
- **SC-407**: No more than 10 failed sign-in attempts per network address per 15-minute window, and no more than 5 per callsign, are ever evaluated.
- **SC-408**: 100% of state-changing requests from a foreign origin, without an origin, or without a JSON body declaration are refused.
- **SC-409**: 95% of sign-in, registration and recovery requests complete within 1 second for the user.
- **SC-410**: After a processed deletion, 0 credentials, sessions, QSOs, imports or aliases remain for the player, the callsign can be registered by someone else, and completed games' standings are unchanged apart from the "Deleted player" label.

## Assumptions

- The master specification mandates browser cookies for session secrets and a callsign + random key model; no e-mail, social login or paid identity service is used.
- Organiser authority is control of the club's hosting account and its command-line tooling; there is no public administration page (organiser commands are specified in 007-organiser-operations-and-data-recovery).
- Base-callsign normalisation and callsign validity rules are shared with log import and are specified in 003-adif-parsing-and-chronological-imports.
- Network addresses come from the hosting platform's trusted client-address information.
- The trial is small and trusted; open first-claim registration accepts callsign-squatting risk, mitigated by the allowlist and closed modes and by organiser intervention.
- Leaderboard visibility enforcement, game lifecycle and the full API contract (including error codes) belong to 006-leaderboards-history-and-game-lifecycle; user-facing screens belong to 005-game-board-and-member-experience.
- Registration necessarily reveals whether a callsign is already claimed; this is accepted because amateur callsigns are public identifiers already shown on leaderboards. Sign-in and recovery do not reveal account existence (FR-410, FR-420).
- Threats addressed and their requirements: online key guessing (FR-405, FR-424); leaked database or backup (FR-406, FR-412 hashing); stolen session (FR-412 script-inaccessible, FR-413 expiry, FR-414 sign-out-everywhere, FR-417 rotation needs the key); cross-site request forgery and framing (FR-425, FR-426); callsign squatting (FR-402, FR-421, FR-423); bot registrations (FR-404, FR-424); insider/log disclosure (FR-428, FR-429); account takeover through recovery (FR-418–FR-420).
- Removing a deleted player's QSOs means a completed game's replay reproduces every remaining player's results exactly; the deleted player's frozen final row is retained as recorded.
