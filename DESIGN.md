---
version: alpha
name: Zingo PC
description: >-
  The design system of Zingo PC, the Zcash desktop wallet. It shares
  zingo-mobile's colours and roles and adds what a desktop window needs:
  a denser type scale, wider spacing steps, keyboard focus and hover.
# Values mirror src/theme/tokens.css; src/theme/tokens.test.ts fails when
# the two disagree. Colours come from zingo-mobile's app/theme/tokens.ts:
# change them there first, then here and in tokens.css in the same commit.
colors:
  # Surfaces
  bgCanvas: "#060B12"
  bgSurface: "#031124"
  bgChrome: "#031124"
  bottomSheetBorder: "#05234C"
  borderFocus: "#0B3A75"
  borderSubtle: "#FFFFFF0F"
  bgScrim: "#02060C9E"
  # Text and neutrals
  fgDefault: "#D3E2F8"
  fgMuted: "#8DA0B8"
  fgOptionIcon: "#B1BBC5"
  borderMuted: "#4A6487"
  bgMuted: "#8DA0B8"
  bgMutedSubtle: "#8DA0B81F"
  bgSecondary: "#08182F"
  borderSecondary: "#16498A"
  # Accent (the one green)
  fgAccent: "#149D05"
  borderAccent: "#149D05"
  bgAccent: "#149D05"
  bgAccentSubtle: "#149D051F"
  fgOnAccent: "#060B12"
  fgAccentDisabled: "#16700B"
  borderAccentDisabled: "#0D540C"
  bgAccentDisabled: "#0D540C"
  # Status
  fgSyncing: "#EBFF5A"
  borderSyncing: "#EBFF5A"
  fgScanPending: "#5DBB4C"
  fgWarning: "#F99D00"
  borderWarning: "#65491C"
  bgWarning: "#1E1A10"
  bgWarningSubtle: "#F99D001F"
  fgDanger: "#E5484D"
  borderDanger: "#E5484D"
  bgDanger: "#E5484D"
  bgDangerSubtle: "#E5484D1F"
  borderWarningSubtle: "#F99D006B"
  borderDangerSubtle: "#E5484D73"
  # Special roles
  fgViewOnly: "#8FB4E6"
  bgViewOnlySubtle: "#8FB4E61F"
  borderViewOnlySubtle: "#8FB4E661"
  fgWallet: "#A6CBF8"
  bgWallet: "#0B3A7573"
  borderWallet: "#1E5499"
  bgWalletAvatar: "#0B3A758C"
  borderWalletAvatar: "#2260AB"
  fgWalletRecognized: "#4AD638"
  bgNym: "#07FF94"
  fgNym: "#07FF94"
  bgNymSubtle: "#07FF941F"
  borderNymSubtle: "#07FF9440"
  bgSwitchNym: "#14E76F"
  bgSwitchNymDeep: "#049959"
  # Switch
  bgSwitchOff: "#7E7E7E"
  bgSwitchOnDeep: "#0A4004"
  fgSwitchThumb: "#FFFFFF"
  # Price moves
  fgPriceUp: "#3CC52A"
  fgPriceDown: "#F2878A"
  # Pools
  fgOrchard: "#4E8E96"
  borderOrchard: "#2E5E66"
  bgOrchard: "#0B1D26"
  fgSapling: "#8DBF7A"
  borderSapling: "#314533"
  bgSapling: "#141D1C"
  fgIronwood: "#E4C28F"
  borderIronwood: "#5A4630"
  bgIronwood: "#241A12"
  fgTransparent: "#E6C46A"
  bgTransparent: "#E6C46A1F"
  # Brand and fixed colours
  bgSproutPot: "#5A3A1E"
  fgSwapKitMark: "#FFFFFF"
  fgQrInk: "#060B12"
  bgQrPaper: "#FFFFFF"
  # Categories (contact avatars, chart series)
  fgCategory1: "#149D05"
  bgCategory1: "#149D051F"
  fgCategory2: "#8FB4E6"
  bgCategory2: "#8FB4E61F"
  fgCategory3: "#E6C46A"
  bgCategory3: "#E6C46A1F"
  fgCategory4: "#F07A86"
  bgCategory4: "#F07A861F"
  fgCategory5: "#B79CF2"
  bgCategory5: "#B79CF21F"
  # Sidebar: the open screen's label and icon on its blue pill
  fgNavActive: "#FFFFFF"
  # Wallpaper (start and lock screens)
  wallpaperVignetteCenter: "#02101D4A"
  wallpaperVignetteFoot: "#0209149E"
  bgGlass: "#031124AD"
  borderGlass: "#D3E2F838"
fonts:
  sans: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, system-ui, sans-serif"
  mono: "\"SF Mono\", ui-monospace, Menlo, Consolas, monospace"
typography:
  2xs: { fontSize: "11px", lineHeight: "16px" }
  xs: { fontSize: "12px", lineHeight: "16px" }
  sm: { fontSize: "12.5px", lineHeight: "18px" }
  body: { fontSize: "13px", lineHeight: "18px" }
  md: { fontSize: "14px", lineHeight: "20px" }
  lg: { fontSize: "15px", lineHeight: "20px" }
  xl: { fontSize: "16px", lineHeight: "22px" }
  2xl: { fontSize: "20px", lineHeight: "26px" }
  hero: { fontSize: "28px", lineHeight: "32px" }
weights:
  regular: "400"
  semibold: "600"
  bold: "700"
spacing:
  4: "4px"
  6: "6px"
  8: "8px"
  12: "12px"
  16: "16px"
  20: "20px"
  24: "24px"
  32: "32px"
  48: "48px"
rounded:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  navItem: "11px"
  pill: "999px"
sizes:
  controlHeight: "38px"
  controlHeightSm: "32px"
  buttonHeight: "34px"
  buttonHeightSm: "30px"
  buttonPadX: "15px"
  contentMax: "1120px"
  sidebarWidth: "260px"
  walletPanelWidth: "360px"
  sidebarRailWidth: "68px"
  canvasPadY: "20px"
  canvasPadX: "24px"
  iconSm: "14px"
  iconMd: "16px"
  iconLg: "20px"
  iconStroke: "1.85"
  modalWidth: "480px"
  drawerWidth: "400px"
  summaryWidth: "306px"
  addressListWidth: "322px"
  addressListHeight: "262px"
  qrColumnWidth: "188px"
  routesWidth: "338px"
  contactFormWidth: "334px"
  settingsNavWidth: "210px"
  insightDonutWidth: "340px"
  fullScreenCardWidth: "440px"
  fullScreenWideWidth: "460px"
  fullScreenLockWidth: "380px"
  lockMarkSize: "56px"
  splashMarkSize: "52px"
  splashBarWidth: "220px"
  glassBlur: "10px"
  modalWideWidth: "520px"
  serverListHeight: "140px"
  serverModalListHeight: "260px"
  contactPickerHeight: "320px"
  scanPreviewHeight: "320px"
  mixnetDetailsHeight: "420px"
  syncAllListHeight: "260px"
  modalLargeWidth: "580px"
  migrationPoolSize: "96px"
  poolTileSize: "36px"
  transferAmountWidth: "142px"
  transferAmountWidthCompact: "136px"
  dashboardSideWidth: "300px"
  segmentHeightCompact: "24px"
  messagesWidth: "720px"
  iconButtonCompact: "28px"
  migrationDoneSize: "72px"
  migrationStateSize: "54px"
  migrationNoteSize: "52px"
  migrationPhaseHeight: "76px"
  migrationListHeight: "260px"
  seedTileSize: "36px"
  seedSlotFieldHeight: "58px"
  seedDoneSize: "72px"
  avatarMediumSize: "36px"
  avatarCompactSize: "28px"
  wallpaperBlur: "2.2px"
  insightBarHeight: "5px"
  tooltipWidth: "280px"
  progressHeight: "6px"
  shadowOverlay: "0 24px 64px #000000B3"
motion:
  durationInstant: "120ms"
  durationFast: "140ms"
  durationBase: "200ms"
  durationDrawer: "220ms"
  durationExpand: "240ms"
  durationMedium: "260ms"
  easeEmphasized: "cubic-bezier(0.2, 0, 0, 1)"
  easeStandard: "cubic-bezier(0.4, 0, 0.2, 1)"
  easeOut: "cubic-bezier(0.22, 1, 0.36, 1)"
  easeIn: "cubic-bezier(0.4, 0, 1, 1)"
  easeLinear: "linear"
focus:
  ring: "#8FB4E6"
  ringWidth: "2px"
  ringOffset: "2px"
---

## Overview

Zingo PC is dark and calm: deep blue surfaces, one green accent, and colour
used for meaning, never for decoration. It is the same system as
zingo-mobile, sized for a desktop window (default 1350 × 700, minimum
1150 × 600) and driven by mouse and keyboard.

The redesign changes how the app looks, not what it does. Every feature of
a screen stays when the screen is redesigned.

## How the system governs the UI

`src/theme/tokens.css`, the shared components and this file govern every UI
change, as zingo-adrs record 0023 sets for zingo-mobile.

1. A prototype gives the layout, the content and the flow. Each of its
   values maps to the nearest token, type size or component.
2. A token keeps its value unless the designer changes it. Colours change
   in zingo-mobile first, since both apps share them.
3. A value or a variant the system lacks goes into `tokens.css`, or into the
   shared component as a variant, before a screen uses it. This file changes
   in the same commit.
4. Departures from the system are listed under Exceptions, each one approved
   by the designer.

## Colors

Names are mobile's roles in kebab case: `bgCanvas` is `--bg-canvas`.

- **Surfaces.** `bg-canvas` is the window; `bg-surface` holds cards, panels
  and modals; `bottom-sheet-border` is the edge of a card or field at rest;
  `border-subtle` is the hairline between rows inside a card; `bg-scrim`
  dims the window behind a modal.
- **Text.** `fg-default` for text people read, `fg-muted` for labels,
  captions and secondary text. `fg-muted` passes WCAG AA (4.5:1) on every
  dark background.
- **Accent.** The one green: the main action, success, selection. Text on a
  filled accent, danger or Nym button is `fg-on-accent`.
- **Status.** `fg-syncing` while scanning, `fg-warning` for pending and
  attention, `fg-danger` for errors and destructive actions only.
- **Nym.** `bg-nym` / `fg-nym` say that something travels over the Nym
  mixnet, and nothing else. See the `nym` button below.
- **Pools.** Orchard, Sapling, Ironwood and Transparent each keep their own
  `fg-`, `border-` and `bg-` set wherever a pool is named, and mobile's icon:
  a cut log, a tree, a sprout and an eye (`PoolIcons` holds the two Lucide
  lacks). Transparent funds are written in `fg-transparent`; what is
  spendable in a shielded pool in `fg-accent`, `fg-warning` while part of it
  confirms.
- **Categories.** `fg-category-1` to `5` colour contact avatars and chart
  series. A contact keeps its category for life.
- **Fixed colours.** A QR code is `fg-qr-ink` on `bg-qr-paper`, whatever the
  theme.

## Typography

The system's own faces: `--font-sans` for text and `--font-mono` for
addresses, transaction ids and keys, always at `2xs`: a monospace face
reads larger than the sans at the same size. Every figure uses
`font-variant-numeric: tabular-nums`.

Nine sizes, each with its line height (`--text-*`, `--leading-*`):

| Token | Size | Use |
| --- | --- | --- |
| `hero` | 28 | The total balance |
| `2xl` | 20 | The amount in a modal's hero |
| `xl` | 16 | A view's title, Add wallet's steps, the unlock card |
| `lg` | 15 | A section heading |
| `md` | 14 | A card's title, a progress title |
| `body` | 13 | Body text and buttons: the default |
| `sm` | 12.5 | Row titles and inputs |
| `xs` | 12 | Captions, metadata, tables |
| `2xs` | 11 | Tags, badges, monospace ids |

Weights are 400, 600 and 700 only.

## Layout

- Spacing uses `--space-4` to `--space-32`, mobile's scale, plus
  `--space-48` between desktop sections. A value between steps maps to the
  nearest one.
- The canvas has `--canvas-pad-y` × `--canvas-pad-x` around its content,
  and content stops at `--content-max`.
- Fields and selects are `--control-height` tall, icon buttons
  `--control-height-sm`. Buttons are `--button-height` with `--button-pad-x`
  at the sides and `sm` text; small ones are `--button-height-sm` with `xs`
  text. Their icon is always `sm`.
- Buttons and fields take their natural width; they never stretch to fill
  a row.

### App frame

The sidebar (`--sidebar-width`, `--bg-surface`) holds, top to bottom: the
brand and the fold button, the wallet switcher, the screen links, and the
foot: the server and Nym tiles, then Settings with the lock beside it. The switcher's wallet list floats `--wallet-panel-width`
wide over the sidebar's edge and the screen beside it. Folded it is `--sidebar-rail-width` and
shows icons only; every name moves to the tooltip and the accessible name.
The main column holds the background-sync strip over the screen, and only
the screen scrolls.

- The screen links use the app's own icons (`sideBar/SidebarIcons.ts`, set V1.4), each a base
  stroke and an accent part (`zingoAccent`), all eight fitted to the same optical size (about 20 of 24). An idle icon takes the link's text colour, accent
  included. The active link is a `--border-focus` pill
  (`--radius-nav-item`) with its label and icon in `fg-nav-active` and the accent part in
  `fg-accent`.
- The server and Nym tiles share one row, stacked when folded: an icon
  (`ServerIcon`, `MixnetIcon`), the name and one short word, the rest in the
  tooltip. At rest the tile is `bg-canvas`; amber, red and Nym's mint tint it
  with the `-subtle` background and border of their colour, and the word takes
  the colour itself.
- The lock shows only where the system can authenticate. It covers an app that
  stays mounted, so nothing under way stops.

## Shapes

- `--radius-xs` (4): checkboxes.
- `--radius-sm` (8): tags, icon tiles, small fields, menu items.
- `--radius-md` (12): fields, rows, banners, inner cards.
- `--radius-lg` (16): cards and modals. Desktop only; mobile's sheets use
  their own 28.
- `--radius-pill`: buttons, chips, avatars, toggles.

## Icons

Lucide, through `lucide-react`, drawn by `src/components/ui/Icon.tsx` with a
stroke of `--icon-stroke` (1.85) at every size. Redesigned screens use the
token sizes `sm` (14), `md` (16) and `token-lg` (20). An icon with a `title`
is named for screen readers and shows it as a tooltip; without one it is
decorative.

Nym's logo marks places of status and identity: the sidebar's tile, the title
of its modal, its row in Settings and the swap's flight. Never inside a
`Badge` or a `Button`, which are text. `MixnetIcon` draws it by phase: an arc
orbits it while it connects (amber when retrying), a red ring once lost, grey
when off.

## Components

### Button hierarchy

- `primary`: the main action. One per view or modal footer.
- `secondary`: a real alternative, one per group, never stacked. `bg-secondary`
  with a `border-secondary` edge, `border-muted` on hover, so it holds its
  size beside a solid button; the solid ones paint only inside their border.
- `quiet`: Back, Cancel, Close, Not now, Skip.
- `text`: an inline link that moves forward. Never Back or Cancel.
- `danger` / `dangerText`: destructive actions only.
- `nym`: only on an action that travels over Nym: Send, Shield, the Orchard
  migration and the swap deposit when selling ZEC. While Nym connects or
  retries it stays `nym`, disabled, with the route under it. Swap quotes and
  buying ZEC are never `nym`.

`src/components/ui/Button.tsx` draws them all, at `regular` or `small`
(banners, rows, drawers, toolbars; never beside a `regular` one, nor in the
body or footer of a modal outside its rows and banners), with an optional leading icon and a `busy`
state that shows a spinner and waits. A filled button that is disabled
turns `bg-accent-disabled`. `IconButton` is the round, borderless button
with one icon; its `label` is required and shows as its tooltip.

### Fields

`TextField`, `TextArea` and `Select` share one frame: a label above (with
an optional aside on its right, such as a link or a count), the control,
and a help line below. The control sits on `bg-canvas` with a
`radius-md` edge, `--control-height` tall.

- The edge is `bottom-sheet-border` at rest and `border-focus` in focus,
  `border-accent` when the content is valid and `border-danger` when it is
  not. The help line takes the same tone, and `warning` colours only the
  help line.
- `mono` sets addresses, keys and ids in `--font-mono` at `2xs`.
- `trailing` puts `IconButton`s inside the field, on its right (paste,
  scan, contacts), or a unit such as the ticker; the text stops where they
  start, measured, so one icon leaves no gap for three.
- `Select` is a field that opens a list of its own, portalled to the body:
  `bg-surface` with a `border-focus` edge, the current choice tinted accent
  with a check. Arrows, Home, End, typed letters, Enter and Escape work it.

`Checkbox` and `Radio` carry their label, and the whole line toggles them.
`Switch` is an on/off setting: `accent` for settings, `nym` for the
session's Nym switch only.

### Surfaces and status

- `Card` is a panel on `bg-surface` with a `radius-lg` edge; `Inset` is a
  block inside it on `bg-canvas` (detail rows, a memo, an amount).
- `ListRow` is one line of a list: leading mark, title and subtitle,
  trailing column. With an action it is a button that highlights on hover.
- `Badge` (square corners) says what a thing is: Fully shielded, Contact,
  ZNS. `StatusPill` (round) says a state that changes: Confirmed, Pending,
  Failed. Both take a tone: accent, warning, danger, muted, nym, viewOnly,
  transparent, contact (category 2) or zns (category 5). A `Badge` also
  takes ironwood (the Ironwood pool colours).
- `AlertBanner` is a notice inside a view. `warning` sits on `bg-warning`,
  `danger` on `bg-danger-subtle` and is announced as an alert, `info` on
  `bg-muted-subtle`.
- `EmptyState` is what a list shows with nothing in it. `Skeleton` holds
  the place of loading content.
- `Avatar` is a round mark, 20 (small, inside a detail row), 24 (mini, a
  contact to pick beside a field), 28 (`--avatar-compact-size`, a picked
  contact), 32, 36 (`--avatar-medium-size`, a ranked
  list's rows) or 48: contacts take their category colour and their first
  letter, transactions a neutral icon, or danger when failed, network fees
  warning, with an optional corner mark (the other asset of a swap). A mark
  that is not a letter (`#`, `+3`) goes in as its text.
- `Chip` is a pill that picks one of a few presets, each its own button:
  a chart's range. The one on is accent.

### Overlays and progress

- `Modal` is a dialog in the middle of the window, `--modal-width` wide;
  `Drawer` slides in from the right, `--drawer-width` wide. One that takes
  another's place (a recipient, the next transaction) shows at once: only the
  first one slides and fades in. Both sit on
  `bg-surface` over `bg-scrim`, cast `--shadow-overlay`, are named by
  their title (a state that heads itself, as the send progress, goes
  without one and names the dialog by `label`), close from an X, Escape or the scrim, and take a footer:
  quiet Cancel first, the main action last. While an action runs they are
  not `dismissible`: no X, no Escape.
- `InfoTip` is an info button whose explanation shows while it is hovered
  or focused, up to `--tooltip-width`. A plain hint on a control uses its
  `title`.
- `ProgressBar` (`--progress-height`) shows a share: `syncing` while it
  scans, `accent` when done. `ProgressRing` is the round one at 16, 20 or
  32, and spins when the value is unknown.
- `StepIndicator` lists the steps of a running action, such as the send
  progress: done, now, to do or failed.

### Inventory

Every component lives in `src/components/ui`: Icon, Button, IconButton,
TextField, TextArea, Select, Checkbox, Radio, Switch, Card, Inset, ListRow,
Badge, StatusPill, AlertBanner, EmptyState, Skeleton, Avatar, Chip, Screen, Segmented,
DetailList, DetailRow, Modal,
Drawer, InfoTip, ProgressBar, ProgressRing and StepIndicator. A screen uses
these; a piece the list lacks lands here first.

## Motion

Durations and curves are mobile's `motion.ts`, plus three desktop-only
durations:

- `--duration-instant` (120): hover, focus and icon state.
- `--duration-fast` (140): tooltips, toasts, switches.
- `--duration-base` (200): modals in and out.
- `--duration-drawer` (220): side drawers.
- `--duration-expand` (240): expanding sections.
- `--duration-medium` (260): larger moves inside a view.
- Curves: `--ease-emphasized` for state and layout, `--ease-out` for
  surfaces coming in, `--ease-in` for surfaces leaving, `--ease-standard`
  for small moves, `--ease-linear` for spinners and countdowns.

Every transition uses these tokens. With `prefers-reduced-motion`, motion
drops to a cut.

## Keyboard

Every control shows `--focus-ring` when it has keyboard focus
(`:focus-visible`). Mouse clicks show no ring.

`Ctrl+Shift+B` (`⌘⇧B`) folds and unfolds the sidebar, for the session only.
It is the app's only shortcut besides the system's own, and its button's
tooltip shows it: a shortcut the screen does not show is not added.

## Language

The UI ships in English (default), Spanish, Portuguese, Russian and
Turkish through i18n-js, as zingo-mobile does. `src/i18n/I18nProvider.tsx`
picks the saved language, else the first system language the app speaks,
else English; `useI18n()` from `src/i18n/i18n.tsx` gives `t`, `language` and
`setLanguage`. Tests render with `StaticI18n` (English, nothing saved).

- Strings live in `src/i18n/translations/<lang>.json` under mobile's keys. A
  string mobile already has keeps its key and takes mobile's text in all
  five languages; only strings mobile lacks are written here.
- A key missing in a language shows the English text.
- Each screen pull request moves its strings into these files.
- Russian and Turkish run longest, so layouts take the long text: a modal's
  buttons wrap to a second row, a Settings tab takes two lines, and a `fill`
  Segmented label that still does not fit ends in an ellipsis with its full
  text on hover. A label drops words its surroundings already say (Explorer
  beside an external-link icon, Block height inside the Server card) and is
  never abbreviated. When a narrow place needs a shorter form of one of
  mobile's strings, it gets a key of its own and mobile's stays as it is.
- Shield is mobile's verb in every language: Proteger (es, pt),
  Экранировать (ru), korumaya al (tr).

## Exceptions

None yet.

## Known gaps

The app frame, the Dashboard, Send, Receive, History, Swap (form, review, deposit, detail and asset picker), Messages, the Address Book, Settings, the Dashboard's extras (discreet mode, Customize, quick panels), Financial Insight, the start and lock screens, Add wallet with its settings and delete dialogs, Pay URI, and Sync all with its banner, the Orchard → Ironwood migration, and the seed backup with its seed dialog are done. Send's summary sits
in a column `--summary-width` wide beside the recipients; Receive's address list in one
`--address-list-width` wide, at most `--address-list-height` tall, beside the open address,
whose QR takes `--qr-column-width`; Swap's routes in one `--routes-width` wide beside the
swap; the Address Book's form in one `--contact-form-width` wide beside the list; Settings' tabs in a column `--settings-nav-width` wide beside the open tab; the transfers table is fixed, its amount `--transfer-amount-width` wide (`--transfer-amount-width-compact` on the Dashboard, whose four columns drop Status and show a state that is not confirmed beside the title) and the rest shared out, so the amount is whole at the narrowest window; the Dashboard's right column is `--dashboard-side-width`, its Last Transactions head one line where it fits, with a compact `Segmented` (`--segment-height-compact`); Insight's donut card in one `--insight-donut-width` wide beside the recipients, under the activity chart, each recipient's share a bar `--insight-bar-height` tall; the start screen has no card: its mark (`--splash-mark-size`), the wallet's pill, a `--splash-bar-width` bar and the step in progress sit on the wallpaper, on `bg-glass` with a `border-glass` edge blurred by `--glass-blur`, as do the buttons in the window's top right corner, each with the icon and current value of a preference in Settings (language, currency, wallpaper), which wrap before they reach the card; the full-screen card is `--full-screen-card-width` wide, `--full-screen-wide-width` for a fatal error and for the first wallet's Add wallet steps, `--full-screen-lock-width` for the unlock card with its `--lock-mark-size` device mark, all on the chosen wallpaper (blurred by `--wallpaper-blur`, under a `wallpaper-vignette-*` vignette); any later Add wallet is the same three steps in a modal, whose server list scrolls past `--server-list-height`; the Server panel's list scrolls past `--server-modal-list-height`; the contact picker's contacts past `--contact-picker-height`; the QR scanner's camera preview is at most `--scan-preview-height` tall; the Nym technical details scroll past `--mixnet-details-height`; Sync all's wallet list scrolls past `--sync-all-list-height`; the migration is a `--modal-large-width` modal whose pools are `--migration-pool-size` tiles, its phase art `--migration-note-size` notes in rows `--migration-phase-height` tall, its state marks `--migration-state-size` (`--migration-done-size` when done), and its batch list scrolls past `--migration-list-height`; the seed backup lists its facts beside `--seed-tile-size` tiles, takes each word in a `--seed-slot-field-height` field and ends on a `--seed-done-size` mark. Strings shared with screens not
yet redesigned stay in English until those land: the swap status
(`swapRowLabel`), the slippage descriptions, the hash and tracker labels, the fee types, the shield reason,
the send route (`describeSendRoute`) and what `src/swap` writes itself (quote errors,
providers' reasons, the rate-limit countdown). Every screen keeps its current styles (`Global.css`
variables, now pointing at the tokens; English-only text; icons at relative
sizes `base`, `lg`, `2x`, `3x`; no canvas padding) until its redesign lands. Each redesign pull request moves its screen onto the
tokens and removes it from this list. The native menu stays in English for
now.

## Changing the system

Change the token in `src/theme/tokens.css` and the front matter of this
file in the same commit; a colour changes in zingo-mobile first. The test
`src/theme/tokens.test.ts` compares both.
