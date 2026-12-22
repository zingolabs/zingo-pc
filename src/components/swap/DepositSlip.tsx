import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CheckIcon, CopyIcon, SquareArrowOutUpRightIcon } from "lucide-react";

import styles from "./SwapExecute.module.css";
import {
  buildDepositQr,
  exactAmountWarningText,
  isEvmSourceChain,
  isThorchainFamily,
  isTokenAsset,
  memoFieldHintForChain,
  memoToHexCalldata,
  providerRequiresMemo,
  providerShortLabel,
  requiresExactAmountWarning,
} from "../../swap";
import { renderSwapText } from "../../swap";
import type { SwapAssetType, SwapDirectionEnum, SwapKitProviderEnum, SwapTextType } from "../../swap";
import { chainDisplayName } from "./chainDisplayName";
import { DetailList, DetailRow } from "../ui/DetailList";
import CopyInline from "../ui/CopyInline";
import Button from "../ui/Button";
import AlertBanner from "../ui/AlertBanner";
import { useCopy } from "../common/useCopy";
import { shell } from "../../electronBridge";
import Utils from "../../utils/utils";
import { formatDateTime } from "../../utils/dates";
import { useI18n } from "../../i18n/i18n";

/** The scheme of a payment link, as the user would recognise it. */
const schemeOf = (uri: string): string => uri.slice(0, uri.indexOf(":"));

/**
 * Everything a user needs in order to pay a swap's deposit from outside this
 * wallet: a QR that carries as much of it as the chain can express, the same
 * values as rows that copy themselves, and the warnings that decide whether
 * the deposit is routed or refunded.
 *
 * Shared between the slip shown after the commit and the swap's detail,
 * because a purchase is usually paid later, from another wallet. Both must say
 * exactly the same thing about where the memo goes: a mismatch there costs
 * money.
 */
export type DepositSlipProps = {
  provider: SwapKitProviderEnum;
  direction: SwapDirectionEnum;
  /** The asset the user is paying WITH — the one whose chain rules apply. */
  sellAsset: SwapAssetType;
  depositAddress: string;
  amountHumanDecimal: string;
  memoText?: string;
  /** Route expiry, when the quote carried one. */
  expiresAtMs?: number;
  /**
   * Suppresses the QR. Set once this wallet has broadcast the deposit itself:
   * offering a payment code for a paid deposit invites paying it twice.
   */
  paid?: boolean;
  /** Beside the QR: what paying this deposit gets the user. */
  summary?: React.ReactNode;
  /** Rows to open the list with, which differ by surface. */
  leadingRows?: React.ReactNode;
  /** The memo goes in a shielded note to Maya rather than an OP_RETURN. */
  shieldedMemo?: boolean;
};

const DepositSlip: React.FC<DepositSlipProps> = ({
  provider,
  direction,
  sellAsset,
  depositAddress,
  amountHumanDecimal,
  memoText,
  expiresAtMs,
  paid,
  summary,
  leadingRows,
  shieldedMemo,
}) => {
  const { t, language } = useI18n();
  const swapText = (text: SwapTextType): string => renderSwapText(text, t);
  const { copied: linkCopied, copy } = useCopy(1500);
  const qr = paid ? null : buildDepositQr({ sellAsset, depositAddress, amountHumanDecimal, memoText });
  // A QR that carries a payment link, rather than only the address the row
  // below already offers. On a desktop the other wallet is usually on the same
  // computer, where a code cannot be scanned: the link is copied into it, or
  // opened with it.
  const paymentLink: string | null = qr && qr.value !== depositAddress ? qr.value : null;
  const [openError, setOpenError] = useState<string | null>(null);

  const openPaymentLink = async () => {
    if (!paymentLink) return;
    setOpenError(null);
    const result = await shell.openPaymentUri(paymentLink);
    if (!result?.ok) setOpenError(t("swap.no-app-opens", { scheme: schemeOf(paymentLink) }));
  };
  const showMemoHint = !!memoText && providerRequiresMemo(provider);
  const showExactAmount = requiresExactAmountWarning({ direction, provider });
  const amountTicker = sellAsset.ticker ?? sellAsset.symbol;
  // A token transfer has no data field of its own: the memo is the wallet's to
  // add, so no hex to paste and no QR that could pretend to carry it.
  const token = isTokenAsset(sellAsset);
  const copyLabel = (label: string): string => t("swap.copy-field", { label });

  return (
    <div className={styles.slip}>
      {!paid && !qr && showMemoHint && token && (
        <AlertBanner tone="warning">
          {t("swap.token-no-memo", { coin: amountTicker, provider: providerShortLabel(provider) })}
        </AlertBanner>
      )}

      {(qr || summary) && (
        <div className={qr ? styles.slipTop : undefined}>
          {qr && (
            // SVG: only ever looked at and scanned, and vector stays crisp at
            // any window scale.
            <div className={styles.qrFrame}>
              <QRCodeSVG value={qr.value} size={118} level="M" marginSize={0} />
            </div>
          )}
          <div className={styles.slipSide}>
            {summary && <div className={styles.slipSummary}>{summary}</div>}
            {qr && <div className={styles.slipHint}>{swapText(qr.hint)}</div>}
            {!!paymentLink && (
              <>
                <div className={styles.slipActions}>
                  <Button
                    variant="secondary"
                    icon={linkCopied ? CheckIcon : CopyIcon}
                    onClick={() => copy(paymentLink, t("linkcopied"))}
                  >
                    {t("swap.copy-link")}
                  </Button>
                  <Button variant="secondary" icon={SquareArrowOutUpRightIcon} onClick={openPaymentLink}>
                    {t("swap.open-in-wallet")}
                  </Button>
                </div>
                {!!openError && <div className={styles.slipError}>{openError}</div>}
                {/* What is copied or opened, for a user who wants to check it. */}
                <details className={styles.slipLink}>
                  <summary>{t("swap.show-link")}</summary>
                  <div>{paymentLink}</div>
                </details>
              </>
            )}
          </div>
        </div>
      )}

      <DetailList>
        {leadingRows}
        <DetailRow
          label={t("swap.exact-amount")}
          value={
            <CopyInline
              value={amountHumanDecimal}
              display={`${amountHumanDecimal} ${amountTicker}`}
              label={copyLabel(t("swap.exact-amount"))}
            />
          }
        />
        <DetailRow
          label={t("swap.deposit-address")}
          value={
            <CopyInline
              mono
              value={depositAddress}
              display={Utils.trimToSmall(depositAddress, 10)}
              label={copyLabel(t("swap.deposit-address"))}
            />
          }
        />
        {!!memoText && (
          <DetailRow
            label={t("swap.memo")}
            value={<CopyInline mono value={memoText} label={copyLabel(t("swap.memo"))} />}
          />
        )}
        {/* EVM wallets take the memo as 0x hex in the data field, never as the
            raw string. Pre-encoded here: the hand conversion lost a deposit on
            2026-06-27. */}
        {!!memoText && isEvmSourceChain(sellAsset.chain) && !token && (
          <DetailRow
            label={t("swap.memo-hex-label")}
            value={
              <CopyInline
                mono
                value={memoToHexCalldata(memoText)}
                display={Utils.trimToSmall(memoToHexCalldata(memoText), 10)}
                label={copyLabel(t("swap.memo-hex-label"))}
              />
            }
          />
        )}
        {!!expiresAtMs && (
          <DetailRow
            stack
            label={t("swap.send-before")}
            value={
              <>
                <span className={styles.deadline}>{formatDateTime(expiresAtMs / 1000, language)}</span>
                <span className={styles.deadlineNote}>
                  {t("swap.reprice-note")}{" "}
                  {isThorchainFamily(provider) ? t("swap.late-deposit-vault") : t("swap.late-deposit")}
                </span>
              </>
            }
          />
        )}
      </DetailList>

      {!paid && token && (
        <AlertBanner tone="warning">
          {t(showMemoHint ? "swap.network-memo-only" : "swap.network-only", {
            coin: amountTicker,
            network: chainDisplayName(sellAsset.chain) || sellAsset.chain,
          })}
        </AlertBanner>
      )}
      {showExactAmount && <AlertBanner tone="warning">{swapText(exactAmountWarningText(sellAsset.chain))}</AlertBanner>}
      {showMemoHint && (
        <AlertBanner tone="warning">
          {token ? t("swap.memo-hint-token") : swapText(memoFieldHintForChain(sellAsset.chain, shieldedMemo))}
        </AlertBanner>
      )}
    </div>
  );
};

export default DepositSlip;
