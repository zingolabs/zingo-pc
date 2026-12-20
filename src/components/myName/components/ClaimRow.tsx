import React, { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/i18n";
import { resolveZnsAlias, ZnsResolveResult } from "../../../utils/zns";
import { ZnsClaim } from "../../../utils/znsMint";
import { ServerChainNameEnum, ValueTransferStatusEnum } from "../../appstate";
import { StatusPill, Tone } from "../../ui/Badge";
import styles from "../MyName.module.css";

/** As often as the SDK downloads the list of names. */
export const POLL_MS = 30_000;

const stateOf = ({ ua, transfer }: ZnsClaim, found: ZnsResolveResult | null): { tone: Tone; key: string } => {
  if (found?.ok) return found.address === ua ? { tone: "accent", key: "yours" } : { tone: "danger", key: "lost" };
  if (transfer.status === ValueTransferStatusEnum.failed) return { tone: "danger", key: "failed" };
  if (transfer.status !== ValueTransferStatusEnum.confirmed) return { tone: "warning", key: "sent" };
  return { tone: "warning", key: "waiting" };
};

/** A claim this wallet sent, asked for again until the name points somewhere. */
const ClaimRow: React.FC<{ claim: ZnsClaim; chain: ServerChainNameEnum | "" }> = ({ claim, chain }) => {
  const { t } = useI18n();
  const [found, setFound] = useState<ZnsResolveResult | null>(null);
  const settled = found?.ok === true;

  useEffect(() => {
    if (settled) return;
    let cancelled = false;
    const ask = async () => {
      try {
        const result = await resolveZnsAlias(claim.name, chain, { fresh: true });
        if (!cancelled) setFound(result);
      } catch (error) {
        console.log(`MyName: the lookup of a claim failed: ${error}`);
      }
    };
    ask();
    const id = setInterval(ask, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [claim.name, chain, settled]);

  const { tone, key } = stateOf(claim, found);
  return (
    <div className={styles.claim} role="status">
      <div>
        <div>{claim.name}.zcash</div>
        <p className={styles.note}>{t(`myname.${key}-text`)}</p>
      </div>
      <StatusPill tone={tone}>{t(`myname.${key}`)}</StatusPill>
    </div>
  );
};

export default ClaimRow;
