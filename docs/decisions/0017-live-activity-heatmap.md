# ADR-0017: Live activity heatmap from the PSKReporter MQTT feed, in the browser

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [005](../../specs/005-game-board-and-member-experience/spec.md)

## Context
ADR-0015 queries PSKReporter's HTTP interface from the Worker. From the live installation every
query has been answered `429 Too Many Requests`: Workers reach the internet from Cloudflare's shared
addresses, which PSKReporter appears to limit (or block) as a single client. Working around a rate
limit is not acceptable, so the panel mostly shows the fallback link.

There is also a public MQTT feed of PSKReporter reception reports at `mqtt.pskreporter.info`, run
by a community member rather than PSKReporter itself. Checked on 2026-11-27:

- Browsers can reach it over secure WebSockets at `wss://mqtt.pskreporter.info:1886/mqtt`
  (subprotocol `mqtt`, MQTT 3.1.1, anonymous). Port 443 on that host serves a certificate browsers
  do not trust, so it is not used.
- Topics are `pskr/filter/v2/<band>/<mode>/<sendercall>/<receivercall>/<senderlocator>/
  <receiverlocator>/<sendercountry>/<receivercountry>`, with the locators cut to 4 characters, so a
  subscription can select exactly one board square:
  `pskr/filter/v2/+/+/+/+/JO31/#`.
- Payloads are JSON, e.g. `{"sc":"DL1ABC","sl":"JO31ab","b":"20m","md":"FT8","t":1795812990,...}`.
- Subscribed to the 100 squares of the Central Europe board, the feed delivered about 80 messages a
  second (about 18 KB/s), from about 370 different transmitting stations in 87 squares within 30
  seconds. One transmission produces a report from every station that hears it, hence the volume.
- No terms of use could be read: the information page on port 443 fails certificate checks.

## Decision
- Boards for the current game offer a **Live heatmap** toggle. When on, the **viewer's browser**
  subscribes to the feed directly, one topic per eligible square of the board (blocked squares are
  left out), and keeps a rolling **15-minute** window of which stations were heard transmitting from
  each square. Nothing goes through or is stored by the Worker; the window lives only in the page.
- The heatmap is a glow under each square in five levels (1, 2-4, 5-14, 15-39, 40+ stations) with
  the count written in the corner of the square and in its accessible name, so heat is never shown by
  colour alone. A key and a status line ("Live: N stations ... in the last 15 minutes", connecting,
  retrying, paused) sit with the board. The window starts empty, so the status line says how long it
  has been listening while it fills. The start time holds until the feed restarts (reload, switched
  off, or different squares or filter). A pause (page hidden) or an outage keeps the spots already
  heard, so the line instead names the gap ("paused between 14:03 and 14:05 UTC while the page was
  hidden") and when the picture is complete again, until the gap is older than 15 minutes.
- The glow fades between levels rather than jumping, and a square whose level rises to 2 or more gives
  one radar ping. Pings start only after two minutes of listening, when the window has stopped filling
  everywhere at once; drops never ping. Both are off with a reduced-motion preference.
- When the month counts only some bands or modes, spots outside them are ignored (one band is also
  narrowed in the subscription itself), so the heat matches what can score. Beacon (one-way) modes
  (WSPR, FST4W, PI4, OPERA) are always ignored: those stations cannot be worked.
- While live is on, the square details panel shows the live list for that square instead of
  calling `/api/v1/activity`, so it does not add to the blocked HTTP traffic.
- **Opt-in per viewer.** It is off until the viewer switches it on, because it opens a connection to
  a third-party server (which sees the viewer's IP address) and uses data continuously. The choice is
  remembered in the browser (`wm.liveActivity.v1`). The connection pauses while the page is hidden,
  reconnects with back-off (5 s doubling to 5 minutes), and closes 30 seconds after the last board
  using it is gone, or at once when switched off.
- Clubs can remove the toggle with the setting `activity.live` (default `true`).
- A minimal MQTT 3.1.1 subscriber (CONNECT, SUBSCRIBE, PINGREQ, incoming QoS 0 PUBLISH) is written
  in `apps/web/src/lib/live-spots.ts` instead of adding an MQTT library (ADR-0009).
- The SPA's Content Security Policy allows `connect-src wss://mqtt.pskreporter.info:1886` and
  nothing else beyond our own origin.

## Alternatives
- **Subscribe from the Worker or a Durable Object.** Workers cannot hold a subscription between
  requests; a Durable Object holding an outbound WebSocket all day would use most of the Free plan's
  daily Durable Object allowance and filter roughly 80 messages a second on the plan's CPU limits.
- **A club-run relay** (for example a Raspberry Pi subscribing and posting summaries to the
  Worker). Shows activity from the moment the page opens, but adds a machine to look after.
- **Keep only the HTTP panel and map link.** Blocked from Cloudflare in practice.

## Consequences
- Activity works for anyone who switches it on, independent of Cloudflare's addresses, and every
  viewer is a separate, ordinary MQTT client of the feed.
- The picture is built from the moment the viewer starts listening: right after switching on, the
  heatmap is sparse. Moving between pages keeps the window, but reloading starts again.
- About 18 KB/s (around 65 MB an hour) while visible. The status line and FAQ say so.
- The feed is a volunteer service with no published terms we could read; if it changes address or
  topic layout, or asks clients to stop, switch it off with `activity.live false`.
- ADR-0015's server-side panel remains for viewers who leave live off.
