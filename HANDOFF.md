# Cardcaptor Stuart — Handoff Document
**Date:** 2026-11-21 (originally 2026-05-26)  
**Prepared by:** Claude Opus 5.5 (originally Claude Sonnet 4.6)

---

## What This App Is

A personal MTG collection tracker and play-box manager for Stuart Rampy. It lets him manage sealed booster boxes (tracking packs opened), view draft archetypes pulled from 17lands + Scryfall + Draftsim, analyze set mechanics, and browse Commander decks grouped into pods.

---

## Live URLs

| Environment | URL |
|---|---|
| Staging (active) | https://cardcaptorstuart--cardcaptorstuart.us-east4.hosted.app |
| Custom domain | https://ccs.stuartrampy.me |
| GitHub repo | https://github.com/Stuart1745/CardCaptorStuart.git |

---

## Stack

- **Framework:** Next.js 16 (App Router), TypeScript, Tailwind CSS
- **Auth:** Firebase Auth — Google popup only (`signInWithPopup`). No OAuth callback route needed.
- **Database:** Firestore
- **Hosting:** Firebase App Hosting — auto-deploys on push to `main`
- **Key APIs:** Scryfall (card data + set list), Wizards prerelease guides (scraped)
- **Draft stats:** 17Lands **public datasets** (CC BY 4.0), precomputed weekly into `data/limited-stats/` — see below

---

## Getting Started Locally

```bash
git clone https://github.com/Stuart1745/CardCaptorStuart.git
cd CardCaptorStuart
npm install
# Copy .env.local.example → .env.local and fill in Firebase values (see Firebase Console)
npm run dev   # http://localhost:3000
```

**Firebase env vars** (all required, all `NEXT_PUBLIC_*`) are in `.env.local`. If someone new needs them, get them from Firebase Console → Project Settings → Your apps → Web app config. **Never commit these to `apphosting.yaml`** — GitHub secret scanning will block the push.

---

## Admin Access

Admin is gated by email check (`ADMIN_EMAILS = ['rampy1745@gmail.com']` in several files). Admins can:
- See the **Collection** nav link (`/collection` — the card collection in binders)
- See the **Add Box** button on `/play-box`
- Write to the Firestore `playBoxes` collection

Everyone (signed-in or not) can view play boxes and draft archetypes.

---

## Firestore Data Model

Database `(default)` in **us-east4**, created 2026-11-21 (before that Firestore was never enabled and every read/write silently failed).

```
playBoxes/{boxId}             — box metadata (name, setCode, cost, marketPrice, remaining, total, customArchetypes…)
                                Default boxes "2"–"6" are seeded on the first ADMIN visit.
decks/{deckId}                — Deck Hub decks (name, format, commander, thumbnail, link, colors,
                                cards[], decklistText). `apart`: the day it was taken apart. Original 5 decks seeded on the first admin visit.
sharedDecks/{id}              — decks being built that are shared by link, with their comments (server only)
events/{id}                   — play nights: details, Companion code and signups[] (closed to browsers; see Events)
users/{uid}/receiptQueue/{id} — receipt inbox items (status: Draft/Approved/Rejected)
users/{uid}/cards/{id}        — items approved in the receipt inbox (unused by the collection)
users/{uid}/collection/{id}   — one document per binder or deck; cards as a JSON string (see Card collection)
users/{uid}/collectionHistory/{id} — what AI apps changed in the collection, to undo it (see MCP Server)
users/{uid}/backups/{id}      — copies of the whole collection, in parts/{n} (see Backups)
tradeBinders/{id} — the shared trade binder: uid, title, note, prices, binder IDs (server only)
users/{uid}/prices/{id}       — past prices of the owner's cards, packed (see Value over time)
users/{uid}/openings/{id}     — packs that were opened and the cards in them (see Box results)
users/{uid}/games/{id}        — the game log (see Game log)
users/{uid}/wants/{id}        — the want list, a card each (see Want list)
users/{uid}/brews/{id}        — decks being built; cards as a JSON string (see Deck builder)
users/{uid}/pools/{id}        — event pools; cards as a JSON string (see Event pools)
users/{uid}/packages/{id}     — cards that go into decks together (see Deck builder)
users/{uid}/devices/{id}      — browsers that get price alerts: { token, name, at }
users/{uid}/settings/shop     — the owner's local store: { name, domain }
users/{uid}/settings/buying   — store order, the worst condition to take (see Ordering cards)
users/{uid}/orders/{id}       — what was ordered where, and what has come (see Ordering cards)
users/{uid}/alerts/state      — the last day the want list was checked, and alerts still to send
priceOwners/{uid}             — whose prices are recorded each day (closed to browsers)
```

**Security rules** live in `firestore.rules` (deploy: `npx firebase-tools deploy --only firestore:rules --project cardcaptorstuart`):
- `playBoxes`, `decks`: public read, admin-only write (`isAdmin()` = verified email in the list; keep in sync with `src/lib/admin.ts`)
- `playBoxCosts/{boxId}`: what was paid for each box, `{ cost: number }`; owner-only read and write. Never put the price on the public `playBoxes` doc (moved out 2026-12-18): the list page, box page, event form and MCP tools read it from here, and only on the owner's account. Built-in starter boxes carry no price.
- `users/{uid}/**`: owner-only read/write; everything else closed

**Verify saves by reading Firestore, not the UI**: when Firebase isn't initialized the pages fall back to built-in boxes/decks and "saves" only change the screen.

---

## MCP Server (Claude, Gemini, Antigravity)

`https://ccs.stuartrampy.me/mcp` lets AI apps work with the site. How to connect, and the list of connected apps: `/connect`.

- **Tools:** `src/lib/server/mcp.ts` and `src/lib/server/mcp/` (decks, cards, changes to the collection, play boxes, and `tracking.ts`: want list, value over time, deck records, box results, events). A connection made as "View only" doesn't get the tools that change things. They share their logic with the pages (`lib/decks.ts`, `lib/boxTypes.ts`, `lib/bracketEdges.ts`), so change it there.
- **Sign-in:** `src/lib/server/oauth.ts`, an OAuth 2.1 server (PKCE, dynamic registration). Only emails in `ADMIN_EMAILS` can approve an app, and codes only go to the addresses in `appForRedirect` (Claude, Gemini, Antigravity, this computer). To allow another app, add its redirect address there.
- **No secrets to manage:** tokens are random and only their SHA-256 hashes are stored. The server reaches Firestore as the App Hosting service account, which skips `firestore.rules`, so every route checks the caller itself.
- **Collection changes** (`mcp/collection.ts`): add, move, remove, correct, and make, rename or delete binders. Cards are found from a description by `pickCards` (`src/lib/collectionPicks.ts`), which refuses when it could mean different copies. Each change is saved together with the binders as they were (`src/lib/server/collectionHistory.ts`, `users/{uid}/collectionHistory`, the last 60), and undone with `undo_collection_change` or on the Collection page ("Changes by apps", `/api/collection/changes`). An undo is refused if the binder has changed since.
- **Collections (closed to browsers):** `mcpGrants`, `mcpTokens`, `mcpCodes` (a TTL policy on `expiresAt` clears out old tokens and codes), and `decks/{id}/history` (the last 30 versions of a deck, from the site and from AI apps; see Deck history).
- Server lookups at Scryfall wait their turn (`src/lib/server/scryfall.ts`): about two a second, or it turns everything away for a minute. Use it for any new lookup on the server.
- **Friends' names never go to an app.** The game log and events are answered in decks, counts and dates; notes and addresses are left out.
- **Test:** `npm run build && npm run test:mcp` runs sign-in and every tool against a stand-in database. Add `-- --show` to read the answers.

---

## Events

Play nights friends sign up for: `/events` (the list) and `/events/{id}` (one event). The host is whoever is in `ADMIN_EMAILS`.

- **Invite only:** an event is found by its link. `/events` lists every event for the host, and for anyone else only the ones they signed up for on that device.
- **No account for friends:** signing up leaves a random key in the `ccs_guest` cookie (HttpOnly), and the event holds its SHA-256 hash. That's what lets someone pay, or drop out, later. On another device, the host changes it for them.
- **Who sees what** is decided in `viewEvent` (`src/lib/server/events.ts`): the address and Companion code need a spot; names and the Venmo name need a sign-up; payment is between that person and the host. `firestore.rules` keeps browsers out of the `events` collection, so everything goes through `/api/events`.
- **Picking a deck, voting** (`menu` on the event, `MenuPanel.tsx`): a Commander night (or Other) can offer the Deck Hub's decks, or one pod's. Each person with a spot picks one, or says they're bringing their own; a deck goes to one person, and `pickDeck` settles two taps at once. A draft or sealed night with no box chosen can put the boxes to a vote. Everyone who signed up gets five votes. Strangers see counts and what's taken, never by whom; nobody sees whose vote is whose. `/api/events/{id}/menu` sends names and pictures only, so a phone doesn't download decklists. The game log starts with each person's deck filled in (`/decks/games?event=`).
- **Waitlist:** the first `capacity` names have a spot, in sign-up order. Saves are conditional on the version read, so two people can't take the last one.
- **Venmo:** a link with the name, amount and note filled in (`venmoUrl`). Venmo tells the site nothing, so the friend says they paid and the host marks it received.
- **Companion:** Wizards has no API, and its terms don't allow automated access, so the host makes the tournament in the app and pastes the event code. The join button is Wizards' own address (`/products/companion-app?shortCode=`), which its app is registered to open.
- **Suggested price:** `seatCost` in `lib/boxTypes.ts`, shared with the MCP server's draft cost.
- **Test:** `npm run build && npm run test:events`.

---

## Card collection

`/collection`, owner only: binders and decks with what each is worth. It replaced ManaBox (2026-12-23), so **the site is in charge**; nothing may overwrite it from a file.

- **Changes** are operations (`CollectionOp` in `src/lib/collection.ts`: add, move, remove, edit, change, create, rename, delete, restore). The page applies them at once with `applyOps`, and `POST /api/collection` applies the same function on the server and saves in one commit. A failed step changes nothing. Each request has an ID the binder remembers, so a retry isn't done twice.
- **Rows** are told apart by `rowKey` (printing, finish, condition, price paid, date, marks, language), never by position. Identical rows are merged.
- **Undo** puts back the binders a change touched, and is refused if anything changed them since (`rev`).
- **ManaBox import:** while no binder is marked `edited`, a file replaces everything. After that it only adds copies the site doesn't have, counted per printing and finish across every binder. Export writes the same CSV columns.
- **Lists** (`kind: "list"`) hold cards that are wanted. They never count as owned: not in totals, the scanner, imports or the MCP tools (`isList`).
- **Paid:** a card added or scanned without a price gets today's, so gains count from that day. Proxies are worth $0.
- **Prices** come from Scryfall in the browser (`src/lib/cardPrices.ts`), kept 12 hours; older ones are shown while new ones load.
- **Sets** (`/collection/sets`, `SetProgress.tsx`): how much of a set is owned, what the missing cards cost at the cheapest version, and the missing ones as a list or into a binder.
- **Trade** (`/collection/trade`, `TradeView.tsx`, `src/lib/trade.ts`): cards, cash, store credit and other things on both sides, at any of the prices below or TCGplayer's low, middle or high (`/api/tcg-prices`, from tcgcsv.com). Cards you get can be scanned (`ScanView` with `trade`, a pile of its own). Nothing changes until it is recorded; then it is kept in `users/{uid}/trades`. The trade being weighed is kept in this browser.
- **Shared trade binder** (`/trades/{id}`, `src/lib/tradeBinder.ts`, `src/lib/server/tradeBinder.ts`): set up from the Trade page (`ShareTrades.tsx`, `/api/collection/share`, owner only). Anyone with the link sees the cards in the picked binders as they are now. `forTrade` names each field it lets out, so what was paid, dates and binder names stay private: add new card fields there only if visitors should see them. Visitors' picks stay in their browser; the list they send ends with `/collection/trade?give=…`, which fills your side of a trade (`findWanted`). One link at a time; stopping deletes it for good.
- **My copies** (`DeckCopies.tsx`, on the owner's deck page): `findCopies` in `src/lib/deckCopies.ts` matches a deck to owned cards. Moving them puts them in the collection deck of that name; what is missing can be copied or saved as a list. Cards that other decks hold by their lists aren't offered (`inDecks`), unless "Use cards from other decks" is on.
- **Other prices** (`src/lib/storePrices.ts`): what Card Kingdom sells for and pays, and what a local store pays in cash or credit. Card Kingdom's list is one 70 MB file, so the server reads it in pieces and keeps the numbers for 12 hours (`src/lib/server/cardKingdom.ts`, `/api/card-kingdom`, owner only). The store's offers are worked out from the rates the owner fills in (`StoreRatesDialog.tsx`, saved at `users/{uid}/settings/store`). Its buylist site refuses automated lookups: never script it. The browser shows the prices it remembers at once and asks again behind them after 12 hours; the order page has the list read while it gets the printings.
- Test: `npm run build && npm run test:collection`.

### Putting cards away

`/collection/put-away` (`PutAway.tsx`, rules in `src/lib/putAway.ts`): the cards of one binder, by default the first called "unsorted", as piles for the binders they go in.

- **A set's binder** is read from the binders (`homes`): the one the owner chose, else one with the set's name or at least half made of it, then the same for the set it was made for (tokens, commander cards and bonus sheets go with their set), else the one that holds most of it. On 2026-12-29 that agreed with where 99% of 21,600 filed cards were. No binder: a new one is offered. Decks, lists and the trade binder are never a set's home.
- **Choices** are in `users/{uid}/settings/putaway`: other homes by set. Kept in the browser as well, for when there is no connection.
- **Nothing goes to trade by itself, and nothing is suggested** (the owner's decision, 2026-12-31). One card can be put up for trade from its own dialog, and the trade binder is never a set's home, even if a set was once sent there.
- **Picking a binder** anywhere on the site is `BinderPicker.tsx` (`BinderField` in forms): search, likely binders for those cards, ones used lately, and set symbols. Sets' names, families and symbols come from Scryfall once a day (`useSets`).
- Test: in `test:collection`.

### Trade binder: selling and trading

`/collection/sell` (`SellView.tsx`, `src/lib/sell.ts`): what is in the trade binder, dearest first, with the market price, what Card Kingdom pays and what the local store pays.

- **Only the owner picks cards** (their decision, 2026-12-31). There was a list of spares by rule, and Put away suggested trades; both are gone. Don't bring back a rule, a suggestion or an automatic move.
- **Ways in**: Add cards (finds the owner's own cards by name, one copy a tap; cards that decks use aren't offered), the Trade button on cards selected in the collection, and a card's own dialog on Put away. The binder is the one with "trade" in its name, or a new one called Trade (`tradeOps`).
- **Put back** moves picked cards to another binder.
- **Card Kingdom** wants only so many of a printing (`qty_buying`, kept with its prices) and buys English cards (`kingdomTakes`). Its prices are for near mint; store credit is worth 30% more.
- **List for Card Kingdom** is a CSV for its own import page (title, edition as it calls it, foil as 0 or 1, quantity; 500 lines at a time). **The layout isn't confirmed**: its help page refuses programs, and its blog only says that those four are needed. It is a link for the owner to open; nothing is sent from here.
- **Record a sale or trade** puts the picks on the owner's side of the Trade page (`startTrade.ts`), which takes them out of the collection when it is recorded.
- Test: in `test:collection`.

### Commander staples

`/collection/staples` (`Staples.tsx`, rules in `src/lib/staples.ts`): the most-played Commander cards, which are owned and where, and which are still to get.

- **The list** is `public/build/staples.json`: 500 cards by EDHREC's rank (from Scryfall), without basic lands, made weekly by `scripts/build_deck_ideas.py`. The owner picks how many count (200) and can leave cards out; both are in `settings/putaway` under `staples`.
- **To gather** lists one copy of each to move to the staples binder: a binder with "staples" in its name, made on the first move. Cards in decks and the trade binder stay there.
- **Looking for** adds to the want list, so price alerts work as for any other card.
- Once there is a staples binder, Put away gives staples it doesn't have a pile of their own. It is never a set's home.
- **Land cycles and Mana rocks** (`Cycles.tsx`): every cycle, how much of it is owned, and what the missing cards cost. Picking a deck's colors leaves only what it can play. A cycle can go on the want list, move to the staples binder, or count as staples whatever its cards' rank (`cycles` in the same setting). The point of the binder is having a new deck's base ready.
- The cycles are `public/build/cycles.json`, made weekly by `scripts/build_cycles.py` (in `limited-stats.yml`): each is a Scryfall search or a list of names at the top of that script. A new cycle is added there. Scryfall refuses it faster than a search each half second.
- Test: in `test:collection`.

### Value over time

`/collection/value` (`ValueView.tsx`, `ValueChart.tsx`): what the collection or one binder was worth, what was paid, and which cards moved. The sums are in `src/lib/priceHistory.ts`, which also says how prices are stored.

- **Each day** `.github/workflows/prices.yml` posts to `/api/prices/record`, and the site adds Scryfall's prices for every printing owned or wanted, plus what the collection was worth that day. It needs no key: it does the day once and says only whether it did. Every day is kept for five weeks, one day a week after that.
- **The same visit gets other answers ready** (`src/lib/server/ready.ts`, kept in `ready/boxes` and `ready/sets`): each box's market price and pack value, and Scryfall's list of sets. A pack value takes about a second of work, and the Play Box page asks for every box at once, so before this a new server kept everything waiting for four seconds. A box added since the last visit, or an answer over two days old, is worked out on the spot.
- **The past** came from tcgcsv.com's archive with `python scripts/backfill-prices.py` (weekly from 2024-02-08). Run it again after adding many older cards, to give them a past too: it only downloads days it doesn't have in `~/ccs-prices`, and leaves days the site recorded alone. The archive slows down fast callers, so the first run takes about an hour.
- **As I added cards** counts each card from its added date. From the first day the site recorded, it uses that day's real total, so cards sold or traded since are in it. **Prices only** counts cards that already had a price at the start of the range: first prices are often from before release and far too high.

### Without a connection

For the owner, the Collection, Put away and Trade pages work offline, and changes made there are saved later.

- `src/lib/offline.ts` keeps the last loaded collection and unsent changes in IndexedDB (`ccs-offline`), by account. Signing out clears it, after a warning if changes are waiting.
- `useCollection.ts` shows that copy until the site answers. A change that can't be sent stays in the queue (`waiting`) and goes out, oldest first, after the collection has been loaded again: never from the kept copy, or an undo could put back old cards. The request ID stops a change being made twice. Changes made offline stand alone, so one that is refused is named and the rest still go.
- `public/sw.js` keeps the HTML and files of `PAGES` (`/collection`, `/collection/put-away`, `/collection/trade`, `/life`) when a page asks it to (`keepPages`, production builds only). Pages are asked for from the site first; the kept ones are for no answer, or none in six seconds. Any other page says it needs a connection. Files under `/_next/static` never change under the same name, so kept ones are used right away.
- Don't turn on Next's `experimental.useOffline`: it holds navigation until the connection is back, so the kept pages would never open.
- Scanning, the want list, sets, value, decks and events still need a connection. Prices are the last ones this browser heard.

### Backups

Every morning, before prices are recorded, the whole collection is copied to `users/{uid}/backups/{id}` if anything changed (`src/lib/server/backups.ts`; gzipped JSON, split into `parts/`). Collection > Backups lists them, shows what is different now, and puts one binder or everything back; how it was before that is backed up first. Kept: two weeks of days, two months of weeks, two years of months (`toKeep` in `src/lib/backups.ts`). They live in the same database as the collection, so they help against mistakes, not against losing the database: Export makes a copy to keep elsewhere.

### Want list and price alerts

`/collection/wants` (`src/components/wants/`, rules in `src/lib/wants.ts`): cards to buy, any printing or one in particular, each with a price to wait for. "Watch prices" on a list in the collection adds all of it (`?list=`).

- **Each morning** the same request that records prices (`/api/prices/record`) prices every wanted card (`src/lib/server/wants.ts`), once a day, and sends one notification for all that got to their price. A card is told about once, and again only after its price was more than 5% above the target. An alert that didn't get through is kept in `alerts/state` and sent on the next run; the request then answers 502, so the job shows as failed.
- **Any printing** leaves out World Championship decks, Collectors' Editions, oversized cards and other languages: cheap, but not what is wanted. Sixteen cards go in one Scryfall search.
- **Notifications** go through Firebase Cloud Messaging (`src/lib/server/push.ts`). No key to manage: the App Hosting service account may send, and the browser uses Firebase's own public key. `public/sw.js` shows them and opens the page (its other job is under Without a connection). A device Google says is gone (404) is forgotten, and its page then shows alerts as off.
- **Try it** with "Send a test" on the page (`/api/alerts/test`). On Windows, Chrome's `getNotifications()` can come back empty even when one was shown.
- Test: in `test:collection`.

### Price jumps

Optional, turned on at the bottom of Value over time (`JumpPanel.tsx`; `users/{uid}/settings/jumps` exists while it is on). After each day's prices are recorded, `src/lib/server/jumps.ts` compares every owned card with a week before and sends one notification for those up by enough percent and dollars. A card is told about once, and again only when it goes up as much again or falls back first (`src/lib/jumps.ts`; state in `alerts/jumps`). It uses the devices turned on at the want list. Test: in `test:collection`.

### Which printings and condition

A want or a line of an order takes any printing, only some, or any but some (`Which` in `src/lib/wants.ts`: `only` for one, `some`, `not`; picked in `PrintingsDialog.tsx`), a finish, and the worst condition that will do. `takes()` is the one place that decides whether a printing fits: prices, alerts and orders all ask it.

### Ordering cards

`/collection/order` (`src/components/order/`, rules in `src/lib/shopping.ts`): shares cards out over the stores in the owner's order: the local store, Card Kingdom, TCGplayer. The cards come from the want list, a deck's missing cards, a list in the collection, or pasted text (`?wants`, `?deck=`, `?list=`). **The site never buys anything**: it opens each store with the cards filled in, and the owner checks and pays there.

- **Order wins over price** unless the owner sets how much dearer is too much (`over`). A store without enough copies gives what it has; the rest goes on to the next.
- **Card Kingdom:** prices and stock by condition from its public list (`/api/card-kingdom/stock`, read again after three hours). Its deck builder link takes names only, so the page says which edition and condition to pick, and links each exact card. Its robots.txt closes `/builder` to programs: it is only a link for the owner to open.
- **TCGplayer:** Mass Entry links by product ID, so the printing is exact; finish and condition are chosen on its page, so cards are split into a link for each. Prices are Scryfall's market prices.
- Both link formats come from other projects' write-ups, not from the stores' own documentation, and could change.
- **The local store:** its shelf is searched (below) and a link fills its cart. The owner can also look cards up by hand, or send the store the list.
- **I ordered these** saves an order. Its cards count as on the way, so they aren't ordered twice. **It came** adds them to a binder with what they cost, and takes them off the want list.
- Test: in `test:collection`.

### Searching the local store's shelf

The catalog can leave out cards that a store has (it says nothing when it does, and fills the answer with other cards), so the page says how many it didn't show and offers a look by hand.

`src/lib/server/storeSearch.ts` asks **Shopify's own catalog** (`catalog.shopify.com`, https://shopify.dev/docs/agents/catalog/global-catalog) for a card, limited to the owner's store (`users/{uid}/settings/shop`; never put its name in this repo). It needs no key from the store, and the store's own site is never asked. The request names our profile, `/ucp-agent.json`.

- **Only when the owner presses the button.** The catalog's rules bar automated or scheduled lookups, and keeping prices or stock over 10 minutes. So nothing is saved, the page forgets the results after `SHELF_MINUTES`, and there is no watch and no alert for the store. Don't add one: written consent from Shopify or the store would be needed.
- Without an account it gives 10 listings at a time and says in stock or running low, not how many. A card is asked for up to three pages, and only while the listings are still that card.
- `src/lib/storeStock.ts` reads titles like `Meren (Extended Art) [CMM - 445]` or `Sol Ring [3ED]`; condition and finish come from the listing's options. Product links are used exactly as given (another of its rules).
- An earlier version asked the store itself, signed as a web bot, and was refused (401); then one waited for a key from the store. Both are gone (2026-12-31). The Secret Manager secret `site-request-signing-key` is left over and unused.
- **Never** point this at a store's buylist or anything that has turned programs away.

---

## Box results

`/play-box/results`, owner only (`?box=` for one box; `src/components/results/`, sums in `src/lib/boxResults.ts`): what the cards from opened packs are worth, against what the packs cost and against an average pack (`/api/box-ev`).

- **Cards** come from the scanner (`ScanView` with `into`: a pile of its own, limited to what that box's boosters hold), by hand, or from days already in the collection. An opening keeps its own copy of the cards, so selling one later doesn't change the result.
- **Worth** counts cards at $1 or more (`BULK_FLOOR`, shared with the expected value), at today's price, or the price it was recorded at when there is none today.
- **Cost** is what was typed for those packs, or their share of `playBoxCosts`, or of today's sealed price if nothing was filled in (the page says so).
- **Saving** writes the opening and the box's packs left together, then adds the cards to a binder. If the collection refuses, or it is undone, the opening is taken back and the packs return (`took`).
- Test: in `test:collection`.

---

## Deck checks

On every deck page, for everyone who opens it, and in the MCP tool `check_deck` (rules in `src/lib/deckCheck.ts`, screens in `src/components/deckcheck/`): deck size, cards that are banned, not legal or not out yet, too many copies, cards outside the commander's colors, and commanders that can't be one or can't be paired. The Deck Hub shows only a wrong size ("1 card short"), which needs no lookup.

- **Nothing is stored.** Each visit asks Scryfall about the deck's exact printings, then about the tokens they make, so bans and new sets need no update here.
- **Tokens to bring** groups printings by `oracle_id` and names the cards that make each one. Emblems and helper cards (the Monarch) are in; reminder cards (Foretell) are left out. Counters and dice are read from the rules text.
- **Recently unbanned cards** that Scryfall still lists as banned go through `isStillBanned`.
- Limited and other formats have only a least size; the format "Other" has no rules to check.
- Test: in `test:collection` and `test:mcp`.

---

## Card lookup

`/cards` and `/cards/{Scryfall ID}`, for anyone (`src/components/cards/`, the query and reading of answers in `src/lib/cardSearch.ts`): search every card, then its text, rulings, legality, printings and prices, and the site's decks that run it. On phones it is the magnifier at the top.

- **For the owner** it also says how many are owned and in which binder, adds to the collection or the want list, and searches only owned cards. `useOwner.ts` is how a public page reads the collection; `useCollectionApi()` can't be used there because it sends everyone else away.
- The search lives in the address (`?q=&colors=&type=&format=&max=&sort=&mine=`). The last results stay in memory so Back from a card shows them at once.
- With nothing searched it lists the sets to come and the latest ones (`/api/sets?browse=1`, `browseSets`).
- The browser asks Scryfall itself. Only the card's own page is also asked for on the server (`src/lib/server/scryfallCard.ts`, kept half a day), for its title and the picture in shared links.
- Test: in `test:collection`.

---

## Practice: opening hands and playing alone

`/decks/{id}/hands`, for anyone, and in the deck builder (`src/components/hands/`, the game and odds in `src/lib/hands.ts`): opening hands, mulligans (the first is free in Commander), and the chance of having lands and each category by a turn. After "Keep and play" it is a whole game played alone (`PlayTable.tsx`): turns that untap and draw, tapping, every zone, commander tax, counters, tokens, looking at, searching and milling the library, an opponent's life to count down, and undo.

- **It doesn't know the cards' rules.** Lands come in untapped, and "tap 3 lands" counts lands only: not colors, mana rocks or an X. The player does the rest by tapping.
- **Every move returns a new game**, which is what undo goes back to. The game is kept in `sessionStorage` (`ccs-practice`) until the tab is closed or the deck's list changes; nothing is sent anywhere.
- Typed token names stay out of the usage log through `data-quiet`, which `UsageLog.tsx` respects anywhere.

Test: in `test:collection`.

---

## What can I build?

`/decks/build`, owner only (`src/components/build/`, matching in `src/lib/deckIdeas.ts`): commanders the owner has with how many of their cards go with each, a first draft of 99 from owned cards, every Commander precon by how much of it is owned, and the site's decks.

- **Card facts** are in `public/build/cards.json` and precons in `public/build/precons.json`, made by `scripts/build_deck_ideas.py` every Monday (`limited-stats.yml`). What a card "does" and a commander "wants" are the patterns in `KINDS` there; change them there only.
- **A guess, and the page says so.** A want few cards meet (Goblins) counts for more than a common one (artifacts). Ramp, draw and removal are picked mostly by how much they are played.
- **Any commander** (`allLeaders`, `ideasFor`) lists all of them, owned or not. **Buy cards to make it better** (`candidatesFor`, `buysFor`): cards that aren't owned, each instead of the weakest card doing the same job, the most help for the money first. Game Changers only when asked for. "Add it, then order" saves the deck and opens Order cards with what it is missing.
- A land only counts for a deck that has the colors it is for (`landColors`, from the land cycles): Polluted Delta has no color identity.
- Cards in decks are left out unless the box is ticked; proxies and lists never count; basic lands always do.
- Prices for missing cards: one search for 20 names at the cheapest printing (`cheapest.ts`).
- Test: in `test:collection`.

---

## Deck builder

`/decks/brew` and `/decks/brew/{id}`, owner only (`src/components/brew/`; everything that can be worked out without a network is in `src/lib/brew.ts`). A deck being built is private in `users/{uid}/brews` until "Save to Deck Hub", which writes only what the builder knows about (`hubDeck`) and leaves the description, primer and pods. "Work on it" on a deck page opens it here. If the hub's deck changed since, the builder says so and asks which to keep (`synced`).

- **What counts as owned** (`shelfOf`, `haves`): a copy in a binder or in this deck's own place. A copy in another deck's place (`kind: "deck"`) is **not free**: it shows as "In <deck>" and stays on the list to buy. Lists and proxies never count, basic lands always do. Most decks on the hub have no place of their own in the collection (11 of 14 on 2026-12-31: precons are kept with their set), so `inDecks` (`lib/deckPlaces.ts`) works one out from the deck's list: its own printings first, then any copy. Nothing is moved. The builder, What can I build? and ordering for a deck all go by it; a deck that is taken apart holds nothing.
- **Find cards** (`Finder.tsx`, `findQuery`): Scryfall searches, starting at the commander's color identity and the deck's format. "What it does" uses Scryfall's `otag:` tags; check that a tag exists before adding one, a wrong one just finds nothing. Each card is shown as its cheapest printing (`prefer:usd-low`), so its price is what it costs.
- **Suggestions** (`suggestionsFor` in `deckIdeas.ts`): what fits the commander and each job, by our own card facts and EDHREC's popularity ranking, which Scryfall passes on; plus combos one card away. **Never read edhrec.com or json.edhrec.com from the site or a script**: its terms (August 6, 2024) bar automated requests and copying. The page links to EDHREC and takes what the owner copies there by hand (`namesIn`).
- **Packages** go in without what is there already or is off color (`packageFor`). The staples binder and the land and rock cycles are offered as ready ones.
- **To buy**: TCGplayer market, Card Kingdom, and the cheaper of the two for each card; onto the want list one at a time or all; or into an order (`/collection/order?deck={id}`).
- Changes are kept in this browser at once and saved a moment later (`useBrew.ts`), with undo.

### Bringing decks in
"Import" in the New deck dialog (`importDeck.ts`, `src/lib/deckImport.ts`) takes files (`.txt`, `.csv`, several at once), a pasted list, or an Archidekt link.
- **ManaBox has no way to read a deck by its link**, and its terms (June 9, 2026) close it to robots and data extraction, so the site never asks it for anything. Its own Export (a deck's three dots) makes the text file. A ManaBox or Moxfield link is answered with what to do instead.
- **ManaBox's file** (13 real ones read, 2024 to 2026): `// COMMANDER`, an empty line, the deck with no heading, then `// SIDEBOARD` and `// MAYBEBOARD`. Lines are `1 Name (SET) 123 *F*`. Files from 2024 write a foil as a bare `F` and both names of two-faced cards. Both boards become the builder's maybeboard. Never commit a real one.
- **Moxfield and Archidekt** don't document theirs. Lists: `#tags`, `[Category{noDeck}]`, `^labels^`, `SIDEBOARD:`, MTGO's `SB:`. Tables (`asList`): Moxfield's `Count`/`Edition` (seen), Archidekt's `Finish`/`Edition Code`/`Categories` (not seen). `parseDecklist` also takes headings with or without a count, and groups by card type.
- **When nothing says who leads** (`bossOf`): a legendary card alone at the top or the end, or else the list's first card, as Moxfield writes it, if the whole deck fits its colors and it is out of the alphabet or the only one that could lead. Otherwise nobody does, and the owner picks.
- **Shared from the phone:** the installed site is a share target (`app/manifest.ts`). `/share/deck` turns what was shared into a page that puts it in `sessionStorage` and opens the import dialog. Nothing is saved until the owner says so. Phones pick up a changed manifest a day or so after the site is next opened.

### Themes and a bracket to aim for
Kept on the deck as `themes` and `aim` (`src/lib/aim.ts`). It is `aim`, not `bracket`, because a `bracket` on a deck means the owner set it by hand, and the builder's deck is passed around as one.
- **Themes** are the letters of `KINDS` in `scripts/build_deck_ideas.py`, or a creature type by name, since the numbers in `cards.json` move when a set brings a new type. Up to four. Cards for them come first in suggestions, drafts and upgrades; what the commander asks for then counts for half.
- **The bracket** keeps out what it has no room for (`gateFor`): Game Changers, fast mana, extra turns (4 and up) and mass land denial (5). The last two are Scryfall's `otag:` tags, letters `X` and `N` in `cards.json`. It also shifts what counts (`LEANS`): theme more in 1 and 2, strong and cheap cards more in 4 and 5.
- **The panel on the deck** (`AimPanel`) says what is over the line (`aimCheck`), with Commander Spellbook's check of the deck as it is, asked 1.5 seconds after the last change. Upgrades takes those cards out first, as many as have to go.
- **Combos one card away** aren't suggested for 3 and lower, and the tab says which were left out.

### Upgrades
The builder's Upgrades tab (`src/lib/upgrades.ts`, `components/brew/Upgrades.tsx`; "Find upgrades" on a deck's page opens it) pairs a card to take out with one to put in, and says why.
- **What it goes by:** what the commander asks for, what 14 or more of the deck's own cards are about, how much each card is played, and the four jobs. It is a guess, and the tab says so. The facts are the ones in `cards.json`.
- **What it won't do:** cut commanders, key cards, pieces of the combos in the deck's bracket check, or cards the owner chose to keep; leave the deck with less ramp, draw, removal or board wipes than decks usually have; or swap a land for a spell. Game Changers are left out unless asked for.
- **Counts it quotes are the deck's as it is**, not as it would be after the swaps above it: they can be made in any order.
- **Cards to buy:** `bestFor` picks up to about 165 cards to price, then the swaps are made from those within the price limit.
- **Kept and passed-on cards** are in the builder deck (`stay`, `skip`). A swap only changes the builder's copy; the Deck Hub gets it with Save to Deck Hub.

### Deck history
Every save of a Deck Hub deck keeps the version before in `decks/{id}/history`, the last 30 (`src/lib/server/deckHistory.ts`). Browsers can't read that collection, so the site goes through `/api/deck-history` (owner only), and the AI apps' `restore_deck` uses the same functions.
- **The site keeps the version first, then writes** (`keepDeck` in `components/decks/historyApi.ts`): the deck editor, Save to Deck Hub in the builder, and Delete. If keeping it fails, nothing is changed. A new place that writes a deck's cards has to call it too.
- **Not kept:** marking key cards on the deck's page, and taking a deck apart.
- **Going back** puts the whole deck back (cards, description, guide, pods), except whether it is taken apart, and keeps the version it replaces. Binders aren't touched.
- **A deleted deck** can be brought back on its own page (`/decks/{id}`), by the owner.

### The pull list

`/collection/pull?brew={id}` or `?deck={id}` (`PullView.tsx`, `src/lib/pull.ts`): which copies to take out of which binder for a deck, ticked off while pulling, then moved into the deck in the collection together. It is linked from the builder, from "Save to Deck Hub" and from My copies.

- **Which copies** (`planPull`): those ticked already, those the owner chose, the printings on the deck's list, then whatever means the fewest binders to open. Never one that another deck holds. The trade binder comes last.
- **Order** is by binder, then set, then how the owner files (the same choice as on Put away). `PullBoard.tsx` is the list itself.
- "It isn't in there" goes around that copy; the collection isn't changed. Ticks and choices stay in the browser (`ccs-pull-{id}`) until the cards are moved.
- Test: in `test:collection`.

### Sharing a deck being built

`/decks/shared/{id}` (`src/components/shared/`, `src/lib/sharedDeck.ts`, `src/lib/server/sharedDecks.ts`, `/api/shared-decks`): "Share for comments" under More in the builder makes a link. Friends see the deck as it is at the time, can practice with it, and comment on it, on one card, or name a card to add, which the owner adds with a tap.

- **`sharedDecks/{id}`** holds the owner, the deck's ID and the comments, never the cards, and is closed to browsers. `openBrew` names each field that goes out, so what is owned, foil, turned down or linked stays private: add fields there only if visitors should see them.
- **Friends need no account.** The events cookie (`ccs_guest`) is what lets them take a comment back; only its hash is kept and it never goes out. At most 30 comments a person and 300 a deck. Nobody else can sign as the owner.
- **What's new** is counted in the builder and on the list of decks, against when this browser last opened the comments (`shared-{id}` in `lastSeen`).
- Stopping, or deleting the deck, ends the link for good and deletes the comments. Friends' names and comments never go to AI apps or the usage log (`data-quiet`, and the page is in `quiet`).
- Test: in `test:events`.

### Event pools

`/decks/pools` and `/decks/pools/{id}`, owner only (`src/components/pools/`, rules in `src/lib/pools.ts`): a prerelease, sealed or draft pool, the 40-card deck made of it, practice hands, the rounds, and then the whole pool into a binder when the owner asks. Linked from the Deck Hub and Events.

- A pool is a list of `BrewCard`s: "main" is the deck, "sideboard" the rest. Basics from the land box are counted apart (`basics`), so they never go into the collection.
- **New pool** asks for the format (prerelease, sealed, draft) and the set (`SetPick.tsx`, from `/api/sets`, newest first, sets out within 30 days too), and names the pool after them ("… prerelease 2" for the next kit). Both can be changed in Details. Only the set's own code is kept at first; `MatPhoto` adds the bonus sheets its boosters hold once the card index is there.
- Filled by a photo of the whole mat, the card scanner (`ScanView` with `into`), or a typed list. Changes are kept in this browser first and sent when there is a connection (`usePools.ts`): stores have poor signal.
- **The mat photo** (`src/lib/scan/mat.ts`, run by `mat-worker.ts`, all on the phone; the photo is never sent or kept). Needs the set picked, and that set's small pictures (kept in the `ccs-mat` cache). It finds cards in full view from a grid of starting outlines, settles each on its title, then climbs: the title bar just above, compared with the title of every printing in the set, and on from there. `Titles` holds those titles in short (40 numbers) for a quick look and in full to settle. The sums are in WebAssembly (`dots.ts`, from `scripts/scan-wasm/dots.wat`), with plain JavaScript where that is missing; the scanner's `Corners` uses them too.
- What it can't read but knows is there (a gap about two cards tall) is added as a guess, marked "Check". The Hobbit's book-cover cards are the usual ones: their name isn't at the top. Cards fanned sideways aren't read.
- Every pile is followed down to its lowest card before it is climbed (`pile`): a covered card can pass for one in full view, and everything on top of it was lost that way until 2027-01-01.
- Climbing stops at the first card that lies askew or to one side, and everything above it was lost that way until 2027-01-02. So `comb` goes over the columns between rounds and at the end: it puts pieces of one column together, works out how card size and tilt change over the photo (`plane`), and searches every gap and the space above, along the column's own line, up to 0.29 of a card's width to the side, turned 0.15 (9 degrees) from the rest, and half a card up. The owner's own columns stray 0.13, 0.10 and 0.32, and the owner asked for half as much again.
- In a prerelease or sealed pool every column should have 14 cards (`each`): a column that is complete isn't searched any further, one that is short is searched more finely and accepts a paler title, and the page says which are still short.
- Titles are first compared smeared along the bar (`soften`), so a card whose size is guessed 3% off is still recognized (85% of them, from 61%), and short names like Swamp are marked down when choosing where to look (`easy`), as any smudge looks a bit like them.
- "Send this photo" keeps the photo and what was read on it in `users/{uid}/matPhotos` (only when tapped; parts of 900 KB). `python scripts/mat-photos.py DIR` saves them, outside the repo. Delete them once the reader is tuned.
- A pile whose lowest card isn't found (an odd frame, or lines on the mat that lead its corners astray) is looked for by its titles, followed both ways, and then the card on top is looked for from close by.
- Measured on made-up photos (real card pictures with perspective, tilt, glare, blur) laid out as the owner does: six columns of 14 and the promo. HOB, FRA and TRK, a clear and a poor photo of each, 10 to 27 s on a laptop. Plain mat: 504 of 510 right, two wrong and marked as guesses. Dark blue mat with gold line art: 509 of 510, one wrong name shown as sure. Harder ones (lens distortion, uneven rows, foil sheen, sharpening): at most one wrong in 85. The owner's two real photos of one TRK pool (2027-01-02, kept outside the repo): 79 and 67 of 85 as the phone first read them, 85 and 84 with `comb`, no wrong names (the one missing is the promo, cut off by the edge of the photo). Made-up ones with everything that is off straight in those photos made 1.5 times as much: 80 to 85 of 85.
- A pack of which only the lowest card was seen in full is searched upward too (it was taken for a card on its own until 2027-01-02, which lost 13 cards of a real pool). Titles may be up to a third outside the photo, and `beside` looks for a column next to the outermost ones that the photo cut off. The page says when a column's names run off the edge, and when a prerelease's promo wasn't found.
- Real photos checked at each change (the owner's, kept out of the repo): five, of TRK, MSH and HOB, 85, 84, 84, 84 and 77 of 85; the last has a column cut off by the edge. Scale them the way the browser does (a canvas, "high"): sharp's scaling reads a card or two differently. A title under 0.65 is marked "Check".
- A prerelease promo is read as the set's ordinary printing: the date-stamped ones aren't in the set's picks.
- Test: `npm run test:pools`.

### Scanning just the deck

Photo, scanner and paste each ask what the cards are: the pool, or just the deck. `intoDeck` (`pools.ts`) moves the scanned cards out of the pool into the deck, adds what the pool doesn't have to both, and puts basics the pool lacks down as the land box's. So deck and leftovers can come in either order, and the same scan twice changes nothing. Cards that were in the deck and not in the scan are named, and only come out when the owner says so.

### The forecast

`src/lib/poolForecast.ts`, shown by `Forecast.tsx` on the Build and Rounds tabs. `gradeDeck` (`poolAdvice.ts`) grades a built deck on the scale the suggestions use; a grade becomes a share of games for a player as good as the others. Measured 2027-01-02 on 17Lands' public data, with ratings from the other half of the decks and the player's skill taken out:

- 47,500 sealed decks, 19 sets: a point of grade is 0.83 ± 0.04 points of games won. 114,000 drafted decks (HOB, MSH): 0.95 ± 0.02. In ten steps from weak to strong, forecast and result differ by 0.8 points at most.
- Grades by guess (sets without results) still say something, 1.25 points each, but lie closer together. They're marked rough.
- The average grade is a constant for sealed and for draft, so a set can be off by up to 2 points.

Each round keeps the forecast of the deck as it was when the round was first filled in (`odds`), so later numbers don't change it. `against` adds them up, per pool and over all pools, and `verdict` only says better or worse past 1.6 standard deviations and 8 games.

### Rounds and what they teach

The Rounds tab (`Rounds.tsx`, `src/lib/poolRounds.ts`). A round is started when sitting down and saved as it is filled in: their colors, each game (won, lost, drew, who went first), cards that were hard to beat, a note. "Before the next game" then says what in the deck or the pool answers those cards (`answers` in `setCards.ts`: damage against toughness, what a spell may target), a tip for each, and what to bring in against those colors. The deck's colors are kept with the round (`mine`), as the deck may change.

- **Opening hands**: each game keeps `mull`, `lands` and `hand` (a note). Spells are what is left of 7 less the mulligans. A game can be there without a result (`r`) while it is played; `putGame` keeps lands within the hand and drops an empty last game. A round that was only started counts for nothing in the record (it counted as a draw in "What your rounds say" until 2027-01-02).
- **Who chooses** (`choosing`): a coin flip, or how the roll at the table went, for game 1 (`choice`); after that the loser of the last game, and the same player again after a draw, as in the tournament rules.
- **What happened** (`MARKS`, kept as `marks` by id, and `theirs` for their mulligans): one tap each. Ids stay as they are, as saved rounds use them. Lessons count wins and losses for each, and say when lands were in 40% of at least 8 losses.
- **What your rounds say** (`Lessons.tsx`, below the list of pools): record by own colors, by theirs, going first or second, by lands kept and by mulligans, the cards that keep coming back, and the notes. It only claims a difference (`findings`) with 8 games on both sides and a gap luck makes about 1 time in 10.
- Rounds from before 2027-01-02 have only the games won and lost. A round without games isn't counted.
- **What it cost** (`Pool.paid`, `KitCost.tsx`): the kit or the entry, shared over the cards by today's price (`costsOf`, the same rule as scan groups). "Put in the collection" uses it as each card's cost; for a pool put in before, a button changes the cost of its cards there. That dialog can also make a binder.

### Deck suggestions

"Suggest a deck" on an event pool (`components/pools/PoolAdvice.tsx`, rules in `src/lib/poolAdvice.ts`, numbers from `/api/limited?set=HOB`): the best build for every set of one to five colors, with up to two splashes. Opens by itself after a photo of 60 cards or more. Cards already in the deck can be kept. "Build this deck" can be undone.

- **Numbers:** the `sealed` part of `data/limited-stats/{SET}.json` (17Lands public data); draft numbers for draft pools and for sets without sealed games. A card's rating is its win rate in hand against the average card's, in points, drawn to the middle when seldom seen.
- **Sets too new for 17Lands** (every prerelease): `data/limited-guess/{SET}.json` from `scripts/guess_ratings.py`, a linear model of cost, size, rarity and common phrases (`scripts/guess-weights.json`, fitted with `--fit`). Correlation 0.45 with what cards turned out to do on sets it hadn't seen; rarity alone 0.34. The page says it's a guess. The weekly job makes these from 45 days before release, and drops them once there are numbers.
- **Weights:** from 285,000 sealed decks (19 sets, 1.1 million games), player skill taken out. A point of card rating on one of 23 cards is worth 0.13 points of win rate, one splash costs 1.9, two 2.8, three colors 2.5, four 6.1, five 7.5; each card or land that fixes mana past the third takes 0.25 off, up to five of them (`manaCost`). 16 and 17 lands do the same, 18 worse. Curve and creature count only matter when odd.
- **Checked** on 28,500 pools it wasn't rated from: players with 16+ of its 23 cards won 2.5 points more than their skill predicts, those with 8 or fewer 1.8 less. With guesses only: +1.5 and -0.7, and players' own picks were better than the guess.
- **Two colors first** (the owner's rule, 2027-01-01): more than two full colors comes first only when it is `PULL` (0.75 points) ahead after those costs. Over 1,500 pools that is 1 in 50, and 1 in 15 for TDM, a set made for three. The page always says what the best wider deck would be.
- **Pairs:** `sealed.pairs`, how much better or worse a pair of colors does than its cards say (`build_pairs`). Half the drafts of a set predicted the other half's with a correlation of 0.58. Held to three points.
- **Why, and how it plays** (`src/lib/poolWhy.ts`): sentences from the numbers and the cards' text (`known.ts` asks Scryfall, and goes on without after eight seconds). Archetypes from `/api/archetypes?set=…&from=wizards`, which leaves Draftsim out.
- **Deck name** (`Pool.deck`): a suggestion that is picked brings one ("White-Red Dwarves", `deckName`), changed above the deck. One given by hand stays when another build of the same colors is picked. Shown on the pool, in the list of pools and on the printed deck list.
- **Pictures or List by color and cost**: one switch above both sides (`pool-view` in the browser). The pool's list (`PoolLines.tsx`, `poolLines`) has everything opened, with a check on what is in the deck; a tap puts one more copy in, and after the last one takes all out (`turn`). The eye opens the card.
- **The deck's list** (`BuildList.tsx`, `deckLines` in `pools.ts`): by color, then cost, every printing of a card on one line ("2x"), to pull the deck from the pile of real cards. A tap ticks a card off; ticks stay in that browser and go when another deck is built. Each suggestion has the same list, before it is picked.
- **Sideboard** (`src/lib/poolSide.ts`): worked out from the deck as it is, so it changes with it, and nothing of it is saved. The three best left in the deck's main colors, then cards for a purpose by what they say (artifacts and enchantments, flyers, fast decks, slow decks), filled up to seven with the next best. Rules of thumb, not measured.
- **Every suggestion in full:** reasons, how it plays, curve, mix, what to hold back, and the list, for the other decks as for the best one, with links to each at the top.
- **The curve in two** (`twoCurves` in `src/lib/poolMix.ts`, `Curve.tsx`): above the line what is played on your own turn (creatures, enchantments, artifacts), below it instants and sorceries. A creature with an adventure counts as a creature.
- **The mix** (BREAD: bombs, removal, evasion, aggression, duds; `mixOf`): counts against what most decks run, measured on the same 285,000 sealed decks at equal skill. Bombs (4 points or more above average) about 2 points of win rate each up to three; removal 2 or fewer 0.7 to 1.4 below, 8 or more 0.8 to 1.2 above, also at equal card strength; evasion no difference at any number; duds (2 points or more below) none +2.8, eight -2.5; creatures no difference from 9 to 18. So removal gets 0.8 rating points extra when a deck is chosen (`REMOVAL`, half of what was measured), the others nothing: card strength has them already.
- **Primer** (tab on a pool; `src/lib/poolPrimer.ts`, `src/lib/setCards.ts`, `Primer.tsx`): which answers to keep and which to spend (held against the set's 25 best creatures), what each color can do at instant speed by open mana, its sweepers and best cards, and every pair of colors with its theme, how often it's played (17Lands), what to do about it and what of the pool to bring in. The set's cards come from `/api/set-cards?set=` (Scryfall, kept a day). What to do about a style of deck is rules of thumb on words in its guide, not measured.
- **Not Draftsim:** its terms (September 2026) don't allow its ratings in anything made available to others. Don't fetch or copy them.
- It knows nothing of two cards that work together. Test: `npm run test:pools`.

### Lists to print

Rules in `src/lib/printLists.ts`, the white page in `src/components/print/Paper.tsx`. Printing and saving as a PDF are the browser's own; the menu, footer and controls are `print:hidden`.

- `/decks/print?deck=|brew=|pool=` (`PrintDeck.tsx`): a deck list for a tournament, A to Z with basic lands last. An event pool can list every card opened with how many are played. Linked from a deck page, the builder's "More", and a pool. The player's name and ID are kept only in that browser.
- `/collection/report` (`collection/ReportView.tsx`), linked from Value over time: each binder's total, every card worth $5 or more (or another limit) by name, the rest as one line. Market prices of the day; wish lists and proxies left out. What was paid shows only when ticked.
- Test: `npm run test:pools`.

### Taking a deck apart

"Take apart" on a deck page (`collection/TakeApart.tsx`, `lib/deckApart.ts`) sets `apart` on the deck, then moves its cards out of its place in the collection: each to its set's binder (the same rules as Put away), to Unsorted, or to one binder. The deck stays on the hub, grayed and marked, sorted last. It is left out of event menus and the life counter. "Put it back together" takes the mark off; "My copies" gathers the cards.

- Test: both in `test:collection`; event menus in `test:events`.

---

## Life counter

`/life`, for anyone, up to six players on one phone (`src/lib/life.ts`, `src/components/life/`). It covers the whole screen, keeps it on, and lives in this browser's `localStorage` (`ccs-life`), so a reload loses nothing. `places()` says where each player's panel is and which way it faces; panels are sized with container units so they can be turned. Commander damage comes off the life total too. For the owner, ending a game leaves it in `ccs-life-finished` and opens `/decks/games?from=life`, where the usual form is filled in and saved by hand. `/life` is one of the pages where the usage log doesn't name what is tapped, because the buttons carry players' names.

## Game log

`/decks/games`, owner only (`src/components/games/`, sums in `src/lib/games.ts`): who played, which deck, who won. Kept in `users/{uid}/games`, never in the public `decks`, because it holds friends' names; the usage log doesn't note what is tapped there.

- "Log a game" on a deck or an event opens the form with that deck or the people who signed up (`?deck=`, `?event=`; names never go in the address).
- A deck is matched by its ID, or by name if it was typed before it was added to the site. A game counts for a pod when two or more site decks were played and all of them are in it.
- "Even share" is the win rate if everyone were as likely to win, from the number of players in each game.
- Test: in `test:collection`.

---

## Card scanner

`/scan`, owner only, aimed at Chrome on Android. Point the camera at a card; it is recognized on the phone and joins a list. Nothing reaches the collection until the list has been reviewed (`ReviewScans.tsx`), each card beside its photo.

- **How:** `src/lib/scan/matcher.ts` starts from where the card was, or the guide on screen, or an edge found by `vision.ts`; a tiny network (`Corners`) pulls that outline onto the real corners; then it compares 80 numbers about it with every paper printing; `printings.ts` tells look-alikes apart by comparing Scryfall's pictures only where they differ. It runs in `src/components/scan/worker.ts`, on the phone.
- **Set limit** and **finish** (Auto, Normal, Foil only) shrink what is compared. A printing that comes in one finish needs no guess.
- **Made for a card slinger:** one bright note means the card is done and the next can go down (`sounds.ts`), two quick notes mean the same card twice in a row, a low note means a card can't be read. `landing.ts` notices a copy landing on itself and counts it, and the review asks about it. +1 on the camera adds a copy by hand.
- **When a match counts** (`trust` in `matcher.ts`): a good score, or, when glare or foil spoils it, a clear lead over every other card a few times in a row. A weaker lead still adds the card, marked "hard to read" for the review, so it isn't lost.
- **Foil** (`foil-mark.ts`): cards since Magic 2015 print a star before the language when foil ("HOB ★ EN") and a dot when not. The worker reads that from the camera's full picture until a few looks agree; then it is certain (`by: "mark"`), and also rules out printings that don't come that way. Older cards, or a covered line, fall back to a guess from moving colors (`foil.ts`), shown with a question mark.
- **Scan groups** (`src/lib/scan/groups.ts`, `ScanGroups.tsx`): what the scans cost together is shared over them by today's prices when they are saved. "Save for later" puts them away in `users/{uid}/scanGroups` (gzipped), to carry on with on any device; saving to a binder removes that copy. "Set what earlier cards cost" does the sharing for a day already in the collection.
- **Profit by group** (`/collection/groups`, `GroupsView.tsx`): a group saved with a cost is noted in `users/{uid}/costGroups` with the cards it came with and each one's share, and the page puts it against today's prices. The note never follows the cards: one that was traded still counts. Setting a day's cost replaces the groups noted for that binder and day. A refused or undone save takes its note back (`useCostGroups`).
- **Pictures kept:** one photo per scanned card or stuck moment, only when a card is in view and cropped to it (`cardShape` in `matcher.ts`: never the room) (480×800 JPEG, laid out like the on-screen guide so it can be scanned again, about 45 KB) and its small thumbnails, in `users/{uid}/scanPictures`. They share a key with the events in the usage log. Delete them once the scanner is tuned.
- **Index:** `public/scan` (about 11 MB, downloaded once per phone). New sets are automatic: every day `.github/workflows/scanner-index.yml` runs `scripts/scan-index/update.py`, which adds new printings to a small extra file, and phones fetch it the next time the scanner opens. `build.py` and `corners.py` remake all of it, and are only needed if `raw`/`features` change; those two must match.
- **Set filter** (`src/lib/scan/sets.ts`, `SetFilter.tsx`): sets in tabs, by Scryfall's kind of set and Standard legality. Picking a release takes everything its boosters hold: `boxes` in `index.json`, from `also` in `data/pack-contents/` (MTGJSON; without it, the bonus sheet and the Special Guests of the same day). The daily job keeps it up to date (`set_info` in `scripts/scan-index/common.py`).
- Test: `npm run test:scan` (downloads about 100 card pictures from Scryfall).

---

## Usage log

Records how the **owner** uses the site, to see what to improve. Nobody else is recorded (the privacy page says so; keep it true).

- `src/lib/usage.ts`: `track(what, facts)` does nothing until `UsageLog` starts it for the owner. Events are saved every 15 seconds to `users/{uid}/usage`, and wait in the browser until the database has them.
- `src/components/UsageLog.tsx` records pages, taps, fields used, errors, page speed and API times everywhere. Never log typed text. On the events, sign-in and app-connection pages it doesn't record what was tapped, because names and links show there.
- The scanner and `useCollection` add their own events (`scan ...`, `collection ...`).
- **Read it:** `python scripts/usage-report.py --days 14` (uses your gcloud sign-in). `--photos DIR` also saves the scanner's pictures; keep them out of this public repo.
- **Jumps:** a `jump` event is the page moving by itself, with the page, how much and what moved first (tag and classes, never text). `vital` events carry the page they belong to in `on`; before 2026-12-31 they didn't, and a page's numbers were logged just after the next page opened.

### Pages that don't jump

Nothing may appear above something already on screen. What there is for that:

- `src/lib/lastSeen.ts`: what a page showed last time in this browser (`lastSeen`, `keepLast`), read before the first paint (`useBeforePaint`) and then brought up to date in place. Used for the Play Box list, content warnings, the store's rates and changes by apps. Signing out clears all of it (`forgetLast`).
- `useOwnerSpot()` (`AuthProvider.tsx`): the owner's links and buttons. Signing back in takes about a second on every load, so a small script in `layout.tsx` marks the page when the owner was here last, and those buttons are drawn from the start. It only decides what is drawn, never what is allowed.
- Otherwise a placeholder, swapped for the real thing as a new element (give both a `key`), not one that pushes the rest down.
- Test: `npm run test:usage`.

---

## Key File Map

| Path | What it does |
|---|---|
| `src/lib/firebase.ts` | Firebase init — **guarded behind `if (apiKey)`** to survive SSG builds |
| `src/components/AuthProvider.tsx` | Firebase auth state via `onAuthStateChanged`; export `useAuth()` |
| `src/components/LoginButton.tsx` | Google sign-in/out button in nav |
| `src/components/Navigation.tsx` | Top nav — Collection link admin-only |
| `src/app/play-box/page.tsx` | Box listing — loads from Firestore `playBoxes` |
| `src/app/play-box/[id]/page.tsx` | Box detail — fetches all set cards from Scryfall, shows archetypes |
| `src/app/api/archetypes/route.ts` | Archetype API — calls 17lands + Scryfall + Draftsim, returns tiers |
| `src/app/inbox/page.tsx` | Receipt inbox (unlinked; nothing feeds it since Gmail sync was removed) |
| `src/app/inbox/InboxClient.tsx` | Inbox mutations — Firestore `writeBatch` for approve/reject |
| `src/app/collection/page.tsx` | Card collection, admin-only; the screens are in `src/components/collection/` |
| `src/app/login/LoginForm.tsx` | Google sign-in form on `/login` |
| `public/mana/` | Mana symbol PNGs: `w.png`, `u.png`, `b.png`, `r.png`, `g.png` |

---

## Archetype / Draft Analysis System

The `/api/archetypes?set=FIN` endpoint returns archetypes, mechanics, tiers and card ratings.

Archetypes come from the first source that has them:

1. **`HARDCODED_ARCHETYPES`** in `route.ts` — entered from Wizards prerelease guides. When present it is the **complete** list (The Hobbit supports only five pairs, so it is not padded).
2. **Wizards guide scrape** — slug from `WIZARDS_GUIDE_SLUGS`, or **derived automatically** from the set's Scryfall name (`"Star Trek"` → `star-trek-prerelease-guide`). FRA and TRK get all ten archetypes this way with no hardcoding.
3. **Draftsim scrape** — fallback draft guide
4. **Scryfall multicolor uncommons** — last resort

Hardcoded archetypes: `TLA`, `FIN`, `NEO`, `ECL`, `UNF`, `KTK`, `MH2`, `SOS`, `MSH`, `HOB`. Hardcoded mechanics: `TDM`, `ECL`, `UNF`, `TLA`, `FIN`, `SOS`, `MSH`, `HOB`, `FRA`, `TRK`.

### New sets are automatic

- **Set picker:** `/api/sets` serves Scryfall's draftable set list (fetched ahead twice a day); the Add Box set field suggests from it and fills the box name.
- **Archetypes:** derived Wizards guide slug (above).
- **Bonus sheets:** `BONUS_SHEETS` in `play-box/[id]/page.tsx`, else Scryfall "masterpiece" child sets via `/api/sets` (matches every hand-entered entry).
- **Stats:** the weekly job adds a set once 17Lands publishes its public file.
- Scryfall's `is:booster` flag is missing on 2026 play-booster sets; both Scryfall searches retry without it.

### Draft stats (17Lands public datasets)

17Lands' site APIs say their data is "only for use on 17Lands.com"; only the **public datasets** (17lands.com/public_datasets, CC BY 4.0) are allowed elsewhere. So the app never calls 17Lands at runtime:

- The files moved in November 2026 to the address in `BASE` (it's where the links on the public datasets page go). If they move again the weekly job fails with a message, instead of finding nothing new.
- `scripts/build_limited_stats.py` (Python stdlib) streams `game_data_public.{SET}.PremierDraft.csv.gz` (or `PremierDraftCombined`; and `Sealed` or `SealedCombined` for the `sealed` part) (+ `draft_data` with `--with-draft`) and writes `data/limited-stats/{SET}.json`: color-pair win rates, per-card GIH WR / GP WR / OH WR / GNS WR / IWD, and ATA. Incremental via `manifest.json` (17Lands Last-Modified).
- `.github/workflows/limited-stats.yml` runs it Mondays 09:17 UTC (and on demand, with optional set list / force), committing only real changes — which redeploys.
- `route.ts` reads the file (`loadLimitedStats`); `next.config.ts` `outputFileTracingIncludes` ships the folder with the API route.
- Tiers = quintiles of color-pair win rate, ignoring combos with < 1% of the top pair's games. Card picks use GIH WR (≥ 200 games).
- **Attribution is required:** the box page shows a credit link under "Draft Archetypes"; tooltips show GIH WR, IWD and ATA.
- 17Lands publishes a set's file about 2 weeks after release, so a brand-new set (e.g. TRK in Nov 2026) has archetypes but no tiers until then.

### Pack contents (MTGJSON)

- `scripts/build_pack_contents.py` (stdlib) reads each draftable set's MTGJSON file (`booster.play`, else `draft`, else `default`) and writes `data/pack-contents/{SET}.json`: per sheet the expected cards per pack, the chance a pack has one, sheet size; plus cards and mythics per pack. Big sheet families (FRA's ~100 echoed-pair sheets) collapse into one row. Rebuilt when missing, within 60 days of release, or with `--force`.
- Runs in the same weekly workflow; `/api/archetypes` returns it as `packContents`; the box page shows a Pack Contents panel (with per-box mythic and bonus-sheet estimates) and an MTGJSON credit.

To add guide text for a set by hand: read the Wizards prerelease guide and add to `HARDCODED_ARCHETYPES` / `HARDCODED_MECHANICS` in `route.ts`.

---

### Content warnings (Scryfall art tags)

Play box pages, deck pages and events with a box show a closed "Content warnings" line (`components/ContentWarnings.tsx`): topics, then card names. Never card pictures or hover previews, since the picture is what people want to avoid.

- `data/content-topics.json` holds the topics (each a Scryfall search, mostly its volunteers' `art:` tags) and `hide`, art checked by eye that doesn't show the topic. When unsure, leave the warning in. Check at full size: many tagged spiders and snakes are small.
- `scripts/build_content_notes.py` turns it into `data/content-notes.json`. Run it after changing topics; the weekly stats job runs it too. `--raw FILE` also lists every match with its art, for checking.
- `GET /api/content-notes?box=ID` or `?deck=ID` (`lib/server/contentNotes.ts`). A box gets everything its packs can hold, bonus sheets and Special Guests included; a Jumpstart or Beginner box its own card list (precomputed into the index as `products`); a deck its exact printings.
- Never make server code read a file in `public/` (or list one in `outputFileTracingIncludes`). App Hosting's adapter (14.0.21) then skips copying the rest of `public/`, and every image on the site 404s; that happened 2026-12-15 to 12-17. `test:content-notes` checks for it. A set outside `data/pack-contents` says it hasn't been checked.
- The MCP tools give the same warnings: `get_play_box` and `get_deck` list them by name (`warningsText` in `lib/server/mcp/shared.ts`), `list_play_boxes` just the topics. `/mcp` lists `data/content-notes.json` in `outputFileTracingIncludes` for this.
- Test: `npm run build && npm run test:content-notes` (and `test:mcp` for the tools).

## Pre-Push Hook

Every push runs: **typecheck → lint (warnings only) → build**. This blocks on any TypeScript or build error. Lint warnings are allowed (there are ~31 pre-existing warnings, mostly `<img>` tags and `any` types).

```bash
npm run typecheck   # tsc --noEmit
eslint src          # warnings OK, errors block
npm run build       # next build
```

---

## Blocking Issues (Needs Manual Action)

### 0. Billing (resolved 2026-11-21)

The site went down because the project's billing account ("Firebase Payment") was closed; App Hosting needs Blaze. It is now linked to "My Billing Account". If the site ever returns Google's generic 404 again, check `gcloud billing projects describe cardcaptorstuart` first.

### 1. Firebase not initializing in the browser (resolved 2026-11-22)

The App Hosting env var names were saved with a trailing TAB (`NEXT_PUBLIC_FIREBASE_API_KEY⇥`, also PROJECT_ID, STORAGE_BUCKET, MEASUREMENT_ID), so Next never inlined them and Firebase never started client-side. `next.config.ts` now resolves each value by whitespace-trimmed name, falling back to App Hosting's injected `FIREBASE_WEBAPP_CONFIG`. Retyping the names in the console is still worthwhile but no longer required.

### 2. Custom domain `ccs.stuartrampy.me` (resolved 2026-11-23)

DNS at **Hover**: A `ccs` → 35.219.200.198, TXT `ccs` fah-claim, CNAME `_acme-challenge_tko4xnq2rja5zoh7` → certificatemanager. App Hosting reports host/ownership/cert ACTIVE.

### 3. Google sign-in shows `cardcaptorstuart.firebaseapp.com` (in progress)

`next.config.ts` proxies `/__/auth/*` to firebaseapp.com on both hosts. Branding (name, logo, `/privacy`, `/terms`) submitted for Google verification 2026-11-23. **Before** merging local branch `auth-own-domain` (authDomain = page host), the OAuth web client `413719591693-d58lsnmamjcs6s7lrh4esetebgb5acj9` must list `https://ccs.stuartrampy.me/__/auth/handler` and the hosted.app equivalent as redirect URIs, or sign-in breaks. Check: Google's authorize URL with that redirect_uri must not say `redirect_uri_mismatch`.

---

## Known Issues / Pending Work

| Item | Status | Notes |
|---|---|---|
| Firebase Auth / saving | **Fixed** (Nov 2026) | See Blocking Issues 1 |
| Custom domain `ccs.stuartrampy.me` | **Live** (Nov 2026) | |
| Google sign-in shows firebaseapp.com | **In progress** | See Blocking Issues 3 |
| Deck Hub | **Done** (Nov 2026) | Real decks in Firestore; paste a decklist (Moxfield Export). Moxfield's api2 is behind Cloudflare and 403s Google Cloud and browser-origin requests, so there is no direct import. |
| Deck import from links | **Done** (Nov 2026) | `/api/import-deck?url=`: Archidekt links import fully (public API read server-side; its CORS allows only its own origins), including Archidekt's bracket. Moxfield links only fill the Link field and explain Export/paste: Moxfield's API is behind Cloudflare and refuses other sites; we do not work around that. |
| Commander bracket | **Done** (Nov 2026) | `deck.bracket` (1-5, set in the editor or imported). Unset = estimate from Game Changers (Scryfall `game_changer`, saved per card as `gameChanger`): 0 = 1-2, 1-3 = 3, 4+ = 4, shown as "(est.)". Decks saved before this need one re-save to pick up the flags. |
| Pods / battle boxes | **Done** (Nov 2026) | `deck.pods: string[]`; editor field with suggestions; filter chips on the Deck Hub. |
| Open Pack | **Done** (Nov 2026) | Decrements `remaining`, 8 s Undo; admin-only |
| Inbox "Sync Gmail" | **Removed** (Nov 2026, Stuart's call) | It used Supabase auth (always 401); Gmail read scopes need Google restricted-scope verification (CASA). Removed the route, all Supabase code, `@supabase/supabase-js`, `googleapis`, `@google/genai`. The Inbox page was deleted 2026-11-24: Gmail receipts are dropped from the plan. |
| Bomb Rares showing uncommon (Lorwyn/ECL) | **Likely fixed** (Nov 2026) | Replaying `getTopCardsForArchetype` on live ECL Scryfall data gives rare/mythic for all 30 picks. Probable cause: box 4 briefly defaulted to set code `LRW` (2007 Lorwyn), later corrected to `ECI`→`ECL`. No Firestore record can be stale: the database did not exist until 2026-11-21. Reopen if it recurs. |
| Design system (impeccable) | **Done** (Nov 2026) | `PRODUCT.md` (product truth), `DESIGN.md` + `.impeccable/design.json` (look: "Letter-Set Stationery", a deadpan draft tool on 90s magical-girl stationery; replaced the earlier copper look on 2026-11-24). Scales `paper` (neutral) and `sakura` (the one action color) live in `globals.css`; solid action surfaces use `bg-accent` / `text-on-accent`. Stationery classes: `letterhead`, `washi`, `washi-block`, `sticker`, `gel-underline`, `gel-circle`, `taped-photo`. Default theme is light. Direction contract: `.impeccable/surfaces/`. Play-box colors come from product type. The impeccable design hook runs from `.claude/settings.local.json` (this project only). |
| Set Mechanics for non-guide sets | **Improved** (Nov 2026) | Hand-entered from Wizards for TDM, ECL, UNF, TLA, FIN, SOS, MSH, FRA, TRK, HOB. Other sets use the card scan: keywords described by their reminder text, ability words (Landfall, Eerie…) by the text after the dash, and example cards picked by 17Lands GIH win rate (rarity when there are no stats). |
| Phase 11: CSV Ratings / 17Lands Importer | **Done** (Nov 2026) | Public-dataset pipeline, see Draft stats |
| Live market price for pack cost | **Done** | `marketPrice` field on Add Box + card |
| Pack contents / odds from MTGJSON | **Done** (Nov 2026) | See Pack contents below |

### Done: Live Market Price for Draft/Sealed Cost (kept for reference)

Currently "Draft / person" and "Sealed / person" costs use the stored **purchase price** (`box.cost`) divided by `box.total`. Stuart wants **current market price** (not what he paid).

**Plan:**
1. Add `marketPrice?: string` field to `PlayBox` interface in both `play-box/page.tsx` and `play-box/[id]/page.tsx`
2. Add "Current Market Price" input to the **Add Box** modal in `play-box/page.tsx`
3. Add "Current Market Price" input to the **Edit** modal in `play-box/[id]/page.tsx`
4. In `play-box/page.tsx`, change the cost calculation:
   ```ts
   const packPrice = box.marketPrice && box.total
     ? parseFloat(box.marketPrice) / box.total
     : null;  // show nothing if no market price set
   ```
5. Remove the `est.` label once using market price; replace with a small "update" link for admins

**TCGPlayer API note:** No free public API exists for sealed box prices. Stuart can manually update `marketPrice` as needed.

---

## Recent Work (May 2026 Sprint)

- Migrated all localStorage / Supabase to Firestore
- Firebase Auth Google popup — fixed "offline mode" false-positive
- Play-box listing: instant display with `DEFAULT_BOXES` seed (no loading spinner)
- Play-box detail: `DEFAULT_BOX_INFO` fallback so header/archetypes/button show immediately
- Auto-Fetch Archetypes persists fetched data to Firestore `customArchetypes` field
- TLA (Avatar) archetypes updated with official Wizards prerelease guide data (10 archetypes + 6 mechanics)
- TLA + FIN added to `WIZARDS_GUIDE_SLUGS` and `HARDCODED_MECHANICS`
- Mana symbol PNGs (`w/u/b/r/g.png`) added to `public/mana/`; replaced Lucide icon circles with actual mana symbols in archetype and mechanics sections
- Rarity text labels added to Mana Fixing section cards
- `.vscode/settings.json` disables i18n-ally extension to suppress false-positive warnings
- Set code for Lorwyn Eclipsed corrected to `ECI` throughout
- Default boxes: IDs "2"–"6" only (Kamigawa and Foundations removed until auth works)

---

## Things to Know Before Touching Anything

- **Split and two-faced cards:** Scryfall's `/cards/collection` knows "Fire", not "Fire // Ice". Ask with `askName()` and compare with `cardKey()` (`src/lib/cardName.ts`).

1. **SSG guard in `firebase.ts`** — `db` and `auth` can be `undefined`. Always `if (!db)` guard before Firestore calls.
2. **`export const dynamic = 'force-dynamic'`** — any page doing server-side auth/data needs this or it'll be statically generated without env vars.
3. **`apphosting.yaml`** — contains NO env vars. All Firebase config is set in Firebase Console → App Hosting → Backend → Environment Variables with BUILD availability.
4. **Three-color sets** — `allowThreeColor` flag in `fetch17LandsTiers()` handles sets like Tarkir Dragonstorm.
5. **WUBRG order** — 17lands uses two-letter color pair keys in WUBRG order (W=0, U=1, B=2, R=3, G=4). See `colorsTo17LandsKey()` in `route.ts`.
6. **Mana symbol images** — live in `public/mana/{w,u,b,r,g}.png`. The `ManaIcon` component in `play-box/[id]/page.tsx` renders them. Pass single-letter symbols (W/U/B/R/G).
