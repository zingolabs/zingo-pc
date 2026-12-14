import React, { useState } from "react";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { native } from "../../electronBridge";
import { ServerChainNameEnum } from "../appstate";
import Utils from "../../utils/utils";
import Button from "../ui/Button";
import Icon from "../ui/Icon";
import styles from "./ServerModal.module.css";

type Tone = "ok" | "bad" | "warn" | "";
type Line = { text: string; tone: Tone; final?: boolean; details?: string };

type LightdInfo = {
  version: string;
  vendor: string;
  chain_name: string;
  block_height: number;
  sapling_activation_height: number;
  consensus_branch_id: string;
};

/** host:port as the test names it: the port a lightwalletd URI defaults to when none is typed. */
const hostPort = (uri: string): string => {
  const m = /^(?:https?:\/\/)?([^/:\s]+)(?::(\d+))?/i.exec(uri.trim());
  if (!m) return uri;
  return `${m[1]}:${m[2] ?? (/^http:/i.test(uri.trim()) ? "80" : "443")}`;
};

const strip = (uri: string): string =>
  uri
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");

type CustomServerTestProps = {
  /** As typed; the parent remounts this on every change, so a log never outlives its URI. */
  uri: string;
  /** The wallet's network: the server must be on it. */
  chainName: ServerChainNameEnum;
  currentUri: string;
};

/**
 * Test server, for a typed URI: asks it for its lightd info straight, outside the
 * wallet, and says what came back. The wallet is not touched, so a server that
 * fails leaves nothing to undo.
 */
const CustomServerTest: React.FC<CustomServerTestProps> = ({ uri, chainName, currentUri }) => {
  const [testing, setTesting] = useState<boolean>(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);

  const run = async () => {
    const addr = hostPort(uri);
    const first: Line = { text: `Testing ${addr}…`, tone: "" };
    setDetailsOpen(false);
    setTesting(true);
    setLines([first]);
    const start = Date.now();
    let info: LightdInfo;
    try {
      info = JSON.parse(await native.get_lightd_info_server(uri.trim()));
    } catch (error) {
      setLines([
        first,
        { text: `No answer from ${addr}`, tone: "bad", details: `${error}` },
        {
          text: "Check the host for typos, and that the node is running and the port is open.",
          tone: "bad",
          final: true,
        },
      ]);
      setTesting(false);
      return;
    }
    const ms = Date.now() - start;
    const network = Utils.chainDisplayName(chainName);
    const details = `version: ${info.version} | chainName: ${info.chain_name} | blockHeight: ${info.block_height} | saplingActivationHeight: ${info.sapling_activation_height} | vendor: ${info.vendor}`;
    const answered: Line = { text: `GetLightdInfo responded in ${ms} ms`, tone: "ok" };
    if (info.chain_name !== chainName) {
      const theirs = Utils.chainDisplayName(info.chain_name as ServerChainNameEnum) || info.chain_name;
      setLines([
        first,
        answered,
        { text: `chainName is "${info.chain_name}", expected "${chainName}"`, tone: "bad", details },
        { text: `This server is on ${theirs}, not ${network}.`, tone: "bad", final: true },
      ]);
    } else {
      setLines([
        first,
        answered,
        {
          text: `Endpoint verified: ${network}, block ${info.block_height.toLocaleString("en-US")}`,
          tone: "ok",
          details,
        },
        strip(uri) === strip(currentUri)
          ? { text: "Works. This is the server Zingo is using.", tone: "ok", final: true }
          : { text: "Works, but it isn't in use yet. Press Use this server to use it.", tone: "warn", final: true },
      ]);
    }
    setTesting(false);
  };

  return (
    <div className={styles.test}>
      <Button variant="secondary" size="small" busy={testing} disabled={!uri.trim()} onClick={run}>
        {testing ? "Testing…" : "Test server"}
      </Button>
      {lines.length > 0 && (
        <div className={styles.log} aria-live="polite">
          {lines.map((line) =>
            line.final ? (
              <div key={line.text} className={`${styles.logFinal} ${line.tone ? styles[line.tone] : ""}`}>
                {line.text}
              </div>
            ) : (
              <div key={line.text}>
                <div className={`${styles.logStep} ${line.tone === "bad" ? styles.bad : ""}`}>
                  <span className={`${styles.logMark} ${line.tone ? styles[line.tone] : ""}`}>
                    {line.tone === "ok" ? (
                      <Icon icon={CheckIcon} size="sm" />
                    ) : line.tone === "bad" ? (
                      <Icon icon={XIcon} size="sm" />
                    ) : (
                      "·"
                    )}
                  </span>
                  <span>{line.text}</span>
                </div>
                {line.details && (
                  <>
                    <button
                      type="button"
                      className={styles.logDetailsButton}
                      aria-expanded={detailsOpen}
                      onClick={() => setDetailsOpen(!detailsOpen)}
                    >
                      <Icon icon={detailsOpen ? ChevronDownIcon : ChevronRightIcon} size="sm" />
                      Details
                    </button>
                    {detailsOpen && <div className={styles.logDetails}>{line.details}</div>}
                  </>
                )}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
};

export default CustomServerTest;
