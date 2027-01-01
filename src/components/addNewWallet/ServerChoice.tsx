import React, { useEffect, useState } from "react";
import { ServerChainNameEnum, ServerClass, ServerSelectionEnum } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import { latencyOf } from "../../utils/selectFastestServer";
import Utils from "../../utils/utils";
import { Badge } from "../ui/Badge";
import { Segmented } from "../ui/Segmented";
import TextField from "../ui/TextField";
import CustomServerTest from "../serverHealthLine/CustomServerTest";
import OfflineSwitch from "../serverHealthLine/OfflineSwitch";
import styles from "./AddNewWallet.module.css";

type ServerChoiceProps = {
  chain: ServerChainNameEnum;
  selection: ServerSelectionEnum | "";
  /** The server the wallet would open with. */
  server: string;
  customServer: string;
  /** The servers offered for every chain; the list shows this chain's. */
  servers: ServerClass[];
  autoResolving: boolean;
  disabled?: boolean;
  /** Beside the label: what this form does with the server. */
  aside: string;
  /** Under the custom field, when the form adds something. */
  customHelp?: string;
  onAuto: () => void;
  onList: (uri: string) => void;
  onCustom: (uri: string) => void;
  /** Offline on: no server. Off: back to Automatic. */
  onOffline: (offline: boolean) => void;
  /** The server the open wallet uses now, so the test can say a typed URI is it. */
  currentUri?: string;
};

/** How the wallet picks its server: Auto, one from the list with its round trip, or a typed URI. */
const ServerChoice = ({
  chain,
  selection,
  server,
  customServer,
  servers,
  autoResolving,
  disabled,
  aside,
  customHelp,
  onAuto,
  onList,
  onCustom,
  onOffline,
  currentUri,
}: ServerChoiceProps) => {
  const { t } = useI18n();
  const listed = servers.filter((s) => s.chain_name === chain);
  // Regtest, or a chain with nothing published: only a typed server can work.
  const customOnly = listed.length === 0;
  // Round trips from this machine, by URI; null for a server that did not answer.
  const [timed, setTimed] = useState<Map<string, number | null>>(new Map());

  const offline = selection === ServerSelectionEnum.offline;
  const locked = disabled || offline;
  const listShown = selection === ServerSelectionEnum.list && !customOnly;
  useEffect(() => {
    if (!listShown) return;
    let dropped = false;
    listed
      .filter((s) => !timed.has(s.uri))
      .forEach(async (s) => {
        const ms = await latencyOf(s);
        if (!dropped) setTimed((m) => new Map(m).set(s.uri, ms));
      });
    return () => {
      dropped = true;
    };
    // Timed once per list shown: `timed` changing must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listShown, chain, servers]);

  const mode: ServerSelectionEnum | "" = offline
    ? ServerSelectionEnum.offline
    : customOnly
      ? ServerSelectionEnum.custom
      : selection;
  const network = Utils.chainDisplayName(chain);

  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <span className={styles.groupLabel}>{t("addwallet.server-mode")}</span>
        <span className={styles.aside}>{customOnly ? t("addwallet.custom-only-aside") : aside}</span>
      </div>
      <div className={offline ? styles.locked : styles.group}>
        {customOnly ? (
          <div className={styles.help}>{t("addwallet.custom-only", { network })}</div>
        ) : (
          <Segmented<ServerSelectionEnum | "">
            label={t("addwallet.server-mode")}
            value={mode}
            onChange={(m) => {
              if (locked) return;
              if (m === ServerSelectionEnum.auto) onAuto();
              else if (m === ServerSelectionEnum.list)
                onList(listed.some((s) => s.uri === server) ? server : listed[0].uri);
              else onCustom(customServer);
            }}
            options={[
              { value: ServerSelectionEnum.auto, label: t("addwallet.server-auto") },
              { value: ServerSelectionEnum.list, label: t("addwallet.server-list") },
              { value: ServerSelectionEnum.custom, label: t("addwallet.server-custom") },
            ]}
          />
        )}

        {mode === ServerSelectionEnum.auto && (
          <div className={styles.help}>
            {autoResolving ? t("addwallet.finding-server") : t("addwallet.auto-help", { network })}
            {!autoResolving && server && <span className={styles.mono}> · {server}</span>}
          </div>
        )}

        {listShown && (
          <div className={styles.serverList} role="listbox" aria-label={t("addwallet.server-list")}>
            {listed.map((s) => {
              const ms = timed.get(s.uri);
              return (
                <button
                  key={s.uri}
                  type="button"
                  role="option"
                  aria-selected={s.uri === server}
                  disabled={disabled}
                  className={`${styles.serverOption} ${s.uri === server ? styles.serverOn : ""}`}
                  onClick={() => onList(s.uri)}
                >
                  <span className={styles.serverUri}>
                    {s.uri}
                    {s.recommended && <Badge tone="accent">{t("addwallet.recommended")}</Badge>}
                  </span>
                  <span className={styles.serverSub}>
                    {ms === undefined
                      ? t("addwallet.measuring")
                      : ms === null
                        ? t("addwallet.no-answer")
                        : t("addwallet.ms", { ms })}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mode === ServerSelectionEnum.custom && (
          <TextField
            aria-label={t("addwallet.custom-uri")}
            mono
            disabled={disabled}
            placeholder={
              chain === ServerChainNameEnum.regtestChainName
                ? "http://127.0.0.1:9067"
                : "https://my-lightwalletd.example:9067"
            }
            value={customServer}
            onChange={(e) => onCustom(e.target.value)}
            help={customHelp}
          />
        )}
        {mode === ServerSelectionEnum.custom && (
          <CustomServerTest key={customServer} uri={customServer} chainName={chain} currentUri={currentUri ?? ""} />
        )}
      </div>
      <OfflineSwitch checked={offline} disabled={disabled} onChange={onOffline} />
    </div>
  );
};

export default ServerChoice;
