## Zingo PC

Zingo PC is a shielded Zcash light-client wallet for desktop (Windows, macOS, Linux), built with Electron and powered by the [Zingolib](https://github.com/zingolabs/zingolib) Rust SDK.

App Store: [https://apps.apple.com/app/zingo-pc/id6763584326](https://apps.apple.com/app/zingo-pc/id6763584326)

---

## Download

Pre-built binaries for each release are available on the [Releases page](https://github.com/zingolabs/zingo-pc/releases).

| Platform           | Format                                                                             |
| ------------------ | ---------------------------------------------------------------------------------- |
| Windows            | `.msi` installer, `.zip` portable                                                  |
| macOS              | `.dmg`                                                                             |
| macOS (App Store)  | [App Store link](https://apps.apple.com/app/zingo-pc/id6763584326)                 |
| macOS (TestFlight) | [Public beta](https://testflight.apple.com/join/qBDKNJqk)                          |
| Linux              | `.deb`, `.AppImage` (x64, and ARM64 for a Raspberry Pi 4/5 or other ARM64 machine) |
| Linux (Flatpak)    | `.flatpak` (x64)                                                                   |

> **Trying the beta:** the TestFlight build is where what is still being tested reaches first, before
> any of it goes to the App Store. It needs a Mac and the TestFlight app; the link
> above joins the public group, no invitation needed. Feedback is welcome from there.

> **Windows users:** if Windows blocks the app on launch, see [Windows blocks Zingo PC from opening](#troubleshooting) in Troubleshooting. Our Windows builds are code signed, but a recently issued certificate has to accumulate reputation before Windows stops flagging it.

---

## Compiling from source

Zingo PC is written in Electron/JavaScript and can be built from source. It will also automatically compile the Rust SDK.

### Pre-requisites

- [Node.js >= 18.0.0 (recommended: v22.18.0)](https://nodejs.org/en/blog/release/v22.18.0)
- [Yarn](https://yarnpkg.com)
- [Rust (stable)](https://www.rust-lang.org/tools/install)
- [CMake](https://cmake.org/download/)

#### Node.js version manager (recommended)

Using a version manager avoids polluting your system with multiple Node.js installs.

```bash
# Example on Arch Linux
paru -S nvm
nvm install 22.18.0
nvm use 22.18.0
```

### Build and run

```bash
git clone https://github.com/zingolabs/zingo-pc.git
cd zingo-pc
yarn setup
yarn build
yarn start
```

`yarn setup` installs with the frozen lockfile and then runs the dependency
scripts the allowlist in `package.json` permits (`lavamoat.allowScripts`), plus
our own `postinstall`. A plain `yarn add` or `yarn remove` re-links
`node_modules` without them, which leaves `keytar`'s build and the patches
behind: run `yarn allow-scripts` again afterwards. Electron has no install
script: it downloads its binary the first time `yarn start` runs it.

### Hardened JavaScript

The renderer runs under [SES](https://github.com/endojs/endo/tree/master/packages/ses)
lockdown: the language intrinsics are frozen before any dependency runs. In
development that is `public/lockdown.js`, loaded from `index.html`. In a
production build [LavaMoat](https://github.com/LavaMoat/LavaMoat) also wraps
every npm package in its own Compartment, with the globals its policy grants
(`lavamoat/webpack/policy.json`, generated; `policy-override.json`, by hand).

After a dependency change, regenerate the policy and commit it:

```bash
LAVAMOAT_GENERATE_POLICY=1 yarn script:build
```

`yarn start` serves the development bundle, which has lockdown but no
Compartments. `yarn start:prod` builds the production bundle, serves it on the
port the unpackaged Electron loads and launches the app against it.

A package that reaches a global the policy does not grant fails at runtime,
typically as `TypeError: … is not an object` or `… is not a function` inside
that package. To find every such gap in one session, run
`yarn start:prod --debug-policy`, use the app, and run `LM_printPolicyDebug()` in
the DevTools console: it prints the entries `policy-override.json` still
needs. Never ship a debug-runtime build.

### Build distributable binaries

```bash
yarn dist:linux        # Linux x64 (AppImage + deb)
yarn dist:linux-arm64  # Linux ARM64 (AppImage + deb), built on an ARM64 machine
yarn dist:win-x64      # Windows x64
yarn dist:win-arm64    # Windows ARM64
yarn dist:mac-x64      # macOS x64 (DMG)
yarn dist:mac-arm64    # macOS ARM64 (DMG)
yarn dist:mac-mas      # macOS universal (Mac App Store)
```

Binaries are output to the `dist/` directory.

### Preparing a release

The version and build number live in several files (`package.json`,
`src/version.ts`, `bin/printversion.{sh,ps1}`, plus the AppStream metainfo for
Flatpak). To bump them all in one shot:

```bash
yarn release:prep <X.Y.Z> <BUILD>
# e.g.
yarn release:prep 2.0.15 142
```

### Design system

[DESIGN.md](DESIGN.md) sets the colours, type, spacing, motion and component
rules every screen follows; the tokens live in `src/theme/tokens.css`. Keyboard
focus shows a ring on every control, and the app follows the system's
"reduce motion" setting.

---

## Features

**Wallet**

- Light client — no full chain download, syncs from a `lightwalletd` server
- Follows the chain while it is open — sync stays at the tip and scans each block as it is mined,
  rather than running to the end and waiting to be asked again, so a payment shows up when it lands
- Looks ten transparent addresses past the last one used, so funds sent to an address you skipped are
  found rather than left behind the first gap
- Multi-wallet support — manage several wallets in the same install; the wallet switcher at the top of the
  sidebar lists them by network, in the order you give them (oldest first until moved; Order list at the foot turns each row into a grip to drag and up/down arrows, within its network), filters them once there are more than six, and adds
  a new one. Every wallet shows its balance (the open one live, the others as they last read it), how its last Sync all went, and
  _Not backed up_ while its seed waits for the check. Each wallet's menu, from `⋯` or a right-click on the row, renames it, or opens its settings, seed phrase / viewing key, rescan or
  delete; for a wallet that is not open, a confirmation says it will be switched to first
- The sidebar's screens have Zingo's own icons, the open one on a blue pill with its icon's accent in green
- The sidebar folds to icons from the button in its header or with `Ctrl+Shift+B` (`⌘⇧B` on macOS),
  for that session only. At its foot, two tiles say how the server and Nym are, each with its own icon, and
  the lock beside Settings (or `Ctrl+Shift+L`, `⌘⇧L` on macOS) locks the app at once
- Multi-network — Mainnet, Testnet and Regtest; the network is chosen when the wallet is created and
  fixed from then on, so several wallets can sit on different networks side by side
- Add wallet, in three steps (how, the details, a review before Create): create one from a fresh BIP-39 seed,
  restore from a seed phrase, import a Unified Full Viewing Key (read-only mode) or open a .dat file already in
  the wallets folder. The first wallet is added full screen on the wallpaper, with buttons in the window's corner that show and change
  the language, the currency and the wallpaper; later ones in a dialog. On the Mac App Store and Flatpak its first step also imports the
  data of another installation. Each takes a name, its birthday (with _Use default_), and under Advanced its
  network, sync performance and server (Auto, a listed server with its round trip, or a custom one; Regtest is custom
  only). A custom server can be tried first with _Test server_, which checks it without touching
  the wallet and says how far it got: the name resolved, the port connected, the server answered, and on which network. Wallet settings move the open wallet to a new server in place when the server is all that changes; with a new sync performance they test it for up to 15 s and reopen the wallet on it
- Seed backup: a wallet created here asks, from a Dashboard notice, to write its words down and type
  three of them back; the check can be repeated from the seed dialog (_Verify again_). Wallets restored
  from a seed, and those from before the check, are not asked
- Seed phrase / UFVK viewer: nothing is read until the system confirms it is you. A strip tells whether
  the seed is backed up (or offers _Back up_); the words show as numbered chips, only the words veiled until _Show words_,
  and are never copyable; the birthday and the viewing key sit on one line each with a copy button. A
  view-only wallet shows its viewing key as a veiled QR with _Copy_ and _Show_
- Per-wallet performance profiles
- Rescan from Settings → Wallet, the wallet's own menu or the Dashboard's sync bar; its _Details_ open a nonlinear scanning map of the
  wallet's ranges, with a legend that highlights one state at a time
- Dashboard: total balance with its fiat value, a _Pools_ dialog (the total over a bar with each pool's
  share, then one row per pool with its total, what is spendable or confirmed, what is still confirming, and its action: Shield on Transparent, Migrate or Simulate on legacy Orchard; the legacy Orchard and
  Sapling pools only when they hold funds, other empty pools dimmed; a click on a pool highlights it), the last five transactions with filters (received, sent, swaps, memos), and the
  server card. _Customize_ (saved) hides the sync bar or the transactions, and
  puts Server Info, Quick Receive (the address and its QR), Quick Send (a guided mini Send: a contact, a typed address or a Zcash
  name as the recipient, the other contacts one click beside it and _Change_ to drop the pick; an amount card
  with its fiat value and Available · Max; a memo only when added; the fee and total over Review & send; checked,
  priced and confirmed in place with the Send screen's own checks and confirmation; _Complete_ opens that screen
  with what is typed) or Request Payment (an
  amount and a memo make a shielded ZIP 321 link, shown as a QR and copied whole) in the right column, as tall as the
  transactions beside it, or nothing. A transaction in the list opens its detail as in History. The list keeps four
  columns (transaction, pool, date, amount); a pending or failed transfer says so beside its title
- Every other wallet kept close to the tip too: they are synced in the background, one after another, when
  the app starts and every 15 minutes, while the app stays in use — see [Syncing every wallet](#syncing-every-wallet)
- A birthday below Sapling activation, which never synced, is raised to activation on restore or on opening
  the wallet, and the app says so once
- A wallet whose file cannot be found stays in the list: the open error says where the file is looked for
  and, when the wallet was last opened from elsewhere, where that was and whether the file is still there

**Transactions**

- Full Zcash address support — Unified, Sapling, Transparent and TEX
- Shielded transactions by default (Ironwood)
- From NU8, Sapling takes no new payments. Send refuses a Sapling recipient, and a unified address
  without Ironwood warns that the payment is public. A unified address with Ironwood and Sapling
  says the funds go to Ironwood. Receive and the address book mark Sapling
  addresses as legacy, and Pools names Sapling as legacy. The address book refuses new Sapling contacts.
  A saved one shows dimmed, offers only Copy and Delete, and an info button says why
- Send, its confirmation, the address book and the transfer detail name a unified address by the
  receivers it carries. A `tu1` address with Ironwood is paid privately and reads as Unified, and one
  with only a post-quantum transparent receiver reads as "Post-quantum transparent". The detail of a
  send shows its address type. Send refuses an address past its expiry height or time
- Max fills in what fits one transaction. A wallet with more notes keeps the rest, which a later send
  can move
- Encrypted memos
- Shielding of the transparent balance, reviewed first: what moves into Ironwood, the fee and the route,
  then a flight from Transparent to Ironwood (through Nym or direct) that follows its transaction into the
  mempool and through its confirmations (or why it failed, with Try again)
- Multi-send — up to 10 recipients in one transaction. The one being edited stays open and the others fold to
  a line. Beside them, one card shows the spendable shielded balance and another sums up the send (recipients,
  network fee, privacy, total, the route it will take) with _Clear_. Privacy is the confirmation's own verdict: Private
  inside one pool, Amount Revealed with a note when the send crosses pools, Deshielded to a transparent address, with Nym
  beside it while the mixnet is ready. A batch mixing shielded and transparent recipients folds its privacy into one line
  that opens to what each side shows
- A send is followed after it is confirmed: Creating, through Nym, in the
  mempool, confirming 1 to 3 of 3, then sent, read from the transactions themselves, drawn as a paper plane
  crossing the three Nym nodes and circling until it lands, with what was sent, a
  line on the current step and five dots for the steps. A failure says where it stopped (creating, sending, rejected
  by the network, or expired later), lights its dot red and is never retried
- Values shown in any of 32 currencies (the ECB reference set, RUB and ARS), chosen in Settings → General
  or from the fiat value on the Dashboard (ZEC only: testnet and regtest coins have no price), searchable, with the currencies of the system's regions
  first. A first install starts in the currency of the system's region. Past transactions keep their USD
  value and show it in USD only; one with no price kept shows none
- Any amount can be typed in the chosen currency instead of ZEC — in Send, in a payment request and in a
  swap; what is sent, requested or swapped is always ZEC
- Payment requests — a `zcash:` link and QR with an optional title, amount and memo, built as you type,
  from Receive
- Scan a payment QR in Send — from an image (file, drag and drop, or a pasted screenshot) or the camera;
  decoded on the device, never stored or sent
- `zcash:` URI scheme handler (ZIP-321 payment requests, including several recipients); Pay URI (Settings → Tools & Insight)
  takes a pasted request or address, says in place what is wrong with it, and opens it in Send for review.
  The parser skips parameters it does not know, and refuses a request with an unknown `req-` parameter
- Transaction history, grouped by month and filtered by kind (received, sent, swaps, shielding, memos),
  each detail saying its state in one pill under the amount, as mobile: Transmitted, In mempool, Confirming n of 3
  (amber) until the third confirmation, then Confirmed (green), or Failed,
  with each swap folded into one row, which opens the swap with its wallet transactions (each a row named as on
  mobile, Payment to the provider, ZEC received or Refund, with its date, amount and `›`, opening its own detail) and the swap's full detail from there; a send to several recipients is one row, its detail listing each recipient as a row with its amount and `›` that opens that recipient (full address to copy, address type, memo, Save contact or Send more, stepping through them and back to the list); a transfer with a memo carries the Messages icon; the first step of a TEX or
  OP_RETURN send reads TEX first step and counts under sent. The detail opens beside the
  list and steps through it with the arrow keys. As in mobile, a send to a contact heads with the contact; a send
  to someone else's address offers Save contact, then Send more once saved; the block explorer is in the footer,
  and a failed send offers Try again (Send filled with its address, amount and memo) and Remove. History is searchable by address, contact name, memo or
  transaction id
- Messages: every memo sent or received, newest first under its month, filtered by received or sent and
  searchable by its text, address or contact name, in one centred column; each memo copies from its icon and
  opens its transfer.
  The sidebar counts the memos received since Messages was last open, and History the transfers received
  since History was last open; opening the screen clears the count and lights those rows in green
  for 5 seconds, as it does a transfer that arrives while the screen is open
- Receive lists the addresses of each kind (Unified, Transparent, Swaps) beside the open one, each named
  by its tag, its contact, its swap or its number; a search that finds nothing in one tab points to the tab that has it.
  The open address takes a tag of its own (_Add tag_ / _Edit tag_, kept with the wallet), and _Verify an address_
  asks the wallet whether a pasted address or payment URI is one of its own.
  _+ New address_ makes it at once: a new unified address is always Ironwood, so there is nothing to choose
- Financial Insight — by amount or by number of sends: weekly activity stacked by recipient (hover or click a week for its breakdown and total; ranges 4W, 3M, 6M, All and Zoom out), where it went as a donut with the network fees as their own slice, and the five largest recipients plus Others with their share, fiat value, and sends, amount and memo bytes when opened; contacts show by name, an unsaved address can be saved as a contact in place, and discreet mode masks the amounts, the chart's axis, the contact names and the addresses
- A start screen on the wallpaper with the wallet's name and network, a progress bar and the step in progress (checking a listed server, opening the wallet and connecting to its server, reading the server's info...), which says when it is slow (after 45 s), shows a fatal error in place with its step and a Copy error button, and offers to create or restore a wallet when there is none

**Servers**

- A wallet opens even when its server does not answer: the balance, the history, the addresses and the keys are
  there, a banner says the wallet is waiting, and it connects and syncs by itself once the server answers
- Three selection modes per wallet. The bottom of the sidebar always names the server with its network, or what is wrong
  with it; its tooltip has the full URI and the mode:
  - **Auto** — Zingo's zingod server on every launch (zec.global, testnet.zec.global), answering or not.
    Switch server moves the wallet elsewhere for the session only
  - **List** — you choose from the published servers. At launch the choice holds while the registry list
    kept from an earlier fetch or the built-in list has it and it answers, and goes back to Auto otherwise; the
    launch asks the registry nothing. With no network at launch the choice
    holds untouched
  - **Custom** — your own `lightwalletd` URI
- **Offline**, a switch under the server choice (new wallet, wallet settings and the Server panel), set per wallet:
  the wallet connects to no server. It can be created, restored or opened that way, and shows the balance, history,
  addresses and keys its file holds. Nothing is synced, rescanned or priced, no swap is quoted or tracked, Send, Swap and Shield are hidden, the
  sidebar, the sync pill and the wallet list say Offline, and Sync all lists it without syncing it. A payment link waits in Send. Turning it off goes
  back to Auto and the sync starts; on an open wallet both ways happen in place
- Live server list from the community registry ([hosh.zec.rocks](https://hosh.zec.rocks)), filtered to online
  clearnet servers and ranked by 30-day uptime; the server lists add the built-in servers it lacks after
  them. It is fetched only over Nym, so until a wallet opens the built-in list (or the last list fetched) applies
- Health indicator next to the active server — green while it answers, amber after an occasional
  failure, red after three in a row or when it answers but cannot serve this wallet. Clicking it
  opens the Server panel at the wallet's mode: Auto switches for the session to ours when it answers up to date, else to the quickest server
  that does (at most 5 blocks behind),
  List picks from the registry timed from here, Custom takes a typed URI, tests it first if asked (its network, block and
  answer time, read straight from the server without touching the wallet) or leads to the wallet settings;
  diagnostics copy from any tab. A server picked there takes over in place: the wallet stays open, the sync restarts on
  the new server, and one that does not answer leaves the wallet on the server it had. A typed server on another network than the
  wallet's is refused
- In Auto on another server, the default server is checked every 10 minutes, and the way back is offered
  once it answers up to date twice in a row. Stay keeps the wallet where it is for the session. The check
  waits while the machine is offline, for 10 seconds after the network comes back, and while a payment is
  being sent
- A server that neither the registry nor the built-in list publishes, that we retire, or that does not
  answer at launch moves the wallet back to Auto rather than leaving it on a dead URI
- "Try Again" on the wallet-open error screen, to retry without changing any settings
- The server list is searchable by address, with the recommended server pinned on top
- Server info names the Zingo PC build (`zpc_<version>-<build>_<commit>`) beside zingolib's

**Privacy**

- Discreet mode, from the eye on the Dashboard or Settings → App Security: ZEC and fiat amounts are masked, contact names keep only their first letter and addresses their first two characters (Dashboard, History, Messages, Insight)
  on the Dashboard, History, Messages, the transfer details and the available balance in Send and Swap,
  until the app restarts
- Nym mixnet, run inside the wallet and always on, for sending a payment, the prices, the server list, name
  lookups and the Maya and THORChain reads of a swap, with a status indicator in the sidebar and the Nym
  Mixnet screen under Settings → General → Manage Nym (or the Nym Mixnet menu item on macOS). Syncing is not
  covered; what rides it and what does not is set out in [The Nym mixnet](#the-nym-mixnet)
- New version notice, outside the Mac App Store and Flatpak (they update themselves): a while after Nym is
  ready, the wallet reads GitHub's releases feed over Nym, at most once a day and never over clearnet, and when a
  newer version or build is out the Dashboard shows a notice with View release and Copy link (when the feed was read
  and there is none, a note says for 5 seconds that this is the latest version). Hiding it lasts until
  the next version; Settings → General turns it off. About & Help says it too, in Check for updates: the newer
  release with a link to its page, or that this is the latest and when that was checked (opened before the check ran,
  it asks then). On the Dashboard's server card, beside Zingo PC, a small pill says Latest once a check confirmed it,
  or names the newer version; clicking that one brings the notice into view, back if it was hidden, lit for 5 seconds
  like a fresh row in History. The version under the sidebar's logo says the same: a check for the latest, or the newer
  version, which opens the Dashboard with the notice (a dot on the logo when the sidebar is folded). Installing stays with you
- No spellchecker: Chromium's downloads its dictionaries from Google, outside the mixnet
- Prices are fetched over the mixnet only; until it is ready the figures read `USD --` rather than
  falling back to clearnet
- Sending fails closed: a payment goes out over the mixnet, or not at all. Shielding the transparent
  balance is a payment by another name and waits the same way
- After the machine wakes, the screen unlocks or the Mixnet Doctor asks, the wallet re-reads the network and
  restarts the Nym client at once when the network moved; a lost client on the same network is restarted by
  zingolib itself, within 30 seconds
- Mixnet Doctor, the same screen as mobile's: a verdict with
  what to do next (Restart connection for a stopped Nym client, Choose server for a server that does
  not answer), Run diagnostics, which asks the server directly from your real IP to tell a dead server
  from a dead mixnet, technical details opened in place with the Nym, indexer and server state and a
  journal, and a report to copy. The journal is kept in memory and is gone with the session

**Swaps**

- Swap ZEC to and from assets on other chains through SwapKit (NEAR Intents, Maya, THORChain and Flashnet)
- Reverse direction keeps the coin chosen and turns the amount around: what the quote would buy becomes the
  amount sold (1 ZEC → 800 USDT becomes 800 USDT → ZEC); with no quote yet the amount is cleared
- Mainnet only. While swaps start the screen says so, and a start that failed (the wallet's swap history
  could not be opened) offers Try again
- Routes compared side by side beside the swap, refreshed every 20 seconds: what arrives, the guaranteed
  minimum, time, fee, cost against the market rate and who holds the deposit; the providers with no route
  stay listed with their reason. Slippage tolerance from presets or a custom value, and the slippage realised
- Both sides of a swap show their value in the chosen currency: ZEC at the live price, the other asset at
  its quoted price. A completed swap keeps its USD values, shown only while the currency is USD
- While the deposit goes out, the swap is drawn as on mobile: the coin sent, the provider and the coin
  received, with a token that crosses the route (lighting the mix nodes when it goes over Nym), and the
  amounts and provider in one line under it
- Swaps followed live, as on mobile: once a sale's deposit goes out, or a purchase is marked paid, the
  token flies from coin to coin through the provider with the step it reached; after half an hour with no
  payment seen (an hour and a half for BTC) a warning leads back to the deposit data. At the end a result
  says what arrived and where, with Shield now when the ZEC landed transparent. A swap still under way
  opens from History the same way, its deposit data folded once marked paid
- Swap status and history, with links to each chain's explorer and refund tracking. A completed swap
  shows the value sent and the fees charged, each fee itemised under the total, and Swap more starts a
  new one the same way; an address outside the wallet that is not a contact can be saved from there. Explorers opens the record of how the swap ran: ids, route addresses and every
  transaction with its explorer
- Asset picker grouped by coin: popular coins first, a coin on several networks asks for the network
  with a wrong-network warning, and a search finds coins by name or ticker and every coin on a network
- When no route is offered, each provider's own reason is given (a minimum to reach, a provider that
  cannot price the pair right now), and a route already quoted is kept while it is still valid. A failed
  quote offers Try again, which waits 5 seconds between presses and shows the seconds left beside it
- A provider that refuses to start a swap it has just quoted is set aside, with its reason, until the
  swap asked for changes, rather than offered again every refresh
- Deposit slip for paying an inbound swap from another wallet: QR, payment link, and the exact amount,
  address and memo, each copied with a click; a token says which network only. Its guidance, like every
  swap message, follows the app's language
- Buying ZEC with a token (USDT, USDC…) from another wallet never goes through Maya or THORChain: their
  memo travels only through the router contract, which no wallet's Send calls, and a plain token transfer
  to their vault is neither seen nor refunded. Those routes are listed as unavailable, with the reason;
  paying with a chain's own coin (BTC, ETH…) keeps them
- Buying ZEC through NEAR for less than $300 first warns that NEAR refunds no mistake (wrong coin, wrong
  network) under that line. The warning can be hidden for good
- The address field reads a QR code (image, screenshot or camera), for the chain on screen only, and checks
  each chain's format: an uppercase bech32 address from a QR is accepted, and a NEAR name that could be
  another chain's address asks for confirmation
- A Maya deposit is paid in one shielded transaction, with its memo in a 0 ZEC note to Maya's memo
  address, when Maya takes it; otherwise, and for THORChain, the memo rides in an OP_RETURN after a
  deshield
- A deposit whose first transaction went out and second did not is finished by Try Again, without
  deshielding a second time
- From NU8, Maya pays purchases and refunds to transparent addresses only
- A NEAR purchase lands shielded, in Ironwood, from any chain, and a NEAR sale's refund goes to a new
  unified address
- When SwapKit refuses the unified address, the swap goes ahead with the transparent one
- An expired purchase is still watched for a late payment: Maya and THORChain swap it if the price holds
  and refund it if it moved; on other providers it is refunded rather than lost
- The addresses made for swaps have their own tab in Receive, Swaps; like the Swap screen, it is absent
  on viewing-key wallets and off mainnet
- When the swap service is busy (it rate-limits the app's key), quotes pause with a countdown and resume
  by themselves
- SwapKit traffic goes over clearnet, not the mixnet, through the system proxy when one is set, until zingolib
  can send its key over Nym ([zingolib#3481](https://github.com/zingolabs/zingolib/issues/3481)); the Maya and
  THORChain reads and the token logos go over Nym. A request that cannot get through says why (the network error, or no answer within the deadline): see [docs/swap-privacy.md](docs/swap-privacy.md)

**Ironwood migration**

- Guided migration of Orchard funds to Ironwood, with progress on the dashboard. It opens from the
  dashboard banner, Settings → Wallet → Open Migration or, on macOS, the Wallet menu. Both show only on a wallet that
  can spend, while there is legacy Orchard to move or a migration running or just finished
- Three choices: Migrate now (one run, the amount visible as it crosses), Private scheduled (standard
  amounts sent in block-height windows, ZIP 318), or Do not migrate for now
- The private plan has a pace (Fast, Balanced, Slow): how many parts share each window, so how many
  batches the move takes. The schedule lists every batch with its state; a batch missed while the
  app was closed is sent from its row, after a notice of what sending it late reveals
- Migrate now ends with the transactions it made, each to copy or open in the block explorer
- Before NU6.3 activates the wizard runs as a simulation: it shows the plan, sends nothing

**Address book**

- Save contacts per network (Mainnet / Testnet / Regtest) — the list filters by the active wallet's network
- "All networks" switch to see everything at once, and an All / Zcash / Swap chains filter
- Contacts are shared by every wallet. A contact that holds an address of the open wallet is listed in the other
  wallets only
- An address of the open wallet with a tag and a contact shows both names, as `tag / contact`
- The address a swap makes is tagged in its own wallet, not in the shared book, and leaves with the wallet
- Contacts on other chains too, with one Swap button that asks which way: Swap to the contact (ZEC → its chain) or
  Swap from it (its chain → ZEC) — the chains that can be swapped with ZEC;
  an address on any other chain is refused by name
- Search contacts by any part of a name, ZNS name, chain or address, in the book and in the picker that
  fills an address field. On Send the picker is always beside the scanner and also offers My wallet: the
  wallet's own unified (the newest In use) and transparent (Public) addresses, with their names
  and, in a third tab, Other wallets: the newest unified address no swap made of each other wallet of the network
  (view-only ones labelled), read once offline at launch for wallets not opened since, with a note saying so. That address, picked or
  pasted, is named after its wallet: a blue Wallet · name tag and "Recognised as your wallet" in the field (no
  contact save), the wallet mark, its name and an Other wallet tag in the send review, and the same in a sent
  transfer's detail; an address that is a contact too shows the contact and a Wallet · name tag, in the Send field
  (with "Recognised as your wallet") as in the detail
- Each contact shows its main action (Send, or Swap for another chain); the rest (Copy address,
  Show QR, Edit, Delete) sit in its `⋯` menu, which a right-click on the row opens too
- Edit a contact in place, and delete one after confirming
- Scan a QR into the address field, for any asset, with the chain chosen when the code's payment link
  names it
- Save a contact from Send, Swap or a transaction's detail without leaving the screen
- Show any contact's address as a QR code, to scan it from another device
- A contact saved from a ZNS alias keeps the name and follows it (see Zcash Names below)

**Zcash Names (ZNS)**

- Type `alice`, `alice.zcash` or `alice.zec` in the recipient field. The name is looked up through the public ZNS indexer
  and shown under the field with the address it points to. It goes into the field when you pick it
- Answers are kept for five minutes, a lookup goes over the mixnet and waits at most 45 s (a name's history 90 s), and a
  lookup that fails says so apart from a name nobody holds
- Network-aware (`Mainnet` / `Testnet`), with a one-click link to the public ZNS explorer page
- Save the alias as a contact: it keeps the name and the address it resolves to. The Address Book
  shows the name next to the contact (`ZNS: alice.zec`)
- Right before a send, the name the recipient was reached by is asked again: a name typed in the field,
  or the name of a contact picked from the Address Book, Quick Send or the contact list. If the owner
  moved it, the confirmation shows the old and the new address and the button sends to the new one; a
  move to a transparent address shows the usual Deshielded privacy level. A contact saved from the name
  then keeps the new address. When the name moved, its history is read too: if it was registered again,
  bought, sold or released since the address you had, the send stops, even when an update came after.
  A name nobody holds any more, or a move to an address on another network, also stops the send. If you
  edit a recipient while its name is being checked, nothing opens and a notice asks you to press again.
  A ZNS name proves nothing about the address behind it: anyone can register a free name for any address
- A pasted or scanned address is paid as it is. If a contact saved from a name holds it, the confirmation
  says so and that the name was not checked: only the name the user went through decides where a payment goes

**Settings**

- Wallpaper for the start and lock screens: Green valley (default), Jade islands, Cypherpunk or none, still or
  moving (never with reduced motion), chosen in Settings → General or with the corner button that names it while the first wallet is added
- One Settings screen, at the foot of the sidebar, with a tab for each group: General (language,
  currency, wallpaper, Nym, the wallets folder on the Mac App Store, the new version notice outside the stores, the live rate), Block Explorers, App Security,
  Wallet (for the open wallet: seed phrase / viewing key, whose dialog holds the backup, wallet settings, rescan,
  Orchard → Ironwood migration, delete), Background Sync, Import Data (Mac App Store and Flatpak only),
  Tools & Insight (Pay URI, Financial Insight; Mixnet Doctor opens from Manage Nym under General) and About & Help (version, license, updates
  outside the Mac App Store, bug reports). Every row starts with its icon. Opens with `⌘,` on macOS
- On macOS the application menu mirrors Settings: Wallet (the Wallet tab except the seed backup, which
  its seed dialog and the Dashboard notice offer, plus Add new Wallet, Pay URI, Shield, Sync all Wallets and Financial Insight), Settings and Help; nothing lives only in
  the menu. Its only shortcuts are the system's own. Windows and Linux have no menu bar: Settings and the sidebar hold it all. The menu, the
  right-click menus included, follows the interface language, and opens in it from launch
- The interface language (English, Spanish, Portuguese, Russian, Turkish) is picked in Settings → General

**Block explorers**

- User-selectable per-network explorer for transactions and addresses
  (Zcashexplorer, ZecBlock, ZecBlock Private, ShieldedScan, Zexplorer, or a custom URL). ZecBlock Private
  looks a transaction up inside the browser page, on Mainnet only. On Testnet it opens ZecBlock. Chosen in
  Settings → Block Explorers and kept with Save

**Security**

- Hardened Electron renderer (sandboxed, CSP, no node integration)
- Hardened JavaScript: SES lockdown freezes the language intrinsics in the renderer and in the main
  process, every npm package runs in its own LavaMoat Compartment with only the globals its policy
  grants, and dependency install scripts run only when allowlisted — see [Hardened JavaScript](#hardened-javascript)
- Optional device authentication for opening the wallet (a lock screen that names the system's own authentication, Windows Hello, Touch ID or the system password, before anything else opens) and signing sends, switched in Settings → App
  Security (turning it off asks the system first). The sidebar's lock locks the app by hand, whatever the switch says,
  and what is under way (a sync, a send, a swap) goes on behind it. Where the system has no authentication set up, the
  switch still works: sends then ask in a confirmation dialog, and opening the app is not locked:
  - macOS: Touch ID
  - Windows: Windows Hello
  - Linux (`.deb`): polkit
- Encrypted credential storage (Keychain / Credential Manager / libsecret) for the auth setting itself,
  falling back to `settings.json` where no secret service is available (Linux AppImage)

**Data portability**

- DMG ↔ MAS first-launch migration assistant (macOS) — imports wallets, address book, settings and swap history from a previous DMG install
- deb/AppImage → Flatpak first-launch migration (Linux) — the same, without copying the wallet files, which the Flatpak reads where they are
- Manual "Import data from another installation" in Settings → Import Data (MAS / Flatpak) or the Settings menu (MAS), with per-item Replace / Merge / Skip choices
- Swap history moves with the rest. Each wallet's records are encrypted with a key derived from that wallet, so they travel with it — to another installation, another machine, or out of a backup. Records left by a version that encrypted them per installation are converted the next time their wallet is opened; until then they can only be read where they were written, and an import that cannot read them says so and leaves them there
- "Change wallets folder location" in Settings → General, which shows the current folder, or the Settings menu (MAS)

---

## The Nym mixnet

The wallet runs its own Nym client, which starts when a wallet opens. It watches the
network route and reconnects by itself after a change or a stall. What the mixnet covers
is the two surfaces zingolib judged highest-linkage (its ADR 0011): sending a
payment, and fetching the price. Syncing is not one of them.

**Goes through the mixnet**

- **Broadcasting a payment.** The transaction is transmitted through the mixnet,
  so the indexer it is submitted to does not learn the IP it came from. This is
  what the mixnet is for: a broadcast is handed to the same indexer that has
  been serving your wallet, and without the mixnet that indexer sees a person
  and a transaction at the same address
- **Shielding the transparent balance**, which is a transmission like any other:
  the Shield button waits for the transport exactly as Send and Swap do
- **The transmissions of the Ironwood migration**, which are payments by another
  name and follow the same rule
- **The ZEC price**, in USD and in any other currency (CoinGecko and Coinbase,
  asked once a minute and every 12.5 seconds until the first price arrives).
  Until the mixnet is ready the figures read `USD --` rather than falling back
- **The server list**, fetched from `hosh.zec.rocks` and kept for six hours.
  Before a wallet opens there is no mixnet to carry it, so the built-in list or
  the last list fetched applies
- **Resolving a `name.zcash` alias**, which asks the Zcash Name Service. Every
  send reached by a name, typed or from a contact saved from one, asks it again
  right before the confirmation
- **The Maya and THORChain reads of a swap**: Maya's deposit settings from
  mayanode and the Midgard queries that follow a Maya or THORChain swap, plus the
  token logos in the asset picker
- **The new version check**: GitHub's releases feed, read at most once a day

**Goes over clearnet**

- **Syncing.** Compact blocks, nullifiers, transparent-address queries, full
  transaction fetches, the mempool — the whole scan talks to your server
  directly. zingolib's ADR 0023 decided that the top of the chain should ride
  the mixnet and records that its implementation is deferred, so the server you
  sync from does see your IP. What the mixnet keeps from it is the IP behind a
  payment. The same holds for the other wallets synced in the background, each
  against its own server
- The server health check behind the indicator next to the active server, which
  asks each server for its latest block over an ordinary connection
- SwapKit traffic: quotes, the commit, tracking and the token catalog. SwapKit
  needs its key in a header, which zingolib cannot send over Nym yet
  ([zingolib#3481](https://github.com/zingolabs/zingolib/issues/3481)). The
  provider therefore sees the IP the request came from, beside the addresses a
  quote has to carry. The Swap screen says so, and
  [docs/swap-privacy.md](docs/swap-privacy.md) has the reasoning
- Anything handed to your browser: a block explorer, a release page, or "Open in
  wallet" on a deposit
- The Nym client's own hostname lookups, which go to Quad9 and Cloudflare over
  DNS-over-TLS and DNS-over-HTTPS (see the antivirus entry under Troubleshooting)

If you want the rest covered too, that is a job for a system-level VPN or
NymVPN; the wallet does not embed one.

**Sending fails closed.** A payment goes out through the mixnet or not at all.
While the Nym client is starting, reconnecting or stopped, sending refuses rather
than falling back — losing the transport is not consent to clearnet. That covers
shielding and a swap deposit too: the screens hold their buttons back and say
what they are waiting for, instead of letting the wallet refuse afterwards.

**Always on.** There is no switch: Zingo PC sends only over Nym, so turning the
mixnet off would only stop payments. The sidebar carries the current state, and
the Nym Mixnet screen (from the sidebar, Settings → General or, on macOS, the
Settings menu) can restart it.

---

## Syncing every wallet

The wallet you have open syncs itself and follows the chain while it is open.
The others used to move only when you opened them, so a wallet you had not
looked at for a while started days behind. Zingo PC now syncs them too, in the
background, while you keep using the one in front of you.

**When it runs**

- By itself, ten seconds after the app has opened its wallet, and again
  15 minutes after each run ends. The time is counted from the end, so a long
  run is never overlapped by the next one
- When you ask, from Settings → Background Sync → Sync all now, after a
  confirmation that says what it will do
- Settings → Background Sync turns the automatic runs off, and
  counts down to the next one while they are on. Turned off, a run only starts
  from that tab's Sync all now or, on macOS, the Wallet menu

**What a run does**

- Takes every wallet except the one open on screen, one after another: Mainnet
  first, then Testnet, then Regtest. Each syncs from its own server — the one
  you chose for it, or for an Auto wallet the fastest of the published ones
- A thin line above every screen says how many wallets are
  done and which one is being synced; _Details_ opens the Sync all dialog: every
  wallet with its state, the open one first, and the automatic-run setting
- From that dialog you can skip the wallet being synced, or cancel the whole
  run after a second press that says what cancelling gives up. Either way what
  has been scanned is kept. _Keep in background_ closes the dialog and the run
  goes on
- A wallet that cannot be synced is passed over with the reason and the server
  it failed on, and the run carries on with the next. The same goes to the log
- An automatic run that ends with nothing to report puts its line away by
  itself. One where a wallet failed leaves it, so you see what happened

**What it costs**

- Sending and shielding take longer while a run is going: the scan and the
  proofs share the processor. They are not held back, only slower
- A run you start yourself keeps the computer from sleeping until it
  ends. An automatic one does not: it comes round every 15 minutes, and keeping
  a laptop awake that often is not something a setting left on should do
- A wallet is never held open twice. Opening on screen the wallet a run is
  syncing makes the run let go of it first, and the wallet open on screen is
  never taken by a run

---

## Troubleshooting

**Q: An older version of Zingo PC will not open my wallet any more**

A: Opening a wallet with a newer version can write it in a newer format, and that is one-way: the
older build refuses a file whose layout it does not know. Stay on the version you upgraded to, or
restore the wallet from its seed phrase in the older one — which is what the seed is for.

---

**Q: After updating on Linux, a wallet is missing or will not open ("No such file or directory")**

A: Since 2.0.21, Zingo PC keeps wallet files on Linux in `~/.local/share/.zcash/` (or
`$XDG_DATA_HOME/.zcash/`). Older versions kept them in `~/.zcash/`, and a wallet created there was
not moved over. Testnet and regtest wallets are in the `testnet3/` and `regtest/` subfolders of
either. The file is not lost.

From 2.0.27 (201), Zingo PC copies it to the new folder by itself the first time it opens that wallet,
and leaves the original where it was. On 2.0.21 to 2.0.27 (200), copy it by hand:

```bash
ls ~/.zcash/
mkdir -p ~/.local/share/.zcash
cp ~/.zcash/zingo-wallet-4.dat ~/.local/share/.zcash/
```

Use the name of your file, and copy rather than move, so the original stays as a backup. Copy only
your Zingo wallet files: `~/.zcash/` is also zcashd's folder (`wallet.dat`, `blocks/`, `chainstate/`).

- **The wallet is still in the list:** after copying, select it again or press "Try Again". The error
  it shows says where the wallet was last opened from.
- **The wallet is gone from the list:** older versions removed a wallet whose file they could not
  find. After copying, add it back with "Restore Wallet from an existent DAT file", using the file
  name. Its alias and server need setting again; nothing in the wallet itself is lost.
- **The file is gone for good:** "Delete wallet" on that error opens "Remove from list", which takes the
  wallet out of the list. With no file there is nothing on disk to delete, and its swap records are kept.

---

**Q: Clicking a `zcash:` payment link doesn't open Zingo PC (Linux AppImage)**

A: The AppImage must be launched at least once from its current location before the OS registers it as the handler for `zcash:` links. After the first launch, cold-start links work automatically. If you move the AppImage to a new path, launch it once from the new location to re-register it.

---

**Q: The camera does not open when scanning a payment QR**

A: Scanning from an image always works; the camera needs the operating system's permission.

- **macOS:** the first attempt asks. If it was refused, allow it in System Settings → Privacy & Security → Camera.
- **Windows:** allow it in Settings → Privacy & security → Camera, including "Let desktop apps access your camera".
- **Linux (Flatpak):** the sandbox grants device access at install; reinstall the Flatpak if it was denied.

If another app holds the camera, the dialog says so. There is no camera on the machine? Use "Choose image", drag an image in, or paste a screenshot.

---

**Q: "Require device authentication" only shows a confirmation dialog on Linux**

A: Device authentication on Linux relies on [polkit](https://www.freedesktop.org/software/polkit/docs/latest/) and a policy file that must be installed at the system level. This is only supported by the `.deb` package, which installs the policy automatically via its post-install script.

If you are running the **AppImage**, system authentication is not available: the option stays usable, and sends ask in a confirmation dialog instead, but opening the app is not locked. Use the `.deb` package instead if you need the system prompt.

If you installed the `.deb` package and it still only shows the dialog, verify the policy file is in place:

```bash
ls /usr/share/polkit-1/actions/co.zingo.pc.policy
```

If the file is missing, reinstall the package or copy it manually:

```bash
sudo cp /opt/Zingo\ PC/resources/co.zingo.pc.policy /usr/share/polkit-1/actions/
sudo chmod 644 /usr/share/polkit-1/actions/co.zingo.pc.policy
```

---

**Q: The app security setting is not being saved securely on Linux (falls back to a plain file)**

A: Zingo PC stores the "Require device authentication" setting in the OS credential store via the [Secret Service API](https://specifications.freedesktop.org/secret-service/latest/) (libsecret). This requires a secrets daemon to be running — typically **GNOME Keyring** or **KDE Wallet**.

If neither is available (e.g. a minimal desktop environment or a headless system), the setting falls back to a plain configuration file, which offers no tamper protection.

To fix this, install and start a compatible secrets daemon:

```bash
# Debian / Ubuntu / Arch (GNOME Keyring)
sudo apt install gnome-keyring        # Debian/Ubuntu
paru -S gnome-keyring                 # Arch

# or KDE Wallet (if using a KDE-based desktop)
sudo apt install kwalletmanager
```

After installing, log out and back in so the daemon starts with your session.

---

**Q: The app shows a blank blue screen and never loads (Linux — Ubuntu 22.04+, Debian 11+, Linux Mint)**

A: Ubuntu 22.04 and later restrict unprivileged user namespaces at the kernel level, which breaks Chromium's built-in process sandbox that Electron depends on.

In order of preference:

- **Flatpak** (recommended): Flatpak runs the app inside its own bubblewrap sandbox, so it does not depend on Chromium's namespace-based sandbox at all. Install the `.flatpak` from the [Releases page](https://github.com/zingolabs/zingo-pc/releases):

  ```bash
  flatpak install Zingo.PC-<version>.flatpak
  ```

- **`.deb` package**: The post-install script sets the `chrome-sandbox` binary as SUID root (the same technique used by the official Google Chrome `.deb`), which restores Chromium's sandbox without relying on user namespaces. If you installed the `.deb` and still see the issue, try reinstalling.

- **AppImage**: The AppImage detects the restriction automatically and disables the Chromium sandbox when needed (a warning is shown). On Ubuntu 24.04 or systems where AppArmor blocks user namespaces and the automatic detection does not catch it, you can launch the AppImage manually with `--no-sandbox`:

  ```bash
  ./Zingo.PC-<version>.AppImage --no-sandbox
  ```

  ⚠️ Note: `--no-sandbox` disables Chromium's process isolation. For a wallet this is a real security concern — prefer the Flatpak or the `.deb` if either is available on your system.

---

**Q: My antivirus warns about `dns.quad9.net` or `cloudflare-dns.com` every time I open Zingo PC**

A: Expected, and it comes from **Mixnet Mode**. Zingo PC runs a Nym client, which starts when a wallet opens. So that its own lookups cannot be intercepted or redirected by whatever DNS your network hands out, the Nym client resolves the hostnames it needs (its API and gateways) through a fixed group of encrypted resolvers instead of the system one: Quad9 and Cloudflare over DNS-over-TLS (port 853) and DNS-over-HTTPS (port 443). This happens once per launch, as the mixnet goes from "Connecting" to "Ready" — which is why the warning is tied to opening the wallet.

Antivirus products that inspect HTTPS traffic cannot decrypt those connections, so they report that the site "may not be displayed correctly". Only hostname lookups travel over them; no wallet data is involved. The mixnet is always on, so the warning comes back with every launch.

The fix is to allowlist those two hosts in your antivirus. That is what hides your IP from the indexer when you send.

Unrelated to this warning: always download releases from the [official Releases page](https://github.com/zingolabs/zingo-pc/releases) and check the digital signature. That, not an antivirus popup, is how you confirm your build is genuine.

---

**Q: Windows blocks Zingo PC from opening ("Smart App Control" or "Windows protected your PC")**

A: Expected on recent releases. Windows weighs **reputation**, not just whether a file is signed, and a signing certificate starts with no history — so early releases can be flagged exactly like unsigned ones. It clears as installs accumulate.

Before working around the warning, confirm the file is ours: right-click it → **Properties** → **Digital Signatures**. There should be a valid signature with a timestamp. And download only from the [Releases page](https://github.com/zingolabs/zingo-pc/releases) — a warning on a file from anywhere else is a different problem.

Then:

- **SmartScreen** (_"Windows protected your PC"_): **More info** → **Run anyway**.
- **Smart App Control** (clean installs of Windows 11 22H2+): no per-app exception exists. It can only be disabled entirely, and **cannot be re-enabled without reinstalling Windows** — we do not recommend it. The block clears once the certificate has built up its reputation.
