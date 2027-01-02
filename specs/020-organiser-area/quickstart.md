# Quickstart: checking the organiser area

Contracts: [API](contracts/api.md), [command line](contracts/admin-cli.md), [pages](contracts/ui.md). Rules: [data model](data-model.md).

## Set up

```text
npm ci
npm run dev
```

Join as three players in separate browser profiles, for example `M0AAA`, `M0BBB` and `M0CCC`. On Windows, run tests from a path with a capital drive letter (`L:\...`).

## By hand

| # | Do | Expect |
|---|---|---|
| 1 | Open `/organiser` as M0AAA | "Square not found"; no Organiser link |
| 2 | `npm run admin -- organiser add M0AAA --note "First organiser"`, then reload | Organiser link appears without signing in again |
| 3 | Add M0BBB with a wrong key, then the right one | Refused, then added; one audit entry |
| 4 | As M0BBB, remove M0AAA; as M0AAA, click anything | M0AAA gets "Square not found" and is still signed in as a player |
| 5 | As M0BBB, try to give up the role | Not offered; the page points to the command line |
| 6 | Suspend M0CCC, then restore them | Signed out at once; their old key works again afterwards |
| 7 | Issue a code for M0CCC, reload, then redeem it at `/recover` | The code is gone after the reload; redeeming gives a new key |
| 8 | Load a log for an unregistered callsign (`game load`), open its account | "No access key yet" and the explanation |
| 9 | As M0CCC request deletion; as M0BBB delete the account | Listed on the dashboard, then gone; M0CCC is nowhere on the dashboard |
| 10 | Set a thick fog handicap on someone, then remove it | The warning about showing results appears before removal |

## Automated

Run these at the same time, in separate terminals:

```text
npx vitest run --project worker
npx vitest run --project scripts
npm run test:unit:core
npx playwright test organiser a11y
```

| Check | Proves |
|---|---|
| Access sweep: every organiser address and method as visitor, player, suspended and former organiser, compared with an unknown address | SC-2005 |
| Leak sweep: every response across month types, byte-identical for two fleets | SC-2004 |
| Parity: each action on the site and the CLI on identical accounts, all tables compared | SC-2003 |
| Concurrent removals and stepping down | SC-2007 |
| Session without the key | SC-2006 |
| Rows read and queries for 250 members | SC-2008 |
| All existing tests, unchanged | SC-2009 |
