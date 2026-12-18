import React, { useContext, useState } from "react";
import statusStyles from "../sideBar/Sidebar.module.css";
import ServerModal from "./ServerModal";
import { ContextApp } from "../../context/ContextAppState";
import { ServerSelectionEnum } from "../appstate";
import Utils from "../../utils/utils";
import { ServerHealthLevel, deriveServerHealth } from "../../rpc/components/serverHealth";

// Colour lives on the dot and the frame. The URI, network and mode stay in
// plain text, so the coloured thing on the button is the one thing that means
// something. Amber for slow and unstable: both are "answering, but not to be
// relied on". Red for down and unusable: either way this server is no use now.
// The tooltip is where they part.
const TONE: Record<ServerHealthLevel, string> = {
  unknown: "",
  ok: statusStyles.ok,
  slow: statusStyles.warn,
  unstable: statusStyles.warn,
  down: statusStyles.err,
  unusable: statusStyles.err,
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
  /** The collapsed rail: the dot alone, the URI moves to the tooltip. */
  compact?: boolean;
};

/**
 * The active server, its network and its selection mode, with a health dot.
 * Clicking opens the Server panel at the wallet's mode.
 */
const ServerHealthLine: React.FC<ServerHealthLineProps> = ({ compact }) => {
  const { currentWallet, info, serverHealth } = useContext(ContextApp);
  const [open, setOpen] = useState(false);

  if (!currentWallet) {
    return null;
  }

  // The wallet record is the source of truth, but an older record can carry no
  // URI while the session is perfectly well connected. Falling back to the one
  // the server itself reports keeps the line from vanishing in that case.
  const uri: string = currentWallet.uri || info.serverUri || "";
  const level: ServerHealthLevel = deriveServerHealth(serverHealth);
  const mode: ServerSelectionEnum = currentWallet.selection;
  // Which network this wallet is on. Nothing else on screen says: the
  // selector's optgroups label it, but a closed select shows only the alias.
  // Empty for a chain name that is none of the three, which renders nothing
  // rather than an empty badge.
  const network: string = Utils.chainDisplayName(currentWallet.chain_name);

  return (
    <>
      <button
        type="button"
        className={`${statusStyles.status} ${statusStyles.statusButton} ${TONE[level]}`}
        onClick={() => setOpen(true)}
        aria-label="Active server health"
        title={compact ? `${uri} — ${DOT_TOOLTIP[level]}` : undefined}
      >
        {/* The dot carries the tooltip itself, so it is the thing you hover and
            the thing that explains itself. */}
        <span
          className={statusStyles.dot}
          title={DOT_TOOLTIP[level]}
          data-health={level}
          data-testid="server-health-dot"
          role="img"
          aria-label={DOT_TOOLTIP[level]}
        />
        {!compact && (
          <span className={statusStyles.statusText}>
            <span className={statusStyles.statusTitle}>{uri}</span>
            {/* Network before selection mode: which chain you are on outranks
                who chose the server on it. */}
            <span className={statusStyles.statusSub}>
              {!!network && <span>{network}</span>}
              {!!network && !!mode && " · "}
              {mode && <span>{mode}</span>}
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
