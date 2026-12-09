import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  SendIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
  UserPlusIcon,
} from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { ServerChainNameEnum, ValueTransferKindEnum, ValueTransferStatusEnum, ZEC_SWAP_CHAIN } from "../../appstate";
import { native } from "../../../electronBridge";
import routes from "../../../constants/routes.json";
import { useI18n } from "../../../i18n/i18n";
import Utils from "../../../utils/utils";
import { ZcashURITarget } from "../../../utils/uris";
import { userFacingError } from "../../../utils/userFacingError";
import { formatDateTime } from "../../../utils/dates";
import { useCopy } from "../../common/useCopy";
import SaveContact from "../../common/SaveContact";
import { Drawer } from "../../ui/Modal";
import { DetailList, DetailRow } from "../../ui/DetailList";
import { StatusPill } from "../../ui/Badge";
import { StepIndicator, type StepState } from "../../ui/Progress";
import AlertBanner from "../../ui/AlertBanner";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import { isMemoOnly, splitReplyTo, transferState, transferStateKey, transferTitleKey } from "../transferText";
import { amountSign, itemAmount, KIND_ICON, POOL_FG, POOL_KEY, shorten, type TransferItem } from "./TransferRow";
import styles from "../History.module.css";
import { useDiscreet } from "../../common/useDiscreet";

/** Confirmations before zingolib spends what a transfer brought in. */
const MIN_CONFIRMATIONS = 3;

type TransferDrawerProps = {
  item: TransferItem;
  /** Where the row sits in the list on screen, and how long that list is. */
  index: number;
  length: number;
  /** Steps to the neighbouring row; History picks the view it needs. */
  move: (delta: number) => void;
  onClose: () => void;
  /** Addresses saved as contacts, by address. */
  contactOf: ReadonlyMap<string, string>;
};

/** A transfer's detail, beside the list it was opened from. */
const TransferDrawer: React.FC<TransferDrawerProps> = ({ item, index, length, move, onClose, contactOf }) => {
  const { t, language } = useI18n();
  const { hide } = useDiscreet();
  const navigate = useNavigate();
  const {
    info,
    fiat,
    readOnly,
    setSendTo,
    addAddressBookEntry,
    addressesUnified,
    addressesTransparent,
    currentWallet,
    blockExplorerMainnetTransaction,
    blockExplorerTestnetTransaction,
    blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetTransactionCustom,
  } = useContext(ContextApp);
  const { vt, recipients } = item;
  const txidCopy = useCopy(1500);
  const addressCopy = useCopy(1500);
  const [saveContactOpen, setSaveContactOpen] = useState<boolean>(false);
  const [removeArmed, setRemoveArmed] = useState<boolean>(false);
  const [removing, setRemoving] = useState<boolean>(false);
  const [removeError, setRemoveError] = useState<string>("");

  // The arrow keys step the list while a detail is open, as the buttons do.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowUp") move(-1);
      else if (event.key === "ArrowDown") move(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [move]);

  const state = transferState(vt);
  const pending: boolean = state === "pending" || (state === "confirmed" && vt.confirmations < MIN_CONFIRMATIONS);
  const amount: number = itemAmount(item);
  const fee: number = Math.max(0, ...(recipients ?? [vt]).map((r) => r.fee ?? 0));
  const price: number = vt.zec_price || 0;
  // The value at the time of the transfer, which is in USD.
  const pastFiat: boolean = info.currencyName === "ZEC" && fiat.currency === "USD";
  const contact: string | undefined = vt.address ? contactOf.get(vt.address) : undefined;
  const { memo, replyTo } = splitReplyTo(vt.memos);
  const ownAddress = (address: string): boolean =>
    addressesUnified.some((a) => a.encoded_address === address) ||
    addressesTransparent.some((a) => a.encoded_address === address);
  const replyName: string = !replyTo
    ? ""
    : (contactOf.get(replyTo) ?? (ownAddress(replyTo) ? t("history.reply-own") : shorten(replyTo)));
  const opReturn: string = (vt.opReturnData ?? []).join("\n");
  const removable: boolean = state === "failed" && vt.confirmations === 0;
  const regtest: boolean = currentWallet?.chain_name === ServerChainNameEnum.regtestChainName;
  const mainnet: boolean = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;

  const steps: { label: React.ReactNode; state: StepState }[] = [
    {
      label: t("history.transmitted"),
      state: vt.status === ValueTransferStatusEnum.calculated ? "now" : "done",
    },
    {
      label: t("history.in-mempool"),
      state:
        vt.status === ValueTransferStatusEnum.mempool || vt.status === ValueTransferStatusEnum.confirmed
          ? "done"
          : vt.status === ValueTransferStatusEnum.transmitted
            ? "now"
            : "todo",
    },
    {
      label:
        vt.confirmations >= 1
          ? t("history.confirming", { n: vt.confirmations, of: MIN_CONFIRMATIONS })
          : t("history.confirmed"),
      state: vt.status === ValueTransferStatusEnum.confirmed ? "now" : "todo",
    },
  ];

  const remove = async () => {
    setRemoving(true);
    setRemoveError("");
    try {
      // Structured JSON: `{ status }` on success, `{ error }` on failure.
      const result = JSON.parse(await native.remove_transaction(vt.txid));
      if (result.error) {
        setRemoveError(`${result.error}`);
      } else {
        onClose();
        return;
      }
    } catch (error) {
      console.error(`Removing the transaction failed ${error}`);
      setRemoveError(userFacingError(error));
    }
    setRemoving(false);
    setRemoveArmed(false);
  };

  const sendMore = () => {
    onClose();
    setSendTo(new ZcashURITarget(vt.address, undefined, undefined));
    navigate(routes.SEND);
  };

  const poolsFrom = vt.poolsSentFrom ?? [];
  const poolsTo = vt.poolsReceived ?? [];
  const poolList = (pools: typeof poolsFrom) =>
    pools.map((p, i) => (
      <React.Fragment key={p}>
        {i > 0 && ", "}
        <span style={{ color: POOL_FG[p] }}>{t(POOL_KEY[p])}</span>
      </React.Fragment>
    ));

  const actions: React.ReactNode[] = [];
  if (vt.address && !contact) {
    actions.push(
      <Button key="save" variant="secondary" size="small" icon={UserPlusIcon} onClick={() => setSaveContactOpen(true)}>
        {t("history.save-contact")}
      </Button>,
    );
  }
  if (vt.address && !readOnly) {
    actions.push(
      <Button key="send" variant="secondary" size="small" icon={SendIcon} onClick={sendMore}>
        {t("history.send-more")}
      </Button>,
    );
  }

  return (
    <Drawer
      isOpen
      onClose={onClose}
      label={t("history.details")}
      headStart={
        <div className={styles.nav}>
          <IconButton icon={ArrowUpIcon} label={t("history.previous")} disabled={index <= 0} onClick={() => move(-1)} />
          <IconButton
            icon={ArrowDownIcon}
            label={t("history.next")}
            disabled={index >= length - 1}
            onClick={() => move(1)}
          />
          <span className={styles.navCount}>{`${index + 1} / ${length}`}</span>
        </div>
      }
      footer={
        <div className={styles.drawerFoot}>
          {removeArmed ? (
            <>
              <span className={styles.footText}>{t("history.remove-ask")}</span>
              <Button variant="quiet" size="small" onClick={() => setRemoveArmed(false)} disabled={removing}>
                {t("cancel")}
              </Button>
              <Button variant="danger" size="small" busy={removing} onClick={remove}>
                {t("history.remove-action")}
              </Button>
            </>
          ) : (
            <>
              {actions}
              {removable && (
                <Button
                  variant="dangerText"
                  size="small"
                  icon={Trash2Icon}
                  className={styles.pushRight}
                  onClick={() => setRemoveArmed(true)}
                >
                  {t("history.remove-action")}
                </Button>
              )}
              {actions.length === 0 && !removable && <span className={styles.footHint}>{t("history.nav-hint")}</span>}
            </>
          )}
        </div>
      }
    >
      <div className={styles.hero}>
        <div className={styles.heroIcon}>
          <Icon icon={KIND_ICON[vt.type]} size="token-lg" />
        </div>
        <div className={styles.heroKind}>{t(transferTitleKey(vt))}</div>
        {isMemoOnly(vt) ? (
          <div className={`${styles.heroAmount} ${styles.heroNoFunds}`}>{t("history.no-funds")}</div>
        ) : (
          <div
            className={`${styles.heroAmount} ${
              state === "failed" ? styles.struck : vt.type === ValueTransferKindEnum.received ? styles.positive : ""
            }`}
          >
            {hide(`${amountSign(vt)}${Utils.maxPrecisionTrimmed(amount)}`)}
            <small>{info.currencyName}</small>
          </div>
        )}
        {pastFiat && !isMemoOnly(vt) && (
          <div className={styles.heroFiat} title={t("history.usd-at-time")}>
            {hide(Utils.getZecToUsdString(price, amount))}
          </div>
        )}
        <div className={styles.heroPill}>
          <StatusPill tone={state === "failed" ? "danger" : state === "confirmed" ? "accent" : "warning"}>
            ● {state === "confirmed" ? t("history.confirmed-n", { n: vt.confirmations }) : t(transferStateKey(vt))}
          </StatusPill>
        </div>
      </div>

      {pending && (
        <>
          <div className={styles.timeline}>
            <StepIndicator steps={steps} />
          </div>
          <div className={styles.noteWarn}>{t("history.pending-note")}</div>
        </>
      )}
      {state === "failed" && <div className={styles.noteDanger}>{t("history.failed-note")}</div>}
      {!!removeError && (
        <AlertBanner tone="danger" className={styles.section}>
          {removeError}
        </AlertBanner>
      )}

      <div className={styles.section}>
        <DetailList>
          <DetailRow label={t("history.time")} value={vt.time ? formatDateTime(vt.time, language) : ""} />
          {fee > 0 && (
            <DetailRow
              label={t("history.fee-label")}
              value={`${Utils.maxPrecisionTrimmed(fee)} ${info.currencyName}${
                pastFiat ? ` · ${Utils.getZecToUsdString(price, fee)}` : ""
              }`}
            />
          )}
          <DetailRow label={t("history.confirmations")} value={String(vt.confirmations)} />
          {!!vt.txid && (
            <DetailRow
              label={t("history.txid-label")}
              mono
              value={
                <span className={styles.inlineActions}>
                  <button
                    type="button"
                    className={styles.copyInline}
                    title={vt.txid}
                    aria-label={t("history.copy-txid")}
                    onClick={() => txidCopy.copy(vt.txid)}
                  >
                    {txidCopy.copied ? t("sendscreen.copied") : shorten(vt.txid)}
                    <Icon icon={CopyIcon} size="sm" />
                  </button>
                  {!regtest && (
                    <button
                      type="button"
                      className={styles.copyInline}
                      title={t("history.view-explorer")}
                      aria-label={t("history.view-explorer")}
                      onClick={() =>
                        Utils.openTxid(
                          vt.txid,
                          currentWallet?.chain_name,
                          mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
                          mainnet ? blockExplorerMainnetTransactionCustom : blockExplorerTestnetTransactionCustom,
                        )
                      }
                    >
                      <Icon icon={SquareArrowOutUpRightIcon} size="sm" />
                    </button>
                  )}
                </span>
              }
            />
          )}
          {!!vt.address && !recipients && (
            <DetailRow
              label={contact ? `${t("history.address")} · ${contact}` : t("history.address")}
              mono
              value={
                <button
                  type="button"
                  className={styles.copyInline}
                  title={vt.address}
                  aria-label={t("history.copy-address")}
                  onClick={() => addressCopy.copy(vt.address ?? "")}
                >
                  {addressCopy.copied ? t("sendscreen.copied") : shorten(vt.address)}
                  <Icon icon={CopyIcon} size="sm" />
                </button>
              }
            />
          )}
          {(poolsFrom.length > 0 || poolsTo.length > 0) && (
            <DetailRow
              label={t("history.pools-label")}
              value={
                <>
                  {poolList(poolsFrom)}
                  {poolsFrom.length > 0 && poolsTo.length > 0 && " → "}
                  {poolList(poolsTo)}
                </>
              }
            />
          )}
          {!!opReturn && <DetailRow label={t("history.tx-op-return")} mono stack value={opReturn} />}
        </DetailList>
      </div>

      {!!recipients && (
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t("history.recipients", { n: recipients.length })}</div>
          <DetailList>
            {recipients.map((r, i) => (
              <DetailRow
                key={`${r.address}-${i}`}
                label={(r.address && contactOf.get(r.address)) || shorten(r.address ?? "")}
                value={hide(`${Utils.maxPrecisionTrimmed(r.amount)} ${info.currencyName}`)}
              />
            ))}
          </DetailList>
        </div>
      )}

      {(!!memo || !!replyTo) && (
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t("history.tx-memo")}</div>
          <div className={styles.memoBox}>
            {memo}
            {!!replyTo && (
              <span className={styles.memoReply} title={replyTo}>
                {t("history.reply-to", { name: replyName })}
              </span>
            )}
          </div>
        </div>
      )}

      {saveContactOpen && !!vt.address && (
        <SaveContact
          address={vt.address}
          chainLabel={info.currencyName === "TAZ" ? "Testnet Zcash" : "Zcash"}
          modalIsOpen={saveContactOpen}
          closeModal={() => setSaveContactOpen(false)}
          onSave={(name) =>
            addAddressBookEntry(
              name,
              vt.address ?? "",
              currentWallet?.chain_name || ServerChainNameEnum.mainChainName,
              ZEC_SWAP_CHAIN,
            )
          }
        />
      )}
    </Drawer>
  );
};

export default TransferDrawer;
