import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ContextApp } from "../../context/ContextAppState";
import { ServerChainNameEnum, ServerClass, ServerSelectionEnum } from "../appstate";
import fetchServerList from "../../utils/fetchServerList";
import { latencyOf } from "../../utils/selectFastestServer";
import serverUrisList from "../../utils/serverUrisList";
import { withRecommended } from "../../utils/recommendedServers";
import pickAutoServer from "../../utils/pickAutoServer";
import { rotationCandidates } from "../../utils/pickRotationTarget";
import Utils from "../../utils/utils";
import { matchesAllWords } from "../../utils/textSearch";
import routes from "../../constants/routes.json";
import { ServerHealthLevel } from "../../rpc/components/serverHealth";
import { useCopy } from "../common/useCopy";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import AlertBanner from "../ui/AlertBanner";
import { Badge, StatusPill, type Tone } from "../ui/Badge";
import { DetailList, DetailRow } from "../ui/DetailList";
import { Segmented } from "../ui/Segmented";
import SearchField from "../ui/SearchField";
import TextField from "../ui/TextField";
import listStyles from "../addNewWallet/AddNewWallet.module.css";
import CustomServerTest from "./CustomServerTest";
import styles from "./ServerModal.module.css";

const PILL: Record<ServerHealthLevel, { tone: Tone; label: string }> = {
  unknown: { tone: "muted", label: "Checking" },
  ok: { tone: "accent", label: "Connected" },
  slow: { tone: "warning", label: "Slow" },
  unstable: { tone: "warning", label: "A request failed" },
  down: { tone: "danger", label: "Unreachable" },
  unusable: { tone: "danger", label: "Can't serve this wallet" },
};

const ADVICE: Record<ServerSelectionEnum, string> = {
  [ServerSelectionEnum.auto]: "Switch to another server.",
  [ServerSelectionEnum.list]: "Choose another one from the list.",
  [ServerSelectionEnum.custom]: "Check the URI in the wallet settings.",
};

/** A lightwalletd URI as typed: http(s), a host, an optional port. */
const validUri = (uri: string): boolean => /^https?:\/\/[^\s/:]+(:\d{1,5})?\/?$/.test(uri.trim());

type ServerModalProps = {
  closeModal: () => void;
  chainName: ServerChainNameEnum;
  currentUri: string;
  /** The mode the wallet is on: the tab it opens at. */
  mode: ServerSelectionEnum;
  walletName: string;
  level: ServerHealthLevel;
  /** What the level means, in a sentence. */
  levelText: string;
};

/**
 * The wallet's server, as the prototype's Server panel: its health, and the
 * three ways to pick one. Auto rotates away from the server in use or races for
 * the fastest; List picks by hand from the registry, timed from here; Custom
 * takes a typed URI. The mode is set per wallet.
 */
const ServerModal: React.FC<ServerModalProps> = ({
  closeModal,
  chainName,
  currentUri,
  mode,
  walletName,
  level,
  levelText,
}) => {
  const navigate = useNavigate();
  const { switchServer, delegateServerChoice, rotateServer, avoidedServers } = useContext(ContextApp);
  const { copied, copy } = useCopy(1500);
  const [tab, setTab] = useState<ServerSelectionEnum>(mode || ServerSelectionEnum.auto);
  const network: string = Utils.chainDisplayName(chainName);

  // Auto: somewhere to rotate to, asked once on open. Testnet publishes a single
  // usable server, and offering a move with nowhere to go was the old bug.
  const [elsewhere, setElsewhere] = useState<number | null>(null);
  const [racing, setRacing] = useState<boolean>(false);
  useEffect(() => {
    let dropped = false;
    rotationCandidates(chainName, [...avoidedServers, currentUri]).then((c) => {
      if (!dropped) setElsewhere(c.length);
    });
    return () => {
      dropped = true;
    };
    // Asked once per open: the avoided list changing does not re-ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainName, currentUri]);

  // List: the registry, then each server timed from here. A sweep, not a race:
  // the list exists to compare, so every answer is waited for, and the rows are
  // sorted once, when they are all in, so nothing moves under the cursor.
  const [servers, setServers] = useState<ServerClass[]>([]);
  const [timed, setTimed] = useState<Map<string, number | null>>(new Map());
  const [sweeping, setSweeping] = useState<boolean>(false);
  const [query, setQuery] = useState<string>("");
  const listOpen = tab === ServerSelectionEnum.list;
  useEffect(() => {
    if (!listOpen) return;
    let dropped = false;
    setTimed(new Map());
    (async () => {
      const live: ServerClass[] = await fetchServerList(chainName);
      if (dropped) return;
      const listed = withRecommended(
        chainName,
        live.length > 0 ? live : serverUrisList().filter((s: ServerClass) => !s.obsolete && s.chain_name === chainName),
      );
      setServers(listed);
      if (listed.length === 0) return;
      setSweeping(true);
      const measured = await Promise.all(
        listed.map(async (server: ServerClass) => {
          const ms: number | null = await latencyOf(server);
          if (!dropped) setTimed((prev) => new Map(prev).set(server.uri, ms));
          return [server.uri, ms] as const;
        }),
      );
      if (dropped) return;
      const byUri = new Map(measured);
      // Recommended on top; then answered, quickest first; the silent ones last.
      setServers(
        [...listed].sort((a: ServerClass, b: ServerClass) => {
          if (!!a.recommended !== !!b.recommended) return a.recommended ? -1 : 1;
          const ma = byUri.get(a.uri);
          const mb = byUri.get(b.uri);
          if (ma === null || ma === undefined) return mb === null || mb === undefined ? 0 : 1;
          if (mb === null || mb === undefined) return -1;
          return ma - mb;
        }),
      );
      setSweeping(false);
    })();
    return () => {
      dropped = true;
      setSweeping(false);
    };
  }, [listOpen, chainName]);

  // Our own round trip once it answered; the registry's estimate, marked
  // borrowed with a tilde, until then.
  const timing = (server: ServerClass): string => {
    if (!timed.has(server.uri)) return server.latency ? `~${server.latency} ms` : "measuring…";
    const ms = timed.get(server.uri);
    return ms === null ? "no answer" : `${ms} ms`;
  };

  const [customUri, setCustomUri] = useState<string>(mode === ServerSelectionEnum.custom ? currentUri : "");
  const customValid = validUri(customUri);

  const raceToFastest = async () => {
    setRacing(true);
    const target = (await pickAutoServer(chainName))?.uri ?? servers[0]?.uri;
    setRacing(false);
    if (!target || target === currentUri) delegateServerChoice();
    else switchServer(target, ServerSelectionEnum.auto);
    closeModal();
  };

  const toSettings = () => {
    closeModal();
    navigate(routes.ADDNEWWALLET, { state: { mode: "settings" } });
  };

  const copyDiagnostics = () =>
    copy(`Server diagnostics · ${currentUri} · ${network} · ${mode} · ${PILL[level].label} · ${levelText}`);
  const diagnosticsButton = (
    <Button variant="quiet" onClick={copyDiagnostics}>
      {copied ? "Copied" : "Copy diagnostics"}
    </Button>
  );

  const bad = level === "down" || level === "unusable";
  const shaky = level === "slow" || level === "unstable";
  const shown = servers.filter((s: ServerClass) => matchesAllWords(s.uri, query));

  let body: React.ReactNode;
  let footer: React.ReactNode;
  if (tab === ServerSelectionEnum.auto) {
    const onAuto = mode === ServerSelectionEnum.auto;
    body = (
      <>
        <p className={styles.text}>
          The app picks a server for this wallet&apos;s network and picks again when it stops answering.
        </p>
        <DetailList>
          <DetailRow label="Current server" value={currentUri} mono />
        </DetailList>
        {onAuto && elsewhere === 0 && (
          <AlertBanner tone="info">This network publishes no other server to move to.</AlertBanner>
        )}
      </>
    );
    footer = (
      <>
        {diagnosticsButton}
        {onAuto ? (
          <>
            <Button variant="secondary" busy={racing} onClick={raceToFastest}>
              Pick the fastest
            </Button>
            <Button
              variant="primary"
              disabled={!elsewhere}
              onClick={() => {
                rotateServer();
                closeModal();
              }}
            >
              Switch server
            </Button>
          </>
        ) : (
          <Button variant="primary" busy={racing} onClick={raceToFastest}>
            Use automatic
          </Button>
        )}
      </>
    );
  } else if (tab === ServerSelectionEnum.list) {
    body = (
      <>
        <p className={styles.note}>
          {servers.length === 0
            ? "Asking the registry…"
            : sweeping
              ? "Timing each server from here…"
              : "Live registry · response times measured from here"}
        </p>
        {servers.length > 1 && (
          <SearchField
            label="Search servers"
            placeholder="Search by address"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <div className={listStyles.serverList + " " + styles.list} role="listbox" aria-label={`${network} servers`}>
          {servers.length > 0 && shown.length === 0 && <div className={styles.note}>No servers match that.</div>}
          {shown.map((s: ServerClass) => (
            <button
              key={s.uri}
              type="button"
              role="option"
              aria-selected={s.uri === currentUri}
              className={`${listStyles.serverOption} ${s.uri === currentUri ? listStyles.serverOn : ""}`}
              onClick={() => {
                closeModal();
                if (s.uri !== currentUri) switchServer(s.uri, ServerSelectionEnum.list);
              }}
            >
              <span className={listStyles.serverUri}>
                {s.uri}
                {s.recommended && <Badge tone="accent">Recommended</Badge>}
                {s.uri === currentUri && <Badge tone="muted">Current</Badge>}
              </span>
              <span className={listStyles.serverSub}>
                {network} · {timing(s)}
              </span>
            </button>
          ))}
        </div>
      </>
    );
    footer = (
      <>
        {diagnosticsButton}
        <Button variant="primary" onClick={closeModal}>
          Done
        </Button>
      </>
    );
  } else {
    body = (
      <>
        <TextField
          label="Server URI"
          labelAside={
            customUri ? (
              <Badge tone={customValid ? "accent" : "warning"}>{customValid ? "Valid" : "Check format"}</Badge>
            ) : undefined
          }
          mono
          tone={customUri ? (customValid ? "valid" : "invalid") : "neutral"}
          placeholder={
            chainName === ServerChainNameEnum.regtestChainName ? "http://127.0.0.1:9067" : "https://your-server.org:443"
          }
          value={customUri}
          onChange={(e) => setCustomUri(e.target.value)}
          help="Your own lightwalletd or zainod. It is used exactly as typed; the app never swaps it for another."
        />
        <CustomServerTest key={customUri} uri={customUri} chainName={chainName} currentUri={currentUri} />
      </>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={toSettings}>
          Wallet settings
        </Button>
        <Button
          variant="primary"
          disabled={!customValid}
          onClick={() => {
            closeModal();
            if (customUri.trim() !== currentUri) switchServer(customUri.trim(), ServerSelectionEnum.custom);
          }}
        >
          Use this server
        </Button>
      </>
    );
  }

  return (
    <Modal
      isOpen
      onClose={closeModal}
      title={
        <span className={styles.titleRow}>
          Server
          <StatusPill tone={PILL[level].tone}>● {PILL[level].label}</StatusPill>
        </span>
      }
      footer={footer}
    >
      <div className={styles.body}>
        <p className={styles.note}>
          Server mode is set per wallet · <strong className={styles.wallet}>{walletName}</strong>
        </p>
        {bad && (
          <AlertBanner tone="danger">
            {levelText} {ADVICE[mode] ?? ""}
          </AlertBanner>
        )}
        {shaky && <AlertBanner tone="info">{levelText}</AlertBanner>}
        <Segmented<ServerSelectionEnum>
          label="Server mode"
          value={tab}
          onChange={setTab}
          options={[
            { value: ServerSelectionEnum.auto, label: "Auto" },
            { value: ServerSelectionEnum.list, label: "List" },
            { value: ServerSelectionEnum.custom, label: "Custom" },
          ]}
        />
        {body}
      </div>
    </Modal>
  );
};

export default ServerModal;
