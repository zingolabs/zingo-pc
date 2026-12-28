import React, { useContext } from "react";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import { ServerHealthLevel, deriveServerHealth } from "../../../rpc/components/serverHealth";
import Utils from "../../../utils/utils";
import buildId from "../../../buildId";
import { Badge } from "../../ui/Badge";
import { Card } from "../../ui/Card";
import { DetailList, DetailRow } from "../../ui/DetailList";
import styles from "../Dashboard.module.css";

const HEALTH_DOT: Record<ServerHealthLevel, string> = {
  unknown: "var(--fg-muted)",
  ok: "var(--fg-accent)",
  slow: "var(--fg-warning)",
  unstable: "var(--fg-warning)",
  down: "var(--fg-danger)",
  unusable: "var(--fg-danger)",
};

/** The server the wallet talks to, its versions, the chain height and the ZEC price. */
const ServerInfoCard = () => {
  const { t } = useI18n();
  const { info, fiat, serverHealth } = useContext(ContextApp);
  const level: ServerHealthLevel = deriveServerHealth(serverHealth);

  return (
    <Card className={styles.fillCard}>
      <div className={styles.cardHead}>
        <div className={styles.cardTitleRow}>
          <span className={styles.dot} style={{ background: HEALTH_DOT[level] }} data-health={level} />
          <h2 className={styles.cardTitle}>{t("info.title")}</h2>
        </div>
        <Badge tone="accent">{Utils.chainDisplayName(info.chainName)}</Badge>
      </div>
      <DetailList className={styles.spreadRows}>
        <DetailRow label={t("info.zainod")} value={info.serverUri} mono stack />
        <DetailRow label={t("info.blockheight")} value={`${info.latestBlock}`} mono />
        {info.currencyName === "ZEC" && (
          <DetailRow label={t("info.zecprice")} value={Utils.getZecToFiatString(fiat, 1)} />
        )}
        <DetailRow label={t("info.serverversion")} value={info.version} mono stack />
        <DetailRow label={t("info.zingolib")} value={info.zingolib} mono stack />
        <DetailRow label="Zingo PC" value={buildId()} mono stack />
      </DetailList>
    </Card>
  );
};

export default ServerInfoCard;
