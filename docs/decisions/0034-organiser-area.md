# ADR-0034: An organiser area on the website

- **Status:** Accepted
- **Date:** 2027-01-02
- **Features:** [020](../../specs/020-organiser-area/spec.md), replacing [007](../../specs/007-organiser-operations-and-data-recovery/spec.md) FR-702 and the "no admin endpoints" part of [ADR-0004](0004-authentication-and-recovery.md)

## Context
Only the person with the club's Cloudflare account could help a member who had lost a key, deal with a
wrongly claimed callsign or delete an account. ADR-0004 ruled out an admin website because it would be
a privileged public surface, and because someone has to make the first administrator.

## Decision
- **Organiser is a role of a player**, in the `organisers` table. It has no password of its own.
- **The command line makes the first organiser** and is the only way to remove the last active one, so
  the site has no way in for a stranger. Organisers add and remove each other on the site.
- **The area does not exist for anyone else.** Every address and method below `/organiser` gives them
  exactly the answer an unknown address gives. The role is checked afresh on every request.
- **Adding an organiser, issuing a recovery code and deleting an account need the organiser's own access
  key**, entered at that moment. A stolen session is not enough.
- **Organisers cannot change their own account** on the site, nor suspend, sign out, delete or issue a
  code for another organiser until that role is removed.
- **One set of rules** in `apps/worker/src/accounts/`, used by the site and the command line. Each
  change is one batch with its audit entry first and its conditions inside, so neither can exist
  without the other.
- **Organisers also play, so nothing hidden is shown**: no fleet, seed, shots, contacts or unfinished
  results. A test compares every response for two different fleets byte by byte.
- **Jobs that can harm a whole month stay on the command line**: fleets, games, settings, the
  allowlist, aliases, log loading and retention.

## Alternatives
- **Cloudflare Access in front of an admin page**: a second sign-in to manage, tied to email addresses.
- **A separate admin password**: one more secret, shared between people, with no record of who acted.
- **Staying with the command line**: safest, but every member waits for one person.

## Consequences
- **A risk that remains**: an organiser can issue a recovery code for another player, use it
  themselves, and see that player's board. Everyone in a month faces the same fleet, so this could help
  them in the game. The command line always had this power. It needs the organiser's own key, every
  organiser can see it was done, and the member notices because they are signed out and their key stops
  working. It does not work on other organisers. Give the role only to people you trust.
- A stolen organiser key gives access to the area until the role is removed. The operations guide says
  what to do.
- Organisers can read the reasons given for command-line jobs, so a note must never hold a machine's
  position or a private matter.
- Without organisers, the site behaves as it did before.
