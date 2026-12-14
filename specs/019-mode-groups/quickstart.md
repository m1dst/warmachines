# Quickstart: Mode groups

How to see mode groups working and check them. Contracts: [admin-cli.md](contracts/admin-cli.md), [api-changes.md](contracts/api-changes.md), [ui-wording.md](contracts/ui-wording.md). Fields: [data-model.md](data-model.md).

## Prerequisite

radio-kit v0.10.0 with `modeGroupMembers` is released and pinned (research R2):

```sh
npm run check:kit-pin -- --strict      # ✓ radio-kit v0.10.0
```

## Set up locally

```sh
npm run dev
npm run admin -- game prepare 2027-01 --modes phone,FT8
npm run admin -- game inspect 2027-01        # modeChoice ["phone","FT8"], modes: the phone members and FT8, sorted
```

## Check by hand

1. **Rules panel**: the 2027-01 page reads "Phone and FT8 only" with the "Phone covers ..." note.
2. **Upload preview**: upload an ADIF with one contact each in SSB, `MODE=SSB SUBMODE=USB`, AM, FM, `MODE=DIGITALVOICE SUBMODE=DMR`, FT8, `MODE=MFSK SUBMODE=FT4`, CW, `MODE=SSTV` and `MODE=FOO`. Counted: SSB, USB, AM, FM, DMR and FT8. "Mode or band not counted": FT4, CW, SSTV and FOO.
3. **Server agrees**: after the upload, no `MODE_NOT_ALLOWED` for a contact the preview counted; the stored contacts are exactly the counted ones.
4. **Widening**: `npm run admin -- game set-modes 2027-01 phone,digital,CW`. The warning says to upload again; after confirming, the history reads "Modes changed from phone and FT8 only to phone, digital modes and CW only". Upload the same file: FT4 and CW now count; SSTV and FOO still do not.
5. **Narrowing**: `game set-modes 2027-01 SSB`. Stored FM, AM, DMR, FT8, FT4 and CW contacts are deleted and results recomputed; the rules read "SSB only", exactly as before this feature.
6. **Refusals**: `game set-modes 2027-01 all,phone` and `game set-modes 2027-01 other` refuse with the contract's messages, and nothing changes.
7. **Old months**: a month prepared with `--modes FT8,FT4` reads "FT8 and FT4 only" on every page, as before.
8. **Certificate**: finalise a group month (`game finalise 2027-01 --allow-early`); the certificate's rules line reads with group words.
9. **Options page**: the "Modes that count" choices, the combinations and the example months show the groups.

## Automated checks

```sh
npx vitest run --project shared mode-groups      # expansion, wording, parse (FR-1901 to FR-1903, FR-1909)
npx vitest run --project shared rules            # validation of modeChoice; old snapshots still valid
npx vitest run --project worker imports          # preview/server agreement over every kit mode (SC-1902)
npx vitest run --project scripts integration     # prepare / set-modes / settings with groups, audit, refusals (SC-1905)
npx vitest run --project web                     # wording on every page (SC-1906)
npm test && npm run typecheck && npm run lint && npm run build   # SC-1903: existing months byte-identical
```

SC-1904 (replay unaffected by a later grouping) is a shared test: expand a choice, then replay a month with a stubbed `modeGroupMembers` that moves a mode between groups; results do not change.
