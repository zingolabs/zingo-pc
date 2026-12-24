import React, { useContext } from "react";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, CopyIcon } from "lucide-react";
import styles from "../Messages.module.css";
import { ValueTransferClass, ValueTransferKindEnum } from "../../appstate";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import Utils from "../../../utils/utils";
import { formatWhen } from "../../../utils/dates";
import { useCopy } from "../../common/useCopy";
import { StatusPill } from "../../ui/Badge";
import CopyInline from "../../ui/CopyInline";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import { splitReplyTo, transferState } from "../../history/transferText";
import { amountSign, shorten } from "../../history/components/TransferRow";
import { useDiscreet } from "../../common/useDiscreet";

type MessageCardProps = {
  vt: ValueTransferClass;
  /** The name the address is saved under, if it is. */
  contact?: string;
  onOpen: () => void;
  /** Received since Messages was last open: lit for a moment. */
  fresh?: boolean;
};

/** One memo in the feed; pressing it opens its transfer. */
const MessageCard: React.FC<MessageCardProps> = ({ vt, contact, onOpen, fresh = false }) => {
  const { t, language } = useI18n();
  const { hide, hideAddress } = useDiscreet();
  const { info, fiat } = useContext(ContextApp);
  const memoCopy = useCopy(1500);

  const incoming: boolean = vt.type === ValueTransferKindEnum.received;
  const failed: boolean = transferState(vt) === "failed";
  const { memo, replyTo } = splitReplyTo(vt.memos);
  const who: string = incoming
    ? t("messages.received")
    : contact
      ? t("messages.to", { name: contact })
      : t("messages.sent");
  // The value at the time of the transfer, which is in USD.
  const pastFiat: boolean = info.currencyName === "ZEC" && fiat.currency === "USD" && (vt.zec_price ?? 0) > 0;

  return (
    <article
      role="button"
      tabIndex={0}
      className={`${styles.card} ${failed ? styles.failed : ""} ${fresh ? styles.fresh : ""}`}
      title={t("messages.open-hint")}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className={styles.top}>
        <span className={`${styles.who} ${incoming ? styles.incoming : ""}`}>
          <Icon icon={incoming ? ArrowDownIcon : ArrowUpIcon} size="sm" />
          {who}
        </span>
        {!!vt.address && (
          /* Its own press: copying the address does not open the transfer. */
          <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
            <CopyInline
              value={vt.address}
              display={hideAddress(vt.address, shorten(vt.address))}
              label={t("history.copy-address")}
              mono
            />
          </span>
        )}
        <span className={styles.when}>{vt.time ? formatWhen(vt.time, language, t) : ""}</span>
        {failed && <StatusPill tone="danger">{t("messages.failed")}</StatusPill>}
        <span className={styles.amount}>
          <span className={`${styles.zec} ${incoming ? styles.incoming : ""}`}>
            {hide(`${amountSign(vt)}${Utils.maxPrecisionTrimmed(vt.amount)} ${info.currencyName}`)}
          </span>
          {pastFiat && (
            <span className={styles.fiat} title={t("history.usd-at-time")}>
              {hide(Utils.getZecToUsdString(vt.zec_price || 0, vt.amount))}
            </span>
          )}
        </span>
      </div>

      <div className={styles.bodyRow}>
        <div className={styles.text}>
          <div className={styles.body}>{memo}</div>
          {!!replyTo && (
            <div className={styles.reply}>
              {t("history.reply-to", { name: hideAddress(replyTo, shorten(replyTo)) })}
            </div>
          )}
        </div>
        <IconButton
          icon={memoCopy.copied ? CheckIcon : CopyIcon}
          label={t("messages.copy-memo")}
          className={`${styles.copyMemo} ${memoCopy.copied ? styles.copied : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            memoCopy.copy(memo, t("history.memocopied"));
          }}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </div>
    </article>
  );
};

export default MessageCard;
