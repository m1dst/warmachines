# Contract: wording on the website

Rule for every row below: a month **without** `modeChoice` reads exactly as today (FR-1904). Only months with groups use the new wording.

## Words

| Token | In a list | Covers (the note) |
|---|---|---|
| `phone` | phone | SSB, AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17) |
| `digital` | digital modes | data modes such as FT8, FT4, JS8, RTTY, PSK31 and Olivia |

Lists join as today: "phone and FT8", "digital modes and CW", "phone, digital modes and CW". `modesLabel` adds " only" and capitalises the first letter: "Phone only", "Digital modes and CW only". "Any mode" is unchanged.

## Pages

| Place | File | Group month reads |
|---|---|---|
| Rules panel, "Modes that count" | `components/Rules.tsx` | "Phone and FT8 only", then a second line: "Phone covers SSB, AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17). Modes not in a group count only when named." |
| Rules change history | `components/Rules.tsx` | "Modes changed from SSB only to phone only" |
| Board header rule summary | `components/Board.tsx` | "phone and FT8" (as `describeModes`) |
| Upload preview, "What counts" | `features/upload/UploadFlow.tsx` | "What counts: **Phone and FT8 only**" |
| Welcome page | `pages/Welcome.tsx` | "; only contacts in phone and FT8 count" (the existing "; FT8 and FT4 count" reads wrongly with "phone") |
| Help page | `pages/Help.tsx` | "Only phone and FT8 count this month; other modes don't." |
| Options page, current settings | `pages/Options.tsx` | "Phone and FT8 only" |
| Certificate rules line | `lib/certificate/layout.ts` | "Phone and FT8 only" (today: raw list joined with commas) |
| Battle report options | `lib/moments.ts` | "Phone and FT8 only" |

## Options page (FR-1911)

- "Modes that count", choices: "Any mode, or a list of groups and modes: phone (SSB, AM, FM and digital voice), digital (every data mode), CW, or modes by name such as FT8 only or FT8 and FT4. Groups and modes combine, e.g. phone and FT8. Modes that are in no group, such as SSTV or a brand new mode, count only when named."
- Combinations to add: locator rule ("Phone and CW logs often have no locator. With 'contacts without a locator don't count', many of them fire no shot"), bands, allowance, fog and the player fog handicap (independent: groups change only which contacts count).
- Example months: "Phone challenge: phone, 150 QSOs, Light fleet." "Digital sprint: digital modes, 100 QSOs, first come, first served." "CW month" unchanged.

## Text rules

- Normal dash (-) only, never an em dash (FR-1913).
- Group words are lower case mid-sentence and capitalised only at the start of a line.
