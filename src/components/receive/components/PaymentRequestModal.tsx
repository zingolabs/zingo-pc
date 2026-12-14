import React, { useContext, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { ArrowUpDownIcon, CheckIcon, CopyIcon } from "lucide-react";

import styles from "../Receive.module.css";
import { ContextApp } from "../../../context/ContextAppState";
import Utils from "../../../utils/utils";
import { useI18n } from "../../../i18n/i18n";
import { useCopy } from "../../common/useCopy";
import { useUsdAmount } from "../../common/useUsdAmount";
import { composeQrWithTitle, downloadQrCanvas, qrFileName } from "../../common/downloadQr";
import {
  buildPaymentRequestUri,
  PAYMENT_REQUEST_MEMO_MAX_BYTES,
  PAYMENT_REQUEST_TITLE_MAX_CHARS,
  validatePaymentRequest,
} from "../../../utils/paymentRequest";
import { Modal } from "../../ui/Modal";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import TextField, { TextArea } from "../../ui/TextField";

type PaymentRequestModalProps = {
  /** The address being asked to be paid. */
  address: string;
  /** Whether it can receive a memo: a shielded address can, a transparent one cannot. */
  allowsMemo: boolean;
  currencyName: string;
  modalIsOpen: boolean;
  closeModal: () => void;
};

/**
 * Asks to be paid, with a title, an amount and a memo, at one of this
 * wallet's addresses. The request is a ZIP 321 `zcash:` link, built as the
 * fields are typed: shown as a QR to scan, saved as an image with the title
 * over it, or copied whole to send to the payer, whose wallet opens it with
 * everything filled in.
 *
 * Nothing leaves the wallet. The link is built here and handed to the user.
 */
const PaymentRequestModal: React.FC<PaymentRequestModalProps> = ({
  address,
  allowsMemo,
  currencyName,
  modalIsOpen,
  closeModal,
}) => {
  const { t } = useI18n();
  const { currentWallet, fiat } = useContext(ContextApp);
  const [title, setTitle] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [memo, setMemo] = useState<string>("");
  const [wholeLink, setWholeLink] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { copied, copy } = useCopy(1500);

  const { titleError, amountError, memoError } = validatePaymentRequest({ title, amount, memo, allowsMemo });
  const valid = !titleError && !amountError && !memoError;
  const memoBytesUsed = new TextEncoder().encode(memo).length;

  // The amount can be typed in fiat. The request asks for ZEC.
  const usdAmount = useUsdAmount({
    zecText: amount,
    setZecText: (zecText) => setAmount(zecText.replace(",", ".")),
    zecPrice: fiat.price,
    available: currencyName === "ZEC",
    frozen: false,
  });
  const amountZec = parseFloat(amount);
  const hasAmount = Number.isFinite(amountZec) && amountZec > 0;
  const unitTitle: string = !usdAmount.canUseUsd
    ? t("sendscreen.type-in-needs-price", { currency: fiat.currency })
    : t("sendscreen.type-in", { currency: usdAmount.usdMode ? currencyName : fiat.currency });

  const uri: string = valid ? buildPaymentRequestUri({ address, amount, memo, message: title }) : "";
  // The address shortened in the middle, so the box reads what the link asks for.
  const shortUri: string = uri.replace(address, Utils.trimToSmall(address, 12));

  const amountAside: string = !hasAmount
    ? ""
    : usdAmount.usdMode
      ? `≈ ${Utils.maxPrecisionTrimmed(amountZec)} ${currencyName}`
      : currencyName === "ZEC" && fiat.price > 0
        ? `≈ ${Utils.getZecToFiatString(fiat, amountZec)}`
        : "";

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={t("receive.request-payment")}
      footer={
        <>
          <Button variant="quiet" onClick={closeModal}>
            {t("close")}
          </Button>
          <Button
            variant="primary"
            icon={copied ? CheckIcon : CopyIcon}
            disabled={!valid}
            onClick={() => copy(uri, t("linkcopied"))}
          >
            {t("receive.pr-copy-link")}
          </Button>
        </>
      }
    >
      <p className={styles.prIntro}>{t("receive.pr-intro")}</p>
      <div className={styles.prFields}>
        <TextField
          label={t("receive.pr-title-label")}
          placeholder={t("receive.pr-title-placeholder")}
          value={title}
          tone={titleError ? "invalid" : "neutral"}
          help={titleError ? t(`receive.pr-error.${titleError}`, { max: PAYMENT_REQUEST_TITLE_MAX_CHARS }) : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TextField
          autoFocus
          label={t("receive.pr-amount")}
          labelAside={amountAside ? <span className={styles.prAside}>{amountAside}</span> : undefined}
          placeholder={t("receive.pr-amount-placeholder")}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={usdAmount.inputValue}
          tone={amountError ? "invalid" : "neutral"}
          help={amountError ? t(`receive.pr-error.${amountError}`) : undefined}
          onChange={(e) => usdAmount.onInputChange(e.target.value)}
          trailing={
            <button
              type="button"
              className={styles.unitButton}
              aria-label={unitTitle}
              title={unitTitle}
              disabled={!usdAmount.canUseUsd && !usdAmount.usdMode}
              onClick={usdAmount.toggle}
            >
              {usdAmount.usdMode ? fiat.currency : currencyName}
              <Icon icon={ArrowUpDownIcon} size="sm" />
            </button>
          }
        />
        <TextArea
          label={t("receive.pr-memo")}
          labelAside={
            allowsMemo ? (
              <span className={styles.prAside}>{`${memoBytesUsed}/${PAYMENT_REQUEST_MEMO_MAX_BYTES}`}</span>
            ) : undefined
          }
          rows={2}
          disabled={!allowsMemo}
          placeholder={allowsMemo ? t("receive.pr-memo-placeholder") : t("receive.pr-memo-transparent")}
          value={memo}
          tone={memoError ? "invalid" : "neutral"}
          help={memoError ? t(`receive.pr-error.${memoError}`, { max: PAYMENT_REQUEST_MEMO_MAX_BYTES }) : undefined}
          onChange={(e) => setMemo(e.target.value)}
        />
      </div>

      {valid ? (
        <div className={styles.prOut}>
          {/* Saved with the title over the code and its quiet zone back (composeQrWithTitle). */}
          <button
            type="button"
            className={`${styles.qrPaper} ${styles.qrPaperSmall}`}
            aria-label={t("receive.qr-download")}
            title={t("receive.qr-download")}
            onClick={() =>
              downloadQrCanvas(
                canvasRef.current && composeQrWithTitle(canvasRef.current, title.trim()),
                qrFileName("request", currentWallet?.alias, title.trim()),
              )
            }
          >
            <QRCodeCanvas ref={canvasRef} marginSize={0} size={116} value={uri} />
          </button>
          <button
            type="button"
            className={`${styles.addrBox} ${styles.addrBoxSmall}`}
            aria-label={t("receive.pr-show-link")}
            aria-expanded={wholeLink}
            onClick={() => setWholeLink((whole) => !whole)}
          >
            {wholeLink ? uri : shortUri}
          </button>
        </div>
      ) : (
        <div className={styles.prPlaceholder}>{t("receive.pr-fix")}</div>
      )}
    </Modal>
  );
};

export default PaymentRequestModal;
