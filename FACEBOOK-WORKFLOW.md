# Facebook workflow (aquamx) — read before changing it

Owner: Sakchai. Last restructured 18 Nov 2026. This file is the single place that
describes how the Facebook scan / reply / post work is split. **Before you add a
scheduled task, change a task prompt, or change a schema field listed here, read
this file and update it in the same change.** Do not build a second version of
anything below — extend what exists.

## 1. Scheduled tasks (Claude scheduled tasks, all model opus 5.5, Thai time)

| Task | Chrome / account | Schedule | What it does |
|---|---|---|---|
| Scan01_Page | Scan (page aquamx, own Chrome) | daily 00:01 | Reads every group the page is a member of for condo seekers and owner/agent listings (no time or post cap). |
| Scan02_Personal | The-ake Delon | daily 00:01 | Same, for the 2 private groups the page cannot join + Marketplace search. Moves to Aquamx Live once both groups approve it. |
| Reply01_Page | Page aquamx | hourly :41 (reads inbound in even hours) | Comments as the page; reads page inbox, comments on our posts, IG. |
| Reply02_Personal | The-ake Delon | even hours :46 | Follow-ups in chats that were already started on The-ake only (existing chats stay there). No new contacts from The-ake — see section 2a. |
| Post01 | Aquamx Live (Marketplace, profile feed, group posts) + Page (share to page feed, Instagram, stories) | hourly :26 (posting 09:00–20:59) | (a) lists accepted units on the web + makes covers; (b) page posts: groups and Instagram, no caps — page feed and stories paused (Sakchai 10 Dec 2026: focus on groups + IG); (c) Marketplace as the **new Aquamx Live**: one trial listing first, more only once it is live. Personal-only groups paused. Ends each run with a token-usage line in its summary. |
| Post02.1_SendLink_Page | Page aquamx | odd hours :56 | Sends the web link to owners who accepted in the page inbox. |
| Post02.2_SendLink_Personal | The-ake Delon | even hours :56 | Sends the web link to owners who accepted in The-ake chats (stays on The-ake). |
| Report01 | — | daily 21:37 | Daily Thai summary. |

The task table also lives in Sakchai's artifact "แผนยุบงานตั้งเวลา aquamx" — keep both in step.

## 2. Chrome profiles (Claude in Chrome deviceIds)

| Account | deviceId | /me must land on |
|---|---|---|
| Page aquamx (short tasks: Reply01, Post01, Post02.1) | 62dbca05-3a90-4b59-ab79-5ca5e7cbc8f4 | /aquamx.biz/ |
| Scan — page aquamx, Scan01 only (Chrome profile "Scan", Facebook login The-ake Delon → page, Thai UI) | fe3e5eb2-f3d0-436e-8555-e9a49d146008 | /aquamx.biz/ |
| The-ake Delon (personal, old) | c5238c64-ee4c-42ec-8984-a96a6df52ef0 | /akebangplad/ |
| Aquamx Live (personal, new account opened 9 Dec 2026; Chrome profile "lovegood", Thai UI) — Chrome 1 (use first when both are connected) | d790dd83-27a8-4e49-b3db-8ee558a48b51 | /lovegood.bra.1/ |
| Aquamx Live — Chrome 2, same account (either may be used; one per run, never both at once; check aqmx_lock in both before taking the account) | 758cbf4f-b3ad-4961-b726-f377e30badc7 | /lovegood.bra.1/ |
| Aquamx Live (old, closed by Facebook 26 Nov 2026) — do not use | 6a92bf02-2f2f-4197-bd66-74d91b8a1415 | — |

- Never switch Facebook profiles inside a Chrome; use the Chrome already logged in.
- One task per Chrome at a time: localStorage keys `aqmx_lock` / `aqmx_want` = `{"task","at"}` in a facebook.com tab; lock older than 20 min = free; delete your own lock when done.
- 03:15–03:55 the LivingInsider task uses the The-ake Chrome without the queue — keep off it.
- Never delete or edit another task's `aqmx_want` or `aqmx_lock`. Scan02 (long) yields by deleting only its own lock, then waits until the `aqmx_want` disappears and the lock is free.
- Scan01 has its own Chrome (Scan) since 19 Nov 2026 — it stopped mid-scan after yielding the shared page Chrome to the hourly short tasks. It uses no queue and never yields; it guards against double runs with localStorage `aqmx_scan` = `{"at"}` in that Chrome. No other task may use the Scan Chrome. Its post collector needs Facebook in Thai: an English UI (e.g. logged in via Aquamx Live) renders a feed without post ids or dates.
- Chrome disconnects (19 Nov 2026: all three extensions dropped ~02:10–08:27, Scan01 stopped mid-scan): Scan01 retries the deviceId select every 2 min for 30 min at start, and every 10 min for up to 8 h mid-scan, then restarts the interrupted group from step 1. Select Chrome by deviceId only — the "Browser 1/2/3" names shuffle. Windows logs for that night show no sleep, restart or Wi-Fi drop, so the cause was the extension link itself; keep the PC on and all three Chromes open overnight.
- Aquamx Live is the fallback account when Page aquamx cannot be used (section 2a). Marketplace posting moved to the new Aquamx Live (10 Dec 2026); no new listings from The-ake.
- In any group where Page aquamx is a member, reply as the page only.

## 2a. Contacting owners / agents / seekers (Sakchai, 18 Nov 2026)

1. **Always comment as Page aquamx first**, under the post, so the person sees and follows the page. Never DM first.
2. **If the page cannot be used** (page not a member of the group, page cannot comment there, Marketplace listing): use **Aquamx Live** — comment as Aquamx Live; send a private message from Aquamx Live only when commenting is not possible.
3. **Never use The-ake Delon for new contacts.** The-ake only continues chats that were already started there.
4. Record in `lead.aiReplies` which account was used and, if not the page, why.
5. The same rule is in Sanity Bot Rules (`line-keywords.fbOutreach`: `wording`, `record`, `commentTh/En`, `commentAfterMessage=false`). Keep both in step.

## 3. Sanity data (project awjj9g8u, dataset production)

- `unitProfile.fbPosts` (Studio title **Social media posts**) = OUR posts (output). Every post is logged right away with its link and `channel` → demandSource.
- `unitProfile.sourcePosts` (**Source posts**) = posts by the owner/other agents (input), incl. the post we got the unit from (`isOrigin`). Post01 writes it when a unit is listed and **never posts a unit into a group listed in its sourcePosts**; units sourced from Marketplace are never put on Marketplace.
- `demandSource` (Studio: Marketing Channel) = group registry. `joinedAs` values: `page`, `personal` (The-ake), `aquamxLive`. `postAs`: `page` / `personal`. Only `postingActive` groups are posted to, filtered by `accepts` and `scope`.
- `projectSite.searchAliases` (**Search aliases**) = words people actually type for a project (TH/EN, short forms, misspellings). Supply search runs a Facebook search per alias instead of scrolling every group (trial agreed 6 Dec 2026); edit aliases in Studio, not in task prompts.
- **Supply search (6 Dec 2026)**: supply is found by searching each word in `projectSite.searchAliases` in Facebook post search (Recent posts filter), not by scrolling groups. Keep posts from the last 24 h whose text contains the project name; filter rent / ≥20,000 / owner-or-agent from the text, never by adding owner/rent to the query. Re-search `<name> เช่า` only when a project hits the scroll cap within 24 h. Log hits per search word each run. Demand is still scanned group by group. Full rule: Bot Rules (LINE Keywords → fbOutreach.wording).
- **Demand search (6 Dec 2026)**: seekers are still found by scanning groups. Supplement with only two post searches (Recent posts, last 24 h): `LF condo Bangkok` and `looking for condo Bangkok`. No per-area searches; WTR / ISO / searching for / need a condo found nothing in the 48-search trial. Full rule: Bot Rules.
- `lead` = every seeker / owner contact. Replies are logged in `lead.aiReplies[]` with `finalText`, `channel`, `sentAs` and a `screenshot` of the sent message. `sentAs` values: `page`, `personal`, `lineOa`, `lineLive` (LINE Live = the LINE app on Sakchai's computer, used by the LineLive01 task). No `party` until a real conversation.
- **Seeker fields for demand → project matching (9 Dec 2026)**: every Facebook `findCondo` lead fills, whenever the post says them: `buildingsWanted` (projects in our list), `projectsNotListed` (names not in our list), `stationsWanted` (standard station list in `lead.ts`), `areaWanted` (their words only), `bedrooms`, `budgetMin` / `budgetMax` (+ `budget` = top figure), `leaseTermMonths`, `moveIn`, `specialNeeds`, `interestType`, `posterRole` (direct / agent), `postLanguage`, `postedAt`. Purpose: turn demand into the list of projects to search for stock. Full rule: Bot Rules › wording "Fill the seeker fields on EVERY seeker lead".

- **Caption value line + "Worth it" (12 Dec 2026)**: owner units only for now. Price per sqm vs every peer in the same project still seen in the latest market round (any bed type, any floor); written only when ours is cheaper, never otherwise. Floors come from the internal dataset `unitSource.floorActual`; the caption says "N floors up/down", never the peer's floor, price or link. Proof (URL + screenshot) for each peer used goes in internal `unitSource.captionComps`. Full rule: Bot Rules › wording "Value line and Worth it section".

## 4. Where the code is

- Schemas: `sanity-studio/schemas/unitProfile.ts`, `demandSource.ts`, `lead.ts`. Studio + schema deploy on push to master (`.github/workflows/studio-deploy.yml`).
- Recent changes: PR #73 (Source posts / Social media posts), PR #74 (`aquamxLive` in Member as).
- Git: Sakchai pushes from his PC; Claude opens/merges the PR.

- `unitProfile.viewingNoticeDays` = how many days ahead a viewing must be booked, from the owner's answer to the first message. Empty = not known yet (tasks use the next day). Read by the viewing-request flow, Bot Rules rule 75.
