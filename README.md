# War Machines

A monthly battleship-style competition for amateur radio clubs. Every contacted station's
four-character Maidenhead square is a shot on a shared 10 × 10 battlefield over Europe; players
upload their ADIF logs to hunt a hidden enemy fleet and climb the club leaderboard.

**See it in play:** [warmachines.sdarc.net](https://warmachines.sdarc.net), run by the [Swindon &
District Amateur Radio Club](https://www.sdarc.net).

Each club runs its **own independent installation** in its own Cloudflare account, on the
**Workers Free plan**: no shared service, no licence key, no paid infrastructure.

[![CI](https://github.com/m1dst/warmachines/actions/workflows/ci.yml/badge.svg)](https://github.com/m1dst/warmachines/actions/workflows/ci.yml)

![War Machines home page: the "Hunt the hidden fleet with your radio contacts" introduction beside the battlefield over central Europe, with how it works and this month's enemy fleet below](docs/images/welcome.png)

## How the game works

- **One battle per calendar month (UTC).** Every player hunts the same secret fleet: tank,
  artillery battery, fighter squadron, missile launcher and command vehicle.
- **Your contacts are your ammunition.** The earliest 250 QSOs of the month count, in any mode by
  default (organisers can restrict modes). Each new on-board locator square you contact fires one
  shot; contacts without a locator are ignored.
- **Scoring:** 1 point per hit; destroying a whole machine adds 5.
- **Optional rules for special months**, which organisers can combine:
  - **First come, first served:** the first contact on the air with a machine square hits it for
    everyone, and everyone sees who hit it.
  - **Team game:** the whole club fires at one board; hits from different operators add up,
    everyone who hits scores, and everyone who hit a machine shares its destroy bonus.
  - **Armoured machines:** every machine square needs 2 to 5 hits; work another station in a
    damaged square to hit it again.
  - **Hidden fleet:** nobody knows how many machines there are or how big they are until each one
    is destroyed.
  - **Fog:** the map and the squares where machines can be are hidden until the results are
    final, so nobody knows which area to aim at. **Thick fog** hides every hit, miss and score too:
    players see only where they fired. Not just a blur: the browser is never sent what is hidden.
  - **Upload deadline:** contacts count only if uploaded within, say, 24 hours of the QSO, so the
    board shows what is happening now.
  - **Another board:** a month can be fought over a different area, such as the UK and north-west
    Europe for a 2m month; new areas can be added anywhere in the world.
  - **Mode groups:** count a whole family of modes, such as phone (SSB, AM, FM and digital voice)
    or digital (every data mode), alone or with named modes like "phone and FT8".
- **Fog handicaps for strong players.** Organisers can give individual players a fog or thick fog
  handicap: they play in fog while everyone else plays the month as usual. The handicap is shown
  openly by their callsign, lasts until it is removed, and never changes a score.
- **Replacement games.** An organiser can end the month's battle early and start a fresh one, with
  new machine positions and its own rules, for the rest of the month.
- **See other players' boards** once a month's results are final: select a callsign in the final
  standings to see the squares they hit and missed (never their contacts).
- **Upload as often as you like.** Logs are parsed in your browser; only this month's contacts that
  count are sent, and duplicates never count twice. Uploads stay open for a few days' grace after the
  month ends, then results are final.
- **No passwords.** Your first upload registers your callsign and shows a private access key once;
  organisers can help with recovery.
- **Find someone to work.** An optional live heatmap shows, square by square, how many stations
  have been heard transmitting in the last 15 minutes, from the [PSKReporter](https://pskreporter.info/)
  live feed, with the callsigns in each square's details.
- **The end of the month is marked.** A stamp when you destroy the whole fleet, a counter as your
  contacts run out, a countdown while uploads are still open, and once results are final: the
  machines you never found, a debrief of your month, a podium and the month in numbers.
- **Battle certificates.** Every operator in a battle's final standings gets a Certificate of
  Service with their placing, numbers, podium medal and badges, to view, print or download as PDF
  or PNG, with a link and a scannable code anyone can use to check it.
- **Verifiable.** When a month is finalised the fleet and its seed are revealed so anyone can
  recompute the layout and check it against the commitment published at the start.

Fleet sizes, scoring, QSO allowance, counting modes and bands, hit mode, armour, a hidden fleet and
the board's eligible squares are configurable and versioned per game (see the
[operations guide](docs/OPERATIONS.md) and the in-app Game options page). Results are on the honour system, intended for a small, trusted club trial.

## Running it for your club

You need **Node.js 22.12+**, **git**, and a **Cloudflare account** (the free plan is enough).

```bash
git clone https://github.com/m1dst/warmachines.git
cd warmachines
npm ci
npm run setup        # guided: signs in to Cloudflare, creates the Worker + D1 database, deploys
```

`npm run setup` is idempotent: re-run it at any time; it detects existing resources and never
deletes player data. For automation: `npm run setup -- --yes --installation-id my-club-wm --club-name "My ARC"`.

After that:

| Task | Command / guide |
|---|---|
| Deploy an update | `npm run deploy` (or automatically from GitHub, see [CI setup](docs/CI_SETUP.md)) |
| Check the installation's health | `npm run doctor` |
| Run the competition, manage members | `npm run admin` ([Organiser runbook](docs/OPERATIONS.md)) |
| Back up and restore | `npm run backup` / `npm run restore` ([Backup and restore](docs/BACKUP_RESTORE.md)) |

## Development

```bash
npm ci
npm run dev          # local Worker + D1 on :8787 and the web UI on :5173; no Cloudflare account needed
```

War Machines shares its amateur radio and platform code with its sister project
[Worked All](https://github.com/m1dst/worked-all) through
[radio-kit](https://github.com/m1dst/radio-kit): ADIF parsing, the callsign, band, mode, time and
locator rules, access-key sign-in, the HTTP plumbing, the upload protocol, seeded random and the
organiser tooling. `npm ci` installs it from its tagged release on GitHub.

| Command | What it does |
|---|---|
| `npm test` | All Vitest suites (engine, parser, scripts, web, Worker integration) |
| `npm run test:e2e` | Playwright browser tests against a fresh local stack |
| `npm run lint` · `npm run format` · `npm run typecheck` | Code quality |
| `npm run ci:local` | Everything GitHub CI runs, on your machine, with a summary table |
| `npm run simulate` | Simulate games from synthetic activity or real logs, to tune the rules |

**Repository layout:**

| Path | Contents |
|---|---|
| [`packages/game-engine`](packages/game-engine) | Pure, deterministic game engine: Maidenhead mapping, fleet placement, scoring, replay |
| [`packages/shared`](packages/shared) | Types, API contracts, validators; re-exports radio-kit's ham radio rules |
| [`apps/worker`](apps/worker) | Cloudflare Worker: JSON API, auth, imports, game lifecycle, daily cron |
| [`apps/web`](apps/web) | React + Vite single-page app with the SVG battle board |
| [`migrations`](migrations) | Forward-only D1 SQL migrations |
| [`config`](config) | Board regions and eligibility masks |
| [`scripts`](scripts) | setup, deploy, dev, doctor, admin, backup/restore, CI checks |
| [`specs`](specs) | Spec Kit feature specifications, plans and tasks |

### How changes are made

This project uses [GitHub Spec Kit](https://github.com/github/spec-kit): every feature has a
specification, plan and task list under [`specs/`](specs), and architectural decisions are recorded
in [`docs/decisions/`](docs/decisions). Change the spec first, then the code.

Pull requests run [CI](.github/workflows/ci.yml): lint, format, types, unit, integration and
browser tests, migration and portability checks, a secret scan and a dependency audit. PRs that
touch migrations, scripts or workflows need a **Rollback** section in their description; the
[PR template](.github/pull_request_template.md) explains what to write.

## Further reading

- [Architecture](docs/ARCHITECTURE.md): system overview, data model, API, security
- [Organiser runbook](docs/OPERATIONS.md)
- [Backup and restore](docs/BACKUP_RESTORE.md)
- [CI/CD setup](docs/CI_SETUP.md): automatic deployment from GitHub
- [Product specification](WAR_MACHINES_SPEC.md)

## Credits

Game design and website by **M1DST**. Source code: [github.com/m1dst/warmachines](https://github.com/m1dst/warmachines).

## Licence

**War Machines must not be used commercially.** It is free for clubs, hobbyists and other
non-commercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may copy it, change
it and share it for any non-commercial purpose. Commercial use needs written permission from M1DST.

Parts made by others keep their own licences: map data from
[Natural Earth](https://www.naturalearthdata.com/) (public domain), the fonts in
[`apps/web/public/fonts`](apps/web/public/fonts) (SIL Open Font License) and the npm packages.
