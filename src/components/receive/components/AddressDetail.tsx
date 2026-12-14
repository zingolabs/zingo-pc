import React, { useContext, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { ArrowLeftRightIcon, CheckIcon, CopyIcon, SquareArrowOutUpRightIcon } from "lucide-react";

import styles from "../Receive.module.css";
import Utils from "../../../utils/utils";
import { ContextApp } from "../../../context/ContextAppState";
import { ServerChainNameEnum } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { useCopy } from "../../common/useCopy";
import { composeQrWithTitle, downloadQrCanvas, qrFileName } from "../../common/downloadQr";
import { Card } from "../../ui/Card";
import { Badge } from "../../ui/Badge";
import Button from "../../ui/Button";
import PaymentRequestModal from "./PaymentRequestModal";

export type AddressKind = "unified" | "transparent" | "swaps";

/** A receiver's chip colours: the pool it pays into. */
const CHIP_CLASS: Record<string, string> = {
  Ironwood: styles.chipIronwood,
  Orchard: styles.chipOrchard,
  Sapling: styles.chipSapling,
  Transparent: styles.chipTransparent,
};

/** How many characters of each end of the address are in bold. */
const BOLD_END = 10;

type AddressDetailProps = {
  address: string;
  kind: AddressKind;
  /** The address's name: its swap, its contact, or its number. */
  name: string;
  /** What it is and where it sits in its list: "Unified address · 2 of 5". */
  sub: string;
  /** The pools it receives into, as `Utils.getReceivers` names them. */
  receivers: string[];
  currencyName: string;
  /**
   * Set on an address a swap made: View swap while the swap is there to open,
   * and a note when something about it is missing.
   */
  swap?: { onView?: () => void; note?: string };
};

/** The open address in Receive: its QR, the address to copy, and what can be done with it. */
const AddressDetail: React.FC<AddressDetailProps> = ({ address, kind, name, sub, receivers, currencyName, swap }) => {
  const { t } = useI18n();
  const {
    currentWallet,
    blockExplorerMainnetAddress,
    blockExplorerTestnetAddress,
    blockExplorerMainnetAddressCustom,
    blockExplorerTestnetAddressCustom,
  } = useContext(ContextApp);
  const { copied, copy } = useCopy(1500);
  const [paymentRequestOpen, setPaymentRequestOpen] = useState<boolean>(false);
  // This address's own canvas: looked up in the document, the first canvas on
  // the screen was saved whichever address was open.
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  const transparent = kind === "transparent";
  const mainnet = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;
  const regtest = currentWallet?.chain_name === ServerChainNameEnum.regtestChainName;

  return (
    <Card className={styles.detail} aria-label={name}>
      <div className={styles.detailTop}>
        <div className={styles.detailHeading}>
          <div className={styles.detailName}>{name}</div>
          <div className={styles.detailSub}>{sub}</div>
        </div>
        <div className={styles.chips}>
          {receivers.map((r) => (
            <span key={r} className={`${styles.chip} ${CHIP_CLASS[r] ?? ""}`}>
              <span className={styles.chipDot} aria-hidden="true" />
              {r}
            </span>
          ))}
        </div>
      </div>

      <div className={styles.detailBody}>
        <div>
          {/* Saved with its quiet zone back: a saved code is read from further away. */}
          <button
            type="button"
            className={styles.qrPaper}
            aria-label={t("receive.qr-download")}
            title={t("receive.qr-download")}
            onClick={() =>
              downloadQrCanvas(
                qrCanvasRef.current && composeQrWithTitle(qrCanvasRef.current, ""),
                qrFileName(transparent ? "t" : "u", currentWallet?.alias),
              )
            }
          >
            <QRCodeCanvas ref={qrCanvasRef} marginSize={0} size={170} value={address} />
          </button>
          <div className={styles.qrHint}>{t("receive.qr-hint")}</div>
        </div>

        <div className={styles.detailInfo}>
          <div className={styles.addressBlock}>
            <div className={styles.addressLabel}>
              <span>{t("receive.address")}</span>
              <Badge tone={transparent ? "transparent" : "accent"}>
                {transparent ? t("receive.public") : t("receive.group-shielded")}
              </Badge>
            </div>
            {/* The ends in bold: they are what a user compares with what the payer reads back. */}
            <button
              type="button"
              className={styles.addrBox}
              title={t("receive.copy-hint")}
              aria-label={`${t("receive.copy-hint")}: ${address}`}
              onClick={() => copy(address)}
            >
              {address.length > 2 * BOLD_END ? (
                <>
                  <b>{address.slice(0, BOLD_END)}</b>
                  {address.slice(BOLD_END, -BOLD_END)}
                  <b>{address.slice(-BOLD_END)}</b>
                </>
              ) : (
                <b>{address}</b>
              )}
            </button>
          </div>
          {transparent && <div className={styles.noteWarn}>{t("receive.transparent-warning")}</div>}
          {kind === "swaps" && <div className={styles.noteWarn}>{t("receive.swap-warning")}</div>}
          {!!swap?.note && <div className={styles.noteWarn}>{swap.note}</div>}

          <div className={styles.actions}>
            <Button
              variant="primary"
              icon={copied ? CheckIcon : CopyIcon}
              onClick={() => copy(address, t("history.addresscopied"))}
            >
              {t("receive.copy-address-button")}
            </Button>
            {kind !== "swaps" && (
              <Button variant="secondary" onClick={() => setPaymentRequestOpen(true)}>
                {t("receive.request-payment")}
              </Button>
            )}
            {!!swap?.onView && (
              <Button variant="secondary" icon={ArrowLeftRightIcon} onClick={swap.onView}>
                {t("receive.view-swap")}
              </Button>
            )}
            {!regtest && (
              <Button
                variant="quiet"
                icon={SquareArrowOutUpRightIcon}
                onClick={() =>
                  Utils.openAddress(
                    address,
                    currentWallet?.chain_name,
                    mainnet ? blockExplorerMainnetAddress : blockExplorerTestnetAddress,
                    mainnet ? blockExplorerMainnetAddressCustom : blockExplorerTestnetAddressCustom,
                  )
                }
              >
                {t("receive.explorer")}
              </Button>
            )}
          </div>
        </div>
      </div>

      {paymentRequestOpen && (
        <PaymentRequestModal
          address={address}
          allowsMemo={!transparent}
          currencyName={currencyName}
          modalIsOpen={paymentRequestOpen}
          closeModal={() => setPaymentRequestOpen(false)}
        />
      )}
    </Card>
  );
};

export default AddressDetail;
