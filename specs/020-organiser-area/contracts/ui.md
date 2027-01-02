# Organiser pages

Gunmetal and camo theme, existing components (`notice`, `table`, `row`, `form`, `InfoTip`). Normal dashes only. Everything works at 360 px and by keyboard.

**Design decision**: the area looks like the rest of the site, not like a separate admin tool. Dangerous actions sit in their own labelled group at the end of the account page, use `btn--danger`, and say what they do in words, so colour is never the only signal.

| Address | Page |
|---|---|
| `/organiser` | Dashboard |
| `/organiser/accounts` | Accounts |
| `/organiser/accounts/:id` | One account |
| `/organiser/organisers` | Organisers |

An "Organiser" link joins the main menu for organisers. The pages share a small menu: Dashboard, Accounts, Organisers. Everyone else sees "Square not found". An organiser whose session has ended sees the usual sign-in prompt.

## Dashboard

1. A warning with "Forget it on this device" if this browser remembers the organiser's key.
2. **Needs attention**: Deletion requests, No access key yet, Claimed in the last 14 days. Each has a count and links. If all are empty: "Nothing needs your attention."
3. **This month**: name, dates, status, options, players, contacts.
4. **Recent organiser actions**: when, who, what, account or month, reason.

## Accounts

Search box, status and label filters, a result count announced politely to screen readers, a table and Previous/Next. Labels are text badges. On narrow screens the table scrolls inside its own region, as on the profile page. Filters stay out of the page address (research R11).

## One account

Details, then actions, then aliases, uploads, finished months and history.

- **No access key yet**: "The next person to register this callsign gets this account and its contacts. To make sure it reaches the right person, issue a recovery code and give it to them yourself."
- Actions that are not allowed are not shown as buttons. A sentence says why: "This is your own account. Another organiser or the command line can change it." or "M0ABC is an organiser. Remove the role first."

### Action form

Every action opens the same inline form under its button, and focus moves into it: what will happen, the reason ("Organisers can read this. Leave out personal details."), and where needed the callsign to type and "Your own access key". The key field turns autofill off and is never filled from the remembered key. Cancel returns focus to the button. Errors appear in the form and keep what was typed, except the key.

| Action | Says before confirming |
|---|---|
| Suspend | Signs them out everywhere, stops sign-in and hides them from the live leaderboard. Can be undone |
| Sign out everywhere | Ends every session. Their key still works |
| Remove thick fog handicap, when it reveals results | "This shows M0ABC's results for this month to everyone straight away." |
| Recovery code | Signs them out everywhere and replaces earlier codes. Their key works until the code is used |
| Delete | What goes, with counts; what stays; the callsign can be registered again by anyone; cannot be undone on the site. Without a request: "M0ABC has not asked for their account to be deleted." |

### Recovery code

Shown in a dialog built like the key dialog: the code, its expiry, Copy, "Give it to them in person or by a channel you trust, not a group chat. They enter it on the Recover page.", and "I have passed it on or saved it" before Close. It lives only in the component's memory. Closing or reloading loses it.

## Organisers

A table of callsign, status, since and added by, with Remove on each row and "Give up my role" on your own. Giving it up is explained, not offered, when you are the last one. "Add an organiser" asks for callsign, reason and your own key, and states what the role allows.

## Privacy page

Under "Who can see it", replacing "The organisers can see everything stored": what organisers can see on the site (account dates and status, aliases, uploads, sign-in times, finished results), what they cannot (keys, individual contacts), that whoever runs the installation can see everything stored, and that organiser actions are recorded with a reason.
