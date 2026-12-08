import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import cstyles from "../common/Common.module.css";
import styles from "./Swap.module.css";
import { ContextApp } from "../../context/ContextAppState";
import { ServerChainNameEnum } from "../appstate";
import { useSwapService } from "../../context/ContextSwapService";
import ScrollPaneTop from "../scrollPane/ScrollPane";
import { usePaneOffset } from "../scrollPane/usePaneOffset";
import Utils from "../../utils/utils";
import { describeSendRoute } from "../../rpc/components/mixnetPresenter";
import { native } from "../../electronBridge";
import {
  SwapDirectionEnum,
  SwapKitHttpError,
  SwapKitNetworkError,
  describeEmptyQuote,
  describeQuoteFailure,
  isRateLimited,
  rateLimitWaitMs,
  rateLimitedNotice,
  FAILED_REFRESH_RETRY_MS,
  quoteQuestionKey,
  carryOverRoutes,
  extractFiatValueBasis,
  formatAmountForDisplay,
  providerCustody,
  providerShortLabel,
  describeCostVsMarket,
  quoteAddressPair,
  quoteBindsAddress,
  validateAddressForChain,
  canonicalChainAddress,
  addressFromPaymentUri,
  parseAmountInput,
  toDottedDecimal,
  nearAccountNeedsConfirm,
  nearRefusesSmallRefunds,
  zecNetworkFeeReserve,
} from "../../swap";
import type {
  FiatValueBasisType,
  QuoteInput,
  RouteOptionType,
  TokenEntryType,
  UnavailableProviderType,
} from "../../swap";
import { ZEC_ASSET, isQuotableToken, isZecWrapper, tokenToSwapAsset } from "./swapAssets";
import { DESTINATION_ADDRESS_WARNING, REFUND_ADDRESS_WARNING } from "./addressWarnings";
import { pickChainAsset } from "./pickChainAsset";
import SwapExecute from "./SwapExecute";
import ReviewWarnings from "./ReviewWarnings";
import { useNearSmallWarningHide } from "./useNearSmallWarningHide";
import AssetPair from "./AssetPair";
import { chainDisplayName } from "./chainDisplayName";
import QuoteRefreshRing from "./QuoteRefreshRing";
import AssetPicker from "./AssetPicker";
import QuotesPicker from "./QuotesPicker";
import SlippagePicker, { formatSlippagePercent } from "./SlippagePicker";
import { selectionAcrossRefresh } from "../../swap/selectionAcrossRefresh";
import InsufficientFunds from "./InsufficientFunds";
import ContactPicker from "../common/ContactPicker";
import SaveContact from "../common/SaveContact";
import ScanQrModal from "../common/ScanQrModal";
import AmountCurrencyToggle from "../common/AmountCurrencyToggle";
import SwapKitLogo from "./SwapKitLogo";
import { useUsdAmount } from "../common/useUsdAmount";
import { formatFromUsd, usdRate } from "../../price/fiatQuote";
import { faInfoCircle, faShieldAlt } from "@fortawesome/free-solid-svg-icons";
import { useShieldedRoutes } from "./useShieldedRoutes";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

/** SwapKit's default slippage tolerance, in basis points. */
const DEFAULT_SLIPPAGE_BPS = 100;

/**
 * How long a quote is shown before it is replaced. See the refresh effect for
 * why the providers' own expiries are not used instead.
 */
const QUOTE_REFRESH_MS = 20_000;

/**
 * How long the amount must sit still before it is quoted. Long enough that
 * typing an amount digit by digit asks once, short enough that the wait does
 * not read as the screen ignoring the input.
 */
const QUOTE_DEBOUNCE_MS = 1_000;

/**
 * Floor between two hand-asked quotes. The ring fires immediately on click;
 * without this, holding it down would be one HTTP request per press.
 */
const MANUAL_REFRESH_COOLDOWN_MS = 5_000;

/** The catalog entry the picker starts on, before the user chooses. */
const DEFAULT_TOKEN_IDENTIFIER = "BTC.BTC";

/**
 * The swap screen: pick the other side, state an amount, and quote it.
 *
 * ZEC is always one side. `direction` decides which: outbound sells ZEC,
 * inbound buys it. The screen starts on whichever the wallet's balance
 * suggests, and the user can flip it.
 */
type SwapProps = {
  addAddressBookEntry: (label: string, address: string, chain: ServerChainNameEnum, swapChain?: string) => void;
  tagSwapAddress: (label: string, address: string) => void;
  sendSwapDeposit: (args: {
    depositAddress: string;
    amountAtomic: number;
    memoBytes?: Uint8Array;
    viaSourceAddress?: boolean;
    shieldedMemoAddress?: string;
  }) => Promise<string[]>;
  /** Finishes a deposit that stopped after its deshield. */
  resumeSwapDeposit: (opReturnTxId?: string) => Promise<string[]>;
};

const Swap: React.FC<SwapProps> = ({ sendSwapDeposit, resumeSwapDeposit, addAddressBookEntry, tagSwapAddress }) => {
  const {
    totalBalance,
    currentWallet,
    info,
    readOnly,
    zecPrice,
    fiat,
    addressBook,
    swapToState,
    setSwapTo,
    mixnetView,
    openConfirmModal,
  } = useContext(ContextApp);
  const swapService = useSwapService();

  const [direction, setDirection] = useState<SwapDirectionEnum>(() =>
    (totalBalance?.totalSpendableBalance ?? 0) > 0 ? SwapDirectionEnum.Outbound : SwapDirectionEnum.Inbound,
  );
  const isOutbound = direction === SwapDirectionEnum.Outbound;

  const [tokens, setTokens] = useState<TokenEntryType[] | null>(null);
  // The direction the catalog above was loaded for. The catalog differs by
  // direction and reloads when it changes, so a catalog still on screen after
  // a flip belongs to the direction just left.
  const [tokensDirection, setTokensDirection] = useState<SwapDirectionEnum | null>(null);
  const [catalogError, setCatalogError] = useState<string>("");
  // SwapKit's edge refusing the request outright — a region or ISP block, not
  // a server having a bad day. Told apart from any other failure because the
  // way out is different: a VPN, not waiting.
  const [catalogEdgeBlocked, setCatalogEdgeBlocked] = useState<boolean>(false);
  // The catalog request never reached SwapKit: no connection, or none that
  // gets out. Said as that, with a way to try again, instead of the transport
  // error's own text — "Error invoking remote method 'swapHttp:request':
  // TypeError: fetch failed" is true and tells a user nothing they can act on.
  const [catalogUnreachable, setCatalogUnreachable] = useState<boolean>(false);
  const [catalogRetrying, setCatalogRetrying] = useState<boolean>(false);
  const [selectedToken, setSelectedToken] = useState<TokenEntryType | null>(null);

  const [amount, setAmount] = useState<string>("");
  // Two fields, not one reused across directions: they mean different things
  // and belong to different swaps. Outbound, the destination is where the
  // bought asset lands. Inbound, the refund is where the sold asset returns if
  // the swap fails. Both are on the non-ZEC chain, and keeping them apart is
  // what lets a flip restore what the user already typed for that direction
  // instead of handing them the other side's address.
  const [destinationAddress, setDestinationAddress] = useState<string>("");
  const [refundAddress, setRefundAddress] = useState<string>("");
  // The error waits for the field to lose focus, so the user is told after
  // committing to a value rather than while halfway through typing it.
  const [destinationAddressTouched, setDestinationAddressTouched] = useState<boolean>(false);
  const [refundAddressTouched, setRefundAddressTouched] = useState<boolean>(false);
  const [addressValid, setAddressValid] = useState<boolean>(true);

  // The refund-scope address declared to SwapKit as this swap's wallet side,
  // and the one an outbound deposit's ZIP 320 hop will spend through. Held for
  // the life of a swap intent, and cleared when the intent changes.
  //
  // Derived rather than reserved, so browsing quotes leaves the wallet's index
  // where it was. Committing is what claims it: a deposit paid through this
  // address through the proposal it applies, and every other swap through
  // `SwapExecute`, since an ordinary send never touches it. Until a commit
  // lands, asking again answers with the same address.
  const [ephemeralAddress, setEphemeralAddress] = useState<string>("");

  const [routes, setRoutes] = useState<RouteOptionType[] | null>(null);
  // Alongside the routes rather than derived from them: what a provider said
  // about refusing is in the quote response, and nothing in the routes it
  // returned can reconstruct it.
  const [unavailable, setUnavailable] = useState<UnavailableProviderType[]>([]);
  const [chosenRouteId, setChosenRouteId] = useState<string>("");
  // Whether the id above is the user's decision or ours. A refresh follows
  // the optimum while nobody has said otherwise, and stops the moment someone
  // does — overriding a deliberate pick would be worse than a stale one.
  const [routePickedByUser, setRoutePickedByUser] = useState<boolean>(false);
  // The providers that refused to commit a route for this intent, and what
  // they said. A refusal with an HTTP status is about the route id and not
  // about the moment, so the provider is kept out of the quotes until the
  // user changes the swap they are asking for: re-offering a route every
  // twenty seconds that cannot be taken is an invitation to keep pressing.
  // Listed as unavailable rather than dropped, so the reason stays on screen.
  const [refused, setRefused] = useState<UnavailableProviderType[]>([]);
  const [quoteContext, setQuoteContext] = useState<{
    quoteInput: QuoteInput;
    fiatValueBasis: FiatValueBasisType;
  } | null>(null);
  // What the user is reviewing, taken when they pressed Review.
  //
  // The review used to read `chosenRoute` and `quoteContext` live. Pressing
  // Review does stop the next refresh, but not one already in flight: that
  // answer lands afterwards and rewrites the routes, the quote context and
  // even the selected id, so the figures being confirmed could change while
  // being read, and the swap was built from whatever they became.
  //
  // A copy settles it. The panel behind is free to refresh; what the user
  // agreed to, and what the deposit is built from, is this and only this.
  const [reviewed, setReviewed] = useState<{
    route: RouteOptionType;
    quoteInput: QuoteInput;
    fiatValueBasis: FiatValueBasisType;
  } | null>(null);
  const reviewing: boolean = reviewed !== null;
  const [refreshedAtMs, setRefreshedAtMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [quoting, setQuoting] = useState<boolean>(false);
  const [quoteError, setQuoteError] = useState<string>("");
  // Set while the routes on screen are the last good answer, kept through a
  // refresh that did not bring them back (see carryOverRoutes).
  const [quoteNotice, setQuoteNotice] = useState<string>("");
  // The question the routes on screen answer, and when a quote last brought
  // fresh routes for it.
  const shownQuoteRef = useRef<{ questionKey: string; lastFreshAtMs: number } | null>(null);
  // "The last quote attempt for the current inputs failed" — kept as a separate
  // flag so the auto-fire debounce does not retry the same failing combination
  // forever (amount below provider minimum, no route, network transient…).
  // Cleared whenever an input that affects the quote actually changes.
  const [quoteAttemptFailed, setQuoteAttemptFailed] = useState<boolean>(false);
  // Manual-refresh rate limit. The ring beside the countdown triggers an
  // immediate re-quote; without a cooldown a spammed click would fire one HTTP
  // request per press.
  const [manualRefreshCooldownUntilMs, setManualRefreshCooldownUntilMs] = useState<number>(0);
  // Until when the screen leaves the swap service alone after a 429. Its quota
  // belongs to the app's key and every user waits on it, so a refresh every
  // five seconds, which is what a failed one gets otherwise, would spend it
  // for all of them while it is out. 0 while nothing is held off.
  const [rateLimitedUntilMs, setRateLimitedUntilMs] = useState<number>(0);
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [quotesOpen, setQuotesOpen] = useState<boolean>(false);
  const [slippageOpen, setSlippageOpen] = useState<boolean>(false);
  const [slippageBps, setSlippageBps] = useState<number>(DEFAULT_SLIPPAGE_BPS);
  const [insufficientOpen, setInsufficientOpen] = useState<boolean>(false);
  const [contactsOpen, setContactsOpen] = useState<boolean>(false);
  const [saveContactOpen, setSaveContactOpen] = useState<boolean>(false);
  const [scanOpen, setScanOpen] = useState<boolean>(false);
  // Measured, as the other screens do: the fixed 152px it had left the bottom
  // of the routes below the window once the wallet bar sat above every screen.
  const { paneRef, paneOffset } = usePaneOffset(152);

  const spendable = totalBalance?.totalSpendableBalance ?? 0;

  // Callable from the effect below, from the banner's retry, and from the
  // window regaining focus. The ref-tracked token protects against re-entry:
  // only the most recent invocation writes to state, so a slow first attempt
  // cannot overwrite the success of a fresh retry.
  const loadCatalogRef = useRef<{ cancelled: boolean } | null>(null);
  const loadCatalog = useCallback(async () => {
    if (!swapService) return;
    if (loadCatalogRef.current) loadCatalogRef.current.cancelled = true;
    const token = { cancelled: false };
    loadCatalogRef.current = token;
    setCatalogRetrying(true);
    try {
      // Outbound is the direction where the picked asset is what the user
      // receives, and receiving wrapped ZEC for native ZEC is not a swap
      // anyone means to make. Inbound keeps them: that is ZEC on Solana or
      // NEAR coming home, which is exactly what somebody would want.
      const catalog = (await swapService.listRoutableTokens(isOutbound ? "outbound" : "inbound")).filter(
        (token) => isQuotableToken(token) && !(isOutbound && isZecWrapper(token)),
      );
      if (token.cancelled) return;
      setTokens(catalog);
      setTokensDirection(isOutbound ? SwapDirectionEnum.Outbound : SwapDirectionEnum.Inbound);
      setCatalogError("");
      setCatalogEdgeBlocked(false);
      setCatalogUnreachable(false);
      setSelectedToken(catalog.find((t) => t.identifier === DEFAULT_TOKEN_IDENTIFIER) ?? catalog[0] ?? null);
    } catch (error) {
      if (token.cancelled) return;
      setTokens([]);
      // An edge block gets the banner and no error line: the banner already
      // says more, and better, than the raw message would.
      const edgeBlocked = error instanceof SwapKitHttpError && error.isEdgeBlocked;
      const unreachable = error instanceof SwapKitNetworkError;
      setCatalogEdgeBlocked(edgeBlocked);
      setCatalogUnreachable(unreachable);
      setCatalogError(edgeBlocked || unreachable ? "" : describeQuoteFailure(error));
    } finally {
      if (!token.cancelled) setCatalogRetrying(false);
    }
  }, [swapService, isOutbound]);

  useEffect(() => {
    loadCatalog();
    return () => {
      if (loadCatalogRef.current) loadCatalogRef.current.cancelled = true;
    };
  }, [loadCatalog]);

  // Retry silently when the window regains focus while the banner is up. The
  // flow it serves: user reads the banner, alt-tabs to their VPN client,
  // comes back. If it works the banner goes without them asking. This is the
  // desktop counterpart of the mobile wallet retrying on app foreground.
  useEffect(() => {
    if (!catalogEdgeBlocked) return;
    const onFocus = () => loadCatalog();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [catalogEdgeBlocked, loadCatalog]);

  // Only the changes that make a shown quote meaningless clear it: flipping
  // direction swaps which side is ZEC, and a different asset prices something
  // else entirely.
  //
  // The amount and the slippage are deliberately not here. They do produce a
  // fresh quote, but through the auto-fire below, which replaces the numbers
  // in place. Clearing here instead would blank the panel on every keystroke
  // and bring it back a second later.
  //
  // The address is not here either, though it is in the quote's inputs. It
  // re-quotes through the same auto-fire as the amount, for the same reason:
  // typing one should replace the numbers rather than blank the panel.
  useEffect(() => {
    setRoutes(null);
    setUnavailable([]);
    setChosenRouteId("");
    setRoutePickedByUser(false);
    setRefused([]);
    setQuoteContext(null);
    setReviewed(null);
    setQuoteError("");
  }, [direction, selectedToken]);

  // A swap intent is a direction and an asset; change either and this is a
  // different swap, so the next quote asks the wallet again. Carrying one
  // address across intents would let a provider tie two unrelated swaps to a
  // single identifier, which is the whole thing the ephemeral scope avoids.
  useEffect(() => {
    setEphemeralAddress("");
  }, [direction, selectedToken?.identifier]);

  // If the user picked a wrapped-ZEC token while inbound and then flips to
  // outbound, the chip would point at an asset we are about to refuse to
  // route to. Snap it back to a safe default so the form stays consistent.
  useEffect(() => {
    if (!isOutbound || !selectedToken || !tokens) return;
    const ticker = (selectedToken.ticker || selectedToken.symbol || "").toUpperCase();
    if (ticker === "ZEC") {
      setSelectedToken(tokens.find((t) => t.identifier === DEFAULT_TOKEN_IDENTIFIER) ?? tokens[0] ?? null);
    }
  }, [isOutbound, selectedToken, tokens]);

  // Arriving from the Address Book, first half: point the direction and the
  // asset chip at the contact's chain. Waits for the catalog, which is what
  // turns a chain code into a selectable asset.
  //
  // The address is deliberately not set here. Choosing the asset changes the
  // counterparty chain, and the effect below that clears an address whenever
  // the chain changes runs in that same commit and wiped it — which is why
  // arriving from the Address Book used to land on an empty field.
  //
  // The direction first, and the asset only from the catalog of that
  // direction. The catalog reloads on a flip and selects its default when it
  // lands, so an asset picked from the catalog still on screen was replaced
  // moments later, after the address had gone in and the handoff had been
  // consumed: Swap From arrived on the default asset and an empty field.
  useEffect(() => {
    if (!swapToState || !tokens || tokens.length === 0) return;
    // The contact is the far side of the swap, on either direction: outbound
    // it is where the bought asset goes, inbound where a refund returns.
    if (direction !== swapToState.direction) {
      setDirection(swapToState.direction);
      return;
    }
    if (tokensDirection !== swapToState.direction) return;
    const match =
      (swapToState.swapKitId && tokens.find((t) => t.identifier === swapToState.swapKitId)) ||
      pickChainAsset(tokens, swapToState.swapChain);
    if (!match) {
      // Nothing in the catalog sits on that chain, so there is no swap to set
      // up. Dropped rather than left pending, which would retry forever.
      setSwapTo(null);
      return;
    }
    setSelectedToken(match);
  }, [swapToState, tokens, tokensDirection, direction, setSwapTo]);

  const counterpartyChain = selectedToken?.chain ?? "";
  const shielded = useShieldedRoutes({
    direction,
    sellChain: isOutbound ? "ZEC" : counterpartyChain,
    providers: (routes ?? []).map((r) => r.provider),
  });

  // An address that was valid for the previous chain is almost certainly wrong
  // for the new one, and leaving it in the field invites sending to it.
  useEffect(() => {
    setDestinationAddress("");
    setRefundAddress("");
    setDestinationAddressTouched(false);
    setRefundAddressTouched(false);
  }, [direction, counterpartyChain]);

  // Arriving from the Address Book, second half: the asset has landed and the
  // chain now matches the contact's, so the address goes in and the handoff is
  // consumed. Declared after the effect above so that in the commit where the
  // chain changes, the clear runs first and this writes over it.
  //
  // Consumed once, so coming back to this screen later does not refill a field
  // the user deliberately emptied.
  useEffect(() => {
    if (!swapToState || direction !== swapToState.direction) return;
    // Only once the catalog of this direction is the one on screen, or the
    // reload still on its way would replace the asset and clear the field.
    if (tokensDirection !== swapToState.direction) return;
    if (counterpartyChain.toUpperCase() !== swapToState.swapChain.toUpperCase()) return;
    if (swapToState.amount) setAmount(swapToState.amount);
    if (swapToState.direction === SwapDirectionEnum.Outbound) {
      setDestinationAddress(swapToState.address);
      setDestinationAddressTouched(true);
    } else {
      setRefundAddress(swapToState.address);
      setRefundAddressTouched(true);
    }
    setSwapTo(null);
  }, [swapToState, direction, tokensDirection, counterpartyChain, setSwapTo]);

  // Whichever field is live for the current direction. Both sit on the non-ZEC
  // chain: outbound the bought asset lands there, inbound the sold asset
  // returns there. The wallet's own ZEC address is never typed — it is the
  // ephemeral one this screen derives.
  const activeAddress = isOutbound ? destinationAddress : refundAddress;
  const setActiveAddress = isOutbound ? setDestinationAddress : setRefundAddress;
  const activeAddressTouched = isOutbound ? destinationAddressTouched : refundAddressTouched;
  const setActiveAddressTouched = isOutbound ? setDestinationAddressTouched : setRefundAddressTouched;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const valid = await validateAddressForChain(counterpartyChain, activeAddress, currentWallet?.chain_name);
      if (!cancelled) setAddressValid(valid);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeAddress, counterpartyChain, currentWallet]);

  const addressShowError = activeAddressTouched && activeAddress.trim().length > 0 && !addressValid;
  // What is quoted, swapped to and saved: an uppercase bech32 address as the
  // lowercase one SwapKit and the providers take.
  const canonicalAddress = canonicalChainAddress(counterpartyChain, activeAddress);

  // Contacts for the chain being asked for. Zcash entries written before swaps
  // existed carry no `swapChain`; the address book migration stamps them ZEC
  // on read, so this comparison holds for old and new alike.
  const chainContacts = useMemo(
    () => (addressBook ?? []).filter((c) => (c.swapChain ?? "") === counterpartyChain),
    [addressBook, counterpartyChain],
  );
  const activeContactLabel = useMemo(
    () => chainContacts.find((c) => c.address === canonicalAddress)?.label,
    [chainContacts, canonicalAddress],
  );
  const activeAddressSaved = useMemo(
    () => chainContacts.some((c) => c.address === canonicalAddress),
    [chainContacts, canonicalAddress],
  );

  // Saving asks for the label, which is the only thing the contact needs that
  // is not already on screen. `chain` is mainnet because swaps are mainnet-only;
  // `swapChain` is what actually identifies a Bitcoin or Ethereum address.
  const saveActiveAddress = (label: string) => {
    const save = () =>
      addAddressBookEntry(label, canonicalAddress, ServerChainNameEnum.mainChainName, counterpartyChain);
    if (nearNeedsConfirm) confirmNearAccount("Save contact", save);
    else save();
  };

  // A NEAR name that could be another chain's address is confirmed before it
  // is saved or swapped to. A saved contact was confirmed when it was saved.
  const nearNeedsConfirm: boolean = counterpartyChain === "NEAR" && nearAccountNeedsConfirm(canonicalAddress);
  const confirmNearAccount = (title: string, onConfirm: () => void) =>
    openConfirmModal(
      title,
      "This is a valid NEAR account name, but addresses from other chains can look like one too, and NEAR does not refuse them. " +
        `Confirm this is a NEAR account: ${canonicalAddress}`,
      onConfirm,
    );
  const nearWarning = useNearSmallWarningHide();

  const amountNumber = parseAmountInput(amount);
  const amountValid = Number.isFinite(amountNumber) && amountNumber > 0;
  // Only meaningful when this wallet is the one paying. Inbound, the funds come
  // from somewhere else entirely and this wallet has no idea what that account
  // holds — refusing on our own ZEC balance would be answering a question
  // nobody asked.
  const overBalance = isOutbound && amountValid && amountNumber > spendable;

  // Selling ZEC, the amount can be typed in USD; the swap is always quoted and
  // sent in ZEC. It follows the price until the review opens.
  const usdAmount = useUsdAmount({
    zecText: amount,
    setZecText: setAmount,
    zecPrice: fiat.price,
    available: isOutbound && info.currencyName === "ZEC",
    frozen: reviewing,
  });

  // Buying ZEC, the amount is in the coin paid, and can be typed in USD too.
  // The coin's price is asked of SwapKit once per coin, before any quote of
  // it; a quote of that coin answers it as well.
  const coinId = !isOutbound ? (selectedToken?.identifier ?? "") : "";
  const [askedPrices, setAskedPrices] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!coinId || !swapService || askedPrices[coinId] !== undefined) return;
    let live = true;
    swapService
      .usdPrice(coinId)
      .then((found) => live && setAskedPrices((known) => ({ ...known, [coinId]: found ?? 0 })))
      .catch(() => live && setAskedPrices((known) => ({ ...known, [coinId]: 0 })));
    return () => {
      live = false;
    };
  }, [coinId, swapService, askedPrices]);
  const quotedCoinPrice =
    quoteContext && quoteContext.quoteInput.sellAsset.swapKitId === coinId
      ? quoteContext.fiatValueBasis.sellUsdUnitPrice
      : 0;
  const coinPrice = coinId ? quotedCoinPrice || askedPrices[coinId] || 0 : 0;
  const coinSymbol = selectedToken?.ticker ?? selectedToken?.symbol ?? "";
  const rate = usdRate(fiat, zecPrice);
  const buyUsdAmount = useUsdAmount({
    zecText: amount,
    setZecText: setAmount,
    zecPrice: coinPrice * rate.perUsd,
    available: !isOutbound && info.currencyName === "ZEC",
    frozen: reviewing,
  });
  // The field as it is typed, whichever side is paid.
  const amountEntry = isOutbound ? usdAmount : buyUsdAmount;

  // Emptying the amount means there is nothing to quote, but the panel must not
  // blank the instant the number hits zero: erasing the last digit of `0.02` to
  // retype `0.03` passes through an empty field, and clearing there would make
  // the quote jump away and back on every edit. Debounced with the same window
  // as the auto-fire, so only a field *left* empty clears.
  useEffect(() => {
    if (amountValid) return;
    const timer = setTimeout(() => {
      setRoutes(null);
      setUnavailable([]);
      setChosenRouteId("");
      setRoutePickedByUser(false);
      setQuoteContext(null);
      setQuoteError("");
      setQuoteNotice("");
      setQuoteAttemptFailed(false);
    }, QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [amountValid]);

  // The quote needs an asset and an amount. The address is the review's
  // requirement, not the quote's.
  const canQuote = !!swapService && !!selectedToken && amountValid;
  const addressReady = activeAddress.trim().length > 0 && addressValid;

  const deriveEphemeral = useCallback(async (): Promise<string> => {
    if (ephemeralAddress) return ephemeralAddress;
    const raw: string = await native.derive_refund_address();
    const parsed = JSON.parse(raw) as { encoded_address?: string };
    if (!parsed.encoded_address) {
      throw new Error("the wallet named no refund address for this swap");
    }
    setEphemeralAddress(parsed.encoded_address);
    return parsed.encoded_address;
  }, [ephemeralAddress]);

  // The counterparty address the next quote should carry, empty while there
  // is nothing valid to carry. Canonical here so the value compared against
  // the committed quote below is the same one that was sent.
  const boundAddress = addressReady ? canonicalAddress : "";

  const requestQuote = useCallback(async () => {
    if (!swapService || !selectedToken) return;
    setQuoting(true);
    setQuoteError("");
    // Set once the question is built, so a refresh that fails outright can
    // still be matched against the routes on screen.
    let questionKey: string | null = null;
    // The routes on screen that this refresh did not bring back but that still
    // stand: a price the provider committed to until its expiry is not taken
    // away because the provider missed one refresh.
    const carriedFrom = (freshRoutes: readonly RouteOptionType[]): RouteOptionType[] =>
      questionKey
        ? carryOverRoutes({
            questionKey,
            shownQuestionKey: shownQuoteRef.current?.questionKey ?? null,
            shownRoutes: routesRef.current ?? [],
            freshRoutes,
            lastFreshAtMs: shownQuoteRef.current?.lastFreshAtMs ?? null,
            nowMs: Date.now(),
          })
        : [];
    // Says which routes are from an earlier quote, and until when they hold.
    const noticeFor = (carried: readonly RouteOptionType[]): string => {
      if (!carried.length) return "";
      const names = carried.map((r) => providerShortLabel(r.provider)).join(", ");
      const expiries = carried.map((r) => r.expiresAtMs).filter((ms): ms is number => !!ms);
      const until = expiries.length
        ? ` It is valid until ${new Date(Math.min(...expiries)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
        : "";
      return `${names}: from an earlier quote, not in the last refresh.${until}`;
    };
    try {
      const ephemeral = await deriveEphemeral();
      const other = tokenToSwapAsset(selectedToken);
      const quoteInput: QuoteInput = {
        sellAsset: isOutbound ? ZEC_ASSET : other,
        receiveAsset: isOutbound ? other : ZEC_ASSET,
        // SwapKit reads a dot-separated decimal whatever the user's locale.
        sellAmountHumanDecimal: toDottedDecimal(parseAmountInput(amount)),
        ...quoteAddressPair({ isOutbound, ephemeralAddress: ephemeral, boundAddress }),
        slippageBps,
      };
      questionKey = quoteQuestionKey(quoteInput);
      const result = await swapService.quote(quoteInput);
      const carried = carriedFrom(result.routes);
      const refusedProviders = new Set(refusedRef.current.map((row) => row.provider));
      const routesNow = [...result.routes, ...carried].filter((r) => !refusedProviders.has(r.provider));
      const carriedProviders = new Set(carried.map((r) => r.provider));
      if (routesNow.length > 0) {
        shownQuoteRef.current = {
          questionKey,
          lastFreshAtMs: result.routes.length > 0 ? Date.now() : (shownQuoteRef.current?.lastFreshAtMs ?? Date.now()),
        };
      }
      // No route is a real answer about the market right now, not a glitch:
      // the amount sits below every provider's minimum, or the liquidity is
      // gone. SwapKit says which in `providerErrors`, so quote the minimum
      // when that is the reason — "no route" sends the user hunting for a
      // fault when all they need is a slightly larger amount.
      setQuoteError(routesNow.length === 0 ? describeEmptyQuote(result.rawResponse, quoteInput.sellAsset.ticker) : "");
      // An empty answer counts as a failed attempt: asking the same question
      // again a second later gets the same answer, and the amount is the thing
      // the user has to change.
      setQuoteAttemptFailed(routesNow.length === 0);
      // A refresh must not silently move a choice the user made, and must not
      // hold ours once a better route exists; `selectionAcrossRefresh` is
      // where that is decided. A dropped pick leaves nothing selected, so
      // Review waits until the user chooses again.
      const selection = selectionAcrossRefresh({
        pickedRouteId: chosenRouteIdRef.current,
        pickedByUser: routePickedByUserRef.current,
        shownRoutes: routesRef.current ?? [],
        freshRoutes: routesNow,
      });
      setChosenRouteId(selection.routeId);
      if (selection.droppedProvider) setRoutePickedByUser(false);
      // Both halves are about what this refresh brought back, so they are one
      // notice. Set here rather than with the carried routes above because the
      // dropped provider is only known once the selection has been settled.
      setQuoteNotice(
        [
          noticeFor(carried),
          selection.droppedProvider
            ? `${providerShortLabel(selection.droppedProvider)} is no longer quoting this swap. Choose a route.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      setRoutes(routesNow);
      // A carried route is on offer, so its provider is not listed as missing.
      // A provider that refused to commit is, with its own refusal as the
      // reason: SwapKit keeps quoting it, so nothing else would say why it is
      // gone from the routes.
      setUnavailable([
        ...result.unavailable.filter(
          (row) => !carriedProviders.has(row.provider) && !refusedProviders.has(row.provider),
        ),
        ...refusedRef.current,
      ]);
      // Nothing fresh at all: ask again soon rather than after the full cycle.
      setRefreshedAtMs(
        result.routes.length === 0 && carried.length > 0
          ? Date.now() - QUOTE_REFRESH_MS + FAILED_REFRESH_RETRY_MS
          : Date.now(),
      );
      // The prices of an answer with no routes say nothing; the context the
      // carried routes were quoted in still describes them.
      if (result.routes.length === 0) return;
      // Pinned alongside the routes because they describe the request that
      // produced them, and the commit has to use the same inputs the user was
      // shown rather than whatever the form holds by then.
      setQuoteContext({
        quoteInput,
        fiatValueBasis: extractFiatValueBasis({
          response: result.rawResponse,
          sellAssetId: quoteInput.sellAsset.swapKitId,
          receiveAssetId: quoteInput.receiveAsset.swapKitId,
          capturedAt: Date.now(),
        }),
      });
    } catch (error) {
      if (isRateLimited(error)) {
        const now = Date.now();
        setRateLimitedUntilMs(now + rateLimitWaitMs(error));
        // The countdown reads the screen's clock, which ticks once a second
        // and may be behind; set it, so the first figure is the whole wait.
        setNowMs(now);
      }
      // A refresh that failed outright brought nothing back: the routes on
      // screen that still stand stay, and it is asked again soon.
      const carried = carriedFrom([]);
      if (carried.length > 0) {
        setQuoteNotice(noticeFor(carried));
        setRoutes(carried);
        setRefreshedAtMs(Date.now() - QUOTE_REFRESH_MS + FAILED_REFRESH_RETRY_MS);
        return;
      }
      setQuoteNotice("");
      setQuoteError(describeQuoteFailure(error));
      setRoutes(null);
      setUnavailable([]);
      setQuoteContext(null);
      setQuoteAttemptFailed(true);
    } finally {
      setQuoting(false);
    }
  }, [swapService, selectedToken, isOutbound, amount, slippageBps, boundAddress, deriveEphemeral]);

  // Quote as soon as there is something to quote, rather than waiting for a
  // press. The debounce is what makes that affordable: an amount typed digit
  // by digit settles into one request instead of one per keystroke.
  useEffect(() => {
    if (!canQuote || reviewing || quoting || rateLimitedUntilMs > 0) return;
    // Do NOT re-fire when the last attempt for the CURRENT inputs already
    // failed (below-minimum amount, no route, provider transient…). Without
    // this guard the debounce keeps hammering the API with the same failing
    // request. The flag clears when an input actually changes, so a legitimate
    // new attempt still happens.
    if (quoteAttemptFailed) return;
    const timer = setTimeout(() => requestQuote(), QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    //  is intentionally absent: it is rebuilt whenever the
    // amount changes, which would restart the debounce on every keystroke and
    // then fire immediately once it settled, defeating the delay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canQuote,
    reviewing,
    amount,
    slippageBps,
    selectedToken,
    direction,
    boundAddress,
    quoteAttemptFailed,
    rateLimitedUntilMs,
  ]);

  // Any input change that could make a previously-failed attempt worth
  // retrying clears the flag, so the auto-fire schedules again for the new
  // inputs. Separate from the effect that discards the routes: this one must
  // not blank the panel, or changing the amount after a "no route" would
  // flicker it away before the replacement lands.
  useEffect(() => {
    setQuoteAttemptFailed(false);
    setQuoteNotice("");
  }, [amount, slippageBps, selectedToken, direction, boundAddress]);

  const chosenRoute = useMemo(() => routes?.find((r) => r.routeId === chosenRouteId) ?? null, [routes, chosenRouteId]);
  const chosenCustody = chosenRoute ? providerCustody(chosenRoute.provider) : undefined;

  // What the routes on screen were actually quoted for.
  //
  // Read from the pinned quote input rather than the form, because those two
  // disagree exactly when it matters: the amount is being edited, the debounce
  // has not fired, and the figures below still answer the previous one. Taking
  // it from the form would show the new amount over the old quote's numbers,
  // which is the confusion this is here to end.
  const quotedSell: string = useMemo(() => {
    const input = quoteContext?.quoteInput;
    if (!input) return "";
    const symbol = input.sellAsset.ticker ?? input.sellAsset.chain;
    return `${formatAmountForDisplay(input.sellAmountHumanDecimal)} ${symbol}`;
  }, [quoteContext]);

  // The symbol the routes are denominated in, from the same quote as the
  // amount above. Reading one side from the quote and the other from the form
  // is a row that can contradict itself: switch direction and, until the next
  // quote lands, the amount sold is the old swap's and the symbol received is
  // the new one's — a BTC-to-ZEC route reading ZEC on both sides.
  const quotedReceiveSymbol: string = useMemo(() => {
    const asset = quoteContext?.quoteInput.receiveAsset;
    return asset ? (asset.ticker ?? asset.chain) : "";
  }, [quoteContext]);

  // Whether the routes on screen were quoted for the address on screen. They
  // are not, briefly, whenever the address is entered or edited after a quote
  // has already landed, and committing one of those asks the provider to
  // honour a route it built for somewhere else.
  const routesBindAddress = useMemo(
    () => quoteBindsAddress({ quoted: quoteContext?.quoteInput ?? null, isOutbound, boundAddress }),
    [quoteContext, boundAddress, isOutbound],
  );

  // The largest amount that can actually be swapped: the balance minus what
  // the route charges on the sell side. Offering the bare balance would send
  // the user straight back to the same refusal, because the fees come out of
  // the same pot. Without a quote the fees are unknown, so it degrades to the
  // balance rather than guessing.
  const totalFeesInSellAssetNum = useMemo(() => {
    const parsed = parseFloat(chosenRoute?.totalFeesInSellAsset ?? "");
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [chosenRoute]);
  // Held back for the Zcash network fee on the deposit itself, which comes out
  // of the same balance and which the route's own fees say nothing about.
  // Zero inbound, where the deposit is paid from another wallet entirely, and
  // zero before a route names a provider — the amount depends on whether the
  // deposit takes the two-transaction ephemeral hop.
  const networkFeeReserve = useMemo(
    () => (isOutbound && chosenRoute ? zecNetworkFeeReserve(chosenRoute.provider) : 0),
    [isOutbound, chosenRoute],
  );
  const maxSpendableForSwap = useMemo(
    () => Math.max(0, spendable - totalFeesInSellAssetNum - networkFeeReserve),
    [spendable, totalFeesInSellAssetNum, networkFeeReserve],
  );

  // Whether committing would actually be refused for want of funds. Outbound
  // only, and only once a route has priced the fees — they come out of the same
  // balance, so `amount` alone understates what the swap costs. Inbound this is
  // never true: the source account belongs to someone else's wallet.
  const insufficientForCommit = useMemo(
    () =>
      isOutbound &&
      !!chosenRoute &&
      amountValid &&
      amountNumber + totalFeesInSellAssetNum + networkFeeReserve > spendable,
    [isOutbound, chosenRoute, amountValid, amountNumber, totalFeesInSellAssetNum, networkFeeReserve, spendable],
  );

  // Read inside `requestQuote` to carry the user's pick across a refresh
  // without making the callback depend on `routes`, which would rebuild it on
  // every refresh and restart the interval below.
  const routesRef = useRef<RouteOptionType[] | null>(null);
  useEffect(() => {
    routesRef.current = routes;
  }, [routes]);
  const routePickedByUserRef = useRef<boolean>(false);
  useEffect(() => {
    routePickedByUserRef.current = routePickedByUser;
  }, [routePickedByUser]);
  const chosenRouteIdRef = useRef<string>("");
  useEffect(() => {
    chosenRouteIdRef.current = chosenRouteId;
  }, [chosenRouteId]);
  const refusedRef = useRef<UnavailableProviderType[]>([]);
  useEffect(() => {
    refusedRef.current = refused;
  }, [refused]);

  // Re-quote on a fixed cadence rather than trusting the providers' own
  // expiries: they advertise tens of minutes (NEAR an hour, Maya around 75
  // minutes), which reads as price stability the rate does not have. The tick
  // pauses while the review modal is open so the user confirms against the
  // snapshot they were shown, and the provider refuses a stale commit itself
  // if they linger.
  useEffect(() => {
    if ((!routes?.length && rateLimitedUntilMs === 0) || reviewing || quoting) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [routes, reviewing, quoting, rateLimitedUntilMs]);

  const rateLimited: boolean = nowMs < rateLimitedUntilMs;
  // The hold is over: quoting picks up by itself, and an error the 429 left
  // with no routes on screen is not the last word for these inputs.
  useEffect(() => {
    if (rateLimitedUntilMs === 0 || nowMs < rateLimitedUntilMs) return;
    setRateLimitedUntilMs(0);
    setQuoteAttemptFailed(false);
    setQuoteError("");
  }, [nowMs, rateLimitedUntilMs]);

  const secondsToRefresh = Math.max(0, Math.ceil((refreshedAtMs + QUOTE_REFRESH_MS - nowMs) / 1000));

  useEffect(() => {
    if (!routes?.length || reviewing || quoting || rateLimited) return;
    if (nowMs - refreshedAtMs < QUOTE_REFRESH_MS) return;
    requestQuote();
  }, [nowMs, refreshedAtMs, routes, reviewing, quoting, rateLimited, requestQuote]);

  // The sidebar hides its entry in both cases, so reaching this is a direct
  // navigation. Saying which condition fails beats an empty form.
  if (readOnly || !swapService) {
    return (
      <div>
        <div className={`${cstyles.center} ${cstyles.margintoplarge}`}>
          {readOnly
            ? "A swap pays a deposit, which needs spend authority. This wallet was opened with a viewing key only."
            : "Swaps run on mainnet only, and need a connected wallet."}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className={`${cstyles.xlarge} ${cstyles.screentitle} ${cstyles.center}`}>Swap</div>

      <ScrollPaneTop offsetHeight={paneOffset} measureRef={paneRef}>
        {/* 8px under the pair rather than 16: the screen needs the height. */}
        <div className={`${cstyles.well} ${styles.panel}`} style={{ margin: "0 16px 8px" }}>
          {/* The two sides. The address belongs to whichever card is not ZEC:
              outbound it is where the bought asset lands, inbound it is the
              refund address on the source chain — the same field either way,
              "where funds reach you", which is why it sits in that card. */}
          <AssetPair
            onToggleDirection={() => setDirection(isOutbound ? SwapDirectionEnum.Inbound : SwapDirectionEnum.Outbound)}
            source={{
              role: "source",
              isZec: isOutbound,
              token: isOutbound ? null : selectedToken,
              // In the currency the amount is being typed in, so the two can be
              // compared at a glance.
              balanceLabel: !isOutbound
                ? undefined
                : usdAmount.usdMode
                  ? `Spendable: ${spendable > 0 ? Utils.getZecToFiatString(fiat, spendable) : `${fiat.currency} 0.00`}`
                  : `Spendable: ${spendable} ${info.currencyName}`,
              amount: amountEntry.inputValue,
              editable: true,
              invalid: overBalance,
              onChangeAmount: amountEntry.onInputChange,
              amountAdornment:
                info.currencyName === "ZEC" && (isOutbound || !!coinSymbol) ? (
                  <AmountCurrencyToggle
                    amount={amountEntry}
                    currencyName={isOutbound ? info.currencyName : coinSymbol}
                    fiatCurrency={isOutbound ? fiat.currency : rate.currency}
                  />
                ) : undefined,
              // The refusal takes the slot when there is one; otherwise the
              // other unit: the coin amount when typing dollars, the fiat
              // value when typing the coin.
              amountSub: overBalance ? (
                <span style={{ color: "var(--color-error)" }}>That is more than the spendable balance.</span>
              ) : isOutbound && usdAmount.usdMode ? (
                // Typed in the chosen currency: the ZEC the swap will sell.
                `≈ ${info.currencyName} ${amountValid ? Utils.maxPrecisionTrimmed(amountNumber) : 0}`
              ) : isOutbound ? (
                Utils.getZecToFiatString(fiat, amountValid ? amountNumber : 0)
              ) : !isOutbound && buyUsdAmount.usdMode ? (
                // Typed in the chosen currency: the coin the user pays.
                `≈ ${coinSymbol} ${amountValid ? Utils.maxPrecisionTrimmed(amountNumber) : 0}`
              ) : (
                formatFromUsd(amountValid ? coinPrice * amountNumber : 0, rate)
              ),
              onSelectAsset: () => setPickerOpen(true),
              selectDisabled: !tokens || tokens.length === 0,
              address: isOutbound
                ? undefined
                : {
                    label: "Your refund address on the source chain",
                    warning: REFUND_ADDRESS_WARNING,
                    contactLabel: activeContactLabel,
                    value: activeAddress,
                    placeholder: "Enter address",
                    invalid: addressShowError,
                    valid: addressReady,
                    errorText: "That address does not look valid for this chain.",
                    // A pasted payment URI for this chain fills in its address.
                    onChange: (text: string) => setActiveAddress(addressFromPaymentUri(counterpartyChain, text)),
                    onBlur: () => setActiveAddressTouched(true),
                    onScan: () => setScanOpen(true),
                    onPick: () => setContactsOpen(true),
                    onSave:
                      activeAddress.trim().length > 0 && addressValid && !activeAddressSaved
                        ? () => setSaveContactOpen(true)
                        : undefined,
                  },
            }}
            destination={{
              role: "destination",
              isZec: !isOutbound,
              token: isOutbound ? selectedToken : null,
              amount: chosenRoute ? formatAmountForDisplay(chosenRoute.expectedReceiveAmount) : "",
              editable: false,
              // The estimate's value in the chosen currency: ZEC at the live
              // price, a coin at the quote's.
              amountSub: !isOutbound
                ? Utils.getZecToFiatString(fiat, chosenRoute ? parseFloat(chosenRoute.expectedReceiveAmount) : 0)
                : formatFromUsd(
                    chosenRoute && quoteContext
                      ? quoteContext.fiatValueBasis.receiveUsdUnitPrice * parseFloat(chosenRoute.expectedReceiveAmount)
                      : 0,
                    rate,
                  ),
              onSelectAsset: () => setPickerOpen(true),
              selectDisabled: !tokens || tokens.length === 0,
              address: isOutbound
                ? {
                    label: `Your ${chainDisplayName(counterpartyChain) || counterpartyChain} address`,
                    warning: DESTINATION_ADDRESS_WARNING,
                    contactLabel: activeContactLabel,
                    value: activeAddress,
                    placeholder: "Enter address",
                    invalid: addressShowError,
                    valid: addressReady,
                    errorText: "That address does not look valid for this chain.",
                    // A pasted payment URI for this chain fills in its address.
                    onChange: (text: string) => setActiveAddress(addressFromPaymentUri(counterpartyChain, text)),
                    onBlur: () => setActiveAddressTouched(true),
                    onScan: () => setScanOpen(true),
                    onPick: () => setContactsOpen(true),
                    onSave:
                      activeAddress.trim().length > 0 && addressValid && !activeAddressSaved
                        ? () => setSaveContactOpen(true)
                        : undefined,
                  }
                : undefined,
            }}
          />

          {/* Below the pair rather than inside a card: a catalog that failed to
              load is about the screen, not about either asset. */}
          {catalogEdgeBlocked && (
            <div className={styles.regionblockbanner}>
              <div className={cstyles.large} style={{ marginBottom: 4 }}>
                Swap service unavailable on this network
              </div>
              <div>
                The swap provider is blocking requests from your network. If your country or ISP is restricted,
                connecting through a VPN usually resolves this.
              </div>
              <button
                type="button"
                className={cstyles.primarybutton}
                style={{ marginTop: 10, marginLeft: 0 }}
                onClick={loadCatalog}
                disabled={catalogRetrying}
              >
                {catalogRetrying ? "Retrying..." : "Retry"}
              </button>
            </div>
          )}

          {/* The action on the left and what happened beside it: there is one
              thing to do here, and a banner a line and a half tall does not
              need to stack it underneath. */}
          {catalogUnreachable && (
            <div
              className={styles.regionblockbanner}
              style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 16 }}
            >
              <button
                type="button"
                className={cstyles.primarybutton}
                style={{ marginLeft: 0, flexShrink: 0 }}
                onClick={loadCatalog}
                disabled={catalogRetrying}
              >
                {catalogRetrying ? "Retrying..." : "Retry"}
              </button>
              <div>
                <div className={cstyles.large} style={{ marginBottom: 4 }}>
                  Can’t reach the swap service
                </div>
                <div>Swaps talk to the provider over the internet, and this request did not get through.</div>
              </div>
            </div>
          )}

          {catalogError && (
            <div className={`${cstyles.center} ${cstyles.padtopsmall}`} style={{ color: "var(--color-error)" }}>
              {catalogError}
            </div>
          )}

          {/* Two columns rather than three stacked blocks. The label sits on
              its own control, which is the pairing a user reads, and the
              paragraph takes the width left over instead of a full row of its
              own underneath — the same three things in the height of two.

              The control does not stretch: it is as wide as the longest
              percentage it will ever show, so the text gets everything else. */}
          <div className={cstyles.padtopsmall} style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div style={{ flexShrink: 0 }}>
              <div className={`${cstyles.sublight} ${cstyles.small}`}>Slippage tolerance</div>
              <button
                type="button"
                onClick={() => setSlippageOpen(true)}
                style={{
                  marginTop: 4,
                  background: "none",
                  border: "1px solid var(--color-primary)",
                  borderRadius: 4,
                  padding: "4px 10px",
                  color: "inherit",
                  cursor: "pointer",
                }}
              >
                {formatSlippagePercent(slippageBps)}%
              </button>
            </div>

            {/* Stated because the mixnet indicator does not cover this screen.
                A user reading it as "my traffic is private" would be wrong
                here, and the difference is worth knowing before asking for a
                quote rather than after. Phrased as what the provider sees,
                since that is the fact; the remedy is the user's to choose. */}
            <div className={`${cstyles.sublight} ${cstyles.small}`} style={{ flex: 1 }}>
              Swaps reach SwapKit and the provider directly, not through the mixnet. Quoting and tracking a swap shows
              them your IP address alongside the assets, the amount, and the addresses involved.
            </div>
          </div>

          <div
            className={`${cstyles.small} ${cstyles.padtopsmall}`}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
          >
            <span className={cstyles.sublight}>Powered by</span>
            <SwapKitLogo />
            <span style={{ fontWeight: 600 }}>SwapKit</span>
          </div>

          {/* No button to ask for a quote: it arrives on its own once there is
              an asset and an amount. This line is what the wait looks like. */}
          {canQuote && !routes?.length && (
            <div className={`${cstyles.center} ${cstyles.sublight} ${cstyles.padtopsmall}`}>
              {quoting ? "Quoting..." : quoteError ? "" : "Waiting for a quote..."}
            </div>
          )}

          {/* The deposit is an ordinary ZEC send, so it takes the route Mixnet
              Mode dictates and refuses in the states nobody consented to. Said
              because the two halves of a swap travel differently, and the
              sentence beside the slippage control covers only the half that
              talks to the provider. */}
          {isOutbound && (
            <div
              className={`${mixnetView.sendBlocked ? cstyles.yellow : cstyles.sublight} ${cstyles.small} ${cstyles.center} ${cstyles.padtopsmall}`}
            >
              {describeSendRoute(mixnetView)}
            </div>
          )}
        </div>

        {quoteError && (
          <div className={`${cstyles.center} ${cstyles.margintoplarge}`}>
            <div style={{ color: "var(--color-error)", whiteSpace: "pre-line" }} data-testid="swap-quote-error">
              {/* Counted down while held off, where the static sentence
                  would go on saying "a minute" for a whole minute. */}
              {rateLimited ? rateLimitedNotice(rateLimitedUntilMs - nowMs) : quoteError}
            </div>
            {/* The countdown ring is the hand-refresh for a quote that worked,
                and it lives in the Routes panel — which is not rendered when
                there are no routes. So the one manual retry the screen had
                disappeared exactly when it was needed, and the only way back
                was to disturb an input the user did not want to change.

                A failure is not always about the inputs: an edge timeout, a
                provider blip and a pool that had no liquidity a minute ago all
                clear on their own. Same two calls the ring makes — the flag
                that suppresses the automatic retry has to go, or the request
                would be the last one this screen ever sends for these inputs.

                It takes the ring's cooldown too. The reason for that limit is
                the same here and stronger: the failures worth retrying are the
                ones where the far end is already struggling. */}
            <div className={cstyles.horizontalflex} style={{ justifyContent: "center", marginTop: 12 }}>
              {!rateLimited && unavailable.length > 0 && (
                <button type="button" className={cstyles.primarybutton} onClick={() => setQuotesOpen(true)}>
                  Why no routes?
                </button>
              )}
              <button
                type="button"
                className={cstyles.primarybutton}
                disabled={quoting || reviewing || rateLimited || nowMs < manualRefreshCooldownUntilMs}
                onClick={() => {
                  setManualRefreshCooldownUntilMs(Date.now() + MANUAL_REFRESH_COOLDOWN_MS);
                  setQuoteAttemptFailed(false);
                  requestQuote();
                }}
              >
                {quoting ? "Quoting..." : "Try Again"}
              </button>
            </div>
          </div>
        )}

        {!!routes?.length && (
          <div className={`${cstyles.well} ${styles.panel}`} style={{ margin: "0 16px 16px", paddingTop: 10 }}>
            <div className={cstyles.horizontalflex} style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div className={cstyles.large}>Routes</div>
              {/* The ring is the honest reading of how old the rate is, and the
                  control that refreshes it by hand — the same double duty it
                  serves on mobile. It pauses while the review modal is open,
                  because the quote the user is confirming is the one they were
                  shown. */}
              <div className={cstyles.horizontalflex} style={{ alignItems: "center", gap: 10 }}>
                <div className={`${cstyles.sublight} ${cstyles.small}`}>
                  {quoting
                    ? "Refreshing..."
                    : reviewing
                      ? "Paused while you review"
                      : rateLimited
                        ? "Paused: service busy"
                        : `Refreshing in ${secondsToRefresh}s`}
                </div>
                <QuoteRefreshRing
                  size={28}
                  color={Utils.getCssVariable("--color-primary")}
                  trackColor={Utils.getCssVariable("--color-primary-disable")}
                  durationMs={QUOTE_REFRESH_MS}
                  // Restarts the fill on every fresh quote, manual or automatic.
                  // Paused review keeps the same key, so the ring holds where it is.
                  resetKey={refreshedAtMs}
                  onPress={() => {
                    setManualRefreshCooldownUntilMs(Date.now() + MANUAL_REFRESH_COOLDOWN_MS);
                    // A hand-asked quote is a new attempt by definition, so a
                    // previous failure must not silence it.
                    setQuoteAttemptFailed(false);
                    requestQuote();
                  }}
                  disabled={quoting || reviewing || rateLimited || nowMs < manualRefreshCooldownUntilMs}
                  title="Refresh the quote now"
                />
              </div>
            </div>
            {rateLimited && (
              <div
                className={`${cstyles.yellow} ${cstyles.small} ${cstyles.padtopsmall}`}
                data-testid="swap-rate-limited"
              >
                {rateLimitedNotice(rateLimitedUntilMs - nowMs)}
              </div>
            )}
            {!!quoteNotice && (
              <div className={`${cstyles.yellow} ${cstyles.small} ${cstyles.padtopsmall}`}>{quoteNotice}</div>
            )}
            {!!chosenRoute && (
              <div className={cstyles.padtopsmall}>
                <div className={cstyles.large}>
                  {/* Subordinate to the figure it produced: the headline is
                      still what arrives. */}
                  {!!quotedSell && <span className={cstyles.sublight}>{quotedSell} → </span>}
                  {formatAmountForDisplay(chosenRoute.expectedReceiveAmount)}{" "}
                  {quotedReceiveSymbol || (isOutbound ? (selectedToken?.ticker ?? "") : "ZEC")}
                </div>
                <div className={`${cstyles.sublight} ${cstyles.small}`}>
                  via {providerShortLabel(chosenRoute.provider)}
                  {shielded.isShielded(chosenRoute.provider) && (
                    <span title="Shielded" style={{ marginLeft: 6, color: "var(--color-primary)" }}>
                      <FontAwesomeIcon icon={faShieldAlt} />
                    </span>
                  )}
                  {!!chosenCustody && <span title={chosenCustody.title}> ({chosenCustody.label})</span>}
                  {chosenRoute.estimatedTimeText ? ` — ${chosenRoute.estimatedTimeText}` : ""}
                </div>
                {!!describeCostVsMarket(chosenRoute.costVsMarketBps) && (
                  <div className={`${cstyles.sublight} ${cstyles.small}`}>
                    {describeCostVsMarket(chosenRoute.costVsMarketBps)}
                  </div>
                )}
                {!!chosenRoute.warningsText && (
                  <div className={cstyles.small} style={{ color: "var(--color-warning)" }}>
                    {chosenRoute.warningsText}
                  </div>
                )}
              </div>
            )}

            <div className={`${cstyles.horizontalflex} ${cstyles.padtopsmall}`} style={{ justifyContent: "center" }}>
              <button
                type="button"
                className={cstyles.primarybutton}
                // Openable on a single route when there are refusals to read:
                // "why is there only one" is the question that list answers.
                disabled={routes.length < 2 && unavailable.length === 0}
                onClick={() => setQuotesOpen(true)}
              >
                {routes.length >= 2
                  ? `Compare ${routes.length} routes`
                  : unavailable.length > 0
                    ? "Why only one route?"
                    : "Only one route"}
              </button>
              {/* The button changes identity rather than always saying
                  "Review" and then explaining a refusal in a modal. Only a
                  genuine shortfall opens the funds modal; a missing or invalid
                  address leaves the button disabled, which is what it means. */}
              {insufficientForCommit ? (
                <button type="button" className={cstyles.primarybutton} onClick={() => setInsufficientOpen(true)}>
                  Insufficient funds &nbsp;
                  <FontAwesomeIcon icon={faInfoCircle} />
                </button>
              ) : (
                <button
                  type="button"
                  className={cstyles.primarybutton}
                  disabled={
                    !chosenRoute || !quoteContext || !routesBindAddress || (isOutbound && mixnetView.sendBlocked)
                  }
                  onClick={() => {
                    if (!chosenRoute || !quoteContext) return;
                    const review = {
                      route: chosenRoute,
                      quoteInput: quoteContext.quoteInput,
                      fiatValueBasis: quoteContext.fiatValueBasis,
                    };
                    const askAccount = nearNeedsConfirm && !activeAddressSaved;
                    // Buying ZEC through NEAR under its no-refunds line: the
                    // warning comes first, until the user asks not to see it.
                    const smallPurchase =
                      !nearWarning.hidden &&
                      nearRefusesSmallRefunds({
                        provider: chosenRoute.provider,
                        direction,
                        sellUsd:
                          Number(quoteContext.quoteInput.sellAmountHumanDecimal) *
                          quoteContext.fiatValueBasis.sellUsdUnitPrice,
                      });
                    if (!askAccount && !smallPurchase) {
                      setReviewed(review);
                      return;
                    }
                    const dontShow = { current: false };
                    openConfirmModal(
                      smallPurchase ? "No refunds under $300" : "Review swap",
                      <ReviewWarnings
                        nearAccount={askAccount ? canonicalAddress : undefined}
                        smallPurchase={smallPurchase}
                        onDontShowAgain={(checked) => {
                          dontShow.current = checked;
                        }}
                      />,
                      () => {
                        if (dontShow.current) nearWarning.setHidden(true);
                        setReviewed(review);
                      },
                    );
                  }}
                >
                  Review
                </button>
              )}
            </div>
          </div>
        )}

        {reviewed && (
          <SwapExecute
            swapService={swapService}
            // Exactly what was quoted, addresses included. Substituting them
            // here was what produced routes the provider would not commit:
            // the route it minted named a different destination from the one
            // the swap call then asked it to pay.
            //
            // Read from the copy taken at Review rather than from the live
            // quote, so a refresh cannot move them between reading and
            // signing.
            quoteInput={reviewed.quoteInput}
            route={reviewed.route}
            fiatValueBasis={reviewed.fiatValueBasis}
            direction={direction}
            sendSwapDeposit={sendSwapDeposit}
            resumeSwapDeposit={resumeSwapDeposit}
            tagSwapAddress={tagSwapAddress}
            contactLabel={activeContactLabel}
            // A completed swap leaves the form empty rather than pre-filled
            // with what was just sent: the next swap is a new decision, and
            // leaving the amount and address sitting there invites repeating a
            // transfer by accident.
            // Backing out keeps the quote, the amount and the addresses.
            // Nothing was reserved, so there is nothing to undo, and making
            // the user retype a swap they merely wanted a second look at is a
            // punishment for reading.
            onCancel={() => setReviewed(null)}
            // The provider refused the route while the user was looking at it.
            // It comes off the list here and stays off until the swap being
            // asked for changes, with the refusal as its reason. The selection
            // goes with it rather than moving to another provider: which
            // counterparty gets the money is the user's to choose.
            onRouteRefused={(reason: string) => {
              const provider = reviewed.route.provider;
              setRefused((previous) => [...previous.filter((row) => row.provider !== provider), { provider, reason }]);
              setRoutes((previous) => previous?.filter((r) => r.provider !== provider) ?? previous);
              setUnavailable((previous) => [
                ...previous.filter((row) => row.provider !== provider),
                { provider, reason },
              ]);
              setChosenRouteId("");
              setRoutePickedByUser(false);
            }}
            onDone={() => {
              setReviewed(null);
              setRoutes(null);
              setUnavailable([]);
              setChosenRouteId("");
              setRoutePickedByUser(false);
              setQuoteContext(null);
              setAmount("");
              setDestinationAddress("");
              setRefundAddress("");
              setDestinationAddressTouched(false);
              setRefundAddressTouched(false);
              // A fresh swap gets a fresh ephemeral address: reusing one across
              // two swaps would let the provider link them.
              setEphemeralAddress("");
            }}
          />
        )}
      </ScrollPaneTop>

      {scanOpen && (
        <ScanQrModal
          modalIsOpen={scanOpen}
          closeModal={() => setScanOpen(false)}
          onScanned={(text) => {
            setActiveAddress(addressFromPaymentUri(counterpartyChain, text));
            setActiveAddressTouched(true);
          }}
          // Only an address for the chain on screen, bare or in that chain's
          // payment URI: a code for another chain is refused in the dialog
          // rather than left in the field to be found invalid.
          validate={async (text) =>
            (await validateAddressForChain(
              counterpartyChain,
              addressFromPaymentUri(counterpartyChain, text),
              currentWallet?.chain_name,
            ))
              ? null
              : `That QR code does not carry a ${chainDisplayName(counterpartyChain) || counterpartyChain} address.`
          }
        />
      )}

      {saveContactOpen && (
        <SaveContact
          address={canonicalAddress}
          chainLabel={chainDisplayName(counterpartyChain) || counterpartyChain}
          modalIsOpen={saveContactOpen}
          closeModal={() => setSaveContactOpen(false)}
          onSave={saveActiveAddress}
        />
      )}

      {contactsOpen && (
        <ContactPicker
          contacts={chainContacts}
          chainLabel={chainDisplayName(counterpartyChain) || counterpartyChain}
          modalIsOpen={contactsOpen}
          closeModal={() => setContactsOpen(false)}
          onSelect={(address) => {
            setActiveAddress(address);
            setActiveAddressTouched(true);
          }}
        />
      )}

      {insufficientOpen && (
        <InsufficientFunds
          spendable={spendable}
          maxSpendableForSwap={maxSpendableForSwap}
          modalIsOpen={insufficientOpen}
          closeModal={() => setInsufficientOpen(false)}
          onReduce={setAmount}
        />
      )}

      {slippageOpen && (
        <SlippagePicker
          slippageBps={slippageBps}
          modalIsOpen={slippageOpen}
          closeModal={() => setSlippageOpen(false)}
          onChange={setSlippageBps}
        />
      )}

      {quotesOpen && (!!routes?.length || unavailable.length > 0) && (
        <QuotesPicker
          routes={routes ?? []}
          unavailable={unavailable}
          selectedRouteId={chosenRouteId}
          receiveSymbol={isOutbound ? (selectedToken?.ticker ?? "") : "ZEC"}
          sellSymbol={isOutbound ? "ZEC" : (selectedToken?.ticker ?? "")}
          quotedSell={quotedSell}
          quotedReceiveSymbol={quotedReceiveSymbol}
          direction={direction}
          modalIsOpen={quotesOpen}
          closeModal={() => setQuotesOpen(false)}
          onSelect={(routeId: string) => {
            setChosenRouteId(routeId);
            setRoutePickedByUser(true);
          }}
          isShielded={shielded.isShielded}
          shieldedNote={shielded.note}
          payCoin={selectedToken?.ticker ?? ""}
        />
      )}

      {pickerOpen && !!tokens && (
        <AssetPicker
          tokens={tokens}
          selected={selectedToken}
          modalIsOpen={pickerOpen}
          closeModal={() => setPickerOpen(false)}
          onSelect={setSelectedToken}
        />
      )}
    </div>
  );
};

export default Swap;
