# Contract: UI Route Map

**Feature**: 005-game-board-and-member-experience | Router: `apps/web/src/router.ts` | API: [006 api-v1.md](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md)

All paths are served by Workers Static Assets with SPA fallback to `index.html`; `/api/*` is never a UI route. Page `<title>` = `"<Title> · War Machines · <clubName>"`.

| Route name | Path | Auth | Title | View file | API calls on entry |
|---|---|---|---|---|---|
| `welcome` | `/` | none | Welcome | `views/WelcomeView.tsx` | `GET /config`, `GET /games/current` |
| `join` | `/join` | none (signed-in → redirect `/upload`) | Join | `views/JoinView.tsx` | `GET /config`, `GET /games/current`; `POST /auth/register`; then upload calls |
| `signin` | `/signin?next=<path>` | none (signed-in → redirect `next` or `/board`) | Sign in | `views/SignInView.tsx` | `POST /auth/login` |
| `recover` | `/recover` | none | Recover access | `views/RecoverView.tsx` | `POST /auth/recover` |
| `upload` | `/upload` | required | Upload log | `views/UploadView.tsx` | `GET /games/current`; `POST /imports` (batches); `GET /imports/:id` (resume check) |
| `board` | `/board` and `/board/:gameId` | required | My board | `views/BoardView.tsx` | `GET /games/:id` (rules), `GET /me/games/:id` |
| `leaderboard` | `/leaderboard` and `/leaderboard/:gameId` | visibility | Leaderboard | `views/LeaderboardView.tsx` | `GET /games/history` (selector), `GET /games/:id/leaderboard` |
| `history` | `/history` | visibility (winners hidden when restricted) | History | `views/HistoryView.tsx` | `GET /games/history` |
| `historyGame` | `/history/:gameId` | visibility | `<Month>` results | `views/HistoryGameView.tsx` | `GET /games/:id`, `GET /games/:id/leaderboard`, `GET /games/:id/fleet` (if revealed) |
| `profile` | `/profile` | required | Profile | `views/ProfileView.tsx` | `GET /auth/me`, `GET /me/imports`, `GET /me/deletion-request`; actions: `POST /auth/logout`, `POST /auth/rotate-key`, `GET /me/export`, `POST /me/deletion-request` |
| `help` | `/help` (anchors `#scoring`, `#eligibility`, `#fleet`, `#board`, `#deadlines`, `#faq`, `#privacy`) | none | Help | `views/HelpView.tsx` | `GET /config`, `GET /games/current` |
| `privacy` | `/privacy` | none | Privacy | `pages/Privacy.tsx` | `GET /config` |
| `notFound` | any other path | none | Page not found | `views/NotFoundView.tsx` | none |

## Rules

- `:gameId` must match `^\d{4}-(0[1-9]|1[0-2])$`; otherwise `notFound`. `/board` and `/leaderboard` without id use `GET /games/current` → `id`.
- `required` routes: if `SessionState.status === 'signedOut'`, `navigate('/signin?next=' + encodeURIComponent(path))`. `next` must be a same-origin path starting with `/` and not `//` (open-redirect guard).
- `visibility` routes: if `config.leaderboardVisibility === 'members'` and signed out, render the members-only prompt (`components/MembersOnlyNotice.tsx`) in place of standings/winners; the route itself still renders (no redirect).
- On route change: update `document.title`, move focus to the view's `<h1>` (`tabIndex=-1`), announce the title via the global live region.
- The geographic-layer toggle preference is the only value stored in `localStorage` (`wm.geoLayer = "on" | "off"`).
