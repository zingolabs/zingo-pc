import React, { useContext, useMemo } from "react";
import styles from "../Send.module.css";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import { formatDateTime } from "../../../utils/dates";
import { addressNames } from "../../addressBook/AddressbookImpl";
import AlertBanner from "../../ui/AlertBanner";
import { lookalikeOf, paidAddresses, paymentsTo } from "../recipientHistory";
import { useIsOwnAddress } from "../useFoundName";

type RecipientCheckProps = {
  address: string;
  className?: string;
};

/** What this wallet itself knows about an address about to be paid. Asks no server. */
const RecipientCheck: React.FC<RecipientCheckProps> = ({ address, className }) => {
  const { t, language } = useI18n();
  const { addressBook, valueTransfers } = useContext(ContextApp);
  const own = useIsOwnAddress(address);
  const contactOf = useMemo(() => addressNames(addressBook), [addressBook]);
  const paid = useMemo(() => paymentsTo(address, valueTransfers), [address, valueTransfers]);
  const lookalike = useMemo(
    () =>
      contactOf.has(address)
        ? undefined
        : lookalikeOf(address, [...contactOf.keys(), ...paidAddresses(valueTransfers)]),
    [address, contactOf, valueTransfers],
  );
  if (!address || own) return null;

  const contact = lookalike && contactOf.get(lookalike);
  const last = formatDateTime(paid.last, language);
  return (
    <div className={[styles.check, className ?? ""].filter(Boolean).join(" ")}>
      {lookalike && (
        <AlertBanner
          tone="warning"
          title={contact ? t("send.lookalike-contact", { name: contact }) : t("send.lookalike-paid")}
        >
          <div>{t("send.lookalike-note")}</div>
          <div className={styles.mono}>{lookalike}</div>
        </AlertBanner>
      )}
      <div>
        {paid.count === 0
          ? t("send.paid-never")
          : paid.count === 1
            ? t("send.paid-once", { last })
            : t("send.paid-many", { n: paid.count, last })}
      </div>
    </div>
  );
};

export default RecipientCheck;
