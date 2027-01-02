# Command line: organisers

In `npm run admin`. All commands take `--env` and `--json`; changes take `--note`.

| Command | Result |
|---|---|
| `organiser list` | callsign, status, granted at, granted by |
| `organiser add M0ABC` | Makes a member an organiser. This is the only way to make the first one |
| `organiser remove M0ABC` | Removes the role. For the last active organiser it warns and asks for the callsign to be typed (or `--confirm M0ABC`) |

| Refused (exit 3) | Code |
|---|---|
| no such callsign | `PLAYER_NOT_FOUND` |
| deleted or suspended | `PLAYER_DELETED`, `PLAYER_SUSPENDED` |
| never had an access key, or it was revoked | `PLAYER_HAS_NO_KEY` |
| already, or not, an organiser | `ALREADY_ORGANISER`, `NOT_ORGANISER` |

Changed elsewhere:

- `player show` adds `Organiser: yes (since ...)` or `no`; `player list` gains `--organisers`.
- `player suspend` and `player delete` warn when the account is an organiser, and say when it is the last active one. They still work.
- `player delete` also removes the role.
- `player`, `recovery` and `sessions` commands otherwise behave and print as before. Their rules move to the shared module (research R2).
- `--help` says that organisers can read notes on the site.
