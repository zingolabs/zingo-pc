import React, { useContext, useState } from "react";
import styles from "../sideBar/Sidebar.module.css";
import ServerModal from "./ServerModal";
import { ContextApp } from "../../context/ContextAppState";
import { ServerSelectionEnum } from "../appstate";
import Utils from "../../utils/utils";
import { serverHost } from "../../utils/serverHost";
import { isOffline } from "../../utils/isOffline";
import { defaultServerUri } from "../../utils/recommendedServers";
import { useI18n } from "../../i18n/i18n";
import ServerIcon from "../ui/ServerIcon";
import { ServerHealthLevel, deriveServerHealth } from "../../rpc/components/serverHealth";

// Colour lives on the dot, the frame and the word for the trouble. Amber for slow and unstable: both are "answering, but not to be
// relied on". Red for down and unusable: either way this server is no use now.
// The tooltip is where they part.
const TONE: Record<ServerHealthLevel, string> = {
  unknown: "",
  ok: "",
  slow: styles.toneWarn,
  unstable: styles.toneWarn,
  down: styles.toneErr,
  unusable: styles.toneErr,
};

// What the colour is telling you. Amber and red are the ones that need saying:
// a light nobody can read is a light nobody acts on.
export const DOT_TOOLTIP: Record<ServerHealthLevel, string> = {
  unknown: "Waiting for the first check of this server.",
  ok: "This server is answering.",
  slow: "This server is answering, but taking seconds to do it. The wallet will feel stuck.",
  unstable: "This server has failed some checks this session, but not three in a row.",
  down: "This server has not answered the last three checks.",
  unusable: "This server answers, but cannot serve this wallet. Switch to another server.",
};

type ServerHealthLineProps = {
  /** The collapsed rail: the icon alone. */
  compact?: boolean;
};

/**
 * The active server by its name, with its network, or what is wrong with it.
 * The tooltip has the whole of it: the URI, the network and the selection mode.
 * Clicking opens the Server panel at the wallet's mode.
 */
const ServerHealthLine: React.FC<ServerHealthLineProps> = ({ compact }) => {
  const { currentWallet, info, serverHealth, openConfirmModal, returnToOurServer, stayOnServer } =
    useContext(ContextApp);
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  if (!currentWallet) {
    return null;
  }

  // The wallet record is the source of truth, but an older record can carry no
  // URI while the session is perfectly well connected. Falling back to the one
  // the server itself reports keeps the line from vanishing in that case.
  const uri: string = isOffline(currentWallet) ? "" : currentWallet.uri || info.serverUri || "";
  const level: ServerHealthLevel = deriveServerHealth(serverHealth);
  const mode: ServerSelectionEnum = currentWallet.selection;
  // Empty for a chain name that is none of the three, which renders nothing
  // rather than an empty badge.
  const network: string = Utils.chainDisplayName(currentWallet.chain_name);
  const ours: string = serverHost(defaultServerUri(currentWallet.chain_name) ?? "");
  const here: string = serverHost(uri);
  const offline: boolean = isOffline(currentWallet);
  const back: boolean = serverHealth.defaultBack && !offline;

  const askBack = () =>
    openConfirmModal(
      t("server-back.title", { host: ours }),
      t("server-back.message", { host: here }),
      returnToOurServer,
      { label: t("server-back.stay", { host: here }), action: stayOnServer },
      { label: t("server-back.return", { host: ours }) },
    );

  return (
    <>
      <button
        type="button"
        className={`${styles.tile} ${offline ? "" : TONE[level]}`}
        onClick={() => (back ? askBack() : setOpen(true))}
        aria-label="Active server health"
        title={
          offline
            ? `${[network, mode].filter(Boolean).join(" \u00b7 ")}\n${t("server.offline-card")}`
            : `${[uri, network, mode].filter(Boolean).join(" \u00b7 ")}\n${DOT_TOOLTIP[level]}`
        }
      >
        <ServerIcon level={offline ? "unknown" : level} />
        {!compact && (
          <span className={styles.tileText}>
            <span className={styles.tileTitle}>{offline ? t("server.offline") : serverHost(uri)}</span>
            <span className={styles.tileSub}>
              {offline
                ? network
                : back
                  ? t("sidebar.server-back", { host: ours })
                  : level === "ok"
                    ? network
                    : t(`sidebar.server-${level}`)}
            </span>
          </span>
        )}
      </button>
      {open && (
        <ServerModal
          closeModal={() => setOpen(false)}
          chainName={currentWallet.chain_name}
          currentUri={uri}
          mode={mode}
          walletName={currentWallet.alias}
          level={level}
          levelText={DOT_TOOLTIP[level]}
        />
      )}
    </>
  );
};

export default ServerHealthLine;
