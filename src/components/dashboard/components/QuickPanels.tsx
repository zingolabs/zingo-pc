import React, { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeCanvas } from "qrcode.react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import routes from "../../../constants/routes.json";
import { ServerChainNameEnum } from "../../appstate";
import { ZcashURITarget } from "../../../utils/uris";
import Utils from "../../../utils/utils";
import { SendPageStateClass, ToAddrClass } from "../../appstate";
import SendConfirmModal from "../../send/components/SendConfirmModal";
import SendManyJsonType from "../../send/components/SendManyJSONType";
import NameResult, { type NameLookup, nameQueryOf, useNameLookup } from "../../send/components/NameResult";
import { recipientVerdict, type RecipientVerdict } from "../../send/recipientVerdict";
import { useSendFlow } from "../../send/useSendFlow";
import { namesRecipient } from "../../send/recheckZnsContacts";
import { useCopy } from "../../common/useCopy";
import { useDiscreet } from "../../common/useDiscreet";
import { contactTone } from "../../addressBook/contactKind";
import { shorten } from "../../history/components/TransferRow";
import Avatar from "../../ui/Avatar";
import Button from "../../ui/Button";
import { Card, Inset } from "../../ui/Card";
import TextField from "../../ui/TextField";
import { Badge } from "../../ui/Badge";
import {
  buildPaymentRequestUri,
  PAYMENT_REQUEST_MEMO_MAX_BYTES,
  validatePaymentRequest,
} from "../../../utils/paymentRequest";
import type { RightSlot } from "../dashboardLayout";
import styles from "../Dashboard.module.css";

type HeadProps = { title: string; dot?: string; badge?: React.ReactNode; link: string; onLink: () => void };

const PanelHead = ({ title, dot, badge, link, onLink }: HeadProps) => (
  <div className={styles.cardHead}>
    <div className={styles.cardTitleRow}>
      {dot && <span className={styles.dot} style={{ background: dot }} />}
      <h2 className={styles.cardTitle}>{title}</h2>
      {badge}
    </div>
    <Button variant="text" size="small" onClick={onLink}>
      {link} →
    </Button>
  </div>
);

const RECEIVE_QR = 138;
const REQUEST_QR = 114;

/** The wallet's first unified address, as a code to scan and text to copy. */
export const QuickReceive = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { addressesUnified } = useContext(ContextApp);
  const { copied, copy } = useCopy(1500);
  const address = (addressesUnified.find((a) => a.address_index === 0) ?? addressesUnified[0])?.encoded_address ?? "";

  return (
    <Card className={styles.fillCard}>
      <PanelHead
        title={t("dashboard.slot-receive")}
        dot="var(--fg-ironwood)"
        link={t("dashboard.all-addresses")}
        onLink={() => navigate(routes.RECEIVE)}
      />
      {address ? (
        <Inset className={styles.qrPanel}>
          <div className={styles.qrTop}>
            <div className={styles.qrPaper}>
              <QRCodeCanvas value={address} size={RECEIVE_QR} marginSize={0} aria-label={t("dashboard.qr-unified")} />
            </div>
            <Badge tone="ironwood">{t("dashboard.qr-unified")}</Badge>
          </div>
          <div className={styles.qrFoot}>
            <div className={styles.addressBox}>{shorten(address)}</div>
            <Button
              variant="primary"
              icon={copied ? CheckIcon : CopyIcon}
              onClick={() => copy(address, t("history.addresscopied"))}
            >
              {t("receive.copy-address-button")}
            </Button>
          </div>
        </Inset>
      ) : (
        <div className={styles.emptyRow}>{t("dashboard.no-address")}</div>
      )}
    </Card>
  );
};

type QuickSendProps = {
  sendTransaction: (sendJson: SendManyJsonType[]) => Promise<string>;
  followZnsAlias: (chain: ServerChainNameEnum, alias: string, address: string) => void;
};

/**
 * Pick a contact (or type an address or a Zcash name), an amount and a memo,
 * and review and send here. The checks, the fee, the ZNS lookups and the
 * confirmation are the Send screen's own (`useSendFlow`, `recipientVerdict`,
 * `SendConfirmModal`); Full Send opens that screen with what is typed.
 */
export const QuickSend = ({ sendTransaction, followZnsAlias }: QuickSendProps) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const {
    addressBook,
    currentWallet,
    setSendTo,
    addressesUnified,
    addressesTransparent,
    info,
    totalBalance,
    mixnetView,
    fiat,
  } = useContext(ContextApp);
  const { hide } = useDiscreet();
  const [memoOpen, setMemoOpen] = useState<boolean>(false);
  // Zcash contacts on this wallet's network, as the Address Book files them.
  const contacts = useMemo(
    () =>
      addressBook
        .filter(
          (e) =>
            !e.own &&
            ![...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === e.address) &&
            (e.swapChain ?? "ZEC") === "ZEC" &&
            (e.chain ?? ServerChainNameEnum.mainChainName) === currentWallet?.chain_name,
        )
        .slice(0, 3),
    [addressBook, currentWallet?.chain_name, addressesUnified, addressesTransparent],
  );

  // One recipient, kept here rather than in the Send screen's form, so a send
  // being written there is left alone.
  const [page, setPage] = useState<SendPageStateClass>(() => new SendPageStateClass());
  const row: ToAddrClass = page.toaddrs[0];
  const [addressText, setAddressText] = useState<string>("");
  const [amountText, setAmountText] = useState<string>("");
  const [verdict, setVerdict] = useState<RecipientVerdict | null>(null);
  const chain: ServerChainNameEnum = currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName;

  const replaceRows = (toaddrs: ToAddrClass[]) => {
    const next = new SendPageStateClass();
    next.toaddrs = toaddrs.length > 0 ? toaddrs : [new ToAddrClass()];
    setPage(next);
  };
  const update = (change: (toaddr: ToAddrClass) => void) => {
    change(row);
    replaceRows([row]);
  };
  const clear = () => {
    setPage(new SendPageStateClass());
    setAddressText("");
    setAmountText("");
    setVerdict(null);
    setMemoOpen(false);
  };

  const flow = useSendFlow({
    rows: page.toaddrs,
    rowStatuses: verdict ? { [row.id]: { valid: verdict.valid, addressKind: verdict.addressKind } } : {},
    replaceRows,
    sendTransaction,
    followZnsAlias,
  });

  useEffect(() => {
    let cancelled = false;
    recipientVerdict({
      to: row.to,
      amount: row.amount,
      memo: row.memo,
      fromAmount: flow.totalAmountAvailable,
      chain,
      tip: info.latestBlock,
    }).then((v) => !cancelled && setVerdict(v));
    return () => {
      cancelled = true;
    };
  }, [row.to, row.amount, row.memo, flow.totalAmountAvailable, chain, info.latestBlock]);

  // A Zcash name is looked up as it is typed, and goes in once picked, as in Send.
  const lookup: NameLookup = useNameLookup(row.znsAlias ? "" : nameQueryOf(addressText), chain);
  const contact = contacts.find((c) => namesRecipient(c, row.to, row.znsAlias));
  const pickedName: string = contact?.label ?? row.znsAlias;

  const pick = (address: string, znsAlias: string) => {
    setAddressText(address);
    update((r) => {
      r.to = address;
      r.znsAlias = znsAlias;
    });
  };

  const typeAddress = (text: string) => {
    setAddressText(text);
    update((r) => {
      r.to = text.replace(/\s+/g, "");
      r.znsAlias = "";
    });
  };

  const typeAmount = (text: string) => {
    setAmountText(text);
    update((r) => {
      r.amount = text.trim() === "" ? 0 : Number(text.trim().replace(",", "."));
    });
  };

  const openSend = () => {
    if (row.to) {
      const target = new ZcashURITarget(row.to, row.amount > 0 ? row.amount : undefined, undefined);
      if (row.memo) target.memoString = row.memo;
      if (row.znsAlias) target.znsAlias = row.znsAlias;
      setSendTo(target);
    }
    navigate(routes.SEND);
  };

  const zec = (amount: number): string => `${Utils.maxPrecisionTrimmed(amount)} ${info.currencyName}`;
  const memoOff: boolean = !!verdict && verdict.addressIsValid === 1 && !verdict.memoAllowed;
  const problem: string =
    verdict?.addressIsValid === -1 && lookup.kind === "none"
      ? t(verdict.addressError ?? "send.to-invalid")
      : verdict?.amountError
        ? t(verdict.amountError)
        : verdict?.memoError
          ? t(verdict.memoError)
          : flow.batchError;
  const nymOn: boolean = mixnetView.statusKey !== "mixnet.status.off";
  const fiatOf = (amount: number): string =>
    info.currencyName === "ZEC" && fiat.price > 0 && amount > 0
      ? `≈ ${hide(Utils.getZecToFiatString(fiat, amount))}`
      : "";
  // The contacts not picked, one click each, beside the picked one or the address field.
  const others = contacts.filter((c) => c.address !== row.to);
  const otherContacts =
    others.length > 0 ? (
      <span className={styles.quickContacts} role="group" aria-label={t("dashboard.quick-contacts")}>
        {others.map((c) => (
          <button
            key={c.address}
            type="button"
            className={styles.quickContact}
            title={t("dashboard.quick-send-to", { name: c.label })}
            aria-label={t("dashboard.quick-send-to", { name: c.label })}
            onClick={() => pick(c.address, c.znsAlias ?? "")}
          >
            <Avatar tone={contactTone(c.label)} name={c.label} size="mini" />
          </button>
        ))}
      </span>
    ) : undefined;

  return (
    <Card className={styles.fillCard}>
      <SendConfirmModal
        sendPageState={page}
        totalBalance={totalBalance}
        info={info}
        sendTransaction={flow.sendAndFollowNames}
        closeModal={flow.closeModal}
        znsChecks={flow.znsChecks}
        goneNames={flow.goneNames}
        newOwnerNames={flow.newOwnerNames}
        badAddressNames={flow.badAddressNames}
        modalIsOpen={flow.modalIsOpen}
        clearToAddrs={clear}
        sendFee={flow.sendFee}
        currencyName={info.currencyName}
      />
      <PanelHead
        title={t("dashboard.slot-send")}
        badge={nymOn && <Badge tone="nym">{t("sendscreen.nym-tag")}</Badge>}
        link={t("dashboard.full-send")}
        onLink={openSend}
      />
      <div className={styles.quickBody}>
        <div className={styles.quickSection}>
          <div className={styles.quickLabel}>
            <span>{t("dashboard.quick-recipient")}</span>
            {!!pickedName && (
              <button type="button" className={styles.quickLink} onClick={() => pick("", "")}>
                {t("dashboard.quick-change")}
              </button>
            )}
          </div>
          {pickedName ? (
            <Inset className={styles.quickPicked}>
              <Avatar tone={contactTone(pickedName)} name={pickedName} size="compact" />
              <span className={styles.quickPickedText}>
                <span className={`${styles.ellipsis} ${styles.quickPickedName}`}>{pickedName}</span>
                <span className={`${styles.ellipsis} ${styles.quickPickedAddress}`}>{shorten(row.to)}</span>
              </span>
              {otherContacts}
            </Inset>
          ) : (
            <>
              <TextField
                aria-label={t("dashboard.quick-address")}
                placeholder={t("dashboard.quick-address")}
                mono
                value={addressText}
                tone={verdict?.addressIsValid === -1 && lookup.kind === "none" ? "invalid" : "neutral"}
                onChange={(e) => typeAddress(e.target.value)}
                trailing={otherContacts}
              />
              {lookup.kind !== "none" && (
                <NameResult
                  lookup={lookup}
                  contact={
                    lookup.kind === "found"
                      ? addressBook.find(
                          (e) =>
                            !e.own &&
                            (e.chain ?? ServerChainNameEnum.mainChainName) === currentWallet?.chain_name &&
                            namesRecipient(e, lookup.address, lookup.name),
                        )?.label
                      : undefined
                  }
                  onPick={(name, address) => pick(address, name)}
                />
              )}
            </>
          )}
        </div>
        <Inset className={styles.quickAmount}>
          <div className={styles.quickAmountRow}>
            <input
              className={styles.quickAmountInput}
              aria-label={t("dashboard.quick-amount")}
              placeholder="0"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => typeAmount(e.target.value)}
            />
            <span className={styles.quickAmountUnit}>{info.currencyName}</span>
          </div>
          <div className={styles.quickAmountFoot}>
            <span>{fiatOf(row.amount)}</span>
            <button
              type="button"
              className={styles.quickMax}
              title={t("sendscreen.max-title")}
              onClick={() => typeAmount(Utils.maxPrecisionTrimmed(flow.totalAmountAvailable))}
            >
              {t("dashboard.quick-available")}{" "}
              <b>{hide(`${Utils.maxPrecisionTrimmed(flow.totalAmountAvailable)} ${info.currencyName}`)}</b>
            </button>
          </div>
        </Inset>
        {memoOpen && !memoOff ? (
          <TextField
            aria-label={t("dashboard.quick-memo")}
            placeholder={t("send.memo-placeholder")}
            autoFocus
            value={row.memo}
            onChange={(e) => update((r) => (r.memo = e.target.value))}
          />
        ) : (
          <button type="button" className={styles.quickMemoToggle} disabled={memoOff} onClick={() => setMemoOpen(true)}>
            {memoOff ? t("sendscreen.memo-off") : `+ ${t("dashboard.quick-memo-add")}`}
          </button>
        )}
        {!!problem && <div className={styles.quickProblem}>{problem}</div>}
      </div>
      <div className={styles.panelFoot}>
        {!problem && (flow.priced || flow.pricing) && (
          <div className={styles.quickFee} data-testid="quick-fee">
            {flow.priced ? (
              <>
                <span>{t("send.fee-line", { fee: zec(flow.sendFee) })}</span>
                <span>
                  {t("send.total")} <b className={styles.quickTotal}>{hide(zec(flow.totalWithFee))}</b>
                </span>
              </>
            ) : (
              <span>{t("sendscreen.calculating-fee")}</span>
            )}
          </div>
        )}
        <Button
          variant={nymOn ? "nym" : "primary"}
          disabled={!flow.canReview}
          busy={flow.checkingNames}
          onClick={flow.openModal}
        >
          {flow.checkingNames ? t("sendscreen.checking-names") : `${t("sendscreen.review-send")} →`}
        </Button>
      </div>
    </Card>
  );
};

/** Ask to be paid at the first unified address: an amount and a memo make a ZIP 321 link, as a code and text to copy. */
export const QuickRequest = () => {
  const { t } = useI18n();
  const { addressesUnified } = useContext(ContextApp);
  const { copied, copy } = useCopy(1500);
  const [amount, setAmount] = useState<string>("");
  const [memo, setMemo] = useState<string>("");
  const address = (addressesUnified.find((a) => a.address_index === 0) ?? addressesUnified[0])?.encoded_address ?? "";
  const { amountError, memoError } = validatePaymentRequest({ amount, memo, allowsMemo: true });
  const uri: string = address && !amountError && !memoError ? buildPaymentRequestUri({ address, amount, memo }) : "";

  return (
    <Card className={styles.fillCard}>
      <div className={styles.cardHead}>
        <div className={styles.cardTitleRow}>
          <span className={styles.dot} style={{ background: "var(--fg-ironwood)" }} />
          <h2 className={styles.cardTitle}>{t("dashboard.slot-request")}</h2>
        </div>
        <Badge tone="accent">ZIP-321</Badge>
      </div>
      {address ? (
        <div className={styles.requestBody}>
          <Inset className={styles.requestQr}>
            {uri ? (
              <>
                <div className={styles.qrPaper}>
                  <QRCodeCanvas value={uri} size={REQUEST_QR} marginSize={0} aria-label={t("dashboard.request-qr")} />
                </div>
                <span className={styles.requestUri} data-testid="quick-request-uri">
                  {uri.replace(address, shorten(address))}
                </span>
              </>
            ) : (
              <span className={styles.qrCaption}>{t("dashboard.request-qr")}</span>
            )}
          </Inset>
          <div className={styles.panelFoot}>
            <div className={styles.requestFields}>
              <div className={styles.quickField}>
                <span className={styles.widgetLabel}>{t("dashboard.request-amount")}</span>
                <TextField
                  aria-label={t("dashboard.request-amount")}
                  placeholder="0.0"
                  inputMode="decimal"
                  value={amount}
                  tone={amountError ? "invalid" : "neutral"}
                  help={amountError ? t(`receive.pr-error.${amountError}`) : undefined}
                  onChange={(e) => setAmount(e.target.value.replace(",", "."))}
                />
              </div>
              <div className={styles.quickField}>
                <span className={styles.widgetLabel}>{t("dashboard.request-memo")}</span>
                <TextField
                  aria-label={t("dashboard.request-memo")}
                  placeholder={t("dashboard.request-memo-placeholder")}
                  value={memo}
                  tone={memoError ? "invalid" : "neutral"}
                  help={
                    memoError ? t(`receive.pr-error.${memoError}`, { max: PAYMENT_REQUEST_MEMO_MAX_BYTES }) : undefined
                  }
                  onChange={(e) => setMemo(e.target.value)}
                />
              </div>
            </div>
            <Button
              variant="primary"
              icon={copied ? CheckIcon : CopyIcon}
              disabled={!uri}
              onClick={() => copy(uri, t("dashboard.request-copied"))}
            >
              {t("dashboard.request-copy")}
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.emptyRow}>{t("dashboard.no-address")}</div>
      )}
    </Card>
  );
};

export const effectiveSlot = (slot: RightSlot, readOnly: boolean): RightSlot =>
  readOnly && slot === "send" ? "receive" : slot;
