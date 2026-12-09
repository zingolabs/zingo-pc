import { convertFeeToAsset, formatFeeAmount, settledUnitPrices, SwapStatusEnum } from "../../swap";
import type { FeeConversionType, SwapRecordType } from "../../swap";

export type FeeRow = { key: string; label: string; value: string };

/**
 * The per-fee breakdown behind a swap's headline total, one row per fee.
 *
 * Providers quote each fee in whatever asset they charge it in. Each row is
 * expressed in the receive asset where a price exists for both sides, and left
 * in its own asset where one does not: a converted figure without a price
 * behind it would be a guess.
 */
export function feeRows(record: SwapRecordType): FeeRow[] {
  const receiveAssetId = record.receiveAsset.swapKitId;
  const receiveSymbol = record.receiveAsset.ticker ?? record.receiveAsset.chain ?? record.receiveAsset.symbol;
  /** Once the swap completed, the fees it was charged at the settled prices; the quote's before. */
  const settled = record.status === SwapStatusEnum.Completed ? record.settledCost : undefined;
  const fees = settled ? settled.fees : (record.feesRaw ?? []);
  const prices = settled ? settledUnitPrices(record, settled) : undefined;
  const fiatBasis = prices
    ? { sellUsdUnitPrice: prices.sell, receiveUsdUnitPrice: prices.receive, capturedAt: record.updatedAtMs ?? 0 }
    : (record.fiatValueBasis ?? null);

  return fees.map((fee, index) => ({
    key: `${fee.type ?? "fee"}-${index}`,
    label: feeTypeLabel(fee.type),
    value: feeText(
      convertFeeToAsset({
        fee,
        targetAssetId: receiveAssetId,
        sellAssetId: record.sellAsset.swapKitId,
        receiveAssetId,
        fiatBasis,
      }),
      receiveSymbol,
    ),
  }));
}

/**
 * How one fee reads once converted. An unconvertible fee states its own asset,
 * so the reader can tell a measured amount from an unavailable conversion.
 */
function feeText(conversion: FeeConversionType, receiveSymbol: string): string {
  switch (conversion.kind) {
    case "identity":
      return `${formatFeeAmount(conversion.amountInTarget)} ${receiveSymbol}`;
    // The original is the provider's own string, up to 18 decimals: the same
    // formatter keeps one line at one precision.
    case "converted":
      return `${formatFeeAmount(conversion.amountInTarget)} ${receiveSymbol} (${formatFeeAmount(conversion.originalAmount)} ${conversion.originalAsset})`;
    case "unconvertible":
      return `${formatFeeAmount(conversion.originalAmount)} ${conversion.originalAsset}`;
  }
}

/** SwapKit's fee types read as lowercase tokens; title-case them for display. */
function feeTypeLabel(type?: string): string {
  if (!type) return "Fee";
  return type.charAt(0).toUpperCase() + type.slice(1).replace(/[_-]/g, " ");
}
