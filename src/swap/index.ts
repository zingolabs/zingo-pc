// The swap layer's public surface.
//
// Type-only names are re-exported with `export type`. The mobile wallet's
// barrel lists them alongside the values, which Metro accepts because it
// resolves the whole module graph as TypeScript; webpack sees Babel's output,
// where a type has no runtime export and the build fails on the missing name.

export { BroadcastStatusEnum } from "./enums/BroadcastStatusEnum";
export { SwapDirectionEnum } from "./enums/SwapDirectionEnum";
export { SwapErrorCategoryEnum, SwapOperationEnum } from "./enums/SwapErrorCategoryEnum";
export { SwapKitProviderEnum } from "./enums/SwapKitProviderEnum";
export { SwapStatusEnum, isTerminalStatus, isPrePaymentStatus } from "./enums/SwapStatusEnum";
export { canRemoveSwap, hasUnknownHash } from "./canRemoveSwap";
export { isThorchainFamily } from "./thorchainFamily";
export { lacksDelivery, watchesDelivery, DELIVERY_WATCH_MS } from "./deliveryWatch";
export { hasDepositEvidence } from "./depositEvidence";
export { TrackingStatusEnum } from "./enums/TrackingStatusEnum";

export type { DepositInstructionsType } from "./types/DepositInstructionsType";
export type { FiatValueBasisType } from "./types/FiatValueBasisType";
export type {
  ChainflipProviderData,
  FlashnetProviderData,
  GenericProviderData,
  MayachainStreamingProviderData,
  NearProviderData,
  ProviderDataType,
  ThorchainStreamingProviderData,
} from "./types/ProviderDataType";
export type {
  QuoteResponseType,
  QuoteRouteAssetType,
  QuoteRouteFeeType,
  QuoteRouteType,
} from "./types/QuoteResponseType";
export type { RefundInfoType } from "./types/RefundInfoType";
export type { RouteOptionType } from "./types/RouteOptionType";
export type { SwapAssetType } from "./types/SwapAssetType";
export type { SwapRecordType } from "./types/SwapRecordType";
export type { SwapResponseType, SwapTransientType, SwapTxType } from "./types/SwapResponseType";
export type { TokenEntryType, TokensProviderBucketType, TokensResponseType } from "./types/TokensResponseType";
export type { TrackLegType, TrackResponseType } from "./types/TrackResponseType";

export { SwapKitClient } from "./SwapKitClient";
export type { SwapKitQuoteParams, SwapKitSwapParams, SwapKitTrackParams } from "./SwapKitClient";

export { SwapStore } from "./SwapStore";
export { groupHistoryBySwap, sliceKeepingGroups, swapGroupOf, swapTxidIndex } from "./groupHistoryBySwap";
export type { SwapStoreChangeListener } from "./SwapStore";
export { readCurrentWalletFingerprint } from "./currentWalletFingerprint";
export { swapRecordToValueTransfer, isOutboundSwap } from "./swapRecordToValueTransfer";
export { formatAmountForDisplay, formatMinimumAmount } from "./formatAmountForDisplay";
export { renderSwapText, swapKey, swapRaw } from "./swapText";
export type { SwapTextType } from "./swapText";
export { extractFiatValueBasis } from "./quoteFiatBasis";
export { describeEmptyQuote } from "./describeEmptyQuote";
export { describeCommitFailure, commitRefusalCondemnsRoute } from "./describeCommitFailure";
export { describeQuoteFailure } from "./describeQuoteFailure";
export { FAILED_REFRESH_RETRY_MS, carryOverRoutes, quoteQuestionKey } from "./keepLastQuote";
export { providerShortLabel, providerLongLabel, providerCustody } from "./providerLabels";
export type { ProviderCustodyType } from "./providerLabels";
export { describeCostVsMarket } from "./costVsMarket";
export { describeRealizedSlippage, describeSlippageTolerance } from "./slippageReport";
export { convertFeeToAsset, formatFeeAmount, assetShortLabel } from "./feeConversion";
export type { FeeConversionType } from "./feeConversion";
export {
  buildChainAddressUrl,
  buildChainExplorerUrl,
  buildProviderExplorerUrl,
  buildSwapKitTrackerUrl,
  buildTrackerEntries,
} from "./explorerUrls";
export type { TrackerEntryType } from "./explorerUrls";
export { TokenCatalog } from "./TokenCatalog";

export { SwapPoller, DEFAULT_SWAP_POLLER_CONFIG } from "./SwapPoller";
export type { SwapPollerArgs, SwapPollerConfig } from "./SwapPoller";

export { SwapService, createSwapService } from "./SwapService";
export type {
  SwapServiceArgs,
  QuoteInput,
  QuoteResult,
  CommitRouteArgs,
  CommitRouteResult,
  MarkBroadcastedArgs,
} from "./SwapService";

export { SwapKitError, SwapKitHttpError, SwapKitNetworkError, classifySwapError } from "./errors";

export {
  EVM_SOURCE_CHAINS,
  UTXO_SOURCE_CHAINS,
  buildEip681Uri,
  buildMemolessPaymentUri,
  humanDecimalToBaseUnits,
  isEvmSourceChain,
  isUtxoSourceChain,
  memoToHexCalldata,
} from "./chainMemoEncoding";
export {
  depositCarriesMemo,
  depositSpendsSourceAddress,
  zecNetworkFeeReserve,
  saleTransactionCount,
} from "./depositRouting";
export { orderNamesEphemeral, quoteAddressPair, quoteBindsAddress } from "./quoteAddressBinding";
export { unavailableProviders } from "./unavailableProviders";
export type { UnavailableProviderType } from "./unavailableProviders";
export {
  buildDepositQr,
  exactAmountWarningText,
  isTokenAsset,
  memoFieldHintForChain,
  providerRequiresMemo,
  requiresExactAmountWarning,
} from "./depositGuidance";
export type { DepositQrType } from "./depositGuidance";

export {
  canonicalChainAddress,
  isValidChainAddress,
  nearAccountNeedsConfirm,
  SWAP_ADDRESS_CHAINS,
} from "./addressValidators";
export { validateAddressForChain } from "./validateAddressForChain";
export { possibleChainsForAddress } from "./possibleChainsForAddress";
export { extractPlainAddress } from "./extractPlainAddress";
export { addressFromPaymentUri, chainFromPaymentUri } from "./chainFromPaymentUri";

export type { ExtractDepositInstructionsContext, ProviderExecutor } from "./providers/ProviderExecutor";
export { FlashnetExecutor } from "./providers/FlashnetExecutor";
export { MayaExecutor } from "./providers/MayaExecutor";
export { NearIntentsExecutor } from "./providers/NearIntentsExecutor";
export { ProviderRegistry, createDefaultProviderRegistry } from "./providers/ProviderRegistry";
export { mapSwapStatus, mapTrackingStatus } from "./providers/statusMapping";
export { applyDefaultTrackUpdate, pickLegHash, isRealLegHash } from "./providers/trackUpdateBase";
export { isRateLimited, rateLimitWaitMs, rateLimitedNotice, RATE_LIMITED_MESSAGE } from "./rateLimited";
export {
  DepositAfterDeshieldError,
  depositTxIds,
  pendingDeshieldTxId,
  recordDeshieldTxId,
} from "./depositAfterDeshield";
export { parseAmountInput, toDottedDecimal } from "./amountInput";
export {
  DEPOSIT_WAIT_MS,
  DEPOSIT_WARN_AFTER_MS,
  awaitsDeposit,
  depositDeadlineMs,
  depositOverdue,
  depositPhase,
  depositWarnAtMs,
  slowDeposit,
} from "./depositDeadline";
export type { DepositPhase } from "./depositDeadline";
export { LATE_WATCH_MS, acceptsLateUpdate, isRefunding, watchesLateDeposit } from "./lateDeposit";
export { newlyExpired, newlyRefunding } from "./swapTransitions";

export { awaitsSaleDeposit, claimSaleDeposit, paysSale, sentPaymentsFrom } from "./saleDeposits";
export type { SentPaymentType } from "./saleDeposits";
export {
  ordersShieldedRefund,
  paysPurchaseShielded,
  routeIsShielded,
  shieldedPool,
  swapAddressOf,
} from "./shieldedPurchase";
export { fetchMayaShieldedMemoTarget } from "./mayaShieldedMemo";
export { swapAddressTag, swapPair, swapWhen } from "./swapAddressTag";
export { inputUsd, settledCostFrom, settledFeesUsd, settledUnitPrices } from "./settledCost";
export type { SettledCostType } from "./types/SettledCostType";
export { NEAR_NO_REFUND_USD, nearRefusesSmallRefunds } from "./nearSmallSwap";
