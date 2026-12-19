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
import { useCopy } from "../../common/useCopy";
import { contactTone } from "../../addressBook/contactKind";
import { shorten } from "../../history/components/TransferRow";
import Avatar from "../../ui/Avatar";
import Button from "../../ui/Button";
import { Card } from "../../ui/Card";
import TextField from "../../ui/TextField";
import { Badge } from "../../ui/Badge";
import { useDiscreet } from "../../common/useDiscreet";
import {
  buildPaymentRequestUri,
  PAYMENT_REQUEST_MEMO_MAX_BYTES,
  validatePaymentRequest,
} from "../../../utils/paymentRequest";
import { buildInsight, colorOf, feeTotal, groupTotal, type Group } from "../../insight/insightModel";
import type { RightSlot } from "../dashboardLayout";
import styles from "../Dashboard.module.css";

type HeadProps = { title: string; dot?: string; link: string; onLink: () => void };

const PanelHead = ({ title, dot, link, onLink }: HeadProps) => (
  <div className={styles.cardHead}>
    <div className={styles.cardTitleRow}>
      {dot && <span className={styles.dot} style={{ background: dot }} />}
      <h2 className={styles.cardTitle}>{title}</h2>
    </div>
    <Button variant="text" size="small" onClick={onLink}>
      {link} →
    </Button>
  </div>
);

/** The wallet's first unified address, as a code to scan and text to copy. */
export const QuickReceive = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { addressesUnified } = useContext(ContextApp);
  const { copied, copy } = useCopy(1500);
  const address = (addressesUnified.find((a) => a.address_index === 0) ?? addressesUnified[0])?.encoded_address ?? "";

  return (
    <Card>
      <PanelHead
        title={t("dashboard.slot-receive")}
        dot="var(--fg-ironwood)"
        link={t("dashboard.all-addresses")}
        onLink={() => navigate(routes.RECEIVE)}
      />
      {address ? (
        <div className={styles.qrBox}>
          <div className={styles.qrPaper}>
            <QRCodeCanvas value={address} size={96} marginSize={0} aria-label={t("dashboard.qr-unified")} />
          </div>
          <div className={styles.qrCaption}>{t("dashboard.qr-unified")}</div>
          <div className={styles.copyRow}>
            <span className={styles.ellipsis}>{shorten(address)}</span>
            <Button
              variant="text"
              size="small"
              icon={copied ? CheckIcon : undefined}
              onClick={() => copy(address, t("history.addresscopied"))}
            >
              {t("settings.copy")}
            </Button>
          </div>
        </div>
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
  } = useContext(ContextApp);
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
  const contact = contacts.find((c) => c.address === row.to);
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

  return (
    <Card>
      <SendConfirmModal
        sendPageState={page}
        totalBalance={totalBalance}
        info={info}
        sendTransaction={flow.sendAndFollowNames}
        closeModal={flow.closeModal}
        znsChecks={flow.znsChecks}
        goneNames={flow.goneNames}
        modalIsOpen={flow.modalIsOpen}
        clearToAddrs={clear}
        sendFee={flow.sendFee}
        currencyName={info.currencyName}
      />
      <PanelHead title={t("dashboard.slot-send")} link={t("dashboard.full-send")} onLink={openSend} />
      <div className={styles.quickBody}>
        {contacts.length > 0 && (
          <div className={styles.miniContacts} role="group" aria-label={t("dashboard.quick-contacts")}>
            {contacts.map((c) => (
              <button
                key={c.address}
                type="button"
                aria-pressed={c.address === row.to}
                className={`${styles.miniContact} ${c.address === row.to ? styles.miniContactActive : ""}`}
                onClick={() => (c.address === row.to ? pick("", "") : pick(c.address, c.znsAlias ?? ""))}
                title={c.label}
              >
                <Avatar tone={contactTone(c.label)} name={c.label} />
                <span className={`${styles.ellipsis} ${styles.miniContactLabel}`}>{c.label}</span>
              </button>
            ))}
          </div>
        )}
        {pickedName ? (
          <div className={styles.widgetLabel}>
            <span className={styles.ellipsis}>{t("dashboard.quick-to", { name: pickedName })}</span>
            <span className={styles.ellipsis}>{shorten(row.to)}</span>
          </div>
        ) : (
          <>
            <TextField
              aria-label={t("dashboard.quick-address")}
              placeholder={t("dashboard.quick-address")}
              mono
              value={addressText}
              tone={verdict?.addressIsValid === -1 && lookup.kind === "none" ? "invalid" : "neutral"}
              onChange={(e) => typeAddress(e.target.value)}
            />
            {lookup.kind !== "none" && (
              <NameResult
                lookup={lookup}
                contact={
                  lookup.kind === "found"
                    ? addressBook.find((e) => !e.own && e.address === lookup.address)?.label
                    : undefined
                }
                onPick={(name, address) => pick(address, name)}
              />
            )}
          </>
        )}
        <TextField
          aria-label={t("dashboard.quick-amount")}
          placeholder={t("dashboard.quick-amount")}
          inputMode="decimal"
          value={amountText}
          onChange={(e) => typeAmount(e.target.value)}
        />
        <TextField
          aria-label={t("dashboard.quick-memo")}
          placeholder={memoOff ? t("sendscreen.memo-off") : t("dashboard.quick-memo")}
          disabled={memoOff}
          value={memoOff ? "" : row.memo}
          onChange={(e) => update((r) => (r.memo = e.target.value))}
        />
        {!!problem && <div className={styles.quickProblem}>{problem}</div>}
        {!problem && (flow.priced || flow.pricing) && (
          <div className={styles.quickFee} data-testid="quick-fee">
            {flow.priced
              ? `${t("send.network-fee")} ${zec(flow.sendFee)} · ${t("send.total")} ${zec(flow.totalWithFee)}`
              : t("sendscreen.calculating-fee")}
          </div>
        )}
        <Button
          variant={nymOn ? "nym" : "primary"}
          disabled={!flow.canReview}
          busy={flow.checkingNames}
          onClick={flow.openModal}
        >
          {flow.checkingNames ? t("sendscreen.checking-names") : t("sendscreen.review-send")}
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
    <Card>
      <div className={styles.cardHead}>
        <div className={styles.cardTitleRow}>
          <span className={styles.dot} style={{ background: "var(--fg-ironwood)" }} />
          <h2 className={styles.cardTitle}>{t("dashboard.slot-request")}</h2>
        </div>
        <Badge tone="accent">{t("dashboard.shielded-only")}</Badge>
      </div>
      {address ? (
        <div className={styles.quickBody}>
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
          {!!uri && (
            <div className={styles.requestBox}>
              <div className={styles.qrPaper}>
                <QRCodeCanvas value={uri} size={84} marginSize={0} aria-label={t("dashboard.request-qr")} />
              </div>
              <div className={styles.requestText}>
                <span className={styles.qrCaption}>{t("dashboard.request-qr")}</span>
                <span className={styles.requestUri} data-testid="quick-request-uri">
                  {uri.replace(address, shorten(address))}
                </span>
                <Button
                  variant="primary"
                  size="small"
                  icon={copied ? CheckIcon : CopyIcon}
                  onClick={() => copy(uri, t("dashboard.request-copied"))}
                >
                  {t("dashboard.request-copy")}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.emptyRow}>{t("dashboard.no-address")}</div>
      )}
    </Card>
  );
};

const INSIGHT_WEEKS = 4;
const RING = { size: 88, r: 34, stroke: 10, gap: 5 };

/** The last four weeks of sends, as Financial Insight draws them: a ring by recipient and the three largest. */
export const QuickInsight = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { valueTransfers, addressBook, info } = useContext(ContextApp);
  const { hide } = useDiscreet();
  const insight = useMemo(() => buildInsight(valueTransfers, addressBook, new Date()), [valueTransfers, addressBook]);
  const to = insight.weeks - 1;
  const from = Math.max(0, to - (INSIGHT_WEEKS - 1));
  const recipients = insight.groups
    .map((group, g) => ({ group, amount: groupTotal(insight, g, from, to).amount, color: colorOf(group.tone) }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const fees = feeTotal(insight, from, to).amount;
  const slices = [...recipients.map((r) => ({ amount: r.amount, color: r.color }))];
  if (fees > 0) slices.push({ amount: fees, color: "var(--fg-warning)" });
  const total = slices.reduce((sum, x) => sum + x.amount, 0);
  const circumference = 2 * Math.PI * RING.r;
  let offset = 0;
  const name = (group: Group): string =>
    group.kind === "others" ? t("insight.others") : group.name || shorten(group.address);
  const open = () => navigate(routes.INSIGHT);

  return (
    <Card>
      <div className={styles.cardHead}>
        <div className={styles.cardTitleRow}>
          <h2 className={styles.cardTitle}>{t("dashboard.slot-insight")}</h2>
          <Badge tone="contact">{t("dashboard.insight-range")}</Badge>
        </div>
        <Button variant="text" size="small" onClick={open}>
          {t("dashboard.view-all")} →
        </Button>
      </div>
      <div className={styles.insightBody}>
        <div className={styles.insightRing}>
          <svg width={RING.size} height={RING.size} viewBox={`0 0 ${RING.size} ${RING.size}`} aria-hidden="true">
            {total > 0 ? (
              slices.map((slice, i) => {
                const share = slice.amount / total;
                const length = Math.max(2, share * circumference - RING.gap);
                const dash = -offset;
                offset += share * circumference;
                return (
                  <circle
                    key={i}
                    cx={RING.size / 2}
                    cy={RING.size / 2}
                    r={RING.r}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={RING.stroke}
                    strokeLinecap="round"
                    strokeDasharray={`${length.toFixed(1)} ${circumference.toFixed(1)}`}
                    strokeDashoffset={dash.toFixed(1)}
                    transform={`rotate(-90 ${RING.size / 2} ${RING.size / 2})`}
                  />
                );
              })
            ) : (
              <circle
                cx={RING.size / 2}
                cy={RING.size / 2}
                r={RING.r}
                fill="none"
                stroke="var(--bg-muted-subtle)"
                strokeWidth={RING.stroke}
              />
            )}
          </svg>
          <div className={styles.insightTotal}>
            <span className={styles.insightTotalValue}>{hide(Utils.maxPrecisionTrimmed(total))}</span>
            <span className={styles.insightTotalUnit}>{info.currencyName}</span>
          </div>
        </div>
        <div className={styles.insightTop}>
          {recipients.length === 0 && <span className={styles.muted}>{t("dashboard.insight-empty")}</span>}
          {recipients.slice(0, 3).map((r) => (
            <div key={r.group.kind === "others" ? "others" : r.group.address} className={styles.insightRow}>
              <div className={styles.insightRowHead}>
                <span className={styles.insightName}>
                  <span className={styles.dot} style={{ background: r.color }} />
                  <span className={styles.ellipsis}>{name(r.group)}</span>
                </span>
                <span className={styles.insightAmount}>
                  {hide(`${Utils.maxPrecisionTrimmed(r.amount)} ${info.currencyName}`)}
                </span>
              </div>
              <div className={styles.insightTrack}>
                <div
                  className={styles.insightFill}
                  style={{ width: `${Math.round((r.amount / total) * 100)}%`, background: r.color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <Button variant="primary" className={styles.insightCta} onClick={open}>
        {t("dashboard.open-insight")} →
      </Button>
    </Card>
  );
};

/** The slot shown: a view-only wallet cannot spend, so Quick Send gives way to Quick Receive. */
export const effectiveSlot = (slot: RightSlot, readOnly: boolean): RightSlot =>
  readOnly && slot === "send" ? "receive" : slot;
